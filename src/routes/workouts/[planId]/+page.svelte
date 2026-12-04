<script lang="ts">
	import { aiLocked } from '$lib/api/aiClient';
	import AppButton from '$lib/components/AppButton.svelte';
	import AppPanel from '$lib/components/AppPanel.svelte';
	import ExerciseTechniqueSheet from '$lib/components/ExerciseTechniqueSheet.svelte';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import { ICON_BUTTON, ICON_PRIMARY, ICON_SMALL } from '$lib/components/icons/sizes';
	import { loadExerciseIndexWithCustoms, peekExerciseIndexWithCustoms } from '$lib/data/exerciseIndexWithCustoms';
	import { exerciseName } from '$lib/domain/exerciseName';
	import { isCustomExerciseId } from '$lib/domain/customExercises';
	import { exerciseMetaHint } from '$lib/domain/labels.ru';
	import type { ExerciseIndexItem, ExerciseMeasure, WorkoutExercise, WorkoutPlan } from '$lib/domain/types';
	import { formatExercisePrescription, formatLadderLabel, hasLadderScheme, measureOf, planDisplayBlocks, planExerciseSlotCount, planPrescribedSetCount, planTargetSummary } from '$lib/domain/workout';
	import { translate, translatePlural } from '$lib/i18n/messages';
	import { cycleProgressNow } from '$lib/domain/cycle';
	import { cycle } from '$lib/stores/cycle';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import { peekLocalPlan, syncPreviewExerciseRowsPeek, peekPreviewExerciseRows } from '$lib/storage/localWorkoutRepository';
	import { readActiveSession } from '$lib/storage/localSessionRepository';
	import { live } from '$lib/stores/live';
	import { plans } from '$lib/stores/plans';
	import { toasts } from '$lib/stores/toasts';
	import { resolvedLocale } from '$lib/stores/locale';
	import { forceNormalShell, syncForceNormalShell } from '$lib/stores/shellChrome';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import {
		CaretRight as ChevronRight,
		PencilSimple as Pencil,
		Play,
		Sparkle as Sparkles
	} from 'phosphor-svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import HelpButton from '$lib/components/HelpButton.svelte';
	import HelpPanel from '$lib/components/HelpPanel.svelte';
	import PlanTuneSheet from '$lib/components/plan/PlanTuneSheet.svelte';
	import Coachmark from '$lib/components/onboarding/Coachmark.svelte';
	import { onboarding } from '$lib/stores/onboarding';
	import { shouldShowCoachmark } from '$lib/domain/onboarding';

	let { params } = $props();

	const peekedIndex = peekExerciseIndexWithCustoms();

	let lang = $derived($resolvedLocale);
	/** Stored unit, or the catalog default (plank -> seconds, treadmill -> minutes). */
	function resolvedMeasure(ex: WorkoutExercise): ExerciseMeasure {
		return measureOf(ex, indexById.get(ex.exerciseId));
	}
	/** `3 × 8` for a lift, `3 × 45 сек` / `3 × 20 мин` for a timed set. */
	function prescription(ex: WorkoutExercise): string {
		return formatExercisePrescription(
			{ ...ex, measure: resolvedMeasure(ex) },
			{
				seconds: translate(lang, 'common.sec'),
				minutes: translate(lang, 'common.min')
			}
		);
	}
	function repsUnit(ex: WorkoutExercise): string {
		const measure = resolvedMeasure(ex);
		if (measure === 'seconds') return translate(lang, 'common.sec');
		if (measure === 'minutes') return translate(lang, 'common.min');
		return translate(lang, 'builder.reps').toLowerCase();
	}
	let showPreviewStartCoachmark = $derived(shouldShowCoachmark($onboarding, 'preview.start'));
	let plan = $state<WorkoutPlan | null>(null);
	let exercises = $derived(plan?.exercises ?? []);
	/** Supersets wrap their steps; nested “or” pairs become pick-one steps. */
	let blocks = $derived(planDisplayBlocks(exercises));
	function roundsCount(index: number): number {
		return Math.max(0, exercises[index]?.sets ?? 0);
	}
	/** Inside a superset the rounds live in the block header, so a step shows reps only. */
	function stepReps(item: WorkoutExercise): string {
		if (hasLadderScheme(item) && item.repsScheme) return formatLadderLabel(item.repsScheme);
		return `${item.reps} ${repsUnit(item)}`;
	}
	let indexById = $state<Map<string, ExerciseIndexItem>>(
		peekedIndex ? new Map(peekedIndex.map((item) => [item.id, item])) : new Map()
	);
	let loading = $state(true);
	let missing = $state(false);
	let fromPath = $derived($page.url.pathname);
	let technique = $state<{
		id: string;
		title: string;
		hint: string;
		image: string;
	} | null>(null);
	let tuneOpen = $state(false);
	let helpOpen = $state(false);
	/** Model calls are Pro-only: hide the entry instead of promising a 403. */
	let tuneAvailable = $state(false);
	// An unfinished session owns /live: a tuned start would silently drop logged sets.
	let hasActiveSession = $state(false);

	function resolveBootPlan(id: string): WorkoutPlan | null {
		if (!id) return null;
		return peekLocalPlan(id) ?? get(plans).find((item) => item.id === id) ?? null;
	}

	$effect.pre(() => {
		const boot = resolveBootPlan(params.planId);
		if (boot) {
			plan = boot;
			loading = false;
			syncPreviewExerciseRowsPeek(params.planId, boot.exercises.length);
			return;
		}
		plan = null;
		loading = true;
	});

	let muscles = $derived(plan ? planTargetSummary(plan, indexById, lang) : '');
	let activeCycle = $derived($cycle);
	let cycleWeek = $derived(activeCycle ? cycleProgressNow(activeCycle).week : 0);
	let planInCycle = $derived(
		Boolean(activeCycle && plan && activeCycle.planIds.includes(plan.id))
	);
	let totalSets = $derived(plan ? planPrescribedSetCount(plan) : 0);
	let statsText = $derived(
		plan
			? `${translatePlural(lang, 'home.pillExercises', planExerciseSlotCount(plan))} · ${translatePlural(lang, 'home.recentSets', totalSets)}`
			: ''
	);
	let skeletonExerciseRows = $derived.by(() => {
		const boot = plan ?? resolveBootPlan(params.planId);
		const n = boot?.exercises.length ?? peekPreviewExerciseRows(params.planId);
		return Math.min(Math.max(n, 1), 6);
	});

	$effect(() => syncForceNormalShell(!loading && (missing || !plan)));

	onMount(() => {
		void (async () => {
			tuneAvailable = !(await aiLocked());
		})();
		void (async () => {
			const id = params.planId;
			if (!id) {
				missing = true;
				loading = false;
				return;
			}
			try {
				const [found, index] = await Promise.all([plans.getPlan(id), loadExerciseIndexWithCustoms()]);
				const active = readActiveSession();
				hasActiveSession = Boolean(active && !active.finishedAt && active.exercises.length > 0);
				indexById = new Map(index.map((item) => [item.id, item]));
				if (!found || found.exercises.length === 0) {
					missing = true;
				} else {
					plan = found;
					syncPreviewExerciseRowsPeek(id, found.exercises.length);
				}
			} catch {
				missing = true;
			} finally {
				loading = false;
			}
		})();
	});

	function onStart() {
		if (!plan) return;
		void goto(`/live/${plan.id}`);
	}

	/** «Сегодня» variant: start straight from the tuned snapshot, plan untouched. */
	async function onTuneStart(tuned: WorkoutPlan) {
		if (!plan || hasActiveSession) return;
		tuneOpen = false;
		await live.startFromPlan(tuned, { lockPrescription: true });
		toasts.show(translate(lang, 'planTune.startToast'), 'success');
		await goto(`/live/${plan.id}`);
	}

	async function onTuneSave(tuned: WorkoutPlan) {
		if (!plan) return;
		const saved = await plans.savePlan(tuned);
		plan = saved;
		syncPreviewExerciseRowsPeek(saved.id, saved.exercises.length);
		tuneOpen = false;
		toasts.show(translate(lang, 'planTune.savedToast'), 'success');
	}
</script>

{#snippet headerActions()}
	<HelpButton label={translate(lang, 'plan.help')} bind:open={helpOpen} />
	<AppButton
		variant="ghost"
		class="workout-preview-edit-link"
		href={plan ? `/builder/${plan.id}` : '/workouts'}
		aria-label={translate(lang, 'preview.edit')}
		title={translate(lang, 'preview.edit')}
	>
		<LucideIcon icon={Pencil} size={ICON_BUTTON} />
	</AppButton>
{/snippet}

{#snippet previewRow(index: number, inGroup: boolean)}
	{@const item = exercises[index]!}
	{@const meta = indexById.get(item.exerciseId) ?? null}
	{#if meta}
		{@const title = exerciseName(meta, lang)}
		{@const isCustomMeta = isCustomExerciseId(meta.id)}
		{@const detailHref = isCustomMeta
			? undefined
			: `/exercise/${meta.id}?from=${encodeURIComponent(fromPath)}`}
		<div class="workout-preview-row">
			{#if isCustomMeta}
				<div
					class="workout-preview-thumb-btn media-well workout-preview-thumb !h-auto !min-h-[48px] !min-w-[48px] !p-0"
					aria-hidden="true"
				>
					<img
						src={`/${meta.image}`}
						alt=""
						width="120"
						height="120"
						loading="lazy"
						decoding="async"
					/>
				</div>
			{:else}
				<AppButton
					variant="ghost"
					class="workout-preview-thumb-btn media-well workout-preview-thumb !h-auto !min-h-[48px] !min-w-[48px] !p-0"
					aria-label={translate(lang, 'exercise.openTechnique', { name: title })}
					onclick={() => {
						technique = {
							id: meta.id,
							title,
							hint: exerciseMetaHint(meta, lang),
							image: meta.image
						};
					}}
				>
					<img
						src={`/${meta.image}`}
						alt=""
						width="120"
						height="120"
						loading="lazy"
						decoding="async"
					/>
				</AppButton>
			{/if}
			<a class="workout-preview-row-main" href={detailHref}>
				<div class="workout-preview-row-body">
					<p class="workout-preview-row-title">{title}</p>
					<p class="workout-preview-row-sub tabular-nums">
						{#if inGroup}
							{stepReps(item)}
						{:else}
							{prescription(item)}
						{/if}
						<span class="workout-preview-row-dot" aria-hidden="true">·</span>
						{exerciseMetaHint(meta, lang)}
					</p>
				</div>
				{#if !isCustomMeta}
					<span class="workout-preview-chevron" aria-hidden="true">
						<LucideIcon icon={ChevronRight} size={ICON_BUTTON} />
					</span>
				{/if}
			</a>
		</div>
	{:else}
		<div class="workout-preview-row is-static">
			<span class="media-well workout-preview-thumb is-placeholder" aria-hidden="true"></span>
			<div class="workout-preview-row-body">
				<p class="workout-preview-row-title">{item.exerciseId}</p>
				<p class="workout-preview-row-sub tabular-nums">
					{inGroup ? stepReps(item) : prescription(item)}
				</p>
			</div>
		</div>
	{/if}
{/snippet}

<SeoHead title={plan?.name ?? translate(lang, 'preview.title')} noindex />

{#if loading}
	<section class="workout-preview content-page pb-mobile-actions" aria-busy="true">
		<div class="workout-preview-skeleton-head" aria-hidden="true">
			<div class="workout-preview-skeleton-head__bar"></div>
		</div>
		<div class="workout-preview-skeleton-summary" aria-hidden="true">
			<div class="workout-preview-skeleton-summary__line workout-preview-skeleton-summary__line--lead"></div>
			<div class="workout-preview-skeleton-summary__line workout-preview-skeleton-summary__line--meta"></div>
		</div>
		<ul class="workout-preview-skeleton-list" aria-hidden="true">
			{#each Array.from({ length: skeletonExerciseRows }, (_, i) => i) as i (i)}
				<li class="workout-preview-skeleton-row">
					<div class="workout-preview-skeleton-row__thumb"></div>
					<div class="workout-preview-skeleton-row__body">
						<div class="workout-preview-skeleton-row__title"></div>
						<div class="workout-preview-skeleton-row__sub"></div>
					</div>
					<div class="workout-preview-skeleton-row__chevron"></div>
				</li>
			{/each}
		</ul>
	</section>
{:else if missing || !plan}
	<EmptyState
		title={translate(lang, 'live.noPlan')}
		description={translate(lang, 'live.emptyPlan')}
		actionHref="/workouts"
		actionLabel={translate(lang, 'live.backPlans')}
	/>
{:else}
	<section class="workout-preview content-page pb-mobile-actions lg:pb-8">
		<ScreenHeader
			fixed
			class="workout-preview-header"
			title={plan.name}
			backHref="/workouts"
			actions={headerActions}
		/>

		<HelpPanel
			variant="sheet"
			bind:open={helpOpen}
			title={translate(lang, 'plan.helpTitle')}
			body={translate(lang, 'plan.helpBody')}
		/>

		<AppPanel class="workout-preview-summary">
			{#if muscles}
				<p class="workout-preview-summary-muscles">{muscles}</p>
			{/if}
			<p class="workout-preview-summary-stats">{statsText}</p>
			{#if planInCycle}
				<a class="workout-preview-cycle" href="/cycle">
					{translate(lang, 'cycle.previewChip', { week: cycleWeek })}
				</a>
			{/if}
			{#if tuneAvailable}
				<button type="button" class="workout-preview-tune" onclick={() => (tuneOpen = true)}>
					<LucideIcon icon={Sparkles} size={ICON_SMALL} />
					{translate(lang, 'planTune.cta')}
				</button>
			{/if}
		</AppPanel>

		<PlanTuneSheet
			bind:open={tuneOpen}
			{plan}
			{indexById}
			{lang}
			startBlocked={hasActiveSession}
			onDismiss={() => (tuneOpen = false)}
			onStart={onTuneStart}
			onSave={onTuneSave}
		/>

		<ul class="workout-preview-list">
			{#each blocks as block, blockIndex (blockIndex)}
				{#if block.kind === 'superset'}
					<li class="workout-preview-block is-superset">
						<p class="workout-preview-block-head">
							<span class="workout-preview-block-badge">
								{translate(lang, 'builder.supersetBadge')}
							</span>
							<span class="workout-preview-block-meta">
								{translatePlural(lang, 'preview.roundsCount', roundsCount(block.indexes[0]!))}
							</span>
						</p>
						<ol class="workout-preview-steps">
							{#each block.steps as step, stepIndex (stepIndex)}
								<li class="workout-preview-step">
									<span class="workout-preview-step-rail" aria-hidden="true">
										<span class="workout-preview-step-num">{stepIndex + 1}</span>
									</span>
									<div class="workout-preview-step-body">
										{#if step.kind === 'alternatives'}
											<div class="workout-preview-alts">
												<p class="workout-preview-alts-head">
													<span>{translate(lang, 'builder.orBadge')}</span>
													<span>{translate(lang, 'builder.or', { n: step.indexes.length })}</span>
												</p>
												{#each step.indexes as index, altIndex (index)}
													{#if altIndex > 0}
														<p class="workout-preview-or-divider" aria-hidden="true">
															{translate(lang, 'builder.orDivider')}
														</p>
													{/if}
													{@render previewRow(index, true)}
												{/each}
											</div>
										{:else}
											{@render previewRow(step.index, true)}
										{/if}
									</div>
								</li>
							{/each}
						</ol>
					</li>
				{:else if block.kind === 'pick-one'}
					<li class="workout-preview-block is-alts">
						<p class="workout-preview-block-head is-alts">
							<span class="workout-preview-block-badge is-or">
								{translate(lang, 'builder.orBadge')}
							</span>
							<span class="workout-preview-block-meta">
								{translate(lang, 'builder.or', { n: block.indexes.length })}
							</span>
						</p>
						{#each block.indexes as index, altIndex (index)}
							{#if altIndex > 0}
								<p class="workout-preview-or-divider" aria-hidden="true">
									{translate(lang, 'builder.orDivider')}
								</p>
							{/if}
							{@render previewRow(index, false)}
						{/each}
					</li>
				{:else}
					<li class="workout-preview-item">
						{@render previewRow(block.index, false)}
					</li>
				{/if}
			{/each}
		</ul>

		{#if showPreviewStartCoachmark}
			<Coachmark
				message={translate(lang, 'onboarding.coachPreviewStart')}
				onDismiss={() => onboarding.dismissCoachmark('preview.start')}
			/>
		{/if}

		<div class="workout-preview-start">
			<AppButton block class="gap-2" onclick={onStart}>
				<LucideIcon icon={Play} weight="bold" size={ICON_PRIMARY} />
				{translate(lang, 'workouts.start')}
			</AppButton>
		</div>

		<div class="sticky-actions lg:hidden">
			<div class="sticky-actions__inner">
				<AppButton block class="gap-2" onclick={onStart}>
					<LucideIcon icon={Play} weight="bold" size={ICON_PRIMARY} />
					{translate(lang, 'workouts.start')}
				</AppButton>
			</div>
		</div>
	</section>
{/if}

{#if technique}
	<ExerciseTechniqueSheet
		open
		titleId={`preview-technique-${technique.id}`}
		title={technique.title}
		hint={technique.hint}
		imagePath={technique.image}
		detailHref={`/exercise/${technique.id}?from=${encodeURIComponent(fromPath)}`}
		onDismiss={() => {
			technique = null;
		}}
	/>
{/if}
