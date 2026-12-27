<script lang="ts">
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import TechniqueCameraPanel from '$lib/components/TechniqueCameraPanel.svelte';
	import { translate } from '$lib/i18n/messages';
	import { resolvedLocale } from '$lib/stores/locale';

	let lang = $derived($resolvedLocale);
</script>

<SeoHead title="Проверка техники" noindex />

<div class="content-page content-page--narrow cam-lab">
	<ScreenHeader title={translate(lang, 'cameraCheck.title')} backHref="/" />
	<p class="cam-lab__hint">{translate(lang, 'cameraCheck.labHint')}</p>
	<TechniqueCameraPanel />
</div>

<style>
	.cam-lab__hint {
		margin: 0 0 12px;
		font-size: 0.875rem;
		line-height: 1.45;
		color: var(--muted-foreground);
	}
</style>
