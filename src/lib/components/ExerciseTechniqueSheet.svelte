<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import AppIconButton from '$lib/components/AppIconButton.svelte';
	import BottomSheet from '$lib/components/BottomSheet.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import { translate } from '$lib/i18n/messages';
	import { resolvedLocale } from '$lib/stores/locale';
	import { pickTechniquePreviewSteps } from '$lib/domain/techniquePreview';
	import { ImageBroken as ImageOff, X } from 'phosphor-svelte';

	let {
		open = false,
		titleId,
		title,
		hint = '',
		imagePath,
		detailHref = null as string | null,
		steps = [] as string[],
		stepsLoading = false,
		onDismiss
	}: {
		open?: boolean;
		titleId: string;
		title: string;
		hint?: string;
		/** Catalog JPG path, e.g. `images/foo.jpg` - GIF resolved under /videos. */
		imagePath: string;
		detailHref?: string | null;
		/** Localized technique steps (Live may load them async). */
		steps?: string[];
		stepsLoading?: boolean;
		onDismiss: () => void;
	} = $props();

	let lang = $derived($resolvedLocale);
	let stillSrc = $derived(`/${imagePath}`);
	let gifSrc = $derived(
		`/${imagePath.replace(/^images\//, 'videos/').replace(/\.jpe?g$/i, '.gif')}`
	);
	let visibleSteps = $derived(pickTechniquePreviewSteps(steps));

	let stillFailed = $state(false);
	let gifReady = $state(false);
	let gifFailed = $state(false);

	/* Reset layers when the sheet opens on another exercise (or reopens). */
	$effect(() => {
		if (!open) return;
		void imagePath;
		stillFailed = false;
		gifReady = false;
		gifFailed = false;
	});
</script>

{#snippet sheetBody()}
	<div class="bottom-sheet__sticky-head">
		<div class="bottom-sheet__head">
			<p id={titleId} class="bottom-sheet__title">{title}</p>
			{#if hint}
				<p class="bottom-sheet__hint">{hint}</p>
			{/if}
			<div class="bottom-sheet__close">
				<AppIconButton type="button" aria-label={translate(lang, 'a11y.close')} onclick={onDismiss}>
					<X class="size-[22px]" size={22} weight="bold" aria-hidden="true" />
				</AppIconButton>
			</div>
		</div>
	</div>
	<div class="exercise-technique-sheet__content">
		<div
			class="exercise-technique-sheet__media media-well"
			class:is-placeholder={stillFailed}
			class:is-empty={stillFailed}
		>
			{#if stillFailed}
				<div class="exercise-technique-sheet__fail" role="status">
					<LucideIcon
						icon={ImageOff}
						size={28}
						class="exercise-technique-sheet__fail-icon"
					/>
					<p class="exercise-technique-sheet__fail-text">
						{translate(lang, 'exercise.mediaUnavailable')}
					</p>
				</div>
			{:else}
				<img
					src={stillSrc}
					alt=""
					width="180"
					height="180"
					decoding="async"
					class="exercise-technique-sheet__img exercise-technique-sheet__img--still"
					onerror={() => {
						stillFailed = true;
						gifFailed = true;
					}}
				/>
				{#if !gifFailed}
					<img
						src={gifSrc}
						alt=""
						width="180"
						height="180"
						decoding="async"
						class="exercise-technique-sheet__img exercise-technique-sheet__img--gif"
						class:is-ready={gifReady}
						onload={() => {
							gifReady = true;
						}}
						onerror={() => {
							gifFailed = true;
							gifReady = false;
						}}
					/>
				{/if}
			{/if}
		</div>
		{#if stepsLoading && visibleSteps.length === 0}
			<p class="exercise-technique-sheet__steps-status" aria-live="polite">
				{translate(lang, 'auth.wait')}
			</p>
		{:else if visibleSteps.length > 0}
			<ol class="exercise-technique-sheet__steps">
				{#each visibleSteps as step, i (i)}
					<li>
						<span class="exercise-technique-sheet__step-n" aria-hidden="true">{i + 1}.</span>
						<span class="exercise-technique-sheet__step-text">{step}</span>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
{/snippet}

{#snippet actions()}
	{#if detailHref}
		<AppButton block href={detailHref} onclick={onDismiss}>
			{translate(lang, 'exercise.openCard')}
		</AppButton>
	{/if}
	<AppButton variant={detailHref ? 'secondary' : 'primary'} block onclick={onDismiss}>
		{translate(lang, 'common.close')}
	</AppButton>
{/snippet}

{#if open}
	<BottomSheet {open} raised {titleId} {onDismiss} actions={actions}>
		{@render sheetBody()}
	</BottomSheet>
{/if}
