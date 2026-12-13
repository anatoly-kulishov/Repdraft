import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
	CaretLeft,
	DotsThreeVertical,
	ClockCounterClockwise,
	Play,
	ArrowsLeftRight,
	Note
} from 'phosphor-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	FlatList,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View
} from 'react-native';
import {
	LIVE_REPS,
	coerceReps,
	coerceWeightKg,
	filterRepsInput,
	filterWeightInput
} from '@repdraft/domain/inputLimits';
import { formatRestSec } from '@repdraft/i18n/format';
import { RECORDS_STORAGE_KEY } from '@repdraft/domain/repository';
import {
	addLoggedSet,
	altGroupNeedsPick,
	applyRepsToOpenSets,
	applyWeightToOpenSets,
	canRemoveSessionExercise,
	chooseAltExercise,
	completedSetCount,
	exerciseBestWeightKg,
	finishSession,
	insertSessionExercise,
	isSessionFullyLogged,
	buildSessionHintIndex,
	fillOpenWeightsFromHistory,
	hintSessionsForLive,
	lastPerformanceFromHint,
	loggedSetKind,
	nextFocusAfterSetComplete,
	nextManualExerciseFocus,
	previousSetAtIndexFromHint,
	removeLoggedSet,
	replaceSessionExercise,
	replaceSessionPlan,
	restSecAfterSet,
	seedOpenSetsFromLastPerformance,
	setKindMessageKey,
	skipSessionExercise,
	startSessionFromPlan,
	suggestedSetPerformanceFromHint,
	syncSessionPrescriptionFromPlan,
	totalSetCount,
	updateExerciseNote,
	updateLoggedSet,
	visibleSessionExerciseIndices,
	type SessionHintIndex
} from '@repdraft/domain/session';
import {
	exerciseWeightByWeek,
	loadProfileForEquipment,
	nextHintMessageKey,
	nextWeightHint,
	weightAboveLast
} from '@repdraft/domain/sessionPayoff';
import {
	defaultMeasureFor,
	groupBounds,
	groupMemberRole,
	isCardioBodyPart,
	measureOf,
	planWithResolvedMeasures,
	usesExtraKgField
} from '@repdraft/domain/workout';
import type {
	ExerciseIndexItem,
	LoggedSet,
	SetKind,
	WorkoutPlan,
	WorkoutSession
} from '@repdraft/domain/types';
import { unlockRestAudioFromGesture } from '../../src/audio/restChime';
import { signalRestDone } from '../../src/audio/restDone';
import {
	exerciseDisplayName,
	getIndexItem,
	loadExerciseIndex,
	refreshCustomsCache
} from '../../src/catalog/loadIndex';
import { BottomSheet } from '../../src/components/BottomSheet';
import { CatalogThumb } from '../../src/components/CatalogThumb';
import { ConfirmSheet, type ConfirmAction } from '../../src/components/ConfirmSheet';
import { ElapsedClock } from '../../src/components/ElapsedClock';
import { EmptyState } from '../../src/components/EmptyState';
import { LiveExerciseHistorySheet } from '../../src/components/LiveExerciseHistorySheet';
import { LiveSetKindSheet } from '../../src/components/LiveSetKindSheet';
import { LiveSetRow, type SetDraft } from '../../src/components/LiveSetRow';
import { Panel } from '../../src/components/Panel';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import { RestTimer } from '../../src/components/RestTimer';
import { PageSkeleton } from '../../src/components/PageSkeleton';
import { TechniqueSheet } from '../../src/components/TechniqueSheet';
import { LiveExercisePickSheet } from '../../src/live/LiveExercisePickSheet';
import { advanceHomeNextAfterFinish } from '../../src/live/homeNext';
import { movePlanToEnd } from '../../src/live/planOrder';
import { readRestUntil, shiftRestUntil, writeRestUntil } from '../../src/live/restUntil';
import {
	exerciseAllSetsDone,
	isLiveResumePlanId,
	pickDefaultExerciseIndex
} from '../../src/live/sessionUi';
import {
	mergeSessionRecordsInto,
	recordsFromFinishedSession
} from '@repdraft/domain/sessionRecords';
import { isHealthReadEnabled } from '../../src/state/healthPrefs';
import { getHealthAdapter, saveLastHealthSnapshot } from '../../src/health';
import { useLocale } from '../../src/state/locale';
import { noteChecklist } from '../../src/state/onboarding';
import { useAppColors } from '../../src/state/theme';
import { kvSetJson } from '../../src/storage/kv';
import { plansRepo } from '../../src/storage/plansRepo';
import { recordsRepo } from '../../src/storage/recordsRepo';
import {
	readActiveSession,
	sessionsRepo,
	writeActiveSession
} from '../../src/storage/sessionsRepo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomChromePad } from '../../src/layout/safe';
import { pushPlan, pushRecord, pushSession } from '../../src/sync/cloudSync';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../../src/theme';

function tapLight(): void {
	void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

type DraftRow = SetDraft;

export default function LiveScreen() {
	const { planId: planIdParam } = useLocalSearchParams<{ planId: string }>();
	const planId = Array.isArray(planIdParam) ? planIdParam[0] : planIdParam;
	const router = useRouter();
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const bottomPad = useBottomChromePad(space.md);
	const insets = useSafeAreaInsets();
	const headerOffset = insets.top + touchMin;

	const [session, setSession] = useState<WorkoutSession | null>(null);
	const [history, setHistory] = useState<WorkoutSession[]>([]);
	const [selectedEi, setSelectedEi] = useState(0);
	const [drafts, setDrafts] = useState<DraftRow[]>([]);
	const [noteText, setNoteText] = useState('');
	const [restUntil, setRestUntil] = useState<number | null>(null);
	const [finishing, setFinishing] = useState(false);
	const [bootReady, setBootReady] = useState(false);
	/** Plan gone (deleted) or empty: web shows an empty state, not a silent trip home. */
	const [bootError, setBootError] = useState<'missing' | 'empty' | null>(null);
	const [forceAltPick, setForceAltPick] = useState(false);
	const [techniqueId, setTechniqueId] = useState<string | null>(null);
	const [historyOpen, setHistoryOpen] = useState(false);
	const [moreOpen, setMoreOpen] = useState(false);
	const [noteOpen, setNoteOpen] = useState(false);
	const [setMenuIndex, setSetMenuIndex] = useState<number | null>(null);
	const [confirm, setConfirm] = useState<{
		title: string;
		message?: string;
		actions: ConfirmAction[];
		showCancel?: boolean;
	} | null>(null);
	const [exercisePickMode, setExercisePickMode] = useState<'replace' | 'add' | null>(null);
	const [catalogItems, setCatalogItems] = useState<ExerciseIndexItem[]>([]);
	const finishOfferedRef = useRef(false);

	const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pendingPersistRef = useRef<{
		session: WorkoutSession;
		restUntil: number | null;
	} | null>(null);

	const flushPersist = useCallback(async () => {
		if (persistTimerRef.current != null) {
			clearTimeout(persistTimerRef.current);
			persistTimerRef.current = null;
		}
		const pending = pendingPersistRef.current;
		pendingPersistRef.current = null;
		if (!pending) return;
		await writeActiveSession(pending.session);
		await writeRestUntil(pending.restUntil);
	}, []);

	const persist = useCallback(
		async (
			next: WorkoutSession,
			nextRest: number | null = restUntil,
			opts?: { coalesce?: boolean }
		) => {
			setSession(next);
			setRestUntil(nextRest);
			pendingPersistRef.current = { session: next, restUntil: nextRest };
			if (opts?.coalesce) {
				if (persistTimerRef.current != null) clearTimeout(persistTimerRef.current);
				persistTimerRef.current = setTimeout(() => {
					persistTimerRef.current = null;
					void flushPersist().catch(() => undefined);
				}, 0);
				return;
			}
			await flushPersist();
		},
		[flushPersist, restUntil]
	);

	const hintIndex = useCallback((hist: WorkoutSession[]): SessionHintIndex => {
		return buildSessionHintIndex(hist);
	}, []);

	const seedFromHistory = useCallback((next: WorkoutSession, hist: WorkoutSession[]) => {
		const index = hintIndex(hist);
		return seedOpenSetsFromLastPerformance(
			next,
			(exerciseId) => lastPerformanceFromHint(index, exerciseId),
			(exerciseId, setIndex) => previousSetAtIndexFromHint(index, exerciseId, setIndex)
		);
	}, [hintIndex]);

	const beginSession = useCallback(
		async (plan: WorkoutPlan, hist: WorkoutSession[]) => {
			// Legacy plans have no `measure`: resolve it so a plank opens as seconds.
			const resolved = planWithResolvedMeasures(plan, getIndexItem);
			const started = seedFromHistory(startSessionFromPlan(resolved), hist);
			await writeActiveSession(started);
			await writeRestUntil(null);
			setRestUntil(null);
			setSession(started);
			setSelectedEi(pickDefaultExerciseIndex(started));
			finishOfferedRef.current = false;
		},
		[seedFromHistory]
	);

	const applyPlanReplace = useCallback(
		async (plan: WorkoutPlan, current: WorkoutSession, hist: WorkoutSession[]) => {
			const resolved = planWithResolvedMeasures(plan, getIndexItem);
			const next = seedFromHistory(replaceSessionPlan(current, resolved), hist);
			await writeActiveSession(next);
			await writeRestUntil(null);
			setRestUntil(null);
			setSession(next);
			setSelectedEi(pickDefaultExerciseIndex(next));
			finishOfferedRef.current = false;
			if (planId !== plan.id) {
				router.replace(`/live/${plan.id}`);
			}
		},
		[planId, router, seedFromHistory]
	);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			await refreshCustomsCache();
			await noteChecklist('liveEntered');
			const [active, hist, rest] = await Promise.all([
				readActiveSession(),
				sessionsRepo.list(),
				readRestUntil()
			]);
			if (cancelled) return;
			setCatalogItems(loadExerciseIndex());
			const hints = hintSessionsForLive(hist);
			setHistory(hints);
			setRestUntil(rest);

			const resumeActive = async (activeSession: WorkoutSession) => {
				let next = activeSession;
				if (next.planId) {
					const plan = await plansRepo.get(next.planId);
					if (plan) next = syncSessionPrescriptionFromPlan(next, plan);
				}
				if (cancelled) return;
				if (next !== activeSession) await writeActiveSession(next);
				setSession(next);
				setSelectedEi(pickDefaultExerciseIndex(next));
				if (isSessionFullyLogged(next)) offerFinish(next);
			};

			if (active && !active.finishedAt && active.exercises.length > 0) {
				if (!planId || isLiveResumePlanId(planId, active)) {
					await resumeActive(active);
					if (!cancelled) setBootReady(true);
					return;
				}
				if (active.planId && active.planId !== planId) {
					const plan = planId ? await plansRepo.get(planId) : null;
					if (!plan || plan.exercises.length === 0) {
						await resumeActive(active);
						if (!cancelled) setBootReady(true);
						return;
					}
					if (!cancelled) {
						setBootReady(true);
						setConfirm({
							title: tt('live.switchOfferTitle'),
							message: tt('live.switchOfferHint'),
							showCancel: false,
							actions: [
								{
									label: tt('live.switchKeepCurrent'),
									variant: 'secondary',
									onPress: () => {
										router.replace(`/live/${active.planId}`);
									}
								},
								{
									label: tt('live.switchStartNew'),
									variant: 'primary',
									onPress: () => {
										void applyPlanReplace(plan, active, hints);
									}
								}
							]
						});
					}
					return;
				}
			}

			if (!planId) {
				if (!cancelled) {
					setBootError('missing');
					setBootReady(true);
				}
				return;
			}
			const plan = await plansRepo.get(planId);
			if (!plan) {
				if (!cancelled) {
					setBootError('missing');
					setBootReady(true);
				}
				return;
			}
			if (plan.exercises.length === 0) {
				if (!cancelled) {
					setBootError('empty');
					setBootReady(true);
				}
				return;
			}
			await beginSession(plan, hints);
			if (!cancelled) setBootReady(true);
		})();
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- boot once per planId
	}, [planId]);

	useEffect(() => {
		void activateKeepAwakeAsync('live-session');
		return () => {
			void deactivateKeepAwake('live-session');
			void flushPersist().catch(() => undefined);
		};
	}, [flushPersist]);

	const visible = useMemo(
		() => (session ? visibleSessionExerciseIndices(session) : []),
		[session]
	);
	const ex = session?.exercises[selectedEi] ?? null;
	const needsAlt = Boolean(
		session && ex && (forceAltPick || altGroupNeedsPick(session, selectedEi))
	);
	const skipLift = Boolean(ex && isCardioBodyPart(getIndexItem(ex.exerciseId)?.body_part));
	/** Timed set: a hold in seconds or steady cardio in minutes, with a stopwatch. */
	const measure = ex ? measureOf(ex, getIndexItem(ex.exerciseId)) : 'reps';
	const timed = measure === 'seconds' || measure === 'minutes';
	const minutes = measure === 'minutes';
	const [timingSet, setTimingSet] = useState<number | null>(null);
	const [timingFrom, setTimingFrom] = useState(0);
	const [timingNow, setTimingNow] = useState(0);

	useEffect(() => {
		if (timingSet == null) return;
		const id = setInterval(() => setTimingNow(Date.now()), 250);
		return () => clearInterval(id);
	}, [timingSet]);

	// A stopwatch belongs to one exercise: switching drops the reading.
	useEffect(() => {
		setTimingSet(null);
	}, [selectedEi]);

	function timerSeconds(): number {
		return Math.max(0, Math.floor((timingNow - timingFrom) / 1000));
	}
	const bodyweight = Boolean(
		ex &&
			usesExtraKgField({
				equipment: getIndexItem(ex.exerciseId)?.equipment,
				name: getIndexItem(ex.exerciseId)?.name,
				name_ru: getIndexItem(ex.exerciseId)?.name_ru
			})
	);

	useEffect(() => {
		if (!session || !ex || needsAlt) {
			setDrafts([]);
			setNoteText('');
			return;
		}
		setNoteText(ex.note ?? '');
		const index = hintIndex(history);
		setDrafts(
			ex.sets.map((set, si) => {
				const prev = suggestedSetPerformanceFromHint(index, ex.exerciseId, si);
				return {
					weight:
						set.weightKg != null
							? String(set.weightKg)
							: prev?.weightKg != null
								? String(prev.weightKg)
								: '',
					reps:
						set.reps != null
							? String(set.reps)
							: prev?.reps != null
								? String(prev.reps)
								: String(ex.targetReps ?? '')
				};
			})
		);
	}, [session, selectedEi, history, needsAlt, ex?.exerciseId, ex?.sets.length, hintIndex]);

	useEffect(() => {
		if (!session || session.finishedAt || history.length === 0) return;
		const index = hintIndex(history);
		const next = fillOpenWeightsFromHistory(session, (id, si) => {
			const hint = suggestedSetPerformanceFromHint(index, id, si);
			return hint?.weightKg ?? null;
		});
		if (next === session) return;
		void persist(next, restUntil);
		// Only when history or session identity changes; persist is stable enough here.
		// eslint-disable-next-line react-hooks/exhaustive-deps -- avoid refill loops on every rest tick
	}, [history, session?.id, hintIndex]);

	function offerFinish(current: WorkoutSession) {
		if (finishOfferedRef.current || finishing) return;
		if (!isSessionFullyLogged(current)) return;
		finishOfferedRef.current = true;
		setConfirm({
			title: tt('live.finishOfferReady'),
			message: tt('live.finishOfferHint'),
			showCancel: false,
			actions: [
				{
					label: tt('live.finishOfferLater'),
					variant: 'secondary',
					onPress: () => {
						finishOfferedRef.current = false;
					}
				},
				{
					label: tt('live.finish'),
					onPress: () => void commitFinish(current)
				}
			]
		});
	}

	async function setRestFromSec(sec: number) {
		if (sec > 0) unlockRestAudioFromGesture();
		const next = sec > 0 ? Date.now() + sec * 1000 : null;
		await writeRestUntil(next);
		setRestUntil(next);
	}

	function adjustRest(deltaSec: number) {
		if (restUntil == null) return;
		unlockRestAudioFromGesture();
		const next = shiftRestUntil(restUntil, deltaSec);
		void writeRestUntil(next).then(() => setRestUntil(next));
	}

	const finishRest = useCallback(() => {
		void signalRestDone();
		void writeRestUntil(null).then(() => setRestUntil(null));
	}, []);

	async function patchSet(
		ei: number,
		si: number,
		patch: Partial<Pick<LoggedSet, 'weightKg' | 'reps' | 'completed' | 'kind'>>,
		opts?: { afterComplete?: boolean }
	) {
		if (!session) return;
		const next = updateLoggedSet(session, ei, si, patch);
		let nextRest = restUntil;
		if (patch.completed === true) {
			const sec = restSecAfterSet(next, ei, si);
			if (sec > 0) unlockRestAudioFromGesture();
			nextRest = sec > 0 ? Date.now() + sec * 1000 : null;
		}
		await persist(next, nextRest, { coalesce: patch.completed === true });
		if (opts?.afterComplete) {
			tapLight();
			await noteChecklist('setLogged');
			const focusEi = nextFocusAfterSetComplete(next, ei, si);
			setSelectedEi(focusEi);
			if (isSessionFullyLogged(next)) {
				await setRestFromSec(0);
				offerFinish(next);
			}
		}
	}

	function validateLift(set: { weightKg: number | null; reps: number | null }): boolean {
		if (skipLift) return true;
		if (set.weightKg != null && !coerceWeightKg(String(set.weightKg))) {
			setConfirm({ title: tt('live.invalidWeight'), actions: [] });
			return false;
		}
		if (
			set.reps == null ||
			!Number.isInteger(set.reps) ||
			set.reps < LIVE_REPS.min ||
			set.reps > LIVE_REPS.max
		) {
			setConfirm({ title: tt('live.invalidReps'), actions: [] });
			return false;
		}
		return true;
	}

	async function syncDraftToSession(
		ei: number,
		si: number,
		repsOverride?: number
	): Promise<WorkoutSession | null> {
		if (!session) return null;
		const row = drafts[si];
		if (!row) return session;
		const weightFiltered = filterWeightInput(row.weight);
		const repsFiltered = filterRepsInput(row.reps, LIVE_REPS);
		const weightKg = weightFiltered ? coerceWeightKg(weightFiltered) : null;
		const reps =
			repsOverride != null
				? repsOverride
				: repsFiltered
					? coerceReps(repsFiltered, LIVE_REPS)
					: null;
		const next = updateLoggedSet(session, ei, si, { weightKg, reps });
		await persist(next, restUntil);
		return next;
	}

	async function onComplete(ei: number, si: number, opts?: { reps?: number }) {
		const synced = await syncDraftToSession(ei, si, opts?.reps);
		if (!synced) return;
		const set = synced.exercises[ei]?.sets[si];
		if (!set) return;
		if (!validateLift(set)) return;
		await patchSet(ei, si, { completed: true }, { afterComplete: true });
	}

	async function onToggleComplete(ei: number, si: number) {
		const set = session?.exercises[ei]?.sets[si];
		if (!set) return;
		if (set.completed) {
			await patchSet(ei, si, { completed: false });
			await setRestFromSec(0);
			return;
		}
		await onComplete(ei, si);
	}

	/** Stopwatch: start counting, stop writes the measured duration and logs the set. */
	async function toggleSetTimer(si: number) {
		if (timingSet === si) {
			const elapsedSec = Math.round((Date.now() - timingFrom) / 1000);
			const value = Math.min(
				LIVE_REPS.max,
				Math.max(1, minutes ? Math.round(elapsedSec / 60) : elapsedSec)
			);
			setTimingSet(null);
			setDrafts((rows) => rows.map((r, i) => (i === si ? { ...r, reps: String(value) } : r)));
			await onComplete(selectedEi, si, { reps: value });
			return;
		}
		setTimingFrom(Date.now());
		setTimingNow(Date.now());
		setTimingSet(si);
	}

	async function onToggleAllComplete(ei: number) {
		if (!session) return;
		const exercise = session.exercises[ei];
		if (!exercise?.sets.length) return;
		if (exercise.sets.every((s) => s.completed)) {
			let next = session;
			for (let si = 0; si < exercise.sets.length; si += 1) {
				next = updateLoggedSet(next, ei, si, { completed: false });
			}
			await persist(next, null);
			return;
		}
		let next = session;
		for (let si = 0; si < exercise.sets.length; si += 1) {
			const row = drafts[si];
			if (row) {
				const weightFiltered = filterWeightInput(row.weight);
				const repsFiltered = filterRepsInput(row.reps, LIVE_REPS);
				next = updateLoggedSet(next, ei, si, {
					weightKg: weightFiltered ? coerceWeightKg(weightFiltered) : null,
					reps: repsFiltered ? coerceReps(repsFiltered, LIVE_REPS) : null
				});
			}
			const set = next.exercises[ei]?.sets[si];
			if (!set || set.completed) continue;
			if (!validateLift(set)) {
				await persist(next, restUntil);
				return;
			}
		}
		const openIndexes = exercise.sets
			.map((s, si) => (s.completed ? -1 : si))
			.filter((si) => si >= 0);
		for (const si of openIndexes) {
			next = updateLoggedSet(next, ei, si, { completed: true });
		}
		const lastSi = openIndexes[openIndexes.length - 1] ?? 0;
		const sec = restSecAfterSet(next, ei, lastSi);
		if (sec > 0) unlockRestAudioFromGesture();
		const nextRest = sec > 0 ? Date.now() + sec * 1000 : null;
		await persist(next, nextRest, { coalesce: true });
		tapLight();
		await noteChecklist('setLogged');
		setSelectedEi(nextFocusAfterSetComplete(next, ei, lastSi));
		if (isSessionFullyLogged(next)) {
			await setRestFromSec(0);
			offerFinish(next);
		}
	}

	async function commitFinish(current: WorkoutSession) {
		if (finishing) return;
		setFinishing(true);
		await flushPersist();
		const done = finishSession(current);
		if (completedSetCount(done) === 0) {
			await writeActiveSession(null);
			await writeRestUntil(null);
			setFinishing(false);
			router.replace('/');
			return;
		}
		await sessionsRepo.save(done);
		const fromSession = recordsFromFinishedSession(done);
		const existing = await recordsRepo.list();
		const mergedRecords = mergeSessionRecordsInto(existing, fromSession);
		await kvSetJson(RECORDS_STORAGE_KEY, mergedRecords);
		await writeActiveSession(null);
		await writeRestUntil(null);
		if (done.finishedAt && (await isHealthReadEnabled())) {
			const health = getHealthAdapter();
			if (health.isAvailable()) {
				const status = await health.getPermissionStatus();
				if (status === 'not_determined') await health.requestReadPermission();
				const snap = await health.readWorkoutWindow({
					startedAt: done.startedAt,
					finishedAt: done.finishedAt
				});
				if (snap) await saveLastHealthSnapshot(done.id, snap);
			}
		}
		await noteChecklist('sessionFinished');
		if (done.planId) {
			const plans = await plansRepo.list();
			await advanceHomeNextAfterFinish(done.planId, plans);
			await movePlanToEnd(
				done.planId,
				plans.map((p) => p.id)
			);
		}
		try {
			await pushSession(done);
			if (done.planId) {
				const plan = await plansRepo.get(done.planId);
				if (plan) await pushPlan(plan);
			}
			for (const rec of fromSession) {
				const kept = mergedRecords.find((r) => r.exerciseId === rec.exerciseId);
				if (kept) await pushRecord(kept);
			}
		} catch {
			/* offline: session already on device; outbox retries later */
		}
		setFinishing(false);
		router.replace(`/summary/${done.id}`);
	}

	function confirmFinish() {
		if (!session) return;
		setConfirm({
			title: tt('live.finish'),
			message: tt('live.confirmFinish'),
			actions: [{ label: tt('live.finish'), onPress: () => void commitFinish(session) }]
		});
	}

	function offerSkip() {
		if (!session || !ex) return;
		const ei = selectedEi;
		const snapshot = session;
		const name = exerciseDisplayName(ex.exerciseId, locale);
		setConfirm({
			title: tt('live.confirmSkipExercise', { name }),
			message: tt('live.skipExerciseHint'),
			actions: [
				{
					label: tt('live.skipExercise'),
					variant: 'danger',
					onPress: () => {
						void (async () => {
							const next = skipSessionExercise(snapshot, ei);
							await persist(next, null);
							if (next.exercises.length === 0) {
								await writeActiveSession(null);
								router.replace('/');
								return;
							}
							setSelectedEi(pickDefaultExerciseIndex(next));
							setForceAltPick(false);
						})();
					}
				}
			]
		});
	}

	function offerRemoveExercise() {
		if (!session || !ex) return;
		if (!canRemoveSessionExercise(session, selectedEi)) {
			setConfirm({
				title: tt('live.removeExercise'),
				message: tt('live.removeExerciseBlocked'),
				showCancel: false,
				actions: [{ label: tt('common.cancel'), variant: 'secondary', onPress: () => undefined }]
			});
			return;
		}
		const ei = selectedEi;
		const snapshot = session;
		const name = exerciseDisplayName(ex.exerciseId, locale);
		setConfirm({
			title: tt('live.removeExercise'),
			message: tt('live.removeExerciseConfirm', { name }),
			actions: [
				{
					label: tt('live.removeExercise'),
					variant: 'danger',
					onPress: () => {
						void (async () => {
							if (!canRemoveSessionExercise(snapshot, ei)) return;
							const next = skipSessionExercise(snapshot, ei);
							await persist(next, null);
							if (next.exercises.length === 0) {
								await writeActiveSession(null);
								router.replace('/');
								return;
							}
							setSelectedEi(pickDefaultExerciseIndex(next));
							setForceAltPick(false);
						})();
					}
				}
			]
		});
	}

	function onPickLiveExercise(exerciseId: string) {
		const mode = exercisePickMode;
		setExercisePickMode(null);
		if (!session || !mode) return;
		/** A plank added/replaced mid-session is a hold, not «10 повторов». */
		const picked = defaultMeasureFor(getIndexItem(exerciseId));
		const measureOpts = picked === 'reps' ? {} : { measure: picked };
		if (mode === 'replace') {
			const current = session;
			const target = current.exercises[selectedEi];
			const apply = () => {
				void (async () => {
					const next = seedFromHistory(
						replaceSessionExercise(current, selectedEi, exerciseId, measureOpts),
						history
					);
					await persist(next, null);
					setForceAltPick(false);
				})();
			};
			if (!target?.sets.some((set) => set.completed)) {
				apply();
				return;
			}
			/* Web asks first; replacing wipes the logged sets of the current exercise. */
			setConfirm({
				title: tt('live.replaceExerciseTitle'),
				message: tt('live.replaceExerciseConfirm'),
				actions: [
					{
						label: tt('live.replaceExercise'),
						variant: 'danger',
						onPress: apply
					}
				]
			});
			return;
		}
		void (async () => {
			const insertAt = selectedEi + 1;
			const next = seedFromHistory(
				insertSessionExercise(session, insertAt, exerciseId, measureOpts),
				history
			);
			await persist(next, restUntil);
			setSelectedEi(insertAt);
			setForceAltPick(false);
		})();
	}

	function offerDiscard() {
		setConfirm({
			title: tt('live.confirmDiscard'),
			message: tt('live.discardHint'),
			actions: [
				{
					label: tt('live.discardConfirm'),
					variant: 'danger',
					onPress: () => {
						void writeActiveSession(null)
							.then(() => writeRestUntil(null))
							.then(() => router.replace('/'));
					}
				}
			]
		});
	}

	async function undoLastSet() {
		if (!session) return;
		for (let ei = session.exercises.length - 1; ei >= 0; ei -= 1) {
			const exercise = session.exercises[ei];
			if (!exercise || exercise.skipped) continue;
			for (let si = exercise.sets.length - 1; si >= 0; si -= 1) {
				if (!exercise.sets[si]?.completed) continue;
				await patchSet(ei, si, { completed: false });
				setSelectedEi(ei);
				await setRestFromSec(0);
				return;
			}
		}
	}

	if (bootReady && bootError) {
		return (
			<View style={styles.root}>
				<EmptyState
					title={tt(bootError === 'empty' ? 'live.emptyPlan' : 'live.noPlan')}
					actionLabel={tt('live.backPlans')}
					onAction={() => router.replace('/workouts')}
				/>
			</View>
		);
	}

	if (!bootReady || !session) {
		return (
			<View style={styles.root}>
				<PageSkeleton variant="planPreview" />
				<ConfirmSheet
					open={Boolean(confirm)}
					title={confirm?.title ?? ''}
					message={confirm?.message}
					actions={confirm?.actions ?? []}
					showCancel={confirm?.showCancel !== false}
					onDismiss={() => setConfirm(null)}
				/>
			</View>
		);
	}

	const slotPos = visible.indexOf(selectedEi);
	const exerciseProgress = tt('live.progress', {
		done: (slotPos >= 0 ? slotPos : 0) + 1,
		total: Math.max(1, visible.length)
	});
	const setsProgress = tt('home.setsProgress', {
		done: completedSetCount(session),
		total: totalSetCount(session)
	});
	const altOptions =
		needsAlt && ex?.altGroupId
			? session.exercises.filter((e) => e.altGroupId === ex.altGroupId)
			: [];
	const currentComplete = ex ? exerciseAllSetsDone(session.exercises, selectedEi) : false;
	/* Web hides "swap" when the domain would refuse it (chosen alt already has sets). */
	const canSwapAlternative = (() => {
		if (!ex?.altGroupId || forceAltPick || needsAlt) return false;
		const chosenId = (session.altChoices ?? {})[ex.altGroupId];
		if (!chosenId) return false;
		const chosen = session.exercises.find(
			(row) => row.altGroupId === ex.altGroupId && row.exerciseId === chosenId
		);
		return Boolean(chosen && !chosen.sets.some((set) => set.completed));
	})();
	const hasNextExercise = nextManualExerciseFocus(session, selectedEi) !== selectedEi;
	const nextExerciseIndex = hasNextExercise
		? nextManualExerciseFocus(session, selectedEi)
		: selectedEi;
	const nextExerciseName = hasNextExercise
		? exerciseDisplayName(session.exercises[nextExerciseIndex]?.exerciseId ?? '', locale)
		: null;
	const selectedRole = groupMemberRole(session.exercises, selectedEi);
	const selectedInGroup = selectedRole !== 'solo';
	const selectedGroup = selectedInGroup ? groupBounds(session.exercises, selectedEi) : null;
	const selectedGroupPos = selectedGroup
		? {
				current: selectedEi - selectedGroup.start + 1,
				total: selectedGroup.end - selectedGroup.start + 1
			}
		: null;
	const restTotalSec = ex ? Math.max(1, restSecAfterSet(session, selectedEi)) : 1;
	const currentSetIndex = ex?.sets.findIndex((set) => !set.completed) ?? -1;
	const setProgressLabel =
		ex && ex.sets.length > 0
			? tt('live.setProgress', {
					current: Math.min(
						(currentSetIndex >= 0 ? currentSetIndex : ex.sets.length - 1) + 1,
						ex.sets.length
					),
					total: ex.sets.length
				})
			: null;
	return (
		<KeyboardAvoidingView
			style={styles.root}
			behavior={Platform.OS === 'ios' ? 'padding' : undefined}
			keyboardVerticalOffset={Platform.OS === 'ios' ? headerOffset : 0}
		>
			<View style={[styles.header, { paddingTop: Math.max(insets.top, space.sm) }]}>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={tt('common.back')}
					onPress={() => router.back()}
					style={styles.backBtn}
				>
					<CaretLeft size={22} color={colors.text} weight="bold" />
				</Pressable>
				<View style={styles.planBtn}>
					<Text style={styles.plan} numberOfLines={1}>
						{session.planName}
					</Text>
				</View>
				<View style={styles.headerTimer}>
					<ElapsedClock startedAt={session.startedAt} />
				</View>
			</View>
			<Text style={styles.progressLine}>
				{exerciseProgress} · {setsProgress}
			</Text>

			<FlatList
				horizontal
				style={styles.navList}
				data={visible}
				keyExtractor={(i) => String(i)}
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.nav}
				renderItem={({ item: ei }) => {
					const row = session.exercises[ei];
					if (!row) return null;
					const active = ei === selectedEi;
					const done = exerciseAllSetsDone(session.exercises, ei);
					return (
						<Pressable
							accessibilityRole="button"
							accessibilityState={{ selected: active }}
							onPress={() => {
								setSelectedEi(ei);
								setForceAltPick(false);
							}}
							style={[
								styles.navChip,
								active && styles.navChipActive,
								done && !active && styles.navChipDone
							]}
						>
							<Text
								style={[styles.navChipText, active && styles.navChipTextActive]}
								numberOfLines={2}
							>
								{exerciseDisplayName(row.exerciseId, locale)}
							</Text>
						</Pressable>
					);
				}}
			/>

			<ScrollView
				style={styles.flex}
				contentContainerStyle={styles.scroll}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="on-drag"
			>
				{restUntil != null ? (
					<RestTimer
						restUntil={restUntil}
						totalSec={restTotalSec}
						onAdjust={adjustRest}
						onSkip={() => void setRestFromSec(0)}
						onDone={finishRest}
					/>
				) : null}

				{needsAlt && ex ? (
					<Panel style={styles.card}>
						<Text style={styles.exName}>{tt('live.pickAlt')}</Text>
						{altOptions.map((opt) => (
							<PrimaryButton
								key={opt.exerciseId}
								label={exerciseDisplayName(opt.exerciseId, locale)}
								variant="ghost"
								onPress={() => {
									if (!ex.altGroupId) return;
									void persist(
										chooseAltExercise(session, ex.altGroupId, opt.exerciseId),
										restUntil
									).then(() => setForceAltPick(false));
								}}
							/>
						))}
					</Panel>
				) : ex ? (
					<Panel style={styles.card}>
						<WeightCue
							session={session}
							exerciseId={ex.exerciseId}
							history={history}
							exerciseName={exerciseDisplayName(ex.exerciseId, locale)}
							imagePath={getIndexItem(ex.exerciseId)?.image}
							equipment={getIndexItem(ex.exerciseId)?.equipment ?? null}
							setProgressLabel={setProgressLabel}
							onOpenExercise={() => router.push(`/exercise/${ex.exerciseId}`)}
						/>
						{selectedGroupPos ? (
							<Text style={styles.supersetBadge}>
								{tt('live.supersetOf', selectedGroupPos)}
							</Text>
						) : null}

						<View style={styles.exActions}>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={tt('exercise.technique')}
								onPress={() => setTechniqueId(ex.exerciseId)}
								style={({ pressed }) => [styles.actionChip, pressed && styles.actionChipPressed]}
							>
								<Play size={18} color={colors.text} />
								<Text style={styles.actionChipText} numberOfLines={1}>
									{tt('exercise.technique')}
								</Text>
							</Pressable>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={tt('live.historyTitle')}
								onPress={() => setHistoryOpen(true)}
								style={({ pressed }) => [styles.actionChip, pressed && styles.actionChipPressed]}
							>
								<ClockCounterClockwise size={18} color={colors.text} />
								<Text style={styles.actionChipText} numberOfLines={1}>
									{tt('live.historyTitle')}
								</Text>
							</Pressable>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={tt('live.replaceExercise')}
								onPress={() => setExercisePickMode('replace')}
								style={({ pressed }) => [styles.actionChip, pressed && styles.actionChipPressed]}
							>
								<ArrowsLeftRight size={18} color={colors.text} />
								<Text style={styles.actionChipText} numberOfLines={1}>
									{tt('live.replaceExercise')}
								</Text>
							</Pressable>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={tt('live.actionsMenuAria')}
								onPress={() => setMoreOpen(true)}
								style={({ pressed }) => [
									styles.actionChip,
									styles.actionChipIconOnly,
									pressed && styles.actionChipPressed
								]}
							>
								<DotsThreeVertical size={20} color={colors.text} />
							</Pressable>
						</View>

						{ex.note?.trim() ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={tt('live.noteOpenAria')}
								onPress={() => setNoteOpen(true)}
								style={({ pressed }) => [styles.notePreview, pressed && styles.actionChipPressed]}
							>
								<Note size={16} color={colors.muted} />
								<Text style={styles.notePreviewText} numberOfLines={1}>
									{ex.note.trim()}
								</Text>
							</Pressable>
						) : null}

						{ex.sets.map((set, si) => {
							const draft = drafts[si] ?? { weight: '', reps: '' };
							return (
								<LiveSetRow
									key={si}
									setIndex={si}
									completed={set.completed}
									current={si === currentSetIndex}
									skipLift={skipLift}
									bodyweight={bodyweight}
									timed={timed}
									minutes={minutes}
									timerRunning={timingSet === si}
									timerLabel={formatRestSec(timerSeconds())}
									onToggleTimer={() => void toggleSetTimer(si)}
									canRemove={ex.sets.length > 1}
									showKindBadge={loggedSetKind(set) !== 'work'}
									kindLabel={tt(setKindMessageKey(loggedSetKind(set)))}
									draft={draft}
									onChangeWeight={(value) => {
										const filtered = filterWeightInput(value, draft.weight);
										setDrafts((rows) =>
											rows.map((r, i) => (i === si ? { ...r, weight: filtered } : r))
										);
									}}
									onChangeReps={(value) => {
										const filtered = filterRepsInput(value, LIVE_REPS, draft.reps);
										setDrafts((rows) =>
											rows.map((r, i) => (i === si ? { ...r, reps: filtered } : r))
										);
									}}
									onBlur={() => void syncDraftToSession(selectedEi, si)}
									onOpenSetMenu={() => setSetMenuIndex(si)}
									onToggleComplete={() => void onToggleComplete(selectedEi, si)}
									onRemove={() =>
										setConfirm({
											title: tt('live.removeSet'),
											actions: [
												{
													label: tt('live.removeSet'),
													variant: 'danger',
													onPress: () =>
														void persist(
															removeLoggedSet(session, selectedEi, si),
															restUntil
														)
												}
											]
										})
									}
								/>
							);
						})}

						<PrimaryButton
							label={tt('live.addSet')}
							variant="ghost"
							onPress={() => void persist(addLoggedSet(session, selectedEi), restUntil)}
						/>
					</Panel>
				) : (
					<Panel style={styles.card}>
						<Text style={styles.exName}>{tt('live.finishOfferReady')}</Text>
					</Panel>
				)}
			</ScrollView>

			<View style={[styles.footer, { paddingBottom: bottomPad }]}>
				{selectedGroupPos ? (
					<Text style={styles.footerSuperset}>{tt('live.supersetOf', selectedGroupPos)}</Text>
				) : null}
				<View style={styles.footerPair}>
					<View style={styles.footerHalf}>
						<PrimaryButton
							label={tt('live.discard')}
							variant="danger"
							onPress={offerDiscard}
							disabled={finishing}
						/>
					</View>
					<View style={styles.footerHalf}>
						{hasNextExercise ? (
							<PrimaryButton
								label={tt('live.nextShort')}
								sublabel={nextExerciseName ?? undefined}
								variant={currentComplete ? 'primary' : 'secondary'}
								onPress={() => setSelectedEi(nextExerciseIndex)}
								disabled={finishing}
							/>
						) : (
							<PrimaryButton
								label={finishing ? '…' : tt('live.finish')}
								onPress={confirmFinish}
								disabled={finishing}
							/>
						)}
					</View>
				</View>
				{completedSetCount(session) > 0 ? (
					<PrimaryButton
						label={tt('live.undoSet')}
						variant="ghost"
						compact
						onPress={() => void undoLastSet()}
					/>
				) : null}
			</View>
			<TechniqueSheet exerciseId={techniqueId} onClose={() => setTechniqueId(null)} />
			<LiveExerciseHistorySheet
				open={historyOpen}
				exerciseId={ex?.exerciseId ?? null}
				history={history}
				onDismiss={() => setHistoryOpen(false)}
			/>
			<BottomSheet
				open={moreOpen}
				onDismiss={() => setMoreOpen(false)}
				label={tt('live.actionsMenuTitle')}
			>
				<Text style={styles.moreTitle}>{tt('live.actionsMenuTitle')}</Text>
				<PrimaryButton
					label={tt('live.note')}
					variant="ghost"
					onPress={() => {
						setMoreOpen(false);
						setNoteOpen(true);
					}}
				/>
				<PrimaryButton
					label={tt('live.addExercise')}
					variant="ghost"
					onPress={() => {
						setMoreOpen(false);
						setExercisePickMode('add');
					}}
				/>
				{canRemoveSessionExercise(session, selectedEi) ? (
					<PrimaryButton
						label={tt('live.removeExercise')}
						variant="ghost"
						onPress={() => {
							setMoreOpen(false);
							offerRemoveExercise();
						}}
					/>
				) : null}
				{canSwapAlternative ? (
					<PrimaryButton
						label={tt('live.swapAlternative')}
						variant="ghost"
						onPress={() => {
							setMoreOpen(false);
							setForceAltPick(true);
						}}
					/>
				) : null}
				<PrimaryButton
					label={currentComplete ? tt('live.unmarkAllSets') : tt('live.markAllSets')}
					variant="ghost"
					onPress={() => {
						setMoreOpen(false);
						void onToggleAllComplete(selectedEi);
					}}
				/>
				<PrimaryButton
					label={tt('live.fillWeight')}
					variant="ghost"
					onPress={() => {
						const open = drafts.find((_, i) => !ex?.sets[i]?.completed);
						const w = Number(open?.weight);
						if (!Number.isFinite(w)) return;
						setMoreOpen(false);
						void persist(applyWeightToOpenSets(session, selectedEi, w), restUntil);
					}}
				/>
				<PrimaryButton
					label={tt('live.fillReps')}
					variant="ghost"
					onPress={() => {
						const open = drafts.find((_, i) => !ex?.sets[i]?.completed);
						const r = Number(open?.reps);
						if (!Number.isFinite(r)) return;
						setMoreOpen(false);
						void persist(applyRepsToOpenSets(session, selectedEi, r), restUntil);
					}}
				/>
				<PrimaryButton
					label={tt('live.skipExercise')}
					variant="ghost"
					onPress={() => {
						setMoreOpen(false);
						offerSkip();
					}}
				/>
			</BottomSheet>
			<BottomSheet
				open={noteOpen}
				raised
				onDismiss={() => {
					if (ex && noteText.trim() !== (ex.note ?? '')) {
						void persist(updateExerciseNote(session, selectedEi, noteText), restUntil);
					}
					setNoteOpen(false);
				}}
				label={tt('live.note')}
				actions={
					<PrimaryButton
						label={tt('live.noteDone')}
						onPress={() => {
							if (ex && noteText.trim() !== (ex.note ?? '')) {
								void persist(updateExerciseNote(session, selectedEi, noteText), restUntil);
							}
							setNoteOpen(false);
						}}
					/>
				}
			>
				<Text style={styles.moreTitle}>{tt('live.note')}</Text>
				<TextInput
					style={styles.note}
					value={noteText}
					onChangeText={setNoteText}
					placeholder={tt('live.notePh')}
					placeholderTextColor={colors.muted}
					multiline
					autoFocus
				/>
				<Text style={styles.noteHint}>{tt('live.noteSavedHint')}</Text>
			</BottomSheet>
			<LiveSetKindSheet
				open={setMenuIndex != null}
				setIndex={setMenuIndex ?? 0}
				set={
					setMenuIndex != null && ex ? (ex.sets[setMenuIndex] ?? null) : null
				}
				canRemove={Boolean(ex && ex.sets.length > 1)}
				onSelectKind={(kind: SetKind) => {
					if (setMenuIndex == null) return;
					void patchSet(selectedEi, setMenuIndex, { kind });
				}}
				onRemove={() => {
					if (setMenuIndex == null || !session) return;
					const si = setMenuIndex;
					setConfirm({
						title: tt('live.removeSet'),
						actions: [
							{
								label: tt('live.removeSet'),
								variant: 'danger',
								onPress: () =>
									void persist(removeLoggedSet(session, selectedEi, si), restUntil)
							}
						]
					});
				}}
				onDismiss={() => setSetMenuIndex(null)}
			/>
			<LiveExercisePickSheet
				open={exercisePickMode != null}
				mode={exercisePickMode ?? 'add'}
				catalog={catalogItems}
				history={history}
				seedBodyPart={ex ? getIndexItem(ex.exerciseId)?.body_part ?? null : null}
				busy={finishing}
				onPick={onPickLiveExercise}
				onDismiss={() => setExercisePickMode(null)}
			/>
			<ConfirmSheet
				open={Boolean(confirm)}
				title={confirm?.title ?? ''}
				message={confirm?.message}
				actions={confirm?.actions ?? []}
				showCancel={confirm?.showCancel !== false}
				onDismiss={() => setConfirm(null)}
			/>
		</KeyboardAvoidingView>
	);
}

function WeightCue({
	session,
	exerciseId,
	history,
	exerciseName,
	imagePath,
	equipment,
	setProgressLabel,
	onOpenExercise
}: {
	session: WorkoutSession;
	exerciseId: string;
	history: readonly WorkoutSession[];
	exerciseName: string;
	imagePath: string | null | undefined;
	equipment: string | null;
	setProgressLabel: string | null;
	onOpenExercise: () => void;
}) {
	const { tt } = useLocale();
	const colors = useAppColors();
	const weeks = exerciseWeightByWeek(history, exerciseId);
	const max = Math.max(1, ...weeks.map((week) => week.weightKg ?? 0));
	const current = exerciseBestWeightKg(session, exerciseId);
	const raised = weightAboveLast(current, history, exerciseId, session.id);
	const profile = loadProfileForEquipment(equipment);
	const hint = nextWeightHint(history, exerciseId, {
		stepKg: profile.stepKg,
		emptyKg: profile.emptyKg,
		targetReps: session.exercises.find((item) => item.exerciseId === exerciseId)?.targetReps
	});
	return (
		<View style={{ gap: space.sm }}>
			<View
				style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm }}
			>
				<Text
					style={{
						color: colors.muted,
						fontSize: 11,
						fontWeight: '700',
						textTransform: 'uppercase',
						letterSpacing: 0.4,
						fontFamily: fontFamily.bold
					}}
				>
					{tt('quest.weightByWeek')}
				</Text>
				{hint?.oneRepMaxKg != null ? (
					<Text style={{ color: colors.muted, fontSize: 11, fontWeight: '600', fontFamily: fontFamily.semibold }}>
						{tt('quest.estimatedMax', { weight: String(hint.oneRepMaxKg) })}
					</Text>
				) : null}
			</View>
			<View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 40, gap: 4 }}>
				{weeks.map((week) => (
					<View key={week.weekKey} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
						<View
							style={{
								height: week.weightKg == null ? 2 : Math.max(8, Math.round((week.weightKg / max) * 36)),
								borderTopLeftRadius: 4,
								borderTopRightRadius: 4,
								backgroundColor: colors.xp,
								opacity: week.weightKg == null ? 0.28 : 0.9
							}}
						/>
					</View>
				))}
			</View>
			{raised ? (
				<Text style={{ color: colors.xp, fontWeight: '700', fontFamily: fontFamily.bold }}>
					{tt('quest.weightUpChip')}
				</Text>
			) : null}
			{hint ? (
				<Text style={{ color: colors.muted, fontFamily: fontFamily.regular }}>
					{tt(nextHintMessageKey(hint.kind), { weight: String(hint.weightKg), reps: String(hint.reps) })}
					{hint.percentOfMax != null
						? ` · ${tt('quest.ofMax', { percent: String(hint.percentOfMax) })}`
						: ''}
				</Text>
			) : null}
			<Pressable onPress={onOpenExercise} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
				<CatalogThumb imagePath={imagePath} size={48} rounded={radius.md} />
				<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<Text
						style={{
							color: colors.text,
							fontSize: 18,
							fontWeight: '800',
							fontFamily: fontFamily.extrabold
						}}
						numberOfLines={2}
					>
						{exerciseName}
					</Text>
					{setProgressLabel ? (
						<Text style={{ color: colors.muted, fontSize: 13, fontFamily: fontFamily.semibold }}>
							{setProgressLabel}
						</Text>
					) : null}
				</View>
			</Pressable>
		</View>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		flex: { flex: 1 },
		header: {
			flexDirection: 'row',
			alignItems: 'center',
			paddingHorizontal: space.md,
			paddingTop: space.sm,
			gap: space.sm
		},
		backBtn: {
			width: touchMin,
			height: touchMin,
			alignItems: 'center',
			justifyContent: 'center'
		},
		headerTimer: {
			minWidth: touchMin,
			alignItems: 'flex-end',
			justifyContent: 'center'
		},
		scroll: {
			paddingTop: space.md,
			paddingHorizontal: space.page,
			gap: space.md
		},
		center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
		planBtn: {
			flex: 1,
			minHeight: touchMin,
			minWidth: touchMin,
			flexDirection: 'row',
			alignItems: 'center',
			gap: 4,
			paddingHorizontal: space.xs
		},
		plan: {
			flex: 1,
			minWidth: 0,
			color: colors.text,
			fontSize: 18,
			fontWeight: '800',
			fontFamily: fontFamily.extrabold
		},
		progressLine: {
			color: colors.muted,
			fontSize: 14,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			paddingHorizontal: space.lg,
			paddingBottom: space.sm
		},
		muted: { color: colors.muted },
		navList: { flexGrow: 0 },
		nav: { paddingHorizontal: space.md, alignItems: 'stretch', gap: space.sm, paddingBottom: space.sm },
		navChip: {
			width: 168,
			minHeight: touchMin + 8,
			paddingHorizontal: space.md,
			paddingVertical: space.sm,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.panel,
			justifyContent: 'center',
			marginRight: space.sm,
			opacity: 0.58
		},
		navChipActive: {
			opacity: 1,
			backgroundColor: colors.accentDim,
			borderColor: colors.accent,
			borderLeftWidth: 3,
			paddingLeft: space.md - 2
		},
		navChipDone: { opacity: 0.45 },
		navChipText: {
			color: colors.muted,
			fontSize: 13,
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		navChipTextActive: {
			color: colors.accentText,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		restBox: {
			backgroundColor: colors.panelRaised,
			borderRadius: radius.lg,
			padding: space.lg,
			alignItems: 'center',
			gap: space.sm,
			borderWidth: 1,
			borderColor: colors.accent
		},
		restLabel: {
			color: colors.muted,
			fontWeight: '700',
			letterSpacing: 0.6,
			textTransform: 'uppercase',
			fontSize: 12,
			fontFamily: fontFamily.bold
		},
		restValue: {
			color: colors.accent,
			fontSize: 48,
			fontWeight: '800',
			fontVariant: ['tabular-nums'],
			lineHeight: 52,
			fontFamily: fontFamily.extrabold
		},
		restUnit: { color: colors.muted, fontWeight: '600', marginTop: -6, fontFamily: fontFamily.semibold },
		restBarTrack: {
			alignSelf: 'stretch',
			height: 8,
			borderRadius: 999,
			backgroundColor: colors.bg,
			overflow: 'hidden',
			marginTop: space.xs
		},
		restBarFill: { height: '100%', backgroundColor: colors.accent },
		restActions: { flexDirection: 'row', gap: space.sm, alignSelf: 'stretch', marginTop: space.sm },
		restAction: { flex: 1 },
		card: {
			gap: space.md
		},
		exName: { color: colors.text, fontSize: 22, fontWeight: '800', fontFamily: fontFamily.extrabold },
		supersetBadge: {
			color: colors.accentText,
			fontSize: 13,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			marginBottom: space.xs
		},
		exActions: {
			flexDirection: 'row',
			flexWrap: 'nowrap',
			gap: space.xs,
			alignItems: 'stretch'
		},
		actionChip: {
			flex: 1,
			minHeight: touchMin,
			minWidth: touchMin,
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'center',
			gap: 6,
			paddingHorizontal: space.sm,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.panelRaised
		},
		actionChipIconOnly: {
			flex: 0,
			paddingHorizontal: space.sm
		},
		actionChipPressed: {
			opacity: 0.85
		},
		actionChipText: {
			color: colors.text,
			fontSize: 13,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			flexShrink: 1
		},
		notePreview: {
			minHeight: touchMin,
			flexDirection: 'row',
			alignItems: 'center',
			gap: space.sm,
			paddingHorizontal: space.md,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.bg
		},
		notePreviewText: {
			flex: 1,
			color: colors.muted,
			fontSize: 14,
			fontFamily: fontFamily.regular
		},
		moreTitle: {
			color: colors.text,
			fontSize: 17,
			fontWeight: '700',
			fontFamily: fontFamily.bold,
			marginBottom: space.sm
		},
		noteHint: {
			color: colors.muted,
			fontSize: 12,
			fontFamily: fontFamily.regular,
			marginTop: space.xs
		},
		footerSuperset: {
			color: colors.accentText,
			fontSize: 12,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			textAlign: 'center'
		},
		setRow: {
			gap: space.sm,
			paddingVertical: space.md,
			borderTopWidth: 1,
			borderTopColor: colors.border
		},
		setRowDone: { opacity: 0.72 },
		setHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
		setIndex: { color: colors.text, fontWeight: '700', fontFamily: fontFamily.bold },
		prev: { color: colors.muted, fontSize: 13, flexShrink: 1, textAlign: 'right' },
		inputs: { flexDirection: 'row', gap: space.sm },
		input: {
			flex: 1,
			minHeight: 56,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.borderStrong,
			backgroundColor: colors.bg,
			color: colors.text,
			paddingHorizontal: space.md,
			fontSize: 22,
			fontWeight: '800',
			textAlign: 'center',
			fontVariant: ['tabular-nums'],
			fontFamily: fontFamily.extrabold
		},
		setActions: { gap: space.sm },
		removeHit: {
			minHeight: touchMin,
			minWidth: touchMin,
			alignItems: 'center',
			justifyContent: 'center'
		},
		removeHint: {
			color: colors.danger,
			fontSize: 12,
			textAlign: 'center',
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		note: {
			minHeight: touchMin,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.bg,
			color: colors.text,
			paddingHorizontal: space.md,
			fontSize: 15,
			fontFamily: fontFamily.regular
		},
		footer: {
			paddingHorizontal: space.lg,
			paddingTop: space.sm,
			gap: space.sm,
			borderTopWidth: 1,
			borderTopColor: colors.border,
			backgroundColor: colors.bg
		},
		footerPair: { flexDirection: 'row', gap: space.sm, alignItems: 'stretch' },
		footerHalf: { flex: 1 }
	});
}
