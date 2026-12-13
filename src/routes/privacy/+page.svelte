<script lang="ts">
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import WhatsNewSheet from '$lib/components/WhatsNewSheet.svelte';
	import { GYM_VISUAL_TERMS_URL, GYM_VISUAL_URL } from '$lib/data/attribution';
	import { PLATEGA_OWNERSHIP_CODE, privacyPolicyVars } from '$lib/legal/privacyOperator';
	import { translate } from '$lib/i18n/messages';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import { resolvedLocale } from '$lib/stores/locale';

	let lang = $derived($resolvedLocale);
	let title = $derived(translate(lang, 'privacy.title'));
	let policyVars = $derived(privacyPolicyVars());

	const sections = [
		['privacy.s0Title', 'privacy.s0Body'],
		['privacy.s1Title', 'privacy.s1Body'],
		['privacy.s2Title', 'privacy.s2Body'],
		['privacy.s3Title', 'privacy.s3Body'],
		['privacy.s4Title', 'privacy.s4Body'],
		['privacy.s5Title', 'privacy.s5Body'],
		['privacy.s6Title', 'privacy.s6Body']
	] as const;
</script>

<SeoHead titleKey="privacy.title" descriptionKey="seo.privacyDescription" path="/privacy" />

<div class="content-page content-page--narrow privacy-page">
	<ScreenHeader {title} backHref="/" />

	<p class="privacy-page__lead">{translate(lang, 'privacy.lead')}</p>
	<p class="privacy-page__updated">{translate(lang, 'privacy.updated')}</p>

	<div class="privacy-page__body panel">
		{#each sections as [headingKey, bodyKey] (headingKey)}
			<section class="privacy-page__section">
				<h2 class="section-title">{translate(lang, headingKey)}</h2>
				<p class="privacy-page__prose">{translate(lang, bodyKey, policyVars)}</p>
			</section>
		{/each}

		<section class="privacy-page__section" aria-labelledby="privacy-support-title">
			<h2 id="privacy-support-title" class="section-title">
				{translate(lang, 'privacy.supportTitle')}
			</h2>
			<p class="privacy-page__prose">{translate(lang, 'privacy.supportBody', policyVars)}</p>
		</section>

		<section class="privacy-page__section" aria-labelledby="privacy-media-title">
			<h2 id="privacy-media-title" class="section-title">
				{translate(lang, 'privacy.s13Title')}
			</h2>
			<p>{translate(lang, 'privacy.s13Body')}</p>
			<p class="privacy-page__media-links">
				<a class="privacy-page__media-link" href={GYM_VISUAL_URL} target="_blank" rel="noreferrer">
					gymvisual.com
				</a>
				<span class="privacy-page__media-sep" aria-hidden="true">·</span>
				<a
					class="privacy-page__media-link"
					href={GYM_VISUAL_TERMS_URL}
					target="_blank"
					rel="noreferrer"
				>
					{translate(lang, 'privacy.s13TermsLink')}
				</a>
			</p>
		</section>

		<p class="privacy-page__ownership" data-platega-verify={PLATEGA_OWNERSHIP_CODE}>
			{PLATEGA_OWNERSHIP_CODE}
		</p>
	</div>

	<WhatsNewSheet class="privacy-page__version" />
</div>
