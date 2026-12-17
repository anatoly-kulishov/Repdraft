<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import BackupImportAction from '$lib/components/BackupImportAction.svelte';
	import RecognizeProgramAction from '$lib/components/program/RecognizeProgramAction.svelte';
	import { AI_TODAY_HREF, BUILDER_NEW_HREF } from '$lib/domain/catalogLinks';
	import { translate } from '$lib/i18n/messages';
	import { resolvedLocale } from '$lib/stores/locale';

	let {
		preferDemo = false,
		demoBusy = false,
		onTryDemo
	}: {
		preferDemo?: boolean;
		demoBusy?: boolean;
		onTryDemo: () => void | Promise<void>;
	} = $props();

	let lang = $derived($resolvedLocale);
</script>

{#if preferDemo}
	<AppButton block disabled={demoBusy} aria-busy={demoBusy} onclick={() => void onTryDemo()}>
		{translate(lang, 'onboarding.tryDemo')}
	</AppButton>
{/if}
{#if preferDemo}
	<AppButton href={BUILDER_NEW_HREF} variant="secondary" block>
		{translate(lang, 'workouts.create')}
	</AppButton>
{:else}
	<AppButton href={BUILDER_NEW_HREF} block>
		{translate(lang, 'workouts.create')}
	</AppButton>
{/if}
<AppButton href={AI_TODAY_HREF} variant="secondary" block>
	{translate(lang, 'workouts.todaySession')}
</AppButton>
<RecognizeProgramAction variant="ghost" block />
{#if !preferDemo}
	<AppButton
		variant="secondary"
		block
		disabled={demoBusy}
		aria-busy={demoBusy}
		onclick={() => void onTryDemo()}
	>
		{translate(lang, 'onboarding.tryDemo')}
	</AppButton>
{/if}
<BackupImportAction variant="link" block class="plans-empty-restore-link" />
