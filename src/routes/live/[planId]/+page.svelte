<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import ConfirmSheet from '$lib/components/ConfirmSheet.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import BottomSheet from '$lib/components/BottomSheet.svelte';
	import LiveAltPicker from '$lib/components/live/LiveAltPicker.svelte';
	import LiveExerciseNav from '$lib/components/live/LiveExerciseNav.svelte';
	import LiveExercisePickSheet from '$lib/components/live/LiveExercisePickSheet.svelte';
	import LiveSessionActions from '$lib/components/live/LiveSessionActions.svelte';
	import LiveSetPanel from '$lib/components/live/LiveSetPanel.svelte';
	import LivePageSkeleton from '$lib/components/live/LivePageSkeleton.svelte';
	import LiveLocalSaveCue from '$lib/components/live/LiveLocalSaveCue.svelte';
	import HelpButton from '$lib/components/HelpButton.svelte';
	import HelpPanel from '$lib/components/HelpPanel.svelte';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import { ICON_BUTTON } from '$lib/components/icons/sizes';
	import { loadExerciseIndexWithCustoms, peekExerciseIndexWithCustoms } from '$lib/data/exerciseIndexWithCustoms';
	import { exerciseName } from '$lib/domain/exerciseName';
	import {
		altGroupNeedsPick,
		canRemoveSessionExercise,
		completedSetCount,
		isSessionFullyLogged,
		nextManualExerciseFocus,
		totalSetCount,
		visibleSessionExerciseIndices
	} from '$lib/domain/session';
	import type { ExerciseIndexItem, WorkoutPlan, WorkoutSession } from '$lib/domain/types';
	import { altGroupBounds, groupBounds, groupMemberRole, isCardioBodyPart } from '$lib/domain/workout';
	import { acquireScreenWakeLock, releaseScreenWakeLock } from '$lib/media/wakeLock';
	import { formatElapsedClock, formatRestSec } from '$lib/i18n/format';
	import { bootLivePage } from '$lib/live/livePageBoot';
	import { startLiveRestTicker, type LiveRestTicker } from '$lib/live/liveRestTicker';
	import { createLiveSetActions } from '$lib/live/liveSetActions';
	import { pickDefaultExerciseIndex, isLiveResumePlanId, liveContinueHref } from '$lib/live/sessionUi';
	import { translate, translateError } from '$lib/i18n/messages';
	import { isQuotaExceededError } from '$lib/domain/storageErrors';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import { navigateBack } from '$lib/navigation/back';
	import { live } from '$lib/stores/live';
	import { resolvedLocale } from '$lib/stores/locale';
	import { forceNormalShell, syncForceNormalShell } from '$lib/stores/shellChrome';
	import { toasts } from '$lib/stores/toasts';
	import { onboarding } from '$lib/stores/onboarding';
	import { shouldShowCoachmark, shouldRevealLiveFillAll } from '$lib/domain/onboarding';
	import Coachmark from '$lib/components/onboarding/Coachmark.svelte';
	import { goto } from '$app/navigation';
	import { browser } from '$app/environment';
	import { scrollBehavior } from '$lib/dom/prefersReducedMotion';
	import { get } from 'svelte/store';
	import { onDestroy, onMount, tick as nextFrame } from 'svelte';
	import { ArrowLeft } from 'phosphor-svelte';

	let { params } = $props();

	function liveSessionMatchesPlan(planId: string): boolean {
		if (!browser) return false;
		live.hydrate();
		const active = get(live).session;
		return Boolean(
			active && !active.finishedAt && active.exercises.length > 0 && isLiveResumePlanId(planId, active)
		);
	}

	let lang = $derived($resolvedLocale);
	let showLiveLoggingCoachmark = $derived(shouldShowCoachmark($onboarding, 'live.logging'));
	let showLiveFinishCoachmark = $derived(shouldShowCoachmark($onboarding, 'live.finish'));
	let showFillColumn = $derived(shouldRevealLiveFillAll($onboarding));
	let holdSession = $state<WorkoutSession | null>(null);
	let session = $derived($live.session ?? holdSession);
	let restUntil = $derived($live.restUntil);
	let loading = $state(true);
	let switching = $state(false);
	let names = $state(new Map<string, ExerciseIndexItem>());
	let catalogItems = $state<ExerciseIndexItem[]>([]);

	$effect.pre(() => {
		if (!liveSessionMatchesPlan(params.planId)) return;
		const cached = peekExerciseIndexWithCustoms();
		if (!cached) return;
		catalogItems = cached;
		names = new Map(cached.map((ex) => [ex.id, ex]));
		loading = false;
	});
	let finishing = $state(false);
	let finishOfferOpen = $state(false);
	let discardOfferOpen = $state(false);
	let skipExerciseOfferOpen = $state(false);
	let removeExerciseOfferOpen = $state(false);
	let replaceExerciseConfirmOpen = $state(false);
	let pendingReplaceExerciseId = $state<string | null>(null);
	let exercisePickMode = $state<'replace' | 'add' | null>(null);
	let helpOpen = $state(false);
	let switchOfferOpen = $state(false);
	let pendingSwitchPlan = $state<WorkoutPlan | null>(null);
	let resumeActivePlanId = $state<string | null>(null);
	let missing = $state(false);
	/** Start failed because device storage is full (plan exists). */
	let storageFull = $state(false);
	let now = $state(Date.now());
	let selectedExerciseIndex = $state(0);
	let invalidSetIndex = $state<number | null>(null);
	let invalidKind = $state<'weight' | 'reps' | null>(null);
	let restChimeArmed = $state(false);
	let justDoneSetIndex = $state<number | null>(null);
	let forceAltPick = $state(false);
	let restTicker: LiveRestTicker | null = null;

	$effect(() => syncForceNormalShell(!loading && !finishing && (missing || !session)));

	let selectedRole = $derived(
		session ? groupMemberRole(session.exercises, selectedExerciseIndex) : 'solo'
	);
	let selectedInGroup = $derived(selectedRole !== 'solo');
	let selectedGroup = $derived.by(() => {
		if (!session || !selectedInGroup) return null;
		return groupBounds(session.exercises, selectedExerciseIndex);
	});
	let selectedGroupPos = $derived.by(() => {
		if (!selectedGroup) return null;
		return {
			current: selectedExerciseIndex - selectedGroup.start + 1,
			total: selectedGroup.end - selectedGroup.start + 1
		};
	});
	let nextInSupersetName = $derived.by(() => {
		if (!session || !selectedGroup) return null;
		if (selectedExerciseIndex >= selectedGroup.end) return null;
		const id = session.exercises[selectedExerciseIndex + 1]?.exerciseId;
		if (!id) return null;
		const item = names.get(id);
		return item ? exerciseName(item, lang) : null;
	});

	let elapsedLabel = $derived(
		session?.startedAt ? formatElapsedClock(now - new Date(session.startedAt).getTime()) : '0:00'
	);
	let restLeft = $derived(
		restUntil != null ? Math.max(0, Math.ceil((restUntil - now) / 1000)) : 0
	);
	let restTotalSec = $state(0);
	/** New id when rest starts from zero. +/-30 keeps the same id so a collapse sticks. */
	let restNonce = $state(0);
	$effect(() => {
		if (restUntil == null) {
			restTotalSec = 0;
			return;
		}
		const left = Math.max(0, Math.ceil((restUntil - now) / 1000));
		if (restTotalSec === 0 && left > 0) restNonce += 1;
		if (left > restTotalSec) restTotalSec = left;
	});
	let restPct = $derived(restTotalSec > 0 ? (restLeft / restTotalSec) * 100 : 0);
	let hasNextExercise = $derived.by(() => {
		if (!session) return false;
		if (isSessionFullyLogged(session)) return false;
		const visible = visibleSessionExerciseIndices(session);
		const pos = visible.indexOf(selectedExerciseIndex);
		if (pos >= 0) return pos < visible.length - 1;
		return visible.some((i) => i > selectedExerciseIndex);
	});
	let currentExerciseComplete = $derived.by(() => {
		const ex = session?.exercises[selectedExerciseIndex];
		return Boolean(ex && ex.sets.length > 0 && ex.sets.every((s) => s.completed));
	});
	let dockNextExerciseName = $derived.by(() => {
		if (!session || !hasNextExercise) return null;
		const nextEi = nextManualExerciseFocus(session, selectedExerciseIndex);
		if (nextEi === selectedExerciseIndex) return null;
		const id = session.exercises[nextEi]?.exerciseId;
		if (!id) return null;
		const item = names.get(id);
		return item ? exerciseName(item, lang) : null;
	});
	let dockSupersetCue = $derived.by(() => {
		if (!selectedGroupPos) return null;
		return translate(lang, 'live.supersetOf', selectedGroupPos);
	});
	let sessionComplete = $derived(session != null && isSessionFullyLogged(session));
	let slotProgress = $derived.by(() => {
		if (!session) return { done: 1, total: 1 };
		const visible = visibleSessionExerciseIndices(session);
		const pos = visible.indexOf(selectedExerciseIndex);
		return {
			done: (pos >= 0 ? pos : 0) + 1,
			total: Math.max(1, visible.length)
		};
	});
	let needsAltPick = $derived(
		session != null && (forceAltPick || altGroupNeedsPick(session, selectedExerciseIndex))
	);
	let altPickMembers = $derived.by(() => {
		if (!session) return [];
		const ab = altGroupBounds(session.exercises, selectedExerciseIndex);
		if (!ab || ab.start === ab.end) return [];
		return session.exercises.slice(ab.start, ab.end + 1);
	});
	let canSwapAlternative = $derived.by(() => {
		if (!session || forceAltPick || altGroupNeedsPick(session, selectedExerciseIndex)) {
			return false;
		}
		const ab = altGroupBounds(session.exercises, selectedExerciseIndex);
		if (!ab || ab.start === ab.end) return false;
		const chosenId = (session.altChoices ?? {})[ab.altGroupId];
		if (!chosenId) return false;
		const chosen = session.exercises.find(
			(ex) => ex.altGroupId === ab.altGroupId && ex.exerciseId === chosenId
		);
		return Boolean(chosen && !chosen.sets.some((s) => s.completed));
	});
	let activeSetProgress = $derived.by(() => {
		const ex = session?.exercises[selectedExerciseIndex];
		if (!ex || ex.sets.length === 0) return null;
		const openIdx = ex.sets.findIndex((s) => !s.completed);
		if (openIdx < 0) return { current: ex.sets.length, total: ex.sets.length, allDone: true };
		return { current: openIdx + 1, total: ex.sets.length, allDone: false };
	});

	$effect(() => {
		if (restUntil != null && restUntil > Date.now()) {
			restChimeArmed = true;
		}
	});

	$effect(() => {
		if (session && completedSetCount(session) > 0) {
			onboarding.markChecklist('setLogged');
		}
	});

	onMount(() => {
		onboarding.markChecklist('liveEntered');
		void acquireScreenWakeLock();

		restTicker = startLiveRestTicker({
			onNow: (t) => {
				now = t;
			},
			getRestChimeArmed: () => restChimeArmed,
			setRestChimeArmed: (armed) => {
				restChimeArmed = armed;
			}
		});

		void bootLive();
	});

	onDestroy(() => {
		restTicker?.stop();
		void releaseScreenWakeLock();
	});

	$effect(() => {
		selectedExerciseIndex;
		if (typeof document === 'undefined') return;
		queueMicrotask(() => {
			document
				.querySelector('.live-nav-item[data-active="true"]')
				?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollBehavior() });
		});
	});

	async function bootLive() {
		loading = true;
		live.hydrate();
		void live.refreshHistory();

		let index: ExerciseIndexItem[] = [];
		try {
			index = await loadExerciseIndexWithCustoms();
		} catch {
			index = [];
		}
		catalogItems = index;
		names = new Map(index.map((ex) => [ex.id, ex]));

		try {
			const result = await bootLivePage(params.planId);
			switch (result.kind) {
				case 'resume':
					selectedExerciseIndex = result.selectedExerciseIndex;
					if (result.openFinishOffer) {
						live.skipRest();
						finishOfferOpen = true;
					}
					break;
				case 'switch':
					pendingSwitchPlan = result.pendingSwitchPlan;
					resumeActivePlanId = result.resumeActivePlanId;
					switchOfferOpen = true;
					break;
				case 'missing':
					missing = true;
					break;
				case 'redirect':
					break;
				case 'started':
					selectedExerciseIndex = result.selectedExerciseIndex;
					break;
				default: {
					const _exhaustive: never = result;
					void _exhaustive;
				}
			}
		} catch (err) {
			console.error('live boot failed', err);
			if (isQuotaExceededError(err)) {
				storageFull = true;
				toasts.show(translateError(lang, err, 'live.storageFull'), 'error');
			} else {
				missing = true;
			}
		} finally {
			loading = false;
		}
	}

	async function flashSetInvalid(si: number, kind: 'weight' | 'reps') {
		invalidSetIndex = null;
		invalidKind = null;
		await nextFrame();
		invalidSetIndex = si;
		invalidKind = kind;
	}

	function liveSetActionDeps() {
		return {
			getSession: () => get(live).session,
			patchSet: (ei: number, si: number, patch: Parameters<typeof live.patchSet>[2]) =>
				live.patchSet(ei, si, patch),
			setSetsCompleted: (ei: number, indexes: number[], completed: boolean) =>
				live.setSetsCompleted(ei, indexes, completed),
			skipRest: () => live.skipRest(),
			getRestUntil: () => get(live).restUntil,
			showToast: (message: string, kind: 'error' | 'success') => toasts.show(message, kind),
			invalidWeightMsg: translate(lang, 'pr.invalidWeight'),
			invalidRepsMsg: translate(lang, 'live.invalidReps'),
			persistFailMsg: translate(lang, 'live.saveFail'),
			skipLiftChecks: (ei: number) => {
				const session = get(live).session;
				const id = session?.exercises[ei]?.exerciseId;
				if (!id) return false;
				return isCardioBodyPart(names.get(id)?.body_part);
			},
			setInvalid: (si: number | null, kind: 'weight' | 'reps' | null) => {
				if (si == null || kind == null) {
					invalidSetIndex = null;
					invalidKind = null;
					return;
				}
				void flashSetInvalid(si, kind);
			},
			clearInvalidIf: (si: number) => {
				if (invalidSetIndex === si) {
					invalidSetIndex = null;
					invalidKind = null;
				}
			},
			setSelectedExerciseIndex: (index: number) => {
				selectedExerciseIndex = index;
			},
			setJustDoneSetIndex: (si: number | null) => {
				justDoneSetIndex = si;
				if (si == null || typeof window === 'undefined') return;
				window.setTimeout(() => {
					if (justDoneSetIndex === si) justDoneSetIndex = null;
				}, 420);
			},
			setRestChimeArmed: (armed: boolean) => {
				restChimeArmed = armed;
			},
			openFinishOffer: () => {
				finishOfferOpen = true;
			}
		};
	}

	function onWeight(ei: number, si: number, value: string) {
		return createLiveSetActions(liveSetActionDeps()).onWeight(ei, si, value);
	}

	function onReps(ei: number, si: number, value: string) {
		return createLiveSetActions(liveSetActionDeps()).onReps(ei, si, value);
	}

	function onComplete(ei: number, si: number) {
		createLiveSetActions(liveSetActionDeps()).onComplete(ei, si);
	}

	function onToggleAllComplete(ei: number) {
		createLiveSetActions(liveSetActionDeps()).onToggleAllComplete(ei);
	}

	function goNextExercise() {
		forceAltPick = false;
		if (!session) return;
		selectedExerciseIndex = nextManualExerciseFocus(session, selectedExerciseIndex);
	}

	function skipExerciseTitle(index: number): string {
		if (!session) return '';
		const id = session.exercises[index]?.exerciseId;
		if (!id) return '';
		const item = names.get(id);
		return item ? exerciseName(item, lang) : translate(lang, 'records.fallback', { id });
	}

	let canRemoveSelected = $derived(
		session ? canRemoveSessionExercise(session, selectedExerciseIndex) : false
	);

	function onSkipExercise() {
		if (finishing || !session) return;
		finishOfferOpen = false;
		discardOfferOpen = false;
		removeExerciseOfferOpen = false;
		skipExerciseOfferOpen = true;
	}

	function dismissSkipExerciseOffer() {
		if (finishing) return;
		skipExerciseOfferOpen = false;
	}

	function afterExerciseRemoved() {
		justDoneSetIndex = null;
		invalidSetIndex = null;
		invalidKind = null;
		restChimeArmed = false;
		const next = get(live).session;
		if (!next) return;
		if (next.exercises.length === 0) {
			discardOfferOpen = true;
			return;
		}
		selectedExerciseIndex = pickDefaultExerciseIndex(next);
		if (isSessionFullyLogged(next)) {
			finishOfferOpen = true;
		}
	}

	function commitSkipExercise() {
		if (finishing || !session) return;
		live.skipExercise(selectedExerciseIndex);
		skipExerciseOfferOpen = false;
		afterExerciseRemoved();
	}

	function onRemoveExercise() {
		if (finishing || !session || !canRemoveSelected) return;
		finishOfferOpen = false;
		discardOfferOpen = false;
		skipExerciseOfferOpen = false;
		removeExerciseOfferOpen = true;
	}

	function dismissRemoveExerciseOffer() {
		if (finishing) return;
		removeExerciseOfferOpen = false;
	}

	function commitRemoveExercise() {
		if (finishing || !session) return;
		const next = live.removeExercise(selectedExerciseIndex);
		removeExerciseOfferOpen = false;
		if (!next) {
			toasts.show(translate(lang, 'live.removeExerciseBlocked'), 'error');
			return;
		}
		afterExerciseRemoved();
	}

	function openReplaceExercisePicker() {
		if (finishing || !session) return;
		exercisePickMode = 'replace';
	}

	function openAddExercisePicker() {
		if (finishing || !session) return;
		exercisePickMode = 'add';
	}

	function dismissExercisePicker() {
		if (switching) return;
		exercisePickMode = null;
	}

	function pickedExerciseName(exerciseId: string): string {
		const item = names.get(exerciseId);
		return item ? exerciseName(item, lang) : translate(lang, 'records.fallback', { id: exerciseId });
	}

	function dismissReplaceExerciseConfirm() {
		if (finishing) return;
		replaceExerciseConfirmOpen = false;
		pendingReplaceExerciseId = null;
	}

	function commitReplaceExercise() {
		if (finishing || !session) return;
		const exerciseId = pendingReplaceExerciseId;
		replaceExerciseConfirmOpen = false;
		pendingReplaceExerciseId = null;
		if (!exerciseId) return;
		const next = live.replaceExercise(selectedExerciseIndex, exerciseId);
		if (!next) return;
		justDoneSetIndex = null;
		invalidSetIndex = null;
		invalidKind = null;
		restChimeArmed = false;
	}

	function onPickLiveExercise(exerciseId: string) {
		const mode = exercisePickMode;
		exercisePickMode = null;
		if (!session || !mode || finishing) return;
		if (mode === 'replace') {
			pendingReplaceExerciseId = exerciseId;
			replaceExerciseConfirmOpen = true;
			return;
		}
		const insertAt = selectedExerciseIndex + 1;
		const next = live.insertExercise(insertAt, exerciseId);
		if (!next) return;
		selectedExerciseIndex = insertAt;
		justDoneSetIndex = null;
		invalidSetIndex = null;
		invalidKind = null;
	}

	function onChooseAlt(exerciseId: string) {
		if (!session) return;
		const ab = altGroupBounds(session.exercises, selectedExerciseIndex);
		if (!ab) return;
		live.chooseAlt(ab.altGroupId, exerciseId);
		forceAltPick = false;
		const next = get(live).session;
		if (!next) return;
		const idx = next.exercises.findIndex(
			(ex, ei) => ei >= ab.start && ei <= ab.end && ex.exerciseId === exerciseId
		);
		if (idx >= 0) selectedExerciseIndex = idx;
	}

	function selectExercise(index: number) {
		forceAltPick = false;
		selectedExerciseIndex = index;
	}

	async function onFinish() {
		if (finishing) return;
		discardOfferOpen = false;
		// In-app confirm: window.confirm often fails silently in WebViews / PWA shells.
		if (!finishOfferOpen) {
			finishOfferOpen = true;
			return;
		}
		await commitFinish();
	}

	async function commitFinish() {
		if (finishing) return;
		finishing = true;
		finishOfferOpen = false;
		discardOfferOpen = false;
		holdSession = get(live).session;
		try {
			const done = await live.finish();
			if (done?.id) {
				toasts.show(translate(lang, 'live.saved'), 'success');
				/* Replace live in the stack so header/swipe back cannot reopen an empty session. */
				await goto(`/workouts/summary?id=${encodeURIComponent(done.id)}`, {
					replaceState: true
				});
			} else {
				await goto('/workouts?tab=history', { replaceState: true });
			}
		} catch (err) {
			toasts.show(translateError(lang, err, 'live.saveFail'), 'error');
			finishing = false;
			holdSession = null;
		}
	}

	function dismissFinishOffer() {
		if (finishing) return;
		finishOfferOpen = false;
	}

	function onDiscard() {
		if (finishing) return;
		finishOfferOpen = false;
		if (!discardOfferOpen) {
			discardOfferOpen = true;
			return;
		}
		commitDiscard();
	}

	function commitDiscard() {
		if (finishing) return;
		finishing = true;
		discardOfferOpen = false;
		finishOfferOpen = false;
		/* Keep painting the live UI until navigation leaves /live (same as finish). */
		holdSession = get(live).session;
		live.discard();
		void goto('/workouts', { replaceState: true }).finally(() => {
			finishing = false;
		});
	}

	function dismissDiscardOffer() {
		if (finishing) return;
		discardOfferOpen = false;
	}

	function keepCurrentLiveSession() {
		const id = resumeActivePlanId;
		switchOfferOpen = false;
		pendingSwitchPlan = null;
		resumeActivePlanId = null;
		if (id) void goto(`/live/${encodeURIComponent(id)}`);
		else void goto('/live/active');
	}

	function applyPlanReplace(plan: WorkoutPlan): boolean {
		const next = live.replacePlan(plan);
		if (!next) return false;
		selectedExerciseIndex = pickDefaultExerciseIndex(next);
		const href = `/live/${encodeURIComponent(plan.id)}`;
		if (params.planId !== plan.id) {
			void goto(href, { replaceState: true });
		}
		return true;
	}

	async function confirmSwitchLivePlan() {
		const plan = pendingSwitchPlan;
		switchOfferOpen = false;
		pendingSwitchPlan = null;
		resumeActivePlanId = null;
		if (!plan) return;
		switching = true;
		try {
			if (!applyPlanReplace(plan)) missing = true;
		} catch (err) {
			console.error('live switch replace failed', err);
			missing = true;
		} finally {
			switching = false;
		}
	}
</script>

{#snippet liveHeaderActions()}
	<HelpButton label={translate(lang, 'live.help')} bind:open={helpOpen} />
	<LiveLocalSaveCue />
	<span class="screen-header-timer" aria-live="polite">{elapsedLabel}</span>
{/snippet}

<SeoHead
	title={session ? session.planName : translate(lang, 'live.title')}
	noindex
/>

{#if switchOfferOpen}
	<BottomSheet
		open={switchOfferOpen}
		titleId="live-switch-offer-title"
		onDismiss={keepCurrentLiveSession}
	>
		<p id="live-switch-offer-title" class="bottom-sheet__title">
			{translate(lang, 'live.switchOfferTitle')}
		</p>
		<p class="bottom-sheet__hint">{translate(lang, 'live.switchOfferHint')}</p>
		{#snippet actions()}
			<AppButton variant="secondary" onclick={keepCurrentLiveSession}>
				{translate(lang, 'live.switchKeepCurrent')}
			</AppButton>
			<AppButton variant="primary" onclick={() => void confirmSwitchLivePlan()}>
				{translate(lang, 'live.switchStartNew')}
			</AppButton>
		{/snippet}
	</BottomSheet>
{:else if loading && !(session && !session.finishedAt && isLiveResumePlanId(params.planId, session))}
	<LivePageSkeleton planId={params.planId} />
{:else if finishing && !session}
	<LivePageSkeleton planId={params.planId} />
{:else if storageFull}
	<div class="mx-auto max-w-md space-y-3">
		<EmptyState
			title={translate(lang, 'live.storageFull')}
			description={translate(lang, 'live.storageFullDesc')}
			actionHref="/workouts"
			actionLabel={translate(lang, 'live.backPlans')}
		/>
	</div>
{:else if missing || !session}
	<div class="mx-auto max-w-md space-y-3">
		<EmptyState
			title={translate(lang, 'live.noPlan')}
			description={translate(lang, 'live.emptyPlan')}
			actionHref="/workouts"
			actionLabel={translate(lang, 'live.backPlans')}
		/>
		{#if $live.session && !$live.session.finishedAt && $live.session.exercises.length > 0}
			<AppButton block href={liveContinueHref($live.session)}>
				{translate(lang, 'home.continueWorkout')}
			</AppButton>
			<AppButton
				block
				variant="danger"
				disabled={finishing}
				onclick={() => {
					holdSession = get(live).session;
					finishing = true;
					live.discard();
					void goto('/workouts', { replaceState: true }).finally(() => {
						finishing = false;
					});
				}}
			>
				{translate(lang, 'live.discard')}
			</AppButton>
		{/if}
	</div>
{:else}
	<section class="live-page lg:pb-4" aria-busy={switching}>
		<div class="lg:hidden">
			<ScreenHeader
				fixed
				class="screen-header--live"
				title={session.planName}
				backHref="/workouts"
				actions={liveHeaderActions}
			/>
		</div>

		<HelpPanel
			variant="sheet"
			bind:open={helpOpen}
			title={translate(lang, 'live.helpTitle')}
			body={translate(lang, 'live.helpBody')}
		/>

		<div class="live-mobile-meta lg:hidden">
			<p class="live-progress-pill">
				{translate(lang, 'live.progress', {
					done: slotProgress.done,
					total: slotProgress.total
				})}
				<span class="live-progress-pill__sep" aria-hidden="true">·</span>
				{translate(lang, 'home.setsProgress', {
					done: completedSetCount(session),
					total: totalSetCount(session)
				})}
			</p>
		</div>

		<header class="live-header hidden lg:flex">
			<div class="live-header-main">
				<button
					type="button"
					class="live-back"
					aria-label={translate(lang, 'live.backPlans')}
					title={translate(lang, 'live.backPlans')}
					onclick={() => navigateBack('/workouts')}
				>
					<LucideIcon icon={ArrowLeft} size={ICON_BUTTON} />
				</button>
				<p class="live-plan-title">
					<span class="live-plan-title__label">{session.planName}</span>
				</p>
			</div>
			<div class="live-header-meta">
				<p class="live-progress-pill">
					{translate(lang, 'live.progress', {
						done: slotProgress.done,
						total: slotProgress.total
					})}
				</p>
				<p class="live-progress-pill">
					{translate(lang, 'home.setsProgress', {
						done: completedSetCount(session),
						total: totalSetCount(session)
					})}
				</p>
				<p class="live-timer" aria-live="polite">{elapsedLabel}</p>
			</div>
		</header>

		<div class="live-workspace">
			<LiveExerciseNav
				{session}
				{selectedExerciseIndex}
				{names}
				{lang}
				onSelect={selectExercise}
			/>

			<div class="live-panel-wrap">
				{#if needsAltPick}
					<LiveAltPicker
						members={altPickMembers}
						{names}
						{lang}
						onConfirm={onChooseAlt}
					/>
				{:else}
					{#if showLiveLoggingCoachmark}
						<Coachmark
							message={translate(lang, 'onboarding.coachLiveLogging')}
							onDismiss={() => onboarding.dismissCoachmark('live.logging')}
						/>
					{/if}
					{#each session.exercises as ex, ei (ex.exerciseId + '-' + ei)}
						{#if ei === selectedExerciseIndex}
							<LiveSetPanel
								{session}
								exerciseIndex={ei}
								exercise={ex}
								{names}
								{lang}
								{selectedInGroup}
								{selectedGroupPos}
								{nextInSupersetName}
								{activeSetProgress}
								{canSwapAlternative}
								onSwapAlternative={() => {
									forceAltPick = true;
								}}
								onSkip={onSkipExercise}
								onReplaceExercise={openReplaceExercisePicker}
								onAddExercise={openAddExercisePicker}
								onRemoveExercise={onRemoveExercise}
								canRemoveExercise={canRemoveSelected}
								onWeight={(si, v) => onWeight(ei, si, v)}
								onReps={(si, v) => onReps(ei, si, v)}
								onComplete={(si) => onComplete(ei, si)}
								onUncomplete={(si) => {
									if (justDoneSetIndex === si) justDoneSetIndex = null;
									live.patchSet(ei, si, { completed: false });
								}}
								onToggleAllComplete={() => onToggleAllComplete(ei)}
								onRemove={(si) => {
									if (invalidSetIndex === si) {
										invalidSetIndex = null;
										invalidKind = null;
									} else if (invalidSetIndex != null && invalidSetIndex > si) {
										invalidSetIndex -= 1;
									}
									if (justDoneSetIndex === si) justDoneSetIndex = null;
									else if (justDoneSetIndex != null && justDoneSetIndex > si) {
										justDoneSetIndex -= 1;
									}
									live.removeSet(ei, si);
								}}
								{invalidSetIndex}
								{invalidKind}
								{justDoneSetIndex}
								{showFillColumn}
							/>
						{/if}
					{/each}
				{/if}

				<LiveSessionActions
					{lang}
					{finishing}
					{hasNextExercise}
					{currentExerciseComplete}
					nextExerciseName={dockNextExerciseName}
					supersetCue={dockSupersetCue}
					layout="desktop"
					onNext={goNextExercise}
					onFinish={() => void onFinish()}
					onDiscard={onDiscard}
					restLeft={sessionComplete ? 0 : restLeft}
					restPct={restPct}
					restLabel={formatRestSec(restLeft)}
					onRestMinus={() => {
						restChimeArmed = true;
						live.adjustRestSeconds(-30);
					}}
					onRestPlus={() => {
						restChimeArmed = true;
						live.adjustRestSeconds(30);
					}}
					onRestSkip={() => {
						restChimeArmed = false;
						live.skipRest();
					}}
				>
					{#snippet leading()}
						{#if showLiveFinishCoachmark}
							<Coachmark
								class="live-finish-coachmark live-finish-coachmark--desktop"
								message={translate(lang, 'onboarding.coachLiveFinish')}
								onDismiss={() => onboarding.dismissCoachmark('live.finish')}
							/>
						{/if}
					{/snippet}
				</LiveSessionActions>
			</div>

			<div class="live-mobile-actions lg:hidden">
				{#key restNonce}
				<LiveSessionActions
					{lang}
					{finishing}
					{hasNextExercise}
					{currentExerciseComplete}
					nextExerciseName={dockNextExerciseName}
					supersetCue={dockSupersetCue}
					layout="mobile"
					onNext={goNextExercise}
					onFinish={() => void onFinish()}
					onDiscard={onDiscard}
					restLeft={sessionComplete ? 0 : restLeft}
					restPct={restPct}
					restLabel={formatRestSec(restLeft)}
					onRestMinus={() => {
						restChimeArmed = true;
						live.adjustRestSeconds(-30);
					}}
					onRestPlus={() => {
						restChimeArmed = true;
						live.adjustRestSeconds(30);
					}}
					onRestSkip={() => {
						restChimeArmed = false;
						live.skipRest();
					}}
				>
					{#snippet leading()}
						{#if showLiveFinishCoachmark}
							<Coachmark
								class="live-finish-coachmark live-finish-coachmark--mobile"
								message={translate(lang, 'onboarding.coachLiveFinish')}
								onDismiss={() => onboarding.dismissCoachmark('live.finish')}
							/>
						{/if}
					{/snippet}
				</LiveSessionActions>
				{/key}
			</div>
		</div>

		{#if skipExerciseOfferOpen}
			<BottomSheet
				open={skipExerciseOfferOpen}
				titleId="live-skip-exercise-title"
				dismissible={!finishing}
				onDismiss={dismissSkipExerciseOffer}
			>
				<p id="live-skip-exercise-title" class="bottom-sheet__title">
					{translate(lang, 'live.confirmSkipExercise', {
						name: skipExerciseTitle(selectedExerciseIndex)
					})}
				</p>
				<p class="bottom-sheet__hint">{translate(lang, 'live.skipExerciseHint')}</p>
				{#snippet actions()}
					<AppButton variant="secondary" disabled={finishing} onclick={dismissSkipExerciseOffer}>
						{translate(lang, 'live.finishOfferLater')}
					</AppButton>
					<AppButton variant="danger" disabled={finishing} onclick={commitSkipExercise}>
						{translate(lang, 'live.skipExerciseConfirm')}
					</AppButton>
				{/snippet}
			</BottomSheet>
		{:else if finishOfferOpen}
			<BottomSheet
				open={finishOfferOpen}
				titleId="live-finish-offer-title"
				dismissible={!finishing}
				onDismiss={dismissFinishOffer}
			>
				<p id="live-finish-offer-title" class="bottom-sheet__title">
					{translate(lang, sessionComplete ? 'live.finishOfferReady' : 'live.confirmFinish')}
				</p>
				{#if sessionComplete}
					<p class="bottom-sheet__hint">{translate(lang, 'live.finishOfferHint')}</p>
				{/if}
				{#snippet actions()}
					<AppButton variant="secondary" disabled={finishing} onclick={dismissFinishOffer}>
						{translate(lang, 'live.finishOfferLater')}
					</AppButton>
					<AppButton disabled={finishing} aria-busy={finishing} onclick={() => void commitFinish()}>
						{translate(lang, 'live.finish')}
					</AppButton>
				{/snippet}
			</BottomSheet>
		{:else if discardOfferOpen}
			<BottomSheet
				open={discardOfferOpen}
				titleId="live-discard-offer-title"
				dismissible={!finishing}
				onDismiss={dismissDiscardOffer}
			>
				<p id="live-discard-offer-title" class="bottom-sheet__title">
					{translate(lang, 'live.confirmDiscard')}
				</p>
				{#snippet actions()}
					<AppButton variant="secondary" disabled={finishing} onclick={dismissDiscardOffer}>
						{translate(lang, 'live.finishOfferLater')}
					</AppButton>
					<AppButton variant="danger" disabled={finishing} onclick={commitDiscard}>
						{translate(lang, 'live.discard')}
					</AppButton>
				{/snippet}
			</BottomSheet>
		{/if}

		<LiveExercisePickSheet
			open={exercisePickMode != null}
			mode={exercisePickMode ?? 'add'}
			catalog={catalogItems}
			history={$live.history}
			seedBodyPart={names.get(session.exercises[selectedExerciseIndex]?.exerciseId ?? '')
				?.body_part ?? null}
			seedExerciseId={session.exercises[selectedExerciseIndex]?.exerciseId ?? null}
			excludeIds={session.exercises
				.filter((_, index) => index !== selectedExerciseIndex)
				.map((exercise) => exercise.exerciseId)}
			{lang}
			busy={finishing || switching}
			onPick={onPickLiveExercise}
			onDismiss={dismissExercisePicker}
		/>
		<ConfirmSheet
			open={removeExerciseOfferOpen}
			titleId="live-remove-exercise-title"
			title={translate(lang, 'live.removeExercise')}
			hint={translate(lang, 'live.removeExerciseConfirm', {
				name: skipExerciseTitle(selectedExerciseIndex)
			})}
			confirmLabel={translate(lang, 'live.removeExercise')}
			variant="danger"
			busy={finishing}
			onConfirm={commitRemoveExercise}
			onDismiss={dismissRemoveExerciseOffer}
		/>
		<ConfirmSheet
			open={replaceExerciseConfirmOpen}
			titleId="live-replace-exercise-title"
			title={translate(lang, 'live.replaceExerciseTitle')}
			hint={pendingReplaceExerciseId
				? translate(lang, 'live.replaceExerciseConfirm', {
						old: skipExerciseTitle(selectedExerciseIndex),
						new: pickedExerciseName(pendingReplaceExerciseId)
					})
				: translate(lang, 'live.replaceExerciseHint')}
			confirmLabel={translate(lang, 'live.replaceExercise')}
			variant="primary"
			busy={finishing}
			onConfirm={commitReplaceExercise}
			onDismiss={dismissReplaceExerciseConfirm}
		/>
	</section>
{/if}
