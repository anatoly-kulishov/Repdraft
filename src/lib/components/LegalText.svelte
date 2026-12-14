<script lang="ts">
	import { linkifyLegal } from '$lib/domain/legal';

	let { text }: { text: string } = $props();
	let parts = $derived(linkifyLegal(text));
</script>

{#each parts as part}{#if part.href}<a class="privacy-page__media-link" href={part.href}>{part.text}</a>{:else}{part.text}{/if}{/each}
