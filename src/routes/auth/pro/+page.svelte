<script lang="ts">
	import ProBillingPanel from '$lib/components/billing/ProBillingPanel.svelte';
	import ProfileSettingsPage from '$lib/components/profile/ProfileSettingsPage.svelte';
	import { translate } from '$lib/i18n/messages';
	import { resolvedLocale } from '$lib/stores/locale';

	let lang = $derived($resolvedLocale);
</script>

<ProfileSettingsPage title={translate(lang, 'billing.title')}>
	<ProBillingPanel />
</ProfileSettingsPage>
