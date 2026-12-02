/**
 * Candidate ranking for the exercise RAG: hybrid merge + a deterministic rerank.
 *
 * Pure and dependency-free so the same code runs in the server, in the offline
 * retrieval eval (`scripts/check-retrieval.mjs`) and in domain self-checks.
 *
 * Baseline (rerank off) must stay byte-for-byte stable: it is the control the
 * eval compares against. Any change to these constants is a product change and
 * needs a new eval snapshot.
 */

export type RankItem = {
	exerciseId: string;
	bodyPart: string;
	equipment: string;
	popularity: number;
	name?: string;
	target?: string;
};

export type CosineHit = {
	exerciseId: string;
	similarity: number;
};

export type RankHints = {
	bodyParts?: readonly string[];
	equipment?: readonly string[];
	excludeParts?: readonly string[];
	targets?: readonly string[];
};

export type RankSource = 'cosine' | 'regex' | 'hybrid';

export type RankedHit = {
	exerciseId: string;
	score: number;
	source: RankSource;
};

/** Baseline weights, kept as literals to mirror the pre-rerank behaviour exactly. */
const HYBRID_BOOST = 0.55;
const REGEX_BOOST = 0.5;
const POPULARITY_DIVISOR = 400;

/**
 * Rerank weights. Deliberately few and explainable: zone and equipment come from
 * the brief (the same hints the prompt gets), popularity only breaks ties, and
 * an excluded zone is a hard demotion rather than a silent drop.
 */
export const RERANK_WEIGHTS = {
	cosine: 0.55,
	zone: 0.2,
	target: 0.05,
	equipment: 0.1,
	popularity: 0.05,
	forbiddenZone: 0.5
} as const;

/**
 * Hybrid merge, identical to the historical `retrieve.ts` loop:
 * cosine hits first, regex candidates second, overlapping ids keep the max score.
 */
export function mergeCandidates(
	cosine: readonly CosineHit[],
	regex: readonly RankItem[]
): RankedHit[] {
	const scores = new Map<string, RankedHit>();
	const regexIds = new Set(regex.map((item) => item.exerciseId));

	for (const hit of cosine) {
		scores.set(hit.exerciseId, {
			exerciseId: hit.exerciseId,
			score: hit.similarity,
			source: regexIds.has(hit.exerciseId) ? 'hybrid' : 'cosine'
		});
	}

	for (const item of regex) {
		const prev = scores.get(item.exerciseId);
		if (prev) {
			prev.score = Math.max(prev.score, HYBRID_BOOST + item.popularity / POPULARITY_DIVISOR);
			prev.source = 'hybrid';
		} else {
			scores.set(item.exerciseId, {
				exerciseId: item.exerciseId,
				score: REGEX_BOOST + item.popularity / POPULARITY_DIVISOR,
				source: 'regex'
			});
		}
	}

	return [...scores.values()].sort((a, b) => b.score - a.score);
}

function equipmentMatches(item: RankItem, equipment: readonly string[]): boolean {
	if (!equipment.length) return false;
	const value = item.equipment.toLowerCase();
	return equipment.some((want) => value.includes(want.toLowerCase()));
}

function normalizedName(item: RankItem): string {
	return (item.name ?? '')
		.toLowerCase()
		.replace(/\([^)]*\)/g, ' ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

export function rerankCandidates(
	hits: readonly RankedHit[],
	byId: ReadonlyMap<string, RankItem>,
	hints: RankHints,
	weights = RERANK_WEIGHTS
): RankedHit[] {
	const zone = new Set(hints.bodyParts ?? []);
	const targets = new Set(hints.targets ?? []);
	const excluded = new Set(hints.excludeParts ?? []);
	const equipment = hints.equipment ?? [];

	const scored: RankedHit[] = [];
	for (const hit of hits) {
		const item = byId.get(hit.exerciseId);
		if (!item) continue;

		let score = weights.cosine * hit.score;
		if (zone.has(item.bodyPart)) score += weights.zone;
		if (item.target && targets.has(item.target)) score += weights.target;
		if (equipmentMatches(item, equipment)) score += weights.equipment;
		if (popularityNorm(item) > 0) score += weights.popularity * popularityNorm(item);
		if (excluded.has(item.bodyPart)) score -= weights.forbiddenZone;

		scored.push({ ...hit, score });
	}

	/* Stable tie-break: rerank score, then the baseline score, then the id. */
	return scored.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		if (b.exerciseId !== a.exerciseId) return a.exerciseId.localeCompare(b.exerciseId);
		return 0;
	});
}

function popularityNorm(item: RankItem): number {
	return Math.min(1, Math.max(0, item.popularity / 100));
}

/** Near-duplicate guard used by the catalog prompt: same name without a variant suffix. */
export function duplicateNameKey(item: RankItem): string {
	return normalizedName(item);
}

export function runAiRankingSelfCheck(): void {
	const regex: RankItem[] = [
		{ exerciseId: 'a', bodyPart: 'chest', equipment: 'barbell', popularity: 40 },
		{ exerciseId: 'b', bodyPart: 'back', equipment: 'cable', popularity: 30 }
	];
	const cosine: CosineHit[] = [
		{ exerciseId: 'a', similarity: 0.7 },
		{ exerciseId: 'c', similarity: 0.9 }
	];
	const merged = mergeCandidates(cosine, regex);
	if (merged[0]?.exerciseId !== 'c') throw new Error('aiRanking: cosine order must win');
	const a = merged.find((hit) => hit.exerciseId === 'a');
	if (!a || a.source !== 'hybrid') throw new Error('aiRanking: overlap must be hybrid');
	if (Math.abs(a.score - Math.max(0.7, 0.55 + 40 / 400)) > 1e-9) {
		throw new Error('aiRanking: hybrid score formula drifted');
	}
	const b = merged.find((hit) => hit.exerciseId === 'b');
	if (!b || b.source !== 'regex') throw new Error('aiRanking: regex-only source expected');

	const byId = new Map<string, RankItem>(
		[...regex, { exerciseId: 'c', bodyPart: 'upper legs', equipment: 'barbell', popularity: 10 }].map(
			(item) => [item.exerciseId, item]
		)
	);
	const reranked = rerankCandidates(merged, byId, {
		bodyParts: ['chest', 'back'],
		equipment: ['barbell']
	});
	if (reranked[0]?.exerciseId !== 'a') {
		throw new Error('aiRanking: zone/equipment signal must beat a wrong-zone cosine hit');
	}
	if (reranked.map((hit) => hit.exerciseId).join(',') !== 'a,c,b') {
		throw new Error('aiRanking: zone/equipment rerank order is wrong');
	}

	const forbidden = rerankCandidates(merged, byId, { excludeParts: ['upper legs'] });
	if (forbidden[forbidden.length - 1]?.exerciseId !== 'c') {
		throw new Error('aiRanking: an excluded zone must be demoted');
	}
}
