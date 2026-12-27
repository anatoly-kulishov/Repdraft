<script lang="ts">
	import '$lib/styles/blocks/live.css';
	import AppButton from '$lib/components/AppButton.svelte';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import TechniqueCameraPanel from '$lib/components/TechniqueCameraPanel.svelte';
	import LiveExercisePickSheet from '$lib/components/live/LiveExercisePickSheet.svelte';
	import { loadExerciseIndex } from '$lib/data/loadExercises';
	import { exerciseName } from '$lib/domain/exerciseName';
	import { formExerciseForTitle, type ExerciseId } from '$lib/domain/exerciseForm';
	import type { ExerciseIndexItem } from '$lib/domain/types';
	import { translate } from '$lib/i18n/messages';
	import { resolvedLocale } from '$lib/stores/locale';

	let lang = $derived($resolvedLocale);
	let catalog = $state<ExerciseIndexItem[]>([]);
	let catalogLoading = $state(false);
	let catalogLoaded = $state(false);
	let patternById = $state(new Map<string, ExerciseId>());
	let pickOpen = $state(false);
	let picked = $state<{ title: string; pattern: ExerciseId } | null>(null);

	function loadCatalog() {
		if (catalogLoaded || catalogLoading) return;
		catalogLoading = true;
		void loadExerciseIndex()
			.then((items) => {
				const supported: ExerciseIndexItem[] = [];
				const patterns = new Map<string, ExerciseId>();
				for (const item of items) {
					const pattern = formExerciseForTitle(exerciseName(item, lang));
					if (!pattern) continue;
					supported.push(item);
					patterns.set(item.id, pattern);
				}
				catalog = supported;
				patternById = patterns;
			})
			.catch(() => {
				catalog = [];
			})
			.finally(() => {
				catalogLoading = false;
				catalogLoaded = true;
			});
	}

	function openPicker() {
		pickOpen = true;
		loadCatalog();
	}

	function onPick(id: string) {
		const pattern = patternById.get(id);
		const item = catalog.find((ex) => ex.id === id);
		if (!pattern || !item) return;
		picked = { title: exerciseName(item, lang), pattern };
		pickOpen = false;
	}
</script>

<SeoHead title={translate(lang, 'cameraCheck.title')} noindex />

<div class="content-page content-page--narrow cam-demo">
	<ScreenHeader title={translate(lang, 'cameraCheck.title')} backHref="/" />
	<p class="cam-demo__hint">{translate(lang, 'cameraCheck.demoHint')}</p>

	{#if picked}
		<div class="cam-demo__picked">
			<span>{translate(lang, 'cameraCheck.demoPicked', { name: picked.title })}</span>
			<button type="button" class="cam-demo__change" onclick={() => (picked = null)}>
				{translate(lang, 'cameraCheck.demoChange')}
			</button>
		</div>
		{#key `${picked.pattern}:${picked.title}`}
			<TechniqueCameraPanel initialExercise={picked.pattern} showTabs={false} />
		{/key}
	{:else}
		<AppButton variant="secondary" block onclick={openPicker}>
			{translate(lang, 'cameraCheck.demoPickCatalog')}
		</AppButton>
		<div class="cam-demo__panel">
			<TechniqueCameraPanel initialExercise="press" showTabs={false} />
		</div>
	{/if}
</div>

<LiveExercisePickSheet
	open={pickOpen}
	mode="add"
	catalog={catalog}
	{lang}
	loading={catalogLoading}
	onPick={onPick}
	onDismiss={() => (pickOpen = false)}
/>

<style>
	.cam-demo__hint {
		margin: 0 0 12px;
		font-size: 0.875rem;
		line-height: 1.45;
		color: var(--muted-foreground);
	}

	.cam-demo__panel {
		margin-top: 12px;
	}

	.cam-demo__picked {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 12px;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.cam-demo__change {
		flex: none;
		padding: 6px 12px;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: transparent;
		color: var(--foreground);
		font-size: 0.8125rem;
		font-weight: 400;
		cursor: pointer;
	}
</style>
