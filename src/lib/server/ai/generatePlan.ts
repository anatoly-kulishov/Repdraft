import { clampPlanName, sanitizeAiBrief } from '$lib/domain/inputLimits';
import {
	filterPlanToTodayShortlist,
	normalizeTodayCandidateIds,
	TODAY_CANDIDATE_MIN
} from '$lib/domain/sessionFreshness';
import type { ExerciseIndexItem, WorkoutExercise } from '$lib/domain/types';
import {
	catalogPromptLines,
	catalogWhitelist,
	desiredExerciseCountFromBrief,
	hintsFromBrief,
	loadExerciseIndex,
	slimCatalogForBrief,
	targetsFromBrief,
	exclusionsFromBrief
} from './catalog';
import { chatCompletion } from './chat';
import { resolveAiConfig, type AiProvider } from './config';
import {
	buildPlanSystemPrompt,
	PLAN_MAX_EXERCISES,
	PLAN_MIN_EXERCISES,
	SUBMIT_PLAN_FUNCTION
} from './prompts/plan';
import { PROMPTS } from './prompts/registry';
import { readModelJson } from '$lib/domain/aiJson';
import { retrieve } from './retrieve';
import { formatTemplateForPrompt } from './splitTemplates';
import { traceMeta, traceModel, type AiTraceContext } from './trace';

export type AiPlanExercise = {
	exerciseId: string;
	sets: number;
	reps: number;
	restSec: number;
};

export type AiPlan = {
	name: string;
	exercises: AiPlanExercise[];
};

export type GeneratePlanOk = {
	ok: true;
	provider: AiProvider;
	model: string;
	plan: AiPlan;
	droppedUnknownIds: number;
};

export type GeneratePlanErr = {
	ok: false;
	code: 'unavailable' | 'invalid_brief' | 'invalid_plan' | 'upstream';
	error: string;
};

export type GeneratePlanMode = 'plan' | 'today';

export type GeneratePlanOptions = {
	mode?: GeneratePlanMode;
	/** Client-built shortlist. Required for `mode: 'today'`. */
	candidateIds?: readonly string[];
};

const MIN_EXERCISES = PLAN_MIN_EXERCISES;
const MAX_EXERCISES = PLAN_MAX_EXERCISES;

const COMPOUND_PARTS = new Set(['chest', 'back', 'upper legs', 'lower legs']);

/**
 * Deterministic volume for a row the server inserts itself (coverage/padding).
 * Rotates through three plausible bands so a repaired plan still satisfies the
 * "≥3 distinct prescriptions" rule the prompt asks the model for.
 */
function prescriptionForPart(
	part: string,
	index: number
): Pick<AiPlanExercise, 'sets' | 'reps' | 'restSec'> {
	if (part === 'waist') {
		const mixes = [
			{ sets: 3, reps: 15, restSec: 45 },
			{ sets: 3, reps: 12, restSec: 45 },
			{ sets: 2, reps: 20, restSec: 30 }
		];
		return mixes[index % mixes.length];
	}
	if (COMPOUND_PARTS.has(part)) {
		const mixes = [
			{ sets: 5, reps: 6, restSec: 150 },
			{ sets: 4, reps: 8, restSec: 120 },
			{ sets: 3, reps: 10, restSec: 90 }
		];
		return mixes[index % mixes.length];
	}
	const mixes = [
		{ sets: 3, reps: 12, restSec: 60 },
		{ sets: 4, reps: 15, restSec: 75 },
		{ sets: 2, reps: 15, restSec: 45 }
	];
	return mixes[index % mixes.length];
}

/** Fine-grained catalog targets that belong to a body_part. */
const TARGET_TO_PART: Record<string, string> = {
	delts: 'shoulders',
	quads: 'upper legs',
	glutes: 'upper legs',
	calves: 'lower legs',
	abs: 'waist',
	triceps: 'upper arms',
	biceps: 'upper arms'
};

function clampInt(n: unknown, min: number, max: number, fallback: number): number {
	const v = typeof n === 'number' ? n : Number(n);
	if (!Number.isFinite(v)) return fallback;
	return Math.min(max, Math.max(min, Math.round(v)));
}

/** Exported for domain selfchecks. */
export function parsePlanPayloadDetailed(raw: unknown): { plan: AiPlan; repaired: boolean } {
	const parsed = readModelJson(raw);
	const obj = parsed.value;
	if (!obj || typeof obj !== 'object') {
		throw new Error('Plan payload is not an object');
	}
	const rec = obj as Record<string, unknown>;
	const name = clampPlanName(String(rec.name ?? '').trim());
	if (!name) throw new Error('Plan name is empty');

	const list = Array.isArray(rec.exercises) ? rec.exercises : [];
	if (!list.length) throw new Error('Plan has no exercises');

	const seen = new Set<string>();
	const exercises: AiPlanExercise[] = [];
	for (const item of list.slice(0, MAX_EXERCISES)) {
		if (!item || typeof item !== 'object') continue;
		const row = item as Record<string, unknown>;
		const exerciseId = String(row.exerciseId ?? '').trim();
		if (!exerciseId || seen.has(exerciseId)) continue;
		seen.add(exerciseId);
		exercises.push({
			exerciseId,
			sets: clampInt(row.sets, 2, 5, 3),
			reps: clampInt(row.reps, 5, 20, 10),
			restSec: clampInt(row.restSec, 30, 180, 90)
		});
	}
	if (!exercises.length) throw new Error('No valid exercises after parse');
	return { plan: { name, exercises }, repaired: parsed.repaired };
}

export function parsePlanPayload(raw: unknown): AiPlan {
	return parsePlanPayloadDetailed(raw).plan;
}

/** Drop unknown ids. Empty result is OK: caller pads from the slim catalog. */
export function filterKnownIds(plan: AiPlan, allowed: Set<string>): AiPlan {
	const kept = plan.exercises.filter((e) => allowed.has(e.exerciseId));
	return { name: plan.name, exercises: kept };
}

/** Keep only exercises whose body_part is in brief hints (when hints exist).
 *  Empty result is OK: caller pads from the zone slim catalog. */
export function filterToBodyHints(
	plan: AiPlan,
	index: ReturnType<typeof loadExerciseIndex>,
	parts: string[]
): AiPlan {
	if (!parts.length) return plan;
	const ok = new Set(
		index.filter((ex) => parts.includes(ex.body_part)).map((ex) => ex.id)
	);
	const kept = plan.exercises.filter((e) => ok.has(e.exerciseId));
	return { name: plan.name, exercises: kept };
}

/** Drop exercises whose body_part is explicitly excluded by the brief. */
export function filterExcludedParts(
	plan: AiPlan,
	index: ReturnType<typeof loadExerciseIndex>,
	exclude: readonly string[]
): AiPlan {
	if (!exclude.length) return plan;
	const byId = new Map(index.map((ex) => [ex.id, ex]));
	const kept = plan.exercises.filter((e) => {
		const part = byId.get(e.exerciseId)?.body_part;
		return !part || !exclude.includes(part);
	});
	return { name: plan.name, exercises: kept };
}

/** If the model under-delivers, pad from slim then optional fallback pool (whitelist-only).
 *  Need is capped by available pool size so tiny zones (e.g. neck) do not pull foreign ids. */
export function padToMinExercises(
	plan: AiPlan,
	slim: ReturnType<typeof slimCatalogForBrief>,
	allowed: Set<string>,
	fallback: ReturnType<typeof slimCatalogForBrief> = [],
	minCount: number = MIN_EXERCISES
): AiPlan {
	const rounded = Number.isFinite(minCount) ? Math.round(minCount) : MIN_EXERCISES;
	const targetMin = Math.min(MAX_EXERCISES, Math.max(1, rounded));
	const have = new Set(plan.exercises.map((e) => e.exerciseId));
	const exercises = [...plan.exercises];
	const pool = [...slim, ...fallback].filter((ex) => allowed.has(ex.id));
	for (const ex of pool) {
		if (exercises.length >= targetMin) break;
		if (have.has(ex.id)) continue;
		have.add(ex.id);
		/* Rotate the volume: a plan that had to be padded must still look like
		   programming, not five identical 3×10×90 rows. */
		exercises.push({
			exerciseId: ex.id,
			...prescriptionForPart(ex.body_part, exercises.length)
		});
	}
	const poolIds = new Set(pool.map((ex) => ex.id));
	for (const id of have) poolIds.add(id);
	if (exercises.length === 0) {
		throw new Error('План слишком короткий после добора: 0');
	}
	const need = Math.min(targetMin, poolIds.size);
	if (exercises.length < need) {
		throw new Error(
			`План слишком короткий после добора: ${exercises.length} (нужно ≥${need})`
		);
	}
	return { name: plan.name, exercises: exercises.slice(0, MAX_EXERCISES) };
}

/**
 * Multi-zone briefs must not collapse to one body_part (model often keeps only the first).
 * Swap from the over-represented zone; prefer target muscles when brief names them.
 */
export function ensureHintCoverage(
	plan: AiPlan,
	index: ExerciseIndexItem[],
	parts: string[],
	slim: ExerciseIndexItem[],
	allowed: Set<string>,
	targets: string[] = []
): AiPlan {
	if (parts.length < 2) return plan;
	if (index.length === 0) {
		throw new Error('ensureHintCoverage: empty catalog');
	}
	const byId = new Map(index.map((ex) => [ex.id, ex]));
	const exercises = [...plan.exercises];

	const partOf = (id: string) => byId.get(id)?.body_part ?? '';
	const presentParts = () => new Set(exercises.map((e) => partOf(e.exerciseId)).filter(Boolean));

	const pickForPart = (part: string): ExerciseIndexItem | null => {
		const used = new Set(exercises.map((e) => e.exerciseId));
		const fromPool = (pool: ExerciseIndexItem[]) =>
			pool.filter((ex) => ex.body_part === part && allowed.has(ex.id) && !used.has(ex.id));

		if (targets.length && part === 'upper arms') {
			const prefSlim = fromPool(slim).filter((ex) => targets.includes(ex.target));
			if (prefSlim.length) return prefSlim[0]!;
			const prefIndex = fromPool(index).filter((ex) => targets.includes(ex.target));
			if (prefIndex.length) return prefIndex[0]!;
		}

		const fromSlim = fromPool(slim);
		if (fromSlim.length) return fromSlim[0]!;
		const fromIndex = fromPool(index);
		return fromIndex[0] ?? null;
	};

	const countByPart = () => {
		const c = new Map<string, number>();
		for (const e of exercises) {
			const p = partOf(e.exerciseId);
			if (!p) continue;
			c.set(p, (c.get(p) ?? 0) + 1);
		}
		return c;
	};

	const placeRow = (pick: ExerciseIndexItem, preferReplacePart: string | null) => {
		const counts = countByPart();
		let overPart = preferReplacePart ?? '';
		let overCount = preferReplacePart ? (counts.get(preferReplacePart) ?? 0) : -1;
		if (!preferReplacePart) {
			for (const p of parts) {
				const n = counts.get(p) ?? 0;
				if (n > overCount) {
					overCount = n;
					overPart = p;
				}
			}
		}
		const replaceIdx =
			overPart && overCount > 1
				? exercises.map((e) => partOf(e.exerciseId)).lastIndexOf(overPart)
				: -1;
		/* A swap is a substitution, not a reset: keep the replaced row's volume so
		   coverage does not flatten the model's programming into 3×10×90. */
		const replaced = replaceIdx >= 0 ? exercises[replaceIdx] : null;
		const volume = replaced
			? { sets: replaced.sets, reps: replaced.reps, restSec: replaced.restSec }
			: prescriptionForPart(pick.body_part, exercises.length);
		const row = { exerciseId: pick.id, ...volume };
		if (replaceIdx >= 0) {
			exercises[replaceIdx] = row;
		} else if (exercises.length < MAX_EXERCISES) {
			exercises.push(row);
		} else if (exercises.length) {
			exercises[exercises.length - 1] = row;
		}
	};

	for (const part of parts) {
		if (presentParts().has(part)) continue;
		const pick = pickForPart(part);
		if (!pick) continue;
		placeRow(pick, null);
	}

	/* Named isolation muscle: at least one matching target among upper-arms rows. */
	if (targets.length && parts.includes('upper arms')) {
		const hasTarget = exercises.some((e) => {
			const ex = byId.get(e.exerciseId);
			return ex?.body_part === 'upper arms' && targets.includes(ex.target);
		});
		if (!hasTarget) {
			const pick = pickForPart('upper arms');
			if (pick && targets.includes(pick.target)) {
				const armsIdx = exercises.findIndex((e) => partOf(e.exerciseId) === 'upper arms');
				const row = { exerciseId: pick.id, sets: 3, reps: 12, restSec: 60 };
				if (armsIdx >= 0) exercises[armsIdx] = row;
				else placeRow(pick, null);
			}
		}
	}

	/* Secondary zones: aim for ≥2 slots when the pool has room (prompt rule 16). */
	const countsAfter = countByPart();
	let primary = '';
	let primaryN = -1;
	for (const p of parts) {
		const n = countsAfter.get(p) ?? 0;
		if (n > primaryN) {
			primaryN = n;
			primary = p;
		}
	}
	for (const part of parts) {
		if (part === primary) continue;
		/* Bounded: a swap can replace a row of the same part (no progress), so a
		   plain `while` can spin forever on a large catalog. */
		for (let guard = 0; guard < MAX_EXERCISES; guard += 1) {
			const countBefore = countByPart().get(part) ?? 0;
			if (countBefore >= 2) break;
			const pick = pickForPart(part);
			if (!pick) break;
			const before = exercises.map((e) => e.exerciseId).join(',');
			placeRow(pick, primary);
			const after = exercises.map((e) => e.exerciseId).join(',');
			if (before === after) break;
			if ((countByPart().get(part) ?? 0) <= countBefore) break;
		}
	}

	return { name: plan.name, exercises };
}

export function toWorkoutExercises(plan: AiPlan): WorkoutExercise[] {
	return plan.exercises.map((e) => ({
		exerciseId: e.exerciseId,
		sets: e.sets,
		reps: e.reps,
		restSec: e.restSec
	}));
}

export async function generateWorkoutPlan(
	briefRaw: string,
	trace?: AiTraceContext,
	options: GeneratePlanOptions = {}
): Promise<GeneratePlanOk | GeneratePlanErr> {
	const brief = sanitizeAiBrief(briefRaw);
	if (!brief) {
		return { ok: false, code: 'invalid_brief', error: 'Empty brief' };
	}

	const mode: GeneratePlanMode = options.mode === 'today' ? 'today' : 'plan';
	const candidateIds =
		mode === 'today' ? normalizeTodayCandidateIds(options.candidateIds ?? []) : [];
	if (mode === 'today' && candidateIds.length < TODAY_CANDIDATE_MIN) {
		return {
			ok: false,
			code: 'invalid_brief',
			error: 'Today mode needs a recovery shortlist'
		};
	}

	const cfg = resolveAiConfig();
	if (!cfg) {
		return { ok: false, code: 'unavailable', error: 'AI provider not configured' };
	}

	const index = loadExerciseIndex();
	const catalogAllowed = catalogWhitelist(index);
	const shortlist =
		mode === 'today' ? new Set(candidateIds.filter((id) => catalogAllowed.has(id))) : null;
	if (mode === 'today' && shortlist && shortlist.size < TODAY_CANDIDATE_MIN) {
		return {
			ok: false,
			code: 'invalid_plan',
			error: 'Shortlist has too few known catalog ids'
		};
	}
	const allowed = shortlist ?? catalogAllowed;

	const retrieved =
		mode === 'today'
			? {
					mode: 'regex' as const,
					exercises: index.filter((ex) => allowed.has(ex.id)),
					template: null,
					scores: []
				}
			: await retrieve(brief, index);
	traceMeta(trace, {
		provider: cfg.provider,
		model: cfg.model,
		retrieve_mode: mode === 'today' ? 'today' : retrieved.mode,
		retrieved_count: retrieved.exercises.length
	});
	const slimRaw =
		mode === 'today'
			? retrieved.exercises
			: retrieved.exercises.length
				? retrieved.exercises
				: slimCatalogForBrief(index, brief);
	const exclude = exclusionsFromBrief(brief);
	const { parts: hintedParts } = hintsFromBrief(brief);
	const parts = hintedParts.filter((part) => !exclude.includes(part));
	const targets = targetsFromBrief(brief).filter(
		(target) => !exclude.includes(TARGET_TO_PART[target] ?? '')
	);
	const wantCount = desiredExerciseCountFromBrief(brief, MIN_EXERCISES);
	const slimBase = parts.length
		? slimRaw.filter((ex) => parts.includes(ex.body_part))
		: slimRaw;
	const slim = slimBase.filter((ex) => !exclude.includes(ex.body_part));
	// Retrieval can be biased by excluded words, so fall back to a clean zone slice.
	// Today mode never widens past the client shortlist.
	const safeSlim =
		mode === 'today'
			? slim.length
				? slim
				: slimRaw.filter((ex) => !exclude.includes(ex.body_part))
			: slim.length
				? slim
				: slimCatalogForBrief(index, brief);
	if (parts.length && safeSlim.length === 0) {
		return {
			ok: false,
			code: 'invalid_plan',
			error: 'Нет упражнений каталога в запрошенной зоне'
		};
	}
	if (mode === 'today' && safeSlim.length === 0) {
		return {
			ok: false,
			code: 'invalid_plan',
			error: 'Empty today shortlist after catalog filter'
		};
	}
	const templateBlock =
		mode === 'today'
			? ''
			: retrieved.template
				? formatTemplateForPrompt(retrieved.template)
				: '';
	const system = buildPlanSystemPrompt({
		catalog: catalogPromptLines(safeSlim),
		templateBlock,
		targets,
		exclude
	});

	try {
		const modelStarted = Date.now();
		let raw: unknown;
		if (cfg.provider === 'gigachat') {
			const result = await chatCompletion(cfg, {
				messages: [
					{ role: 'system', content: system },
					{ role: 'user', content: brief }
				],
				functions: [SUBMIT_PLAN_FUNCTION],
				functionCall: { name: 'submit_plan' },
				promptId: PROMPTS.plan.id,
				promptVersion: PROMPTS.plan.version
			});
			if (!result.functionArguments) {
				traceModel(trace, { latencyMs: Date.now() - modelStarted });
				return {
					ok: false,
					code: 'upstream',
					error: 'GigaChat returned no function_call'
				};
			}
			raw = result.functionArguments;
		} else {
			let result;
			try {
				result = await chatCompletion(cfg, {
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: brief }
					],
					jsonObject: true,
					promptId: PROMPTS.plan.id,
					promptVersion: PROMPTS.plan.version
				});
			} catch {
				result = await chatCompletion(cfg, {
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: brief }
					],
					promptId: PROMPTS.plan.id,
					promptVersion: PROMPTS.plan.version
				});
			}
			raw = result.content ?? '{}';
		}
		traceModel(trace, { latencyMs: Date.now() - modelStarted });

		const parsedPlan = parsePlanPayloadDetailed(raw);
		if (parsedPlan.repaired) traceMeta(trace, { repaired: true });
		let plan = parsedPlan.plan;
		const beforeKnown = plan.exercises.length;
		plan = filterKnownIds(plan, allowed);
		let droppedUnknownIds = beforeKnown - plan.exercises.length;
		if (shortlist) {
			const strict = filterPlanToTodayShortlist(plan.exercises, shortlist);
			droppedUnknownIds += strict.dropped;
			plan = { name: plan.name, exercises: strict.kept };
			if (plan.exercises.length === 0) {
				return {
					ok: false,
					code: 'invalid_plan',
					error: 'Plan had no exercises inside the today shortlist'
				};
			}
		}
		traceMeta(trace, { dropped_unknown_ids: droppedUnknownIds });
		plan = filterExcludedParts(plan, index, exclude);
		plan = filterToBodyHints(plan, index, parts);
		const fallbackPool =
			mode === 'today'
				? []
				: parts.length
					? []
					: index.filter((ex) => !exclude.includes(ex.body_part));
		const beforePad = plan.exercises.length;
		plan = padToMinExercises(plan, safeSlim, allowed, fallbackPool, wantCount);
		traceMeta(trace, { padded: plan.exercises.length > beforePad });
		plan = ensureHintCoverage(plan, index, parts, safeSlim, allowed, targets);
		// Coverage may swap a row in; keep the exclusion contract absolute.
		plan = filterExcludedParts(plan, index, exclude);
		if (shortlist) {
			const strict = filterPlanToTodayShortlist(plan.exercises, shortlist);
			plan = { name: plan.name, exercises: strict.kept };
			if (plan.exercises.length === 0) {
				return {
					ok: false,
					code: 'invalid_plan',
					error: 'Today plan empty after shortlist validation'
				};
			}
		}
		return {
			ok: true,
			provider: cfg.provider,
			model: cfg.model,
			plan,
			droppedUnknownIds
		};
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		if (
			message.includes('whitelist') ||
			message.includes('Plan ') ||
			message.includes('parse') ||
			message.includes('зоны') ||
			message.includes('добора') ||
			message.includes('каталога')
		) {
			return { ok: false, code: 'invalid_plan', error: message };
		}
		return { ok: false, code: 'upstream', error: message };
	}
}
