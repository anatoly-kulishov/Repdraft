<script lang="ts">
	import { formatRestSec } from '$lib/i18n/format';
	import { onDestroy } from 'svelte';

	/** 250ms set stopwatch label; keeps ticks out of LiveSetPanel. */
	let { from }: { from: number } = $props();

	let now = $state(Date.now());
	const timer = setInterval(() => {
		now = Date.now();
	}, 250);

	onDestroy(() => clearInterval(timer));

	let label = $derived(formatRestSec(Math.max(0, Math.floor((now - from) / 1000))));
</script>

<span class="live-set-timer__time tabular-nums">{label}</span>
