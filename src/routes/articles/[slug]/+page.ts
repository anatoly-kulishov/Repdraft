import { error } from '@sveltejs/kit';
import { resolveArticleExercises } from '$lib/domain/articles';
import type { ExerciseIndexItem } from '$lib/domain/types';
import { loadArticleVariantsBySlug } from '$lib/data/loadArticles';
import { loadExerciseIndex } from '$lib/data/loadExercises';
import { PRERENDER_PUBLIC } from '$lib/seo/prerenderPublic';
import type { PageLoad } from './$types';

export const prerender = PRERENDER_PUBLIC;

export const load: PageLoad = async ({ params, fetch }) => {
	const variants = await loadArticleVariantsBySlug(params.slug, fetch);
	if (variants.length === 0) error(404, 'Not found');

	const seed = variants.find((a) => a.locale === 'ru') ?? variants[0]!;
	let relatedExercises: ExerciseIndexItem[] = [];
	if (seed.exerciseIds.length > 0) {
		try {
			const index = await loadExerciseIndex(fetch);
			const byId = new Map(index.map((ex) => [ex.id, ex] as const));
			relatedExercises = resolveArticleExercises(seed, byId);
		} catch {
			relatedExercises = [];
		}
	}

	return { variants, relatedExercises };
};
