<script lang="ts">
	import { splitLegalMeta } from '$lib/domain/legal';
	import { CalendarBlank } from 'phosphor-svelte';

	let { text }: { text: string } = $props();
	let parts = $derived(splitLegalMeta(text));
</script>

<p class="privacy-page__updated">
	<CalendarBlank size={15} weight="regular" aria-hidden="true" />
	{#if parts}
		<span class="privacy-page__updated-label">{parts.label}</span>
		<span class="privacy-page__updated-value">{parts.value}</span>
	{:else}
		<span>{text}</span>
	{/if}
</p>
