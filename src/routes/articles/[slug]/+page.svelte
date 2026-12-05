<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import ArticleCover from '$lib/components/ArticleCover.svelte';
	import { renderArticleBody } from '$lib/domain/articles';
	import { exerciseName } from '$lib/domain/exerciseName';
	import { linkWithFrom, resolveBackFrom } from '$lib/domain/navigation';
	import { withFromParam } from '$lib/domain/catalogLinks';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import { backLabelForHref } from '$lib/i18n/backLabel';
	import { translate } from '$lib/i18n/messages';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import JsonLd from '$lib/seo/JsonLd.svelte';
	import { ARTICLE_OG_HEIGHT, ARTICLE_OG_WIDTH, articleOgPath } from '$lib/seo/articleOg';
	import { buildArticleJsonLd } from '$lib/seo/jsonLd';
	import { resolveSeoLang } from '$lib/seo/seoLang';
	import { resolveSiteOrigin } from '$lib/seo/site';
	import { resolvedLocale } from '$lib/stores/locale';
	import { readSearchParam } from '$lib/navigation/urlSearchParams';
	import { page } from '$app/stores';
	import {
		armArticleCoverViewTransition,
		armedArticleCoverVtId,
		articleCoverViewTransitionName
	} from '$lib/dom/hierarchyViewTransition';

	let { data } = $props();

	let lang = $derived($resolvedLocale);
	let seoLang = $derived(resolveSeoLang($page.data.seoLocale, lang));
	let article = $derived(
		data.variants.find((a) => a.locale === lang) ??
			data.variants.find((a) => a.locale === 'ru') ??
			data.variants[0]!
	);
	let seoArticle = $derived(
		data.variants.find((a) => a.locale === seoLang) ??
			data.variants.find((a) => a.locale === 'ru') ??
			data.variants[0]!
	);
	let articlePath = $derived(`/articles/${article.slug}`);
	let backHref = $derived(resolveBackFrom(readSearchParam($page.url, 'from'), '/articles'));
	let backLabel = $derived(backLabelForHref(backHref, lang));
	let enScreenshots = $derived(new Set(data.enArticleScreenshots ?? []));
	let bodyHtml = $derived(
		renderArticleBody(article.bodyMd, {
			locale: article.locale,
			enScreenshots
		})
	);
	let relatedExercises = $derived(data.relatedExercises ?? []);
	let coverImagePath = $derived(relatedExercises[0]?.image ?? null);
	let ctaHref = $derived(withFromParam(article.ctaHref ?? '/exercises', articlePath));
	let ctaLabel = $derived(
		translate(lang, article.ctaLabelKey ?? 'articles.ctaExercises')
	);
	let tone = $derived(article.coverTone ?? 'lime');
	let siteOrigin = $derived(resolveSiteOrigin($page.url.origin));
	let articleJsonLd = $derived(buildArticleJsonLd(siteOrigin, seoArticle, seoLang));
	let coverVtName = $derived(
		$armedArticleCoverVtId === article.slug
			? articleCoverViewTransitionName(article.slug)
			: undefined
	);

	$effect(() => {
		armArticleCoverViewTransition(article.slug);
	});
</script>

<SeoHead
	title={seoArticle.title}
	description={seoArticle.excerpt}
	path={articlePath}
	ogType="article"
	image={articleOgPath(seoArticle.slug, seoLang)}
	imageWidth={ARTICLE_OG_WIDTH}
	imageHeight={ARTICLE_OG_HEIGHT}
	imageAlt={seoArticle.title}
/>
<JsonLd data={articleJsonLd} />

<article class="content-page content-page--narrow article-page pb-mobile-actions lg:pb-0">
	<ScreenHeader title={article.title} {backHref} backLabelVisible {backLabel} />

	<div class="article-page__hero panel" data-tone={tone}>
		<div class="article-page__hero-inner">
			<div class="article-page__cover-vt" style:view-transition-name={coverVtName}>
				<ArticleCover {article} imagePath={coverImagePath} />
			</div>
			<div class="article-page__hero-text">
				<p class="article-page__excerpt">{article.excerpt}</p>
			</div>
		</div>
	</div>

	<div class="article-body panel prose-article">
		{@html bodyHtml}
	</div>

	{#if relatedExercises.length > 0}
		<section class="related-rail" aria-labelledby="article-related-exercises-title">
			<h2 id="article-related-exercises-title" class="section-title mb-2">
				{translate(lang, 'articles.relatedExercisesTitle')}
			</h2>
			<ul class="related-rail__list">
				{#each relatedExercises as ex (ex.id)}
					<li>
						<a
							class="related-rail__link related-rail__link--row"
							href={linkWithFrom(`/exercise/${ex.id}`, articlePath)}
						>
							<img
								class="related-rail__thumb"
								src={`/${ex.image}`}
								alt=""
								width="48"
								height="48"
								loading="lazy"
								decoding="async"
							/>
							<span class="related-rail__title">{exerciseName(ex, lang)}</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<AppButton block href={ctaHref} class="article-page__cta">{ctaLabel}</AppButton>
</article>
