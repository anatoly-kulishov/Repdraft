<script lang="ts">
	import LegalText from '$lib/components/LegalText.svelte';
	import { parseLegalBody } from '$lib/domain/legal';
	import { translate } from '$lib/i18n/messages';
	import type { AppLocale } from '$lib/i18n/locale';
	import type { Snippet } from 'svelte';

	let {
		sections,
		vars = {},
		lang,
		children
	}: {
		sections: readonly (readonly [string, string])[];
		vars?: Record<string, string>;
		lang: AppLocale;
		children?: Snippet;
	} = $props();

	let rendered = $derived(
		sections.map(([titleKey, bodyKey]) => ({
			titleKey,
			blocks: parseLegalBody(translate(lang, bodyKey, vars))
		}))
	);
</script>

<div class="legal-doc">
	{#each rendered as section (section.titleKey)}
		<section class="legal-doc__section">
			<h2 class="section-title legal-doc__title">{translate(lang, section.titleKey)}</h2>
			<div class="legal-doc__body">
				{#each section.blocks as block, index (index)}
					{#if block.kind === 'clause'}
						<div class="legal-clause">
							<span class="legal-clause__num">{block.number}.</span>
							<div class="legal-clause__copy">
								<p class="legal-clause__text"><LegalText text={block.text} /></p>
								{#if block.items.length > 0}
									<ul class="legal-list">
										{#each block.items as item}
											<li><LegalText text={item} /></li>
										{/each}
									</ul>
								{/if}
							</div>
						</div>
					{:else}
						<p class="legal-clause__text"><LegalText text={block.text} /></p>
					{/if}
				{/each}
			</div>
		</section>
	{/each}
	{@render children?.()}
</div>
