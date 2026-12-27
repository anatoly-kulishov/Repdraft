<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import AppInput from '$lib/components/AppInput.svelte';
	import BottomSheet from '$lib/components/BottomSheet.svelte';
	import { cn } from '$lib/utils.js';
	import ExerciseTechniqueSheet from '$lib/components/ExerciseTechniqueSheet.svelte';
	import TechniqueCameraPanel from '$lib/components/TechniqueCameraPanel.svelte';
	import LiveExerciseHistorySheet from '$lib/components/live/LiveExerciseHistorySheet.svelte';
	import LiveSetStopwatchLabel from '$lib/components/live/LiveSetStopwatchLabel.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import SwipeToDelete from '$lib/components/SwipeToDelete.svelte';
	import { ICON_BUTTON, ICON_SMALL } from '$lib/components/icons/sizes';
	import { browser } from '$app/environment';
	import { blurActiveElement } from '$lib/dom/blurActiveElement';
	import { scrollFieldIntoView } from '$lib/dom/scrollFieldIntoView';
	import { exerciseName } from '$lib/domain/exerciseName';
	import { formExerciseForTitle } from '$lib/domain/exerciseForm';
	import { isCustomExerciseId } from '$lib/domain/customExercises';
	import { stepsFromExerciseLocale } from '$lib/domain/techniquePreview';
	import { exerciseMetaHint } from '$lib/domain/labels.ru';
	import { linkWithFrom } from '$lib/domain/navigation';
	import type { ExerciseIndexItem, SessionExercise, SetKind, WorkoutSession } from '$lib/domain/types';
	import { NOTE_MAX, LIVE_REPS, REPS_INPUT_MAX_LEN, WEIGHT_INPUT_MAX_LEN, clampNote } from '$lib/domain/inputLimits';
	import { isCardioBodyPart, measureOf, usesExtraKgField } from '$lib/domain/workout';
	import {
		exerciseWeightByWeek,
		loadProfileForEquipment,
		nextHintMessageKey,
		nextWeightHint,
		weightAboveLast
	} from '$lib/domain/sessionPayoff';
	import { SET_KINDS, exerciseBestWeightKg, loggedSetKind, setKindMessageKey } from '$lib/domain/session';
	import type { AppLocale } from '$lib/i18n/locale';
	import { translate } from '$lib/i18n/messages';
	import { live } from '$lib/stores/live';
	import {
		Check,
		DotsThreeVertical as EllipsisVertical,
		ClockCounterClockwise as History,
		Plus,
		ArrowsClockwise as RefreshCw,
		ArrowsLeftRight as Replace,
		SkipForward,
		Note as StickyNote,
		Timer as TimerIcon,
		Trash as Trash2,
		VideoCamera,
		X,
	} from 'phosphor-svelte';

	/** Session-lifetime cache so switching exercises / reopening the sheet stays warm. */
	const techniqueStepsCache = new Map<string, string[]>();

	type LiveOverlay =
		| { kind: 'none' }
		| { kind: 'technique' }
		| { kind: 'camera' }
		| { kind: 'history' }
		| { kind: 'actions' }
		| { kind: 'note' }
		| { kind: 'setMenu'; index: number };

	let {
		session,
		exerciseIndex,
		exercise,
		names,
		lang,
		selectedInGroup,
		selectedGroupPos,
		nextInSupersetName,
		activeSetProgress,
		canSwapAlternative = false,
		onSwapAlternative = undefined,
		onSkip = undefined,
		onReplaceExercise = undefined,
		onAddExercise = undefined,
		onRemoveExercise = undefined,
		canRemoveExercise = false,
		onWeight,
		onReps,
		onComplete,
		onUncomplete,
		onToggleAllComplete,
		onRemove,
		invalidSetIndex = null as number | null,
		invalidKind = null as 'weight' | 'reps' | null,
		justDoneSetIndex = null as number | null,
		showFillColumn = true
	}: {
		session: WorkoutSession;
		exerciseIndex: number;
		exercise: SessionExercise;
		names: Map<string, ExerciseIndexItem>;
		lang: AppLocale;
		selectedInGroup: boolean;
		selectedGroupPos: { current: number; total: number } | null;
		nextInSupersetName: string | null;
		activeSetProgress: { current: number; total: number; allDone: boolean } | null;
		canSwapAlternative?: boolean;
		onSwapAlternative?: () => void;
		onSkip?: () => void;
		onReplaceExercise?: () => void;
		onAddExercise?: () => void;
		onRemoveExercise?: () => void;
		canRemoveExercise?: boolean;
		onWeight: (setIndex: number, value: string) => string;
		onReps: (setIndex: number, value: string) => string;
		onComplete: (setIndex: number) => void;
		onUncomplete: (setIndex: number) => void;
		onToggleAllComplete: () => void;
		onRemove: (setIndex: number) => void;
		invalidSetIndex?: number | null;
		invalidKind?: 'weight' | 'reps' | null;
		justDoneSetIndex?: number | null;
		/** Day-1: fill-all column after first logged set or checklist end. */
		showFillColumn?: boolean;
	} = $props();

	let overlay = $state<LiveOverlay>({ kind: 'none' });
	let noteFocused = $state(false);
	/** Local note while focused — committed on blur/close, not on every keystroke. */
	let noteDraft = $state<string | null>(null);
	/** Typing is local: one write after a pause instead of a session write per character. */
	const NOTE_COMMIT_MS = 900;
	let noteTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		exercise.exerciseId;
		exerciseIndex;
		noteDraft = null;
	});

	function commitNote() {
		if (noteTimer !== null) {
			clearTimeout(noteTimer);
			noteTimer = null;
		}
		if (noteDraft == null) return;
		const next = noteDraft;
		if (next === (exercise.note ?? '')) return;
		// Silent: the sheet says the note is kept, the global «saving» cue is for sets.
		live.patchExerciseNote(exerciseIndex, next, { silent: true });
	}

	function scheduleNoteCommit() {
		if (noteTimer !== null) clearTimeout(noteTimer);
		noteTimer = setTimeout(() => {
			noteTimer = null;
			commitNote();
		}, NOTE_COMMIT_MS);
	}

	let noteText = $derived(noteDraft ?? exercise.note ?? '');
	let hasNote = $derived(noteText.trim().length > 0);
	let techniqueOpen = $derived(overlay.kind === 'technique');
	let cameraOpen = $derived(overlay.kind === 'camera');
	let historyOpen = $derived(overlay.kind === 'history');
	let actionsOpen = $derived(overlay.kind === 'actions');
	let noteOpen = $derived(overlay.kind === 'note');
	let setMenuIndex = $derived(overlay.kind === 'setMenu' ? overlay.index : null);
	let techniqueSteps = $state<string[]>([]);
	let techniqueStepsLoading = $state(false);
	let techniqueDetailHref = $derived.by(() => {
		if (isCustomExerciseId(exercise.exerciseId)) return null;
		const from = session.planId ? `/live/${session.planId}` : '/live';
		return linkWithFrom(`/exercise/${encodeURIComponent(exercise.exerciseId)}`, from);
	});

	/* Prefetch technique steps for the active exercise so the sheet opens warm. */
	$effect(() => {
		if (!browser) return;
		const id = exercise.exerciseId;
		void lang;
		if (isCustomExerciseId(id)) {
			techniqueSteps = [];
			techniqueStepsLoading = false;
			return;
		}
		const cacheKey = `${id}:${lang}`;
		const cached = techniqueStepsCache.get(cacheKey);
		if (cached) {
			techniqueSteps = cached;
			techniqueStepsLoading = false;
			return;
		}
		let cancelled = false;
		techniqueSteps = [];
		techniqueStepsLoading = true;
		void fetch(`/api/catalog/exercise/${encodeURIComponent(id)}`)
			.then(async (res) => {
				if (!res.ok) throw new Error(String(res.status));
				return (await res.json()) as {
					instruction_steps?: Record<string, string[]>;
					instructions?: Record<string, string>;
				};
			})
			.then((data) => {
				if (cancelled) return;
				const steps = stepsFromExerciseLocale(data, lang);
				techniqueStepsCache.set(cacheKey, steps);
				techniqueSteps = steps;
			})
			.catch(() => {
				if (!cancelled) techniqueSteps = [];
			})
			.finally(() => {
				if (!cancelled) techniqueStepsLoading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	function onNoteInput(event: Event) {
		const el = event.currentTarget as HTMLInputElement;
		const next = clampNote(el.value);
		noteDraft = next;
		if (el.value !== next) el.value = next;
		scheduleNoteCommit();
	}

	function clearNote() {
		noteDraft = '';
		commitNote();
	}

	function titleFor(id: string): string {
		const item = names.get(id);
		return item ? exerciseName(item, lang) : translate(lang, 'records.fallback', { id });
	}

	function metaFor(id: string): string | null {
		const item = names.get(id);
		if (!item) return null;
		return exerciseMetaHint(item, lang) || null;
	}

	function openOverlay(next: Exclude<LiveOverlay, { kind: 'none' }>) {
		if (next.kind === 'technique' && !names.get(exercise.exerciseId)) return;
		if (next.kind !== 'technique') blurActiveElement();
		overlay = next;
	}

	function closeOverlay() {
		commitNote();
		overlay = { kind: 'none' };
		noteFocused = false;
		blurActiveElement();
	}

	function confirmRemoveSet() {
		const si = overlay.kind === 'setMenu' ? overlay.index : null;
		closeOverlay();
		if (si == null) return;
		onRemove(si);
	}

	function setMenuKind(kind: SetKind) {
		const si = overlay.kind === 'setMenu' ? overlay.index : null;
		if (si == null) return;
		live.patchSet(exerciseIndex, si, { kind });
		closeOverlay();
	}

	function runActionsItem(action: () => void) {
		closeOverlay();
		queueMicrotask(action);
	}

	let showNoteCount = $derived(noteFocused || noteText.length > 0);

	let canRemoveSet = $derived(exercise.sets.length > 1);
	let allSetsDone = $derived(
		exercise.sets.length > 0 && exercise.sets.every((s) => s.completed)
	);
	let currentSetIndex = $derived(exercise.sets.findIndex((s) => !s.completed));
	let bodyweight = $derived.by(() => {
		const meta = names.get(exercise.exerciseId);
		return usesExtraKgField({
			equipment: meta?.equipment,
			name: meta?.name,
			name_ru: meta?.name_ru
		});
	});
	let cardio = $derived(isCardioBodyPart(names.get(exercise.exerciseId)?.body_part));
	/** Duration set: a hold in seconds or steady cardio in minutes (catalog default). */
	let measure = $derived(measureOf(exercise, names.get(exercise.exerciseId)));
	let timed = $derived(measure === 'seconds' || measure === 'minutes');
	let minutes = $derived(measure === 'minutes');
	let repsLabel = $derived(
		translate(lang, minutes ? 'live.minutes' : timed ? 'live.seconds' : 'live.reps')
	);

	let timingSet = $state<number | null>(null);
	let timingFrom = $state(0);

	/** Stop the stopwatch. `log` writes the measured duration and marks the set done. */
	function stopSetTimer(log: boolean) {
		const si = timingSet;
		if (si == null) return;
		const elapsedSec = Math.round((Date.now() - timingFrom) / 1000);
		const value = Math.min(
			LIVE_REPS.max,
			Math.max(1, minutes ? Math.round(elapsedSec / 60) : elapsedSec)
		);
		timingSet = null;
		if (!log) return;
		onReps(si, String(value));
		onComplete(si);
	}

	function toggleSetTimer(si: number) {
		if (timingSet === si) {
			stopSetTimer(true);
			return;
		}
		if (timingSet !== null) stopSetTimer(false);
		timingSet = si;
		timingFrom = Date.now();
	}

	// A stopwatch belongs to the exercise that started it: switching drops the reading.
	$effect(() => {
		exerciseIndex;
		timingSet = null;
	});

	let notePh = $derived(translate(lang, cardio ? 'live.notePhCardio' : 'live.notePh'));
	let weightLabel = $derived(
		translate(lang, bodyweight ? 'live.weightBw' : 'live.weight')
	);
	let weightPlaceholder = $derived(bodyweight ? translate(lang, 'live.weightBwPh') : '');
	let toggleAllLabel = $derived(
		translate(lang, allSetsDone ? 'live.undoDoneAll' : 'live.doneAll')
	);
	let fillWeightKg = $derived.by(() => {
		if (currentSetIndex >= 0) {
			const w = exercise.sets[currentSetIndex]?.weightKg;
			if (w != null) return w;
		}
		for (const s of exercise.sets) {
			if (!s.completed && s.weightKg != null) return s.weightKg;
		}
		return null;
	});
	let canFillWeightAll = $derived(
		fillWeightKg != null &&
			exercise.sets.length > 1 &&
			exercise.sets.some((s) => !s.completed && s.weightKg !== fillWeightKg)
	);
	let fillReps = $derived.by(() => {
		if (currentSetIndex >= 0) {
			const r = exercise.sets[currentSetIndex]?.reps;
			if (r != null) return r;
		}
		for (const s of exercise.sets) {
			if (!s.completed && s.reps != null) return s.reps;
		}
		return null;
	});
	let canFillRepsAll = $derived(
		fillReps != null &&
			exercise.sets.length > 1 &&
			exercise.sets.some((s) => !s.completed && s.reps !== fillReps)
	);
	let fillWeightAllLabel = $derived(
		fillWeightKg != null
			? translate(lang, 'live.weightFillAria', { weight: fillWeightKg })
			: translate(lang, 'live.weightFillAll')
	);
	let fillRepsAllLabel = $derived(
		fillReps != null
			? translate(
					lang,
					minutes ? 'live.minutesFillAria' : timed ? 'live.secondsFillAria' : 'live.repsFillAria',
					{ reps: fillReps }
				)
			: repsLabel
	);
	let exerciseMeta = $derived(names.get(exercise.exerciseId) ?? null);
	/** Local exercise: no technique sheet content — hero stays static. */
	let isCustom = $derived(isCustomExerciseId(exercise.exerciseId));
	let title = $derived(titleFor(exercise.exerciseId));
	let cameraExercise = $derived(formExerciseForTitle(title));

	function scrollCurrentSetIntoView(node: HTMLElement) {
		scrollFieldIntoView(node);
	}

	function applyWeightToAllSets() {
		if (fillWeightKg == null) return;
		live.applyWeightToOpenSets(exerciseIndex, fillWeightKg);
	}

	function applyRepsToAllSets() {
		if (fillReps == null) return;
		live.applyRepsToOpenSets(exerciseIndex, fillReps);
	}

	function onWeightKeydown(e: KeyboardEvent, si: number) {
		if (e.key !== 'Enter') return;
		if (exercise.sets[si]?.completed) return;
		e.preventDefault();
		const row = (e.currentTarget as HTMLElement).closest('.live-set-row');
		const reps = row?.querySelector<HTMLInputElement>('.live-set-reps');
		reps?.focus();
	}

	let weightWeeks = $derived(exerciseWeightByWeek($live.history, exercise.exerciseId));
	let weightMax = $derived(Math.max(1, ...weightWeeks.map((w) => w.weightKg ?? 0)));
	let currentBest = $derived(exerciseBestWeightKg(session, exercise.exerciseId));
	let weightUp = $derived(
		weightAboveLast(currentBest, $live.history, exercise.exerciseId, session.id)
	);
	let nextHint = $derived.by(() => {
		const profile = loadProfileForEquipment(exerciseMeta?.equipment);
		return nextWeightHint($live.history, exercise.exerciseId, {
			stepKg: profile.stepKg,
			emptyKg: profile.emptyKg,
			targetReps: exercise.targetReps
		});
	});

	function onRepsKeydown(e: KeyboardEvent, si: number) {
		if (e.key !== 'Enter') return;
		if (exercise.sets[si]?.completed) return;
		e.preventDefault();
		onComplete(si);
	}
</script>

<div class="live-panel" class:live-panel--superset={selectedInGroup}>
	<!-- A hold or cardio has no load to plan by week: the empty chart is noise. -->
	{#if !timed && !cardio}
		<div class="live-weight-cue">
			<div class="live-weight-cue__head">
				<p class="live-weight-cue__title">{translate(lang, 'quest.weightByWeek')}</p>
				{#if nextHint?.oneRepMaxKg != null}
					<p class="live-weight-cue__max">
						{translate(lang, 'quest.estimatedMax', {
							weight: String(nextHint.oneRepMaxKg)
						})}
					</p>
				{/if}
			</div>
			<div class="live-weight-cue__bars" aria-hidden="true">
			{#each weightWeeks as week (week.weekKey)}
				<div class="live-weight-cue__col">
					<div
						class="live-weight-cue__bar"
						class:live-weight-cue__bar--empty={week.weightKg == null}
						style:height="{week.weightKg == null
							? '2px'
							: `${Math.max(8, Math.round((week.weightKg / weightMax) * 36))}px`}"
					></div>
				</div>
			{/each}
			</div>
		</div>
		{#if weightUp}
			<p class="live-weight-cue__chip">
				{translate(lang, 'quest.weightUpChip')}
			</p>
		{/if}
		{#if nextHint}
			<p class="live-weight-cue__hint">
				{translate(lang, nextHintMessageKey(nextHint.kind), {
					weight: String(nextHint.weightKg),
					reps: String(nextHint.reps)
				})}{#if nextHint.percentOfMax != null}<span class="live-weight-cue__percent"
						>{' · '}{translate(lang, 'quest.ofMax', {
							percent: String(nextHint.percentOfMax)
						})}</span
					>{/if}{#if nextHint.barKg > 0}<span class="live-weight-cue__percent"
						>{' · '}{translate(lang, 'quest.barIncluded', {
							weight: String(nextHint.barKg)
						})}</span
					>{/if}
			</p>
		{/if}
	{/if}
	<header class="live-panel__hero">
		{#if selectedInGroup && selectedGroupPos}
			<p class="live-superset-badge">
				{translate(lang, 'live.supersetOf', selectedGroupPos)}
			</p>
			{#if nextInSupersetName}
				<p class="live-superset-next">
					{translate(lang, 'live.nextInSuperset', { name: nextInSupersetName })}
				</p>
			{/if}
		{/if}

		<!-- Hybrid Live: technique hero first, then set status (table stays below). -->
		<div class="live-panel-head">
			{#if exerciseMeta && !isCustom}
				<AppButton
					variant="ghost"
					class="live-panel-thumb media-well !min-w-0 w-auto !p-0"
					aria-label={translate(lang, 'exercise.openTechnique', { name: title })}
					onclick={() => openOverlay({ kind: 'technique' })}
				>
					<img src={`/${exerciseMeta.image}`} alt="" width="96" height="96" decoding="async" />
				</AppButton>
			{:else if exerciseMeta}
				<div class="live-panel-thumb media-well !min-w-0 w-auto !p-0" aria-hidden="true">
					<img src={`/${exerciseMeta.image}`} alt="" width="96" height="96" decoding="async" />
				</div>
			{:else}
				<div class="live-panel-thumb live-panel-thumb--placeholder media-well" aria-hidden="true"></div>
			{/if}
			<div class="live-panel-head__copy">
				{#if exerciseMeta && !isCustom}
					<button
						type="button"
						class="live-panel-title live-panel-title--tap"
						aria-label={translate(lang, 'exercise.openTechnique', { name: title })}
						onclick={() => openOverlay({ kind: 'technique' })}
					>
						{title}
					</button>
				{:else}
					<h2 class="live-panel-title">{title}</h2>
				{/if}
				{#if metaFor(exercise.exerciseId)}
					<p class="live-panel-meta">{metaFor(exercise.exerciseId)}</p>
				{/if}
				{#if activeSetProgress || hasNote}
					<div class="live-panel-status">
						{#if activeSetProgress}
							<p class="live-set-badge">
								{translate(lang, 'live.setProgress', {
									current: activeSetProgress.current,
									total: activeSetProgress.total
								})}
							</p>
						{/if}
						{#if hasNote}
							<button
								type="button"
								class="live-panel-note-preview"
								aria-label={translate(lang, 'live.noteOpenAria')}
								title={noteText.trim()}
								aria-haspopup="dialog"
								aria-expanded={noteOpen}
								onclick={() => openOverlay({ kind: 'note' })}
							>
								<span class="live-panel-note-preview__text">{noteText.trim()}</span>
								<LucideIcon icon={StickyNote} size={12} />
							</button>
						{/if}
					</div>
				{/if}
			</div>
			<div class="live-panel-head__actions">
				<AppButton
					variant="ghost"
					class="live-panel-head-btn"
					aria-label={translate(lang, 'live.actionsMenuAria')}
					title={translate(lang, 'live.actionsMenuTitle')}
					aria-haspopup="dialog"
					aria-expanded={actionsOpen}
					onclick={() => openOverlay({ kind: 'actions' })}
				>
					<LucideIcon icon={EllipsisVertical} size={ICON_SMALL} />
				</AppButton>
			</div>
		</div>
	</header>

	<section class="live-panel__log" aria-label={translate(lang, 'live.setLogAria')}>
		<div
			class="live-set-head"
			class:live-set-head--cardio={cardio}
			class:live-set-head--timed={timed}
		>
			<span class="live-set-head__idx">#</span>
			{#if !timed && !cardio}
				{#if showFillColumn && canFillWeightAll && fillWeightKg != null}
					<button
						type="button"
						class="live-set-head__fill live-set-head__weight"
						aria-label={fillWeightAllLabel}
						title={bodyweight
							? `${fillWeightAllLabel}. ${translate(lang, 'live.weightBwHintShort')}`
							: fillWeightAllLabel}
						onclick={applyWeightToAllSets}
					>
						<span class="live-set-head__fill-main">{weightLabel}</span>
						<span class="live-set-head__fill-hint" aria-hidden="true">
							{translate(lang, 'live.fillColumnHint')}
						</span>
					</button>
				{:else}
					<span
						class="live-set-head__weight"
						title={bodyweight ? translate(lang, 'live.weightBwHintShort') : undefined}
					>
						{weightLabel}
					</span>
				{/if}
			{/if}
			{#if showFillColumn && canFillRepsAll && fillReps != null}
				<button
					type="button"
					class="live-set-head__fill live-set-head__reps"
					aria-label={fillRepsAllLabel}
					title={fillRepsAllLabel}
					onclick={applyRepsToAllSets}
				>
					<span class="live-set-head__fill-main">{repsLabel}</span>
					<span class="live-set-head__fill-hint" aria-hidden="true">
						{translate(lang, 'live.fillColumnHint')}
					</span>
				</button>
			{:else}
				<span class="live-set-head__reps">{repsLabel}</span>
			{/if}
			<AppButton
				variant="ghost"
				class={cn('live-set-head-done', allSetsDone && 'live-set-head-done--all')}
				aria-label={toggleAllLabel}
				title={toggleAllLabel}
				onclick={onToggleAllComplete}
			>
				<LucideIcon icon={Check} size={ICON_BUTTON} />
			</AppButton>
		</div>

		<ul class="live-set-list">
					{#each exercise.sets as set, si (si)}
				<li class="live-set-li">
					<SwipeToDelete
						disabled={!canRemoveSet}
						label={translate(lang, 'live.removeSet')}
						onDelete={() => onRemove(si)}
					>
						<div
							class="live-set-row"
							class:live-set-row--cardio={cardio}
							class:live-set-row--timed={timed}
							class:is-done={set.completed}
							class:is-current={currentSetIndex === si}
							class:is-just-done={justDoneSetIndex === si}
						>
						<div class="live-set-index-wrap">
							<button
								type="button"
								class="live-set-index live-set-index--action"
								aria-label={translate(lang, 'live.setActionsAria', { n: si + 1 })}
								title={translate(lang, 'live.setActionsTitle', { n: si + 1 })}
								aria-haspopup="dialog"
								aria-expanded={setMenuIndex === si}
								data-swipe-pass=""
								onclick={() => openOverlay({ kind: 'setMenu', index: si })}
							>
								{si + 1}
							</button>
							{#if loggedSetKind(set) !== 'work'}
								<span class="live-set-kind-badge">
									{translate(lang, setKindMessageKey(loggedSetKind(set)))}
								</span>
							{/if}
						</div>
						{#if !timed && !cardio}
							<AppInput
								class={`live-set-weight tabular-nums${invalidSetIndex === si && invalidKind === 'weight' ? ' is-invalid' : ''}`}
								aria-invalid={invalidSetIndex === si && invalidKind === 'weight'}
								type="text"
								inputmode="decimal"
								autocomplete="off"
								maxlength={WEIGHT_INPUT_MAX_LEN}
								enterkeyhint="next"
								placeholder={weightPlaceholder}
								aria-label={`${weightLabel} ${si + 1}`}
								value={set.weightKg ?? ''}
								readonly={set.completed}
								tabindex={set.completed ? -1 : undefined}
								data-swipe-pass=""
								onfocus={(e) => {
									if (set.completed) {
										e.currentTarget.blur();
										return;
									}
									scrollCurrentSetIntoView(e.currentTarget);
								}}
								oninput={(e) => {
									if (set.completed) return;
									const el = e.currentTarget;
									const next = onWeight(si, el.value);
									if (el.value !== next) el.value = next;
								}}
								onkeydown={(e) => onWeightKeydown(e, si)}
							/>
						{/if}
						<div class="live-set-time">
							<AppInput
								class={`live-set-reps tabular-nums${invalidSetIndex === si && invalidKind === 'reps' ? ' is-invalid' : ''}`}
								aria-invalid={invalidSetIndex === si && invalidKind === 'reps'}
								type="text"
								inputmode="numeric"
								autocomplete="off"
								maxlength={REPS_INPUT_MAX_LEN}
								enterkeyhint="done"
								aria-label={`${repsLabel} ${si + 1}`}
								value={set.reps ?? ''}
								readonly={set.completed}
								tabindex={set.completed ? -1 : undefined}
								data-swipe-pass=""
								onfocus={(e) => {
									if (set.completed) {
										e.currentTarget.blur();
										return;
									}
									scrollCurrentSetIntoView(e.currentTarget);
								}}
								oninput={(e) => {
									if (set.completed) return;
									const el = e.currentTarget;
									const next = onReps(si, el.value);
									if (el.value !== next) el.value = next;
								}}
								onkeydown={(e) => onRepsKeydown(e, si)}
							/>
							{#if timed && !set.completed}
								<button
									type="button"
									class="live-set-timer"
									class:is-running={timingSet === si}
									aria-label={timingSet === si
										? translate(lang, 'live.timerStop')
										: translate(lang, 'live.timerStart')}
									title={timingSet === si
										? translate(lang, 'live.timerStop')
										: translate(lang, 'live.timerStart')}
									data-swipe-pass=""
									onclick={() => toggleSetTimer(si)}
								>
									{#if timingSet === si}
										<LiveSetStopwatchLabel from={timingFrom} />
									{:else}
										<LucideIcon icon={TimerIcon} size={ICON_BUTTON} />
									{/if}
								</button>
							{/if}
						</div>
					{#if set.completed}
						<AppButton
							variant="ghost"
							class="live-set-done-btn live-set-done-btn--done"
							aria-label={translate(lang, 'live.undoDone')}
							title={translate(lang, 'live.undoDone')}
							onclick={() => onUncomplete(si)}
						>
							<LucideIcon icon={Check} size={ICON_BUTTON} />
							<span class="sr-only">{translate(lang, 'live.undoDone')}</span>
						</AppButton>
					{:else}
						<AppButton
							variant={currentSetIndex === si ? 'primary' : 'ghost'}
							class={cn(
								'live-set-done-btn',
								currentSetIndex !== si && 'live-set-done-btn--idle'
							)}
							aria-label={translate(lang, 'live.done')}
							title={translate(lang, 'live.done')}
							onclick={() => onComplete(si)}
						>
							<LucideIcon icon={Check} size={ICON_BUTTON} />
							<span class="sr-only">{translate(lang, 'live.done')}</span>
						</AppButton>
					{/if}
						</div>
					</SwipeToDelete>
				</li>
			{/each}
		</ul>

		<div class="live-panel__tools">
			<button
				type="button"
				class="live-panel-add-set"
				onclick={() => live.addSet(exerciseIndex)}
			>
				<LucideIcon icon={Plus} size={ICON_SMALL} />
				{translate(lang, 'live.addSet')}
			</button>
		</div>
	</section>
</div>

{#if techniqueOpen && exerciseMeta}
	<ExerciseTechniqueSheet
		open={techniqueOpen}
		titleId={`live-technique-${exercise.exerciseId}`}
		{title}
		hint={exerciseMetaHint(exerciseMeta, lang)}
		imagePath={exerciseMeta.image}
		detailHref={techniqueDetailHref}
		steps={techniqueSteps}
		stepsLoading={techniqueStepsLoading}
		onDismiss={closeOverlay}
	/>
{/if}

{#if cameraOpen}
	<BottomSheet
		open={cameraOpen}
		raised
		titleId={`live-camera-${exercise.exerciseId}`}
		onDismiss={closeOverlay}
	>
		<div class="live-camera-sheet__head">
			<p
				id={`live-camera-${exercise.exerciseId}`}
				class="bottom-sheet__title live-actions-sheet__heading"
			>
				{translate(lang, 'cameraCheck.title')}
			</p>
			<button
				type="button"
				class="live-camera-sheet__close"
				aria-label={translate(lang, 'cameraCheck.close')}
				title={translate(lang, 'cameraCheck.close')}
				onclick={closeOverlay}
			>
				<LucideIcon icon={X} size={ICON_BUTTON} />
			</button>
		</div>
		{#if cameraExercise}
			<p class="live-camera-sheet__exercise">{title}</p>
			<p class="live-camera-sheet__hint">{translate(lang, 'cameraCheck.privacy')}</p>
			<TechniqueCameraPanel initialExercise={cameraExercise} showTabs={false} />
		{:else}
			<p class="live-camera-sheet__hint">{translate(lang, 'cameraCheck.unsupported')}</p>
		{/if}
	</BottomSheet>
{/if}

{#if actionsOpen}
	<BottomSheet
		open={actionsOpen}
		raised
		titleId={`live-actions-${exercise.exerciseId}`}
		onDismiss={closeOverlay}
	>
		<p id={`live-actions-${exercise.exerciseId}`} class="bottom-sheet__title live-actions-sheet__heading">
			{translate(lang, 'live.actionsMenuTitle')}
		</p>
		<div
			class="live-actions-sheet live-actions-sheet--icons live-actions-sheet--icons-wide"
			role="group"
			aria-labelledby={`live-actions-${exercise.exerciseId}`}
		>
			<button
				type="button"
				class="live-actions-tile"
				onclick={() => runActionsItem(() => openOverlay({ kind: 'history' }))}
			>
				<span class="live-actions-tile__well" aria-hidden="true">
					<LucideIcon icon={History} size={ICON_BUTTON} />
				</span>
				<span class="live-actions-tile__label">{translate(lang, 'live.historyTitle')}</span>
			</button>
			<button
				type="button"
				class="live-actions-tile"
				onclick={() => runActionsItem(() => openOverlay({ kind: 'note' }))}
			>
				<span class="live-actions-tile__well" aria-hidden="true">
					<LucideIcon icon={StickyNote} size={ICON_BUTTON} />
				</span>
				<span class="live-actions-tile__label">{translate(lang, 'live.note')}</span>
			</button>
			<button
				type="button"
				class="live-actions-tile"
				onclick={() => runActionsItem(() => openOverlay({ kind: 'camera' }))}
			>
				<span class="live-actions-tile__well" aria-hidden="true">
					<LucideIcon icon={VideoCamera} size={ICON_BUTTON} />
				</span>
				<span class="live-actions-tile__label">{translate(lang, 'cameraCheck.title')}</span>
			</button>
			{#if onReplaceExercise}
				<button
					type="button"
					class="live-actions-tile"
					onclick={() => {
						const replace = onReplaceExercise;
						if (replace) runActionsItem(replace);
					}}
				>
					<span class="live-actions-tile__well" aria-hidden="true">
						<LucideIcon icon={Replace} size={ICON_BUTTON} />
					</span>
					<span class="live-actions-tile__label">{translate(lang, 'live.replaceExercise')}</span>
				</button>
			{/if}
			{#if onAddExercise}
				<button
					type="button"
					class="live-actions-tile"
					onclick={() => {
						const add = onAddExercise;
						if (add) runActionsItem(add);
					}}
				>
					<span class="live-actions-tile__well" aria-hidden="true">
						<LucideIcon icon={Plus} size={ICON_BUTTON} />
					</span>
					<span class="live-actions-tile__label">{translate(lang, 'live.addExercise')}</span>
				</button>
			{/if}
			{#if canRemoveExercise && onRemoveExercise}
				<button
					type="button"
					class="live-actions-tile"
					onclick={() => {
						const remove = onRemoveExercise;
						if (remove) runActionsItem(remove);
					}}
				>
					<span class="live-actions-tile__well" aria-hidden="true">
						<LucideIcon icon={Trash2} size={ICON_BUTTON} />
					</span>
					<span class="live-actions-tile__label">{translate(lang, 'live.removeExercise')}</span>
				</button>
			{/if}
			{#if canSwapAlternative && onSwapAlternative}
				<button
					type="button"
					class="live-actions-tile"
					onclick={() => {
						const swap = onSwapAlternative;
						if (swap) runActionsItem(swap);
					}}
				>
					<span class="live-actions-tile__well" aria-hidden="true">
						<LucideIcon icon={RefreshCw} size={ICON_BUTTON} />
					</span>
					<span class="live-actions-tile__label"
						>{translate(lang, 'live.swapAlternativeShort')}</span
					>
				</button>
			{/if}
			{#if onSkip}
				<button
					type="button"
					class="live-actions-tile"
					onclick={() => {
						const skip = onSkip;
						if (skip) runActionsItem(skip);
					}}
				>
					<span class="live-actions-tile__well" aria-hidden="true">
						<LucideIcon icon={SkipForward} size={ICON_BUTTON} />
					</span>
					<span class="live-actions-tile__label">{translate(lang, 'live.skipExerciseShort')}</span>
				</button>
			{/if}
		</div>
	</BottomSheet>
{/if}

{#if setMenuIndex != null}
	{@const menuSet = exercise.sets[setMenuIndex]}
	{@const menuKind = menuSet ? loggedSetKind(menuSet) : 'work'}
	<BottomSheet
		open={true}
		raised
		titleId={`live-set-actions-${exercise.exerciseId}-${setMenuIndex}`}
		onDismiss={closeOverlay}
	>
		<p
			id={`live-set-actions-${exercise.exerciseId}-${setMenuIndex}`}
			class="bottom-sheet__title"
		>
			{translate(lang, 'live.setActionsTitle', { n: setMenuIndex + 1 })}
		</p>
		<div
			class="live-actions-sheet live-actions-sheet--set-kinds"
			aria-labelledby={`live-set-actions-${exercise.exerciseId}-${setMenuIndex}`}
		>
			<p class="live-actions-sheet__label">{translate(lang, 'live.setKindLabel')}</p>
			<div
				class="live-set-kinds"
				role="radiogroup"
				aria-label={translate(lang, 'live.setKindLabel')}
			>
				{#each SET_KINDS as kind (kind)}
					<button
						type="button"
						role="radio"
						class={cn(
							'live-set-kinds__cell',
							menuKind === kind && 'live-set-kinds__cell--selected'
						)}
						aria-checked={menuKind === kind}
						onclick={() => setMenuKind(kind)}
					>
						{translate(lang, setKindMessageKey(kind))}
					</button>
				{/each}
			</div>
			{#if canRemoveSet}
				<div class="live-actions-sheet__sep" aria-hidden="true"></div>
				<button
					type="button"
					class="live-actions-sheet__danger"
					onclick={confirmRemoveSet}
				>
					<span>{translate(lang, 'live.removeSet')}</span>
					<LucideIcon icon={Trash2} size={ICON_SMALL} />
				</button>
			{/if}
		</div>
	</BottomSheet>
{/if}

{#if noteOpen}
	<BottomSheet
		open={noteOpen}
		raised
		titleId={`live-note-${exercise.exerciseId}`}
		onDismiss={closeOverlay}
	>
		<p id={`live-note-${exercise.exerciseId}`} class="bottom-sheet__title">
			{translate(lang, 'live.note')}
		</p>
		<p class="bottom-sheet__hint">{translate(lang, 'live.noteSavedHint')}</p>
		<label class="live-ex-note live-ex-note--sheet">
			<span class="sr-only">{translate(lang, 'live.note')}</span>
			<span class="live-ex-note__shell field-shell">
				<AppInput
					type="text"
					class={cn('live-ex-note__field', noteText.length > 0 && 'live-ex-note__field--has-clear')}
					maxlength={NOTE_MAX}
					placeholder={notePh}
					aria-label={translate(lang, 'live.note')}
					aria-describedby={showNoteCount ? `live-note-count-${exercise.exerciseId}` : undefined}
					value={noteText}
					autocomplete="off"
					enterkeyhint="done"
					onfocus={() => {
						noteFocused = true;
					}}
					onblur={() => {
						noteFocused = false;
						commitNote();
					}}
					oninput={onNoteInput}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							closeOverlay();
						}
					}}
				/>
				{#if noteText.length > 0}
					<button
						type="button"
						class="live-ex-note__clear"
						aria-label={translate(lang, 'a11y.clearField')}
						title={translate(lang, 'a11y.clearField')}
						onclick={clearNote}
					>
						<LucideIcon icon={X} size={ICON_SMALL} />
					</button>
				{/if}
			</span>
			{#if showNoteCount}
				<span
					id={`live-note-count-${exercise.exerciseId}`}
					class="live-ex-note__count"
					class:live-ex-note__count--limit={noteText.length >= NOTE_MAX}
					aria-live="polite"
				>
					{noteText.length}/{NOTE_MAX}
				</span>
			{/if}
		</label>
		{#snippet actions()}
			<AppButton variant="primary" onclick={closeOverlay}>
				{translate(lang, 'live.noteDone')}
			</AppButton>
		{/snippet}
	</BottomSheet>
{/if}

<LiveExerciseHistorySheet
	open={historyOpen}
	exerciseId={exercise.exerciseId}
	onDismiss={closeOverlay}
/>

<style>
	.live-weight-cue {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		margin-bottom: 0.35rem;
	}
	.live-weight-cue__title {
		margin: 0;
		font-size: 0.6875rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		opacity: 0.75;
	}
	.live-weight-cue__head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.live-weight-cue__max {
		margin: 0;
		font-size: 0.6875rem;
		font-weight: 600;
		opacity: 0.7;
		white-space: nowrap;
	}
	.live-weight-cue__percent {
		font-weight: 500;
		opacity: 0.7;
	}
	.live-weight-cue__bars {
		display: flex;
		align-items: flex-end;
		gap: 0.35rem;
		height: 40px;
	}
	.live-weight-cue__col {
		flex: 1;
		display: flex;
		align-items: flex-end;
		height: 100%;
	}
	.live-weight-cue__bar {
		width: 100%;
		border-radius: 4px 4px 0 0;
		background: var(--color-xp);
		opacity: 0.85;
	}
	.live-weight-cue__bar--empty {
		opacity: 0.28;
		border-radius: 1px;
	}
	.live-weight-cue__chip,
	.live-weight-cue__hint {
		margin: 0 0 0.35rem;
		font-size: 0.8125rem;
		font-weight: 700;
	}
	.live-weight-cue__chip {
		color: var(--color-xp);
	}
	.live-weight-cue__hint {
		font-weight: 500;
		opacity: 0.8;
	}
	.live-camera-sheet__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.live-camera-sheet__close {
		display: grid;
		place-items: center;
		flex: none;
		width: 36px;
		height: 36px;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: transparent;
		color: var(--foreground);
		cursor: pointer;
	}
	.live-camera-sheet__exercise {
		margin: 0 0 4px;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--foreground);
	}
	.live-camera-sheet__hint {
		margin: 0 0 10px;
		font-size: 0.6875rem;
		line-height: 1.35;
		color: var(--muted-foreground);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
