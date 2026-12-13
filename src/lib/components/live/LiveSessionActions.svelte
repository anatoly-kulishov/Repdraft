<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import Spinner from '$lib/components/Spinner.svelte';
	import { ICON_BUTTON, ICON_PRIMARY } from '$lib/components/icons/sizes';
	import { attachLiveStickyHeight } from '$lib/dom/liveStickyHeight';
	import {
		CheckCircle as CircleCheck,
		CaretDown as ChevronDown,
		CaretRight as ChevronRight,
		CaretUp as ChevronUp,
		Minus,
		Plus,
		SkipForward,
		Trash as Trash2
	} from 'phosphor-svelte';
	import { formatRestSec } from '$lib/i18n/format';
	import type { AppLocale } from '$lib/i18n/locale';
	import { translate } from '$lib/i18n/messages';
	import type { Snippet } from 'svelte';
	import { onDestroy } from 'svelte';

	let {
		lang,
		finishing,
		hasNextExercise,
		currentExerciseComplete = false,
		nextExerciseName = null,
		supersetCue = null,
		onNext,
		onFinish,
		onDiscard,
		layout = 'desktop',
		/** Epoch ms when rest ends; null/undefined = idle. Owns the 250ms tick (RN RestTimer parity). */
		restUntil = null as number | null,
		/** Initial rest length for the progress bar; parent bumps when rest starts/extends. */
		restTotalSec = 0,
		onRestMinus = undefined,
		onRestPlus = undefined,
		onRestSkip = undefined,
		/** Optional strip above the action pair (e.g. finish coachmark inside the fixed bar). */
		leading = undefined as Snippet | undefined
	}: {
		lang: AppLocale;
		finishing: boolean;
		/** Another exercise exists after the current one. */
		hasNextExercise: boolean;
		/** All sets on the current exercise are logged - Next becomes primary. */
		currentExerciseComplete?: boolean;
		/** Name shown under Next so the athlete sees where the tap goes. */
		nextExerciseName?: string | null;
		/** Optional "Superset · 1/2" above the action pair. */
		supersetCue?: string | null;
		onNext: () => void;
		onFinish: () => void;
		onDiscard: () => void;
		layout?: 'desktop' | 'mobile';
		restUntil?: number | null;
		restTotalSec?: number;
		onRestMinus?: () => void;
		onRestPlus?: () => void;
		onRestSkip?: () => void;
		leading?: Snippet;
	} = $props();

	let now = $state(Date.now());
	let tickTimer: ReturnType<typeof setInterval> | null = null;
	/** Desktop dock is CSS-hidden below lg; skip its ticker while the mobile dock owns rest. */
	let desktopDockActive = $state(false);

	let restLeft = $derived(
		restUntil != null ? Math.max(0, Math.ceil((restUntil - now) / 1000)) : 0
	);
	let restPct = $derived(restTotalSec > 0 ? (restLeft / restTotalSec) * 100 : 0);
	let restLabel = $derived(formatRestSec(restLeft));
	let showRest = $derived(restLeft > 0 && Boolean(onRestMinus && onRestPlus && onRestSkip));
	let dockVisible = $derived(layout !== 'desktop' || desktopDockActive);

	$effect(() => {
		if (layout !== 'desktop' || typeof window === 'undefined') {
			desktopDockActive = false;
			return;
		}
		const mq = window.matchMedia('(min-width: 1024px)');
		const sync = () => {
			desktopDockActive = mq.matches;
		};
		sync();
		mq.addEventListener('change', sync);
		return () => mq.removeEventListener('change', sync);
	});

	$effect(() => {
		const until = restUntil;
		const visible = dockVisible;
		if (tickTimer != null) {
			clearInterval(tickTimer);
			tickTimer = null;
		}
		if (!visible || until == null || until <= Date.now()) return;
		now = Date.now();
		tickTimer = setInterval(() => {
			now = Date.now();
		}, 250);
		return () => {
			if (tickTimer != null) {
				clearInterval(tickTimer);
				tickTimer = null;
			}
		};
	});

	onDestroy(() => {
		if (tickTimer != null) clearInterval(tickTimer);
	});

	/** Compact rest by default; expand still available via the chevron. */
	let restExpanded = $state(false);
	/** Primary CTA = Next only after this exercise is done; else Finish on last exercise. */
	let nextIsPrimary = $derived(hasNextExercise && currentExerciseComplete);
	let showFinish = $derived(!hasNextExercise);
	let pairLayout = $derived(layout === 'mobile');
	let restCompact = $derived(pairLayout && !restExpanded);
	let stickyEl = $state<HTMLElement | null>(null);

	$effect(() => {
		const node = stickyEl;
		if (!node || layout !== 'mobile') return;
		return attachLiveStickyHeight(node);
	});
</script>

{#snippet finishPrimary()}
	<AppButton
		block={pairLayout}
		class="{pairLayout
			? 'live-session-pair__btn'
			: 'inline-flex'} items-center justify-center gap-2"
		disabled={finishing}
		aria-busy={finishing}
		onclick={onFinish}
	>
		{#if finishing}
			<Spinner size="sm" block={false} />
			{translate(lang, 'auth.wait')}
		{:else}
			<LucideIcon icon={CircleCheck} size={ICON_PRIMARY} />
			{translate(lang, 'live.finish')}
		{/if}
	</AppButton>
{/snippet}

{#snippet nextButton(primary: boolean)}
	<AppButton
		variant={primary ? 'primary' : 'secondary'}
		block={pairLayout}
		class="{pairLayout
			? 'live-session-pair__btn live-session-pair__btn--stack'
			: 'inline-flex'} items-center justify-center gap-2 {primary
			? 'live-session-next--ready'
			: 'live-session-next--soft'}"
		disabled={finishing}
		aria-label={nextExerciseName
			? `${translate(lang, 'live.nextExercise')}: ${nextExerciseName}`
			: translate(lang, 'live.nextExercise')}
		onclick={onNext}
	>
		<span class="live-session-next__copy">
			<span class="live-session-next__label">
				{translate(lang, pairLayout ? 'live.nextShort' : 'live.nextExercise')}
			</span>
			{#if nextExerciseName}
				<span class="live-session-next__name">{nextExerciseName}</span>
			{/if}
		</span>
		<LucideIcon icon={ChevronRight} size={ICON_PRIMARY} />
	</AppButton>
{/snippet}

{#snippet discardAction()}
	{#if pairLayout}
		<AppButton
			variant="danger"
			block
			class="live-session-pair__btn live-session-discard-btn"
			disabled={finishing}
			aria-label={translate(lang, 'live.discard')}
			title={translate(lang, 'live.discard')}
			onclick={onDiscard}
		>
			<LucideIcon icon={Trash2} size={ICON_PRIMARY} />
			<span class="live-session-discard-btn__label">{translate(lang, 'live.discard')}</span>
		</AppButton>
	{:else}
		<AppButton variant="link" class="live-session-discard" disabled={finishing} onclick={onDiscard}>
			{translate(lang, 'live.discard')}
		</AppButton>
	{/if}
{/snippet}

{#snippet actionPair()}
	{#if nextIsPrimary}
		{@render discardAction()}
		{@render nextButton(true)}
	{:else if hasNextExercise}
		{@render discardAction()}
		{@render nextButton(false)}
	{:else}
		{@render discardAction()}
		{@render finishPrimary()}
	{/if}
{/snippet}

{#snippet restStrip()}
	<div
		class="live-rest live-rest--sticky"
		class:live-rest--compact={restCompact}
		role="timer"
		aria-live="polite"
		aria-atomic="true"
		aria-label={`${translate(lang, 'live.rest')}: ${restLabel}`}
	>
		<AppButton
			variant="ghost"
			class="live-rest__chip"
			aria-label={translate(lang, 'live.restMinus30Aria')}
			title={translate(lang, 'live.restMinus30Aria')}
			onclick={() => onRestMinus?.()}
		>
			<LucideIcon icon={Minus} size={ICON_BUTTON} />
		</AppButton>
		<div class="live-rest__mid">
			{#key restLeft}
				<p class="live-rest-value">{restLabel}</p>
			{/key}
			<div class="live-rest__bar" style={`--rest-pct: ${restPct}`} aria-hidden="true"></div>
		</div>
		<AppButton
			variant="ghost"
			class="live-rest__chip"
			aria-label={translate(lang, 'live.restPlus30Aria')}
			title={translate(lang, 'live.restPlus30Aria')}
			onclick={() => onRestPlus?.()}
		>
			<LucideIcon icon={Plus} size={ICON_BUTTON} />
		</AppButton>
		<AppButton
			variant="ghost"
			class="live-rest__skip"
			aria-label={translate(lang, 'live.skipRest')}
			title={translate(lang, 'live.skipRest')}
			onclick={() => onRestSkip?.()}
		>
			<LucideIcon icon={SkipForward} size={ICON_BUTTON} />
		</AppButton>
		{#if pairLayout}
			<AppButton
				variant="ghost"
				class="live-rest__expand"
				aria-label={restExpanded
					? translate(lang, 'live.restCollapseAria')
					: translate(lang, 'live.restExpandAria')}
				title={restExpanded
					? translate(lang, 'live.restCollapseAria')
					: translate(lang, 'live.restExpandAria')}
				aria-expanded={restExpanded}
				onclick={() => {
					restExpanded = !restExpanded;
				}}
			>
				<LucideIcon icon={restExpanded ? ChevronDown : ChevronUp} size={ICON_BUTTON} />
			</AppButton>
		{/if}
	</div>
{/snippet}

{#if layout === 'desktop'}
	<footer class="live-desktop-actions">
		{#if showRest}
			{@render restStrip()}
		{/if}
		{#if leading}
			{@render leading()}
		{/if}
		{#if supersetCue}
			<p class="live-session-superset-cue">{supersetCue}</p>
		{/if}
		{@render actionPair()}
	</footer>
{:else}
	<div
		bind:this={stickyEl}
		class="live-sticky-actions sticky-actions"
		class:live-sticky-actions--end={showFinish}
		class:live-sticky-actions--rest={showRest}
		class:live-sticky-actions--rest-compact={showRest && restCompact}
		class:live-sticky-actions--rest-expanded={showRest && restExpanded}
	>
		{#if leading}
			<div class="live-sticky-actions__leading">
				{@render leading()}
			</div>
		{/if}
		{#if showRest}
			{@render restStrip()}
		{/if}
		{#if supersetCue}
			<p class="live-session-superset-cue">{supersetCue}</p>
		{/if}
		<div class="sticky-actions__inner live-session-pair">
			{@render actionPair()}
		</div>
	</div>
{/if}
