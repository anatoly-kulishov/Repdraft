<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { formatElapsedClock } from '$lib/i18n/format';

	/** 1s clock isolated from the live page tree (RN ElapsedClock parity). */
	let { startedAt }: { startedAt: string } = $props();

	let now = $state(Date.now());
	let timer: ReturnType<typeof setInterval> | null = null;

	let label = $derived.by(() => {
		const started = Date.parse(startedAt);
		const ms = Number.isFinite(started) ? now - started : 0;
		return formatElapsedClock(ms);
	});

	onMount(() => {
		timer = setInterval(() => {
			now = Date.now();
		}, 1000);
	});

	onDestroy(() => {
		if (timer != null) clearInterval(timer);
	});
</script>

<span aria-live="polite">{label}</span>
