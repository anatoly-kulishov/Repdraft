<script lang="ts">
	import '$lib/styles/blocks/legal.css';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import WhatsNewSheet from '$lib/components/WhatsNewSheet.svelte';
	import { legalIdentity, REQUISITES_PLACEHOLDER } from '$lib/legal/privacyOperator';
	import { translate } from '$lib/i18n/messages';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import { resolvedLocale } from '$lib/stores/locale';

	let lang = $derived($resolvedLocale);
	let title = $derived(translate(lang, 'legal.requisitesTitle'));
	let identity = $derived(legalIdentity());

	let rows = $derived([
		[translate(lang, 'legal.nameLabel'), identity.name],
		[translate(lang, 'legal.innLabel'), identity.inn],
		[translate(lang, 'legal.ogrnLabel'), identity.ogrn],
		[translate(lang, 'legal.addressLabel'), identity.address],
		[translate(lang, 'legal.emailLabel'), identity.email]
	]);
	/** Filled fields stay in the table; missing ones collapse into one quiet line. */
	let filled = $derived(rows.filter(([, value]) => value !== REQUISITES_PLACEHOLDER));
	let missing = $derived(
		rows
			.filter(([, value]) => value === REQUISITES_PLACEHOLDER)
			.map(([label]) => label)
	);
</script>

<SeoHead
	titleKey="legal.requisitesTitle"
	description={translate(lang, 'legal.requisitesLead')}
	path="/legal/requisites"
/>

<div class="content-page content-page--narrow privacy-page">
	<ScreenHeader {title} backHref="/terms" />

	<p class="privacy-page__lead">{translate(lang, 'legal.requisitesLead')}</p>

	<dl class="privacy-page__body panel requisites">
		{#each filled as [label, value] (label)}
			<div class="requisites__row">
				<dt class="requisites__label">{label}</dt>
				<dd class="requisites__value">{value}</dd>
			</div>
		{/each}
		{#if missing.length > 0}
			<div class="requisites__missing">
				{translate(
					lang,
					missing.length > 1 ? 'legal.requisitesMissingMany' : 'legal.requisitesMissingOne',
					{ list: missing.join(', ') }
				)}
			</div>
		{/if}
	</dl>

	<p class="privacy-page__lead">{translate(lang, 'legal.requisitesNote')}</p>

	<WhatsNewSheet class="privacy-page__version" />
</div>

<style>
	.requisites {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		margin-bottom: 1rem;
	}

	.requisites__row {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.requisites__label {
		margin: 0;
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.02em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.requisites__value {
		margin: 0;
		font-size: 0.9375rem;
		line-height: 1.4;
		color: var(--color-text);
		overflow-wrap: anywhere;
	}

	.requisites__missing {
		margin: 0;
		padding-top: 0.75rem;
		border-top: 1px solid color-mix(in srgb, var(--color-border) 82%, transparent);
		font-size: 0.8125rem;
		line-height: 1.4;
		color: var(--color-muted);
	}
</style>
