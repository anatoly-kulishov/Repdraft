<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import Coachmark from '$lib/components/onboarding/Coachmark.svelte';
	import Spinner from '$lib/components/Spinner.svelte';
	import { shouldShowCoachmark } from '$lib/domain/onboarding';
	import { blurActiveElement } from '$lib/dom/blurActiveElement';
	import { recentExerciseLogs, setKindMessageKey, exerciseLogWeightDelta } from '$lib/domain/session';
	import type { SetKind } from '$lib/domain/types';
	import { formatRelativeDay } from '$lib/i18n/format';
	import { translate } from '$lib/i18n/messages';
	import { live } from '$lib/stores/live';
	import { onboarding } from '$lib/stores/onboarding';
	import { resolvedLocale } from '$lib/stores/locale';
	import { onMount } from 'svelte';

	/** First paint: few sessions. Sets per card capped so stress/giant-sets stay scannable. */
	const SESSION_PAGE = 5;
	const SETS_PREVIEW = 4;

	let {
		exerciseId,
		limit = 3,
		linkRows = true,
		showEmptyCoachmark = true,
		panel = true,
		emptyMessageKey = 'exercise.historyEmpty' as const,
		ready = undefined as boolean | undefined
	}: {
		exerciseId: string;
		/** Initial session rows before «Show more». */
		limit?: number;
		linkRows?: boolean;
		showEmptyCoachmark?: boolean;
		/** When false, omit `.panel` chrome (sheet body). */
		panel?: boolean;
		emptyMessageKey?: 'exercise.historyEmpty' | 'live.historyEmpty';
		/** If parent already refreshed history, pass true/false to skip local refresh. */
		ready?: boolean | undefined;
	} = $props();

	let lang = $derived($resolvedLocale);
	let localReady = $state(false);
	let historyReady = $derived(ready !== undefined ? ready : localReady);
	let visibleLimit = $state(3);
	let expandedSessions = $state<Record<string, boolean>>({});

	$effect(() => {
		exerciseId;
		visibleLimit = limit;
		expandedSessions = {};
	});

	let fetched = $derived(
		historyReady ? recentExerciseLogs($live.history, exerciseId, visibleLimit + 1) : []
	);
	let logs = $derived(fetched.slice(0, visibleLimit));
	let hasMoreSessions = $derived(fetched.length > visibleLimit);
	let showHistoryEmptyCoachmark = $derived(
		showEmptyCoachmark &&
			historyReady &&
			logs.length === 0 &&
			shouldShowCoachmark($onboarding, 'exercise.historyEmpty')
	);

	onMount(() => {
		if (ready !== undefined) return;
		void live.refreshHistory().finally(() => {
			localReady = true;
		});
	});

	function formatSet(weightKg: number | null, reps: number | null): string {
		if (weightKg == null && reps == null) return translate(lang, 'live.setMarked');
		const w = weightKg != null ? String(weightKg) : '-';
		const r = reps != null ? String(reps) : '-';
		return `${w}×${r}`;
	}

	function showMoreSessions() {
		visibleLimit += SESSION_PAGE;
	}

	function toggleSets(sessionId: string) {
		expandedSessions = {
			...expandedSessions,
			[sessionId]: !expandedSessions[sessionId]
		};
	}

	function dismissHistoryEmptyCoachmark() {
		onboarding.dismissCoachmark('exercise.historyEmpty');
		blurActiveElement();
	}
</script>

<section class={panel ? 'exercise-history panel' : 'exercise-history exercise-history--plain'}>
	{#if !historyReady}
		<div class="exercise-history__hint">
			<Spinner label={translate(lang, 'common.loading')} size="sm" />
		</div>
	{:else if logs.length === 0}
		<p class="exercise-history__hint text-sm text-[var(--color-muted)]">
			{translate(lang, emptyMessageKey)}
		</p>
		{#if showHistoryEmptyCoachmark}
			<Coachmark
				class="mt-3"
				message={translate(lang, 'onboarding.coachExerciseHistoryEmpty')}
				onDismiss={dismissHistoryEmptyCoachmark}
			/>
		{/if}
	{:else}
		{#snippet setList(
			sets: { weightKg: number | null; reps: number | null; kind?: SetKind }[],
			sessionId: string
		)}
			{@const expanded = Boolean(expandedSessions[sessionId])}
			{@const preview = expanded ? sets : sets.slice(0, SETS_PREVIEW)}
			{@const more = sets.length - SETS_PREVIEW}
			<ul class="exercise-history__set-list">
				{#each preview as set, si (si)}
					{@const kind = set.kind ?? 'work'}
					<li class="exercise-history__set-line tabular-nums">
						<div class="exercise-history__set-main">
							<span class="exercise-history__set-idx">#{si + 1}</span>
							<span class="exercise-history__set-val">{formatSet(set.weightKg, set.reps)}</span>
						</div>
						{#if kind !== 'work'}
							<span class="exercise-history__set-kind">
								{translate(lang, setKindMessageKey(kind))}
							</span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if more > 0}
				<button
					type="button"
					class="exercise-history__more-sets"
					aria-expanded={expanded}
					aria-label={expanded
						? translate(lang, 'a11y.collapseHistorySets')
						: translate(lang, 'a11y.expandHistorySets', { n: more })}
					onclick={() => toggleSets(sessionId)}
				>
					{expanded
						? translate(lang, 'exercise.historyCollapseSets')
						: translate(lang, 'exercise.historyMoreSets', { n: more })}
				</button>
			{/if}
		{/snippet}
		<ul class="exercise-history__list">
			{#each logs as log, li (log.sessionId)}
				{@const delta =
					li + 1 < logs.length ? exerciseLogWeightDelta(log, logs[li + 1]) : null}
				<li class="exercise-history__row">
					<div class="exercise-history__card" class:exercise-history__card--link={linkRows}>
						{#if linkRows}
							<a class="exercise-history__head-link" href={`/workouts/history/${log.sessionId}`}>
								<span class="exercise-history__when">{formatRelativeDay(log.finishedAt, lang)}</span>
								<span class="exercise-history__plan">{log.planName}</span>
								{#if delta != null && delta !== 0}
									<span
										class="exercise-history__delta"
										class:is-up={delta > 0}
										class:is-down={delta < 0}
									>
										{translate(
											lang,
											delta > 0 ? 'exercise.deltaUp' : 'exercise.deltaDown',
											{ delta: Math.abs(delta) }
										)}
									</span>
								{/if}
								{#if log.note}
									<span class="exercise-history__note">{log.note}</span>
								{/if}
							</a>
						{:else}
							<span class="exercise-history__when">{formatRelativeDay(log.finishedAt, lang)}</span>
							<span class="exercise-history__plan">{log.planName}</span>
							{#if delta != null && delta !== 0}
								<span
									class="exercise-history__delta"
									class:is-up={delta > 0}
									class:is-down={delta < 0}
								>
									{translate(
										lang,
										delta > 0 ? 'exercise.deltaUp' : 'exercise.deltaDown',
										{ delta: Math.abs(delta) }
									)}
								</span>
							{/if}
							{#if log.note}
								<span class="exercise-history__note">{log.note}</span>
							{/if}
						{/if}
						{@render setList(log.sets, log.sessionId)}
					</div>
				</li>
			{/each}
		</ul>
		{#if hasMoreSessions}
			<AppButton
				variant="secondary"
				class="exercise-history__more mt-2 w-full"
				onclick={showMoreSessions}
			>
				{translate(lang, 'exercise.historyShowMore')}
			</AppButton>
		{/if}
	{/if}
</section>
