import { browser } from '$app/environment';
import {
	addLoggedSet,
	applyWeightToOpenSets as fillOpenSetsWeight,
	applyRepsToOpenSets as fillOpenSetsReps,
	buildSessionHintIndex,
	canRemoveSessionExercise,
	chooseAltExercise,
	completedSetCount,
	finishSession,
	finishedSessionLogEqual,
	insertSessionExercise,
	fillOpenWeightsFromHistory,
	lastPerformanceFromHint,
	mergeWorkoutSessions,
	previousSetAtIndexFromHint,
	removeLoggedSet,
	replaceSessionExercise,
	replaceSessionPlan,
	restSecAfterSet,
	seedOpenSetsFromLastPerformance,
	skipSessionExercise,
	startSessionFromPlan,
	suggestedSetPerformanceFromHint,
	syncSessionPrescriptionFromPlan,
	updateExerciseNote,
	updateLoggedSet,
	type SessionHintIndex
} from '$lib/domain/session';
import type {
	LastPerformance,
	LoggedSet,
	SetKind,
	WorkoutPlan,
	WorkoutSession
} from '$lib/domain/types';
import { REST_SEC } from '$lib/domain/inputLimits';
import { REST_UNTIL_STORAGE_KEY } from '$lib/domain/repository';
import { loadExerciseIndexWithCustoms, peekExerciseIndexWithCustoms } from '$lib/data/exerciseIndexWithCustoms';
import { defaultMeasureFor, planWithResolvedMeasures } from '$lib/domain/workout';
import {
	deleteSession,
	isSessionsCloudAvailable,
	persistSession,
	clearFinishedSessionHistory
} from '$lib/storage/dataAccess';
import { flushSyncOutbox } from '$lib/storage/flushSyncOutbox';
import { exerciseStats } from '$lib/stores/exerciseStats';
import { homeNextPlan } from '$lib/stores/homeNextPlan';
import { planOrder } from '$lib/stores/planOrder';
import { plans } from '$lib/stores/plans';
import { syncState } from '$lib/stores/syncState';
import {
	localSessionRepository,
	peekLocalFinishedSessions,
	readActiveSession,
	syncHomeRecentBootDataset,
	writeActiveSession
} from '$lib/storage/localSessionRepository';
import {
	addSessionTombstones,
	clearSessionTombstone,
	listSessionTombstones
} from '$lib/storage/sessionTombstones';
import { clearLastSyncedAt } from '$lib/storage/syncMeta';
import { supabaseSessionRepository } from '$lib/storage/supabaseSessionRepository';
import { refreshLocalCloudList } from '$lib/stores/cloudLocal';
import { get, writable } from 'svelte/store';

type LiveState = {
	session: WorkoutSession | null;
	/** Epoch ms when rest ends; null = idle. */
	restUntil: number | null;
	history: WorkoutSession[];
	ready: boolean;
	/** True after first history refresh completes (warm nav skips full-page wait). */
	historyHydrated: boolean;
};

const REST_UNTIL_KEY = REST_UNTIL_STORAGE_KEY;
const AUTO_UNNAMED_SESSION_NAMES = new Set(['', 'тренировка без названия', 'untitled workout']);

function normalizedSessionName(name: string | null | undefined): string {
	return (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isAutoUnnamedSession(session: WorkoutSession): boolean {
	return AUTO_UNNAMED_SESSION_NAMES.has(normalizedSessionName(session.planName));
}

function isJunkUnnamedSession(session: WorkoutSession): boolean {
	return (
		session.finishedAt != null &&
		isAutoUnnamedSession(session) &&
		completedSetCount(session) === 0
	);
}

function clampRestUntil(until: number): number | null {
	const leftSec = Math.ceil((until - Date.now()) / 1000);
	if (leftSec <= 0) return null;
	const clamped = Math.min(REST_SEC.max, leftSec);
	return Date.now() + clamped * 1000;
}

function createLiveStore() {
	const store = writable<LiveState>({
		session: null,
		restUntil: null,
		history: [],
		ready: false,
		historyHydrated: false
	});

	type PersistOpts = { silent?: boolean; coalesce?: boolean };

	let persistTimer: ReturnType<typeof setTimeout> | null = null;
	let pendingPersist: {
		session: WorkoutSession | null;
		restUntil: number | null;
		silent: boolean;
	} | null = null;

	function flushPersistActive() {
		if (persistTimer != null) {
			clearTimeout(persistTimer);
			persistTimer = null;
		}
		const pending = pendingPersist;
		pendingPersist = null;
		if (!pending) return;
		const silent = pending.silent;
		if (!silent) syncState.beginLocalSave();
		try {
			writeActiveSession(pending.session);
			if (typeof localStorage !== 'undefined') {
				if (pending.restUntil == null) localStorage.removeItem(REST_UNTIL_KEY);
				else localStorage.setItem(REST_UNTIL_KEY, String(pending.restUntil));
			}
			if (!silent) syncState.markLocalSaved();
		} catch (err) {
			// A silent write still has to report a failed save.
			if (silent) syncState.beginLocalSave();
			syncState.markLocalSaveError();
			throw err;
		}
	}

	function persistActive(
		session: WorkoutSession | null,
		restUntil: number | null,
		opts?: PersistOpts
	) {
		const silent = opts?.silent === true;
		pendingPersist = {
			session,
			restUntil,
			silent: pendingPersist ? pendingPersist.silent && silent : silent
		};
		if (opts?.coalesce) {
			if (persistTimer != null) clearTimeout(persistTimer);
			// Let the set/Next paint before localStorage work (weak phones).
			persistTimer = setTimeout(() => {
				persistTimer = null;
				try {
					flushPersistActive();
				} catch (err) {
					console.warn('active session coalesce persist failed', err);
				}
			}, 0);
			return;
		}
		flushPersistActive();
	}

	function hintIndexFor(history: WorkoutSession[]): SessionHintIndex {
		return buildSessionHintIndex(history);
	}

	function seedFromHistory(session: WorkoutSession, history: WorkoutSession[]): WorkoutSession {
		const index = hintIndexFor(history);
		return seedOpenSetsFromLastPerformance(
			session,
			(id) => lastPerformanceFromHint(index, id),
			(id, si) => previousSetAtIndexFromHint(index, id, si)
		);
	}

	/** When history arrives after start: fill empty weights only. */
	function fillWeightsFromHistory(
		session: WorkoutSession,
		history: WorkoutSession[]
	): WorkoutSession {
		const index = hintIndexFor(history);
		return fillOpenWeightsFromHistory(session, (id, si) => {
			const hint = suggestedSetPerformanceFromHint(index, id, si);
			return hint?.weightKg ?? null;
		});
	}

	function applyHistoryToActive(history: WorkoutSession[]) {
		store.update((s) => {
			if (!s.session || s.session.finishedAt) {
				return { ...s, history, historyHydrated: true };
			}
			const session = fillWeightsFromHistory(s.session, history);
			if (session !== s.session) persistActive(session, s.restUntil);
			return { ...s, session, history, historyHydrated: true };
		});
	}

	let historyInflight: Promise<void> | null = null;

	async function refreshHistory(opts?: { cloud?: boolean }) {
		if (!browser) return;
		// Wait out prior refresh so cloud:false bootstrap cannot swallow a later cloud pull.
		while (historyInflight) await historyInflight;

		const wantCloud = opts?.cloud !== false && isSessionsCloudAvailable();


		const run = (async () => {
			try {
				const deletedIds = listSessionTombstones();
				const deleted = new Set(deletedIds);
				// Scrub local copies that sync previously resurrected.
				for (const id of deletedIds) {
					try {
						await localSessionRepository.remove(id);
					} catch (err) {
						console.warn('session tombstone local scrub failed', err);
					}
				}
				let cloudSnapshot: WorkoutSession[] = [];
				const result = await refreshLocalCloudList({
					localList: () => localSessionRepository.list(),
					cloudList: () => supabaseSessionRepository.list(),
					merge: (local, cloud) => {
						cloudSnapshot = cloud;
						return mergeWorkoutSessions(local, cloud, deletedIds);
					},
					wantCloud,
					listKey: 'sessions',
					previousItems: get(store).history,
					label: 'sessions',
					onUpdate: (partial) => {
						/* Unlock home as soon as local list is ready — don't wait on cloud. */
						const finished = partial.items.filter((x) => x.finishedAt && !deleted.has(x.id));
						applyHistoryToActive(finished);
					}
				});
				const unnamedIds = result.items
					.filter((session) => isJunkUnnamedSession(session))
					.map((session) => session.id);
				if (unnamedIds.length > 0) {
					addSessionTombstones(unnamedIds);
					for (const id of unnamedIds) {
						deleted.add(id);
						try {
							await localSessionRepository.remove(id);
						} catch (err) {
							console.warn('unnamed session local scrub failed', err);
						}
					}
				}
				// Always gate UI by tombstones (local-only / cloud-error paths skip merge).
				const finished = result.items.filter((x) => x.finishedAt && !deleted.has(x.id));
				applyHistoryToActive(finished);

				// Persist cloud-only finished rows so offline “last time” keeps working.
				if (wantCloud) {
					const localIds = new Set((await localSessionRepository.list()).map((s) => s.id));
					for (const session of finished) {
						if (deleted.has(session.id) || localIds.has(session.id)) continue;
						try {
							await localSessionRepository.save(session);
						} catch (err) {
							console.warn('session local mirror failed', err);
						}
					}
				}
				syncHomeRecentBootDataset();

				// Retry cloud deletes only after a real cloud list (empty snapshot ≠ none in cloud).
				if (wantCloud && (deletedIds.length > 0 || unnamedIds.length > 0)) {
					const stillInCloud = new Set(cloudSnapshot.map((s) => s.id));
					for (const id of [...new Set([...deletedIds, ...unnamedIds])]) {
						if (!stillInCloud.has(id)) {
							clearSessionTombstone(id);
							continue;
						}
						try {
							await supabaseSessionRepository.remove(id);
						} catch (err) {
							console.warn('session tombstone cloud delete retry failed', err);
							break;
						}
					}
				}
			} catch (err) {
				console.error('live.refreshHistory failed', err);
				store.update((s) => ({ ...s, historyHydrated: true }));
			} finally {
				historyInflight = null;
			}
		})();

		historyInflight = run;
		return run;
	}

	function hydrate() {
		if (!browser) {
			store.set({
				session: null,
				restUntil: null,
				history: [],
				ready: true,
				historyHydrated: true
			});
			return;
		}
		const active = readActiveSession();
		let restUntil: number | null = null;
		try {
			const raw = localStorage.getItem(REST_UNTIL_KEY);
			if (raw) {
				const n = Number(raw);
				restUntil = Number.isFinite(n) && n > Date.now() ? n : null;
			}
		} catch {
			restUntil = null;
		}
		const finished = peekLocalFinishedSessions();
		store.update((s) => ({
			session: active && !active.finishedAt ? active : null,
			restUntil,
			history: finished,
			ready: true,
			historyHydrated: true
		}));
		void refreshHistory({ cloud: false });
	}

	function resyncActiveFromStorage() {
		if (!browser) return;
		const active = readActiveSession();
		store.update((s) => ({
			...s,
			session: active && !active.finishedAt ? active : null
		}));
	}

	return {
		subscribe: store.subscribe,
		hydrate,
		resyncActiveFromStorage,
		refreshHistory,
		async startFromPlan(
			plan: WorkoutPlan,
			options?: { lockPrescription?: boolean; weights?: ReadonlyMap<string, number> }
		): Promise<WorkoutSession> {
			const history = get(store).history;
			// Legacy plans have no `measure`: resolve it from the catalog so the session
			// (and its volume/records math) matches what the builder and live screen show.
			const index =
				peekExerciseIndexWithCustoms() ??
				(await loadExerciseIndexWithCustoms().catch(() => []));
			const byId = new Map(index.map((row) => [row.id, row]));
			const started = startSessionFromPlan(
				planWithResolvedMeasures(plan, (id) => byId.get(id)),
				options
			);
			// A locked «today» variant (cycle week) prescribes its own sets and reps:
			// history may fill a missing load, never rewrite the prescription.
			const session = options?.lockPrescription
				? fillWeightsFromHistory(started, history)
				: seedFromHistory(started, history);
			persistActive(session, null);
			store.update((s) => ({ ...s, session, restUntil: null }));
			void refreshHistory();
			return session;
		},
		/**
		 * Remount the active session onto another plan, keeping completed overlap sets.
		 * Clears the rest timer. Returns null when there is no unfinished session.
		 */
		replacePlan(plan: WorkoutPlan): WorkoutSession | null {
			const current = get(store).session;
			if (!current || current.finishedAt) return null;
			const history = get(store).history;
			const index = peekExerciseIndexWithCustoms() ?? [];
			const byId = new Map(index.map((row) => [row.id, row]));
			const resolved = planWithResolvedMeasures(plan, (id) => byId.get(id));
			const session = seedFromHistory(replaceSessionPlan(current, resolved), history);
			persistActive(session, null);
			store.update((s) => ({ ...s, session, restUntil: null }));
			return session;
		},
		resetHistoryHydration() {
			clearLastSyncedAt('sessions');
			store.update((s) => ({ ...s, historyHydrated: false, history: [] }));
		},
		/** Merge plan prescription (groupId/rest/targets) into the active session. */
		syncFromPlan(plan: WorkoutPlan): WorkoutSession | null {
			const current = get(store).session;
			if (!current || current.finishedAt) return current;
			const session = syncSessionPrescriptionFromPlan(current, plan);
			if (session === current) return current;
			const restUntil = get(store).restUntil;
			persistActive(session, restUntil);
			store.update((s) => ({ ...s, session }));
			return session;
		},
		patchSet(
			exerciseIndex: number,
			setIndex: number,
			patch: Partial<Pick<LoggedSet, 'weightKg' | 'reps' | 'completed' | 'kind'>>
		) {
			const prev = get(store);
			if (!prev.session) return;
			const session = updateLoggedSet(prev.session, exerciseIndex, setIndex, patch);
			let restUntil = prev.restUntil;
			if (patch.completed === true) {
				const sec = restSecAfterSet(session, exerciseIndex, setIndex);
				restUntil = sec > 0 ? Date.now() + sec * 1000 : null;
			}
			// Paint Done/Next first, then write. Quota failures still go through
			// syncState / LiveLocalSaveCue (coalesce cannot rethrow into onComplete).
			store.set({ ...prev, session, restUntil });
			try {
				persistActive(session, restUntil, {
					coalesce: patch.completed === true
				});
			} catch (err) {
				// Sync path (non-coalesce): keep weight/reps edits; completed must fail loudly.
				if (patch.completed === true) {
					store.set(prev);
					throw err;
				}
				console.warn('active session persist failed', err);
			}
		},
		patchExerciseNote(exerciseIndex: number, note: string, opts?: { silent?: boolean }) {
			store.update((s) => {
				if (!s.session) return s;
				const session = updateExerciseNote(s.session, exerciseIndex, note);
				if (session === s.session) return s;
				persistActive(session, s.restUntil, opts);
				return { ...s, session };
			});
		},
		/** Mark several sets in one write; rest timer uses the last index when completing. */
		setSetsCompleted(exerciseIndex: number, setIndexes: number[], completed: boolean) {
			const prev = get(store);
			if (!prev.session || setIndexes.length === 0) return;
			let session = prev.session;
			for (const si of setIndexes) {
				session = updateLoggedSet(session, exerciseIndex, si, { completed });
			}
			let restUntil = prev.restUntil;
			if (completed) {
				const lastSi = setIndexes[setIndexes.length - 1]!;
				const sec = restSecAfterSet(session, exerciseIndex, lastSi);
				restUntil = sec > 0 ? Date.now() + sec * 1000 : null;
			} else {
				restUntil = null;
			}
			store.set({ ...prev, session, restUntil });
			try {
				persistActive(session, restUntil, { coalesce: completed });
			} catch (err) {
				if (completed) {
					store.set(prev);
					throw err;
				}
				console.warn('active session persist failed', err);
			}
		},
		applyWeightToOpenSets(exerciseIndex: number, weightKg: number) {
			store.update((s) => {
				if (!s.session) return s;
				const session = fillOpenSetsWeight(s.session, exerciseIndex, weightKg);
				if (session === s.session) return s;
				persistActive(session, s.restUntil);
				return { ...s, session };
			});
		},
		applyRepsToOpenSets(exerciseIndex: number, reps: number) {
			store.update((s) => {
				if (!s.session) return s;
				const session = fillOpenSetsReps(s.session, exerciseIndex, reps);
				if (session === s.session) return s;
				persistActive(session, s.restUntil);
				return { ...s, session };
			});
		},
		addSet(exerciseIndex: number, kind: SetKind = 'work') {
			store.update((s) => {
				if (!s.session) return s;
				const session = addLoggedSet(s.session, exerciseIndex, kind);
				persistActive(session, s.restUntil);
				return { ...s, session };
			});
		},
		removeSet(exerciseIndex: number, setIndex: number) {
			store.update((s) => {
				if (!s.session) return s;
				const session = removeLoggedSet(s.session, exerciseIndex, setIndex);
				persistActive(session, s.restUntil);
				return { ...s, session };
			});
		},
		skipExercise(exerciseIndex: number) {
			store.update((s) => {
				if (!s.session) return s;
				const session = skipSessionExercise(s.session, exerciseIndex);
				persistActive(session, null);
				return { ...s, session, restUntil: null };
			});
		},
		/** Live mini-editor: remove/skip current exercise when another remains. */
		removeExercise(exerciseIndex: number): WorkoutSession | null {
			const prev = get(store);
			if (!prev.session) return null;
			if (!canRemoveSessionExercise(prev.session, exerciseIndex)) return null;
			const session = skipSessionExercise(prev.session, exerciseIndex);
			persistActive(session, null);
			store.set({ ...prev, session, restUntil: null });
			return session;
		},
		/** Live mini-editor: insert a catalog exercise at index. */
		insertExercise(atIndex: number, exerciseId: string): WorkoutSession | null {
			const prev = get(store);
			if (!prev.session || prev.session.finishedAt) return null;
			let session = insertSessionExercise(
				prev.session,
				atIndex,
				exerciseId,
				measureOpts(exerciseId)
			);
			session = seedFromHistory(session, prev.history);
			persistActive(session, prev.restUntil);
			store.set({ ...prev, session });
			return session;
		},
		/** Live mini-editor: replace one slot; clears logs for that exercise. */
		replaceExercise(exerciseIndex: number, exerciseId: string): WorkoutSession | null {
			const prev = get(store);
			if (!prev.session || prev.session.finishedAt) return null;
			let session = replaceSessionExercise(
				prev.session,
				exerciseIndex,
				exerciseId,
				measureOpts(exerciseId)
			);
			if (session === prev.session) return prev.session;
			session = seedFromHistory(session, prev.history);
			persistActive(session, null);
			store.set({ ...prev, session, restUntil: null });
			return session;
		},
		skipRest() {
			store.update((s) => {
				persistActive(s.session, null);
				return { ...s, restUntil: null };
			});
		},
		chooseAlt(altGroupId: string, exerciseId: string) {
			store.update((s) => {
				if (!s.session) return s;
				const session = chooseAltExercise(s.session, altGroupId, exerciseId);
				persistActive(session, s.restUntil);
				return { ...s, session };
			});
		},
		/** Nudge active rest by delta seconds (±15). */
		adjustRestSeconds(deltaSec: number) {
			store.update((s) => {
				if (s.restUntil == null) return s;
				const next = clampRestUntil(s.restUntil + deltaSec * 1000);
				persistActive(s.session, next);
				return { ...s, restUntil: next };
			});
		},
		async finish(): Promise<WorkoutSession | null> {
			const current = get(store).session;
			if (!current) return null;
			const done = finishSession(current);
			// Skip-all / zero completed sets: no empty history row, no fake «saved».
			if (done.exercises.length === 0 || completedSetCount(done) === 0) {
				persistActive(null, null);
				store.update((s) => ({
					...s,
					session: null,
					restUntil: null
				}));
				if (done.planId) {
					homeNextPlan.advanceAfterFinish(done.planId, get(plans));
					planOrder.moveToEnd(done.planId);
					plans.resort();
				}
				return null;
			}
			const usedIds = done.exercises
				.filter((ex) => ex.sets.some((s) => s.completed))
				.map((ex) => ex.exerciseId);
			exerciseStats.recordUses(usedIds);
			/* Local-first: do not await cloud mirror (offline can stall finish 8s+). */
			await persistSession(done, { mirror: 'background' });
			persistActive(null, null);
			store.update((s) => ({
				...s,
				session: null,
				restUntil: null,
				history: mergeWorkoutSessions(
					[done, ...s.history.filter((x) => x.id !== done.id)],
					[],
					[]
				)
			}));
			if (done.planId) {
				homeNextPlan.advanceAfterFinish(done.planId, get(plans));
				planOrder.moveToEnd(done.planId);
				plans.resort();
			}
			await refreshHistory({ cloud: false });
			void flushSyncOutbox({ silent: true });
			return done;
		},
		discard() {
			persistActive(null, null);
			store.update((s) => ({ ...s, session: null, restUntil: null }));
		},
		async removeFromHistory(id: string) {
			store.update((s) => ({
				...s,
				history: s.history.filter((x) => x.id !== id)
			}));
			await deleteSession(id);
			await refreshHistory({ cloud: false });
			void flushSyncOutbox({ silent: true });
		},
		async restoreSession(session: WorkoutSession) {
			clearSessionTombstone(session.id);
			await persistSession(session, { mirror: 'background' });
			await refreshHistory({ cloud: false });
			void flushSyncOutbox({ silent: true });
		},
		async restoreHistory(sessions: WorkoutSession[]) {
			if (sessions.length === 0) return;
			for (const session of sessions) {
				clearSessionTombstone(session.id);
				await persistSession(session, { mirror: 'background' });
			}
			await refreshHistory({ cloud: false });
			void flushSyncOutbox({ silent: true });
		},
		/**
		 * Patch a finished (history) session and persist changes locally + mirror to cloud.
		 * Used for “edit history” UI.
		 */
		async patchFinishedSession(
			id: string,
			updater: (session: WorkoutSession) => WorkoutSession
		): Promise<boolean> {
			// Block resurrecting deleted sessions.
			if (listSessionTombstones().includes(id)) return false;

			let session: WorkoutSession | null = get(store).history.find((s) => s.id === id) ?? null;
			if (!session?.finishedAt) session = await localSessionRepository.get(id);
			if (!session?.finishedAt && isSessionsCloudAvailable()) {
				try {
					const cloud = await supabaseSessionRepository.get(id);
					if (cloud?.finishedAt) {
						// Keep local mirror in sync so offline "last time" uses edits.
						await localSessionRepository.save(cloud);
						session = cloud;
					}
				} catch (err) {
					console.warn('patchFinishedSession cloud failed', err);
				}
			}

			if (!session?.finishedAt) return false;

			const next = updater(session);
			// Safety: keep identity + finished markers intact.
			const patched: WorkoutSession = {
				...next,
				id: session.id,
				startedAt: session.startedAt,
				finishedAt: session.finishedAt
			};

			if (finishedSessionLogEqual(session, patched)) return true;

			await persistSession(patched, { mirror: 'background' });
			await refreshHistory({ cloud: false });
			void flushSyncOutbox({ silent: true });
			return true;
		},
		async clearHistory() {
			store.update((s) => ({ ...s, history: [] }));
			await clearFinishedSessionHistory();
			await refreshHistory();
		},
		lastFor(exerciseId: string): LastPerformance | null {
			return lastPerformanceFromHint(hintIndexFor(get(store).history), exerciseId);
		},
		/** Flush coalesced active-session writes (finish / leave live). */
		flushActivePersist() {
			flushPersistActive();
		},
		async getFinishedSession(id: string): Promise<WorkoutSession | null> {
			if (listSessionTombstones().includes(id)) return null;
			const fromHistory = get(store).history.find((s) => s.id === id);
			if (fromHistory?.finishedAt) return fromHistory;
			const local = await localSessionRepository.get(id);
			if (local?.finishedAt) return local;
			if (!isSessionsCloudAvailable()) return null;
			try {
				const cloud = await supabaseSessionRepository.get(id);
				if (cloud?.finishedAt) {
					await localSessionRepository.save(cloud);
					return cloud;
				}
			} catch (err) {
				console.warn('getFinishedSession cloud failed', err);
			}
			return null;
		}
	};
}

/** A plank added mid-session is a hold, not «10 повторов». */
function measureOpts(exerciseId: string): { measure?: 'seconds' | 'minutes' } {
	const measure = defaultMeasureFor(
		peekExerciseIndexWithCustoms()?.find((row) => row.id === exerciseId)
	);
	return measure === 'reps' ? {} : { measure };
}

export const live = createLiveStore();
