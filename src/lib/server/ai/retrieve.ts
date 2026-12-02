import type { ExerciseIndexItem } from '$lib/domain/types';
import { mergeCandidates, rerankCandidates, type RankItem } from '$lib/domain/aiRanking';
import { env as privateEnv } from '$env/dynamic/private';
import { isExerciseRagConfigured } from '$lib/server/supabase/admin';
import {
	effectivePartsFromBrief,
	exclusionsFromBrief,
	hintsFromBrief,
	popularity,
	slimCatalogForBrief,
	targetsFromBrief
} from './catalog';
import { embedBrief } from './embeddings';
import { matchExercisesByEmbedding } from './matchExercises';
import { matchTemplate, type SplitTemplate } from './splitTemplates';

export const RETRIEVE_TOP_K = 40;

/** `AI_RERANK=1` enables the zone/equipment rerank after the hybrid merge. */
function rerankEnabled(): boolean {
	return /^(1|true|yes)$/i.test((privateEnv.AI_RERANK ?? '').trim());
}

export type ScoredExercise = {
	exercise: ExerciseIndexItem;
	score: number;
	source: 'cosine' | 'regex' | 'hybrid';
};

export type RetrieveResult = {
	exercises: ExerciseIndexItem[];
	template: SplitTemplate | null;
	mode: 'hybrid' | 'regex';
	scores: ScoredExercise[];
};

function majorityParts(items: ExerciseIndexItem[]): string[] {
	const counts = new Map<string, number>();
	for (const ex of items.slice(0, 20)) {
		counts.set(ex.body_part, (counts.get(ex.body_part) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([p]) => p);
}

function regexResult(
	brief: string,
	index: ExerciseIndexItem[],
	topK: number
): RetrieveResult {
	const hinted = effectivePartsFromBrief(brief);
	const regexSlim = slimCatalogForBrief(index, brief).slice(0, topK);
	const parts = hinted.length ? hinted : majorityParts(regexSlim);
	return {
		exercises: regexSlim,
		template: matchTemplate(parts, hinted),
		mode: 'regex',
		scores: regexSlim.map((exercise) => ({
			exercise,
			score: popularity(exercise) / 100,
			source: 'regex' as const
		}))
	};
}

/**
 * Hybrid retrieve: pgvector cosine ∪ regex slim.
 * Falls back to regex-only when service role / RPC / embed fails.
 */
export async function retrieve(
	brief: string,
	index: ExerciseIndexItem[],
	opts: { topK?: number } = {}
): Promise<RetrieveResult> {
	const topK = opts.topK ?? RETRIEVE_TOP_K;
	const hinted = effectivePartsFromBrief(brief);
	const regexSlim = slimCatalogForBrief(index, brief);

	if (!isExerciseRagConfigured()) {
		return regexResult(brief, index, topK);
	}

	const byId = new Map(index.map((e) => [e.id, e]));
	const rankById = new Map<string, RankItem>(
		index.map((e) => [
			e.id,
			{
				exerciseId: e.id,
				bodyPart: e.body_part,
				equipment: e.equipment,
				popularity: popularity(e),
				name: e.name_ru || e.name,
				target: e.target
			}
		])
	);
	const regexItems: RankItem[] = regexSlim.map((e) => rankById.get(e.id)!);

	try {
		const q = await embedBrief(brief);
		const matched = await matchExercisesByEmbedding(q, {
			topK,
			bodyParts: hinted.length ? hinted : undefined
		});
		if (!matched.length) {
			return regexResult(brief, index, topK);
		}
		const cosine = matched
			.filter((row) => byId.has(row.exerciseId))
			.map((row) => ({ exerciseId: row.exerciseId, similarity: row.similarity }));
		let merged = mergeCandidates(cosine, regexItems);
		if (rerankEnabled()) {
			merged = rerankCandidates(merged, rankById, {
				bodyParts: hinted,
				equipment: hintsFromBrief(brief).equipment,
				excludeParts: exclusionsFromBrief(brief),
				targets: targetsFromBrief(brief)
			});
		}
		const top = merged.slice(0, topK);
		const exercises = top
			.map((hit) => byId.get(hit.exerciseId))
			.filter((exercise): exercise is ExerciseIndexItem => Boolean(exercise));
		const parts = hinted.length ? hinted : majorityParts(exercises);
		return {
			exercises,
			template: matchTemplate(parts, hinted),
			mode: 'hybrid',
			scores: top
				.map((hit) => {
					const exercise = byId.get(hit.exerciseId);
					return exercise
						? { exercise, score: hit.score, source: hit.source }
						: null;
				})
				.filter((row): row is ScoredExercise => Boolean(row))
		};
	} catch {
		return regexResult(brief, index, topK);
	}
}

/** Sync path used when async retrieve is unnecessary (tests / offline). */
export function retrieveRegexOnly(
	brief: string,
	index: ExerciseIndexItem[],
	topK = RETRIEVE_TOP_K
): RetrieveResult {
	return regexResult(brief, index, topK);
}
