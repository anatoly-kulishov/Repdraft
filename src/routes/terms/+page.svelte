<script lang="ts">
	import '$lib/styles/blocks/legal.css';
	import LegalMeta from '$lib/components/LegalMeta.svelte';
	import LegalSections from '$lib/components/LegalSections.svelte';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import WhatsNewSheet from '$lib/components/WhatsNewSheet.svelte';
	import { privacyPolicyVars } from '$lib/legal/privacyOperator';
	import { translate } from '$lib/i18n/messages';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import { resolvedLocale } from '$lib/stores/locale';

	let lang = $derived($resolvedLocale);
	let title = $derived(translate(lang, 'terms.title'));
	let policyVars = $derived(privacyPolicyVars());
	let leadParagraphs = $derived(
		translate(lang, 'terms.lead')
			.split(/\n{2,}/)
			.map((paragraph) => paragraph.trim())
			.filter(Boolean)
	);

	const sections = [
		['terms.s0Title', 'terms.s0Body'],
		['terms.s1Title', 'terms.s1Body'],
		['terms.s2Title', 'terms.s2Body'],
		['terms.s3Title', 'terms.s3Body'],
		['terms.s4Title', 'terms.s4Body'],
		['terms.s5Title', 'terms.s5Body'],
		['terms.s6Title', 'terms.s6Body'],
		['terms.s7Title', 'terms.s7Body'],
		['terms.s8Title', 'terms.s8Body'],
		['terms.s9Title', 'terms.s9Body']
	] as const;
</script>

<SeoHead titleKey="terms.title" descriptionKey="seo.termsDescription" path="/terms" />

<div class="content-page content-page--narrow privacy-page">
	<ScreenHeader {title} backHref="/" />

	<header class="privacy-page__intro">
		{#if leadParagraphs.length > 0}
			<div class="privacy-page__lead">
				{#each leadParagraphs as paragraph}
					<p>{paragraph}</p>
				{/each}
			</div>
		{/if}
		<LegalMeta text={translate(lang, 'terms.updated')} />
	</header>

	<div class="privacy-page__body panel">
		<LegalSections {sections} vars={policyVars} {lang}>
			<section class="legal-doc__section">
				<h2 class="section-title legal-doc__title">
					{translate(lang, 'terms.privacyTitle')}
				</h2>
				<p class="legal-clause__text">
					{translate(lang, 'terms.privacyBody')}<a class="privacy-page__media-link" href="/privacy">{translate(lang, 'privacy.link')}</a>.
				</p>
			</section>

			<p class="privacy-page__media-links">
				<a class="privacy-page__media-link" href="/legal/requisites">
					{translate(lang, 'legal.requisitesTitle')}
				</a>
			</p>
		</LegalSections>
	</div>

	<WhatsNewSheet class="privacy-page__version" />
</div>
