<script lang="ts">
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import type { Article } from '$lib/domain/articles';
	import { resolveArticleCoverIcon } from '$lib/domain/articles';
	import type { IconComponentProps } from 'phosphor-svelte';
	import type { Component } from 'svelte';
	import {
		BookOpen,
		ClipboardText as ClipboardList,
		Barbell as Dumbbell,
		Fire as Flame,
		ClockCounterClockwise as History,
		Books as Library,
		Play,
		Sparkle as Sparkles,
		Timer,
		ChartLineUp,
		UploadSimple,
		UsersThree,
	} from 'phosphor-svelte';

	const COVER_ICONS = {
		'book-open': BookOpen,
		timer: Timer,
		dumbbell: Dumbbell,
		play: Play,
		'clipboard-list': ClipboardList,
		library: Library,
		flame: Flame,
		history: History,
		sparkles: Sparkles,
		users: UsersThree,
		chart: ChartLineUp,
		upload: UploadSimple
	} satisfies Record<string, Component<IconComponentProps>>;

	let {
		article,
		/** Catalog image path without leading slash, e.g. `images/foo.jpg`. Detail only. */
		imagePath = null as string | null
	}: {
		article: Article;
		imagePath?: string | null;
	} = $props();

	let tone = $derived(article.coverTone ?? 'lime');
	let iconKey = $derived(resolveArticleCoverIcon(article));
	let CoverIcon = $derived(COVER_ICONS[iconKey]);
	let imageFailed = $state(false);
	let showImage = $derived(Boolean(imagePath) && !imageFailed);

	$effect(() => {
		void imagePath;
		imageFailed = false;
	});
</script>

{#if showImage && imagePath}
	<div class="article-cover article-cover--media" data-tone={tone} aria-hidden="true">
		<img
			class="article-cover__img"
			src={`/${imagePath}`}
			alt=""
			width="48"
			height="48"
			loading="lazy"
			decoding="async"
			onerror={() => {
				imageFailed = true;
			}}
		/>
	</div>
{:else}
	<div class="article-cover" data-tone={tone} aria-hidden="true">
		<LucideIcon icon={CoverIcon} size={22} class="article-cover__icon" />
	</div>
{/if}
