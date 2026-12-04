<script lang="ts">
	import BottomSheet from '$lib/components/BottomSheet.svelte';
	import type { Snippet } from 'svelte';

	let {
		open = $bindable(false),
		title,
		body = undefined as string | undefined,
		variant = 'inline',
		children
	}: {
		open?: boolean;
		/** Short heading, e.g. «Как считается объём». */
		title: string;
		/** One-paragraph explanation. */
		body?: string;
		/**
		 * `inline` expands under the header (Progress / Summary / Clients).
		 * `sheet` opens a bottom sheet - prefer on sticky/fixed headers
		 * (Records / plan preview / Live / Auth).
		 */
		variant?: 'inline' | 'sheet';
		/** Extra content (lists, links) rendered under the body. */
		children?: Snippet;
	} = $props();

	const titleId = 'help-panel-sheet-title';
</script>

{#if variant === 'sheet'}
	<BottomSheet bind:open {titleId} label={title}>
		<p id={titleId} class="bottom-sheet__title">{title}</p>
		{#if body}
			<p class="bottom-sheet__hint">{body}</p>
		{/if}
		{#if children}
			<div class="help-panel help-panel--sheet-extra">
				{@render children()}
			</div>
		{/if}
	</BottomSheet>
{:else if open}
	<div class="panel help-panel" role="region" aria-label={title}>
		<p class="help-panel__title">{title}</p>
		{#if body}
			<p class="help-panel__body">{body}</p>
		{/if}
		{#if children}
			{@render children()}
		{/if}
	</div>
{/if}
