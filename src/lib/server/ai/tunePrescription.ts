import { sanitizeAiBrief, AI_TUNE_NOTE_MAX } from '$lib/domain/inputLimits';
import { isTuneGoal, type TuneGoal } from '$lib/domain/aiTune';
import type { ExerciseIndexItem } from '$lib/domain/types';
import { isExerciseRagConfigured } from '$lib/server/supabase/admin';
import { loadExerciseIndex } from './catalog';
import { chatCompletion } from './chat';
import { resolveAiConfig, type AiProvider } from './config';
import { embed, exerciseEmbedText } from './embeddings';
import { matchExercisesByEmbedding } from './matchExercises';
import {
	buildPrescriptionSystemPrompt,
	buildPrescriptionUserPrompt,
	goalBand,
	PRESCRIPTION_LIMITS
} from './prompts/prescription';
import { PROMPTS } from './prompts/registry';
import { readModelJson } from '$lib/domain/aiJson';
import {
	matchTemplate,
	type SlotRole,
	type TemplateSlot
} from './splitTemplates';
import { traceMeta, traceModel, type AiTraceContext } from './trace';

export type { TuneGoal };
export { isTuneGoal };

export type TunePrior = {
	sets: number;
	reps: number;
	restSec: number;
	why?: string;
};

export type TuneInput = {
	exerciseId: string;
	sets?: number;
	reps?: number;
	restSec?: number;
	goal?: TuneGoal;
	note?: string;
	prior?: TunePrior;
	lang?: 'ru' | 'en';
};

export type TunePrescription = {
	sets: number;
	reps: number;
	restSec: number;
	why: string;
};

export type TuneOk = {
	ok: true;
	provider: AiProvider;
	model: string;
	prescription: TunePrescription;
};

export type TuneErr = {
	ok: false;
	code: 'unavailable' | 'invalid_input' | 'invalid_prescription' | 'upstream';
	error: string;
};

const SETS_MIN = PRESCRIPTION_LIMITS.setsMin;
const SETS_MAX = PRESCRIPTION_LIMITS.setsMax;
const REPS_MIN = PRESCRIPTION_LIMITS.repsMin;
const REPS_MAX = PRESCRIPTION_LIMITS.repsMax;
const REST_MIN = PRESCRIPTION_LIMITS.restMin;
const REST_MAX = PRESCRIPTION_LIMITS.restMax;
const PEER_TOP_K = 5;

/** Absolute clamp for sets/reps/rest (API prior + parse). */
export function clampTuneAbsolute(sets: number, reps: number, restSec: number): {
	sets: number;
	reps: number;
	restSec: number;
} {
	return {
		sets: clampInt(sets, SETS_MIN, SETS_MAX, 3),
		reps: clampInt(reps, REPS_MIN, REPS_MAX, 10),
		restSec: clampInt(restSec, REST_MIN, REST_MAX, 90)
	};
}

const SUBMIT_PRESCRIPTION_FUNCTION = {
	name: 'submit_prescription',
	description: 'Suggest sets, reps, and rest for one exercise',
	parameters: {
		type: 'object',
		properties: {
			sets: { type: 'integer', minimum: SETS_MIN, maximum: SETS_MAX },
			reps: { type: 'integer', minimum: REPS_MIN, maximum: REPS_MAX },
			restSec: { type: 'integer', minimum: REST_MIN, maximum: REST_MAX }
		},
		required: ['sets', 'reps', 'restSec']
	}
};

export type PrescriptionContext = {
	exercise: ExerciseIndexItem;
	slot: TemplateSlot | null;
	peers: ExerciseIndexItem[];
	mode: 'hybrid' | 'template';
};

function clampInt(n: unknown, min: number, max: number, fallback: number): number {
	const v = typeof n === 'number' ? n : Number(n);
	if (!Number.isFinite(v)) return fallback;
	return Math.min(max, Math.max(min, Math.round(v)));
}

/** Heuristic role for picking a template slot. */
export function guessSlotRole(ex: ExerciseIndexItem): SlotRole {
	const blob = `${ex.name} ${ex.equipment} ${ex.target}`.toLowerCase();
	// pulldown = compound vertical pull; pushdown = isolation arm extension
	if (
		/curl|extension|fly|raise|kickback|shrug|calf|crunch|plank|pushdown/.test(blob)
	) {
		return 'isolation';
	}
	if (
		/squat|deadlift|bench|row|press|pull.?up|chin.?up|pulldown|clean|snatch|hip thrust/.test(
			blob
		) &&
		/barbell|body weight|cable|leverage machine|olympic/.test(blob)
	) {
		return 'heavy_compound';
	}
	if (/pulldown/.test(blob)) {
		return 'compound';
	}
	if (
		ex.body_part === 'upper arms' ||
		ex.body_part === 'lower legs' ||
		ex.body_part === 'waist'
	) {
		return 'isolation';
	}
	return 'compound';
}

export function pickSlotForExercise(ex: ExerciseIndexItem): TemplateSlot | null {
	const template = matchTemplate([ex.body_part], [ex.body_part]);
	if (!template) return null;
	const matching = template.slots.filter((s) => s.bodyPart === ex.body_part);
	const pool = matching.length ? matching : template.slots;
	const want = guessSlotRole(ex);
	const roleHit = pool.find((s) => s.role === want);
	if (roleHit) return roleHit;
	if (want === 'heavy_compound') {
		return pool.find((s) => s.role === 'compound') ?? pool[0] ?? null;
	}
	if (want === 'isolation') {
		return pool.find((s) => s.role === 'isolation') ?? pool[0] ?? null;
	}
	return pool[0] ?? null;
}

function formatSlot(slot: TemplateSlot): string {
	const sets = slot.sets[0] === slot.sets[1] ? `${slot.sets[0]}` : `${slot.sets[0]}-${slot.sets[1]}`;
	const reps = slot.reps[0] === slot.reps[1] ? `${slot.reps[0]}` : `${slot.reps[0]}-${slot.reps[1]}`;
	const rest =
		slot.restSec[0] === slot.restSec[1]
			? `${slot.restSec[0]}`
			: `${slot.restSec[0]}-${slot.restSec[1]}`;
	return `${slot.role} @ ${slot.bodyPart}: ${sets}×${reps}, rest ${rest}s`;
}

/**
 * Peers via pgvector (embed meta text → match_exercises).
 * Empty when service role / RPC / embed unavailable.
 */
export async function findPeerExercises(
	exerciseId: string,
	index: ExerciseIndexItem[],
	topK = PEER_TOP_K
): Promise<ExerciseIndexItem[]> {
	if (!isExerciseRagConfigured()) return [];
	const byId = new Map(index.map((e) => [e.id, e]));
	const exercise = byId.get(exerciseId);
	if (!exercise) return [];

	try {
		const [vec] = await embed([exerciseEmbedText(exercise)]);
		if (!vec?.length) return [];
		const matched = await matchExercisesByEmbedding(vec, {
			topK: topK + 8,
			bodyParts: [exercise.body_part]
		});
		const out: ExerciseIndexItem[] = [];
		for (const row of matched) {
			if (row.exerciseId === exerciseId) continue;
			const peer = byId.get(row.exerciseId);
			if (!peer) continue;
			if (peer.body_part !== exercise.body_part && peer.target !== exercise.target) continue;
			out.push(peer);
			if (out.length >= topK) break;
		}
		return out;
	} catch {
		return [];
	}
}

/** Structured + optional vector peers for the tune prompt. */
export async function retrievePrescriptionContext(
	exerciseId: string,
	index: ExerciseIndexItem[] = loadExerciseIndex()
): Promise<PrescriptionContext | null> {
	const exercise = index.find((e) => e.id === exerciseId);
	if (!exercise) return null;
	const slot = pickSlotForExercise(exercise);
	const peers = await findPeerExercises(exerciseId, index);
	return {
		exercise,
		slot,
		peers,
		mode: peers.length ? 'hybrid' : 'template'
	};
}

function clampToBand(n: number, band: [number, number]): number {
	return Math.min(band[1], Math.max(band[0], n));
}

/** Pull numbers into the goal band after absolute clamp. Refreshes why. */
export function alignPrescriptionToGoal(
	p: TunePrescription,
	goal: TuneGoal,
	lang: 'ru' | 'en' = 'ru'
): TunePrescription {
	const g = isTuneGoal(goal) ? goal : 'general';
	const b = goalBand(g);
	const aligned = {
		sets: clampToBand(p.sets, b.sets),
		reps: clampToBand(p.reps, b.reps),
		restSec: clampToBand(p.restSec, b.restSec),
		why: ''
	};
	return { ...aligned, why: whyForPrescription(aligned, g, lang) };
}

/** Deterministic caption: LLM why often invents ladders / cues that contradict the numbers. */
export function whyForPrescription(
	p: Pick<TunePrescription, 'sets' | 'reps' | 'restSec'>,
	goal: TuneGoal,
	lang: 'ru' | 'en' = 'ru'
): string {
	const g = isTuneGoal(goal) ? goal : 'general';
	const nums = `${p.sets}×${p.reps}, ${p.restSec}s`;
	if (lang === 'en') {
		switch (g) {
			case 'strength':
				return `${nums}: lower reps, longer rest for strength.`;
			case 'hypertrophy':
				return `${nums}: mid reps for muscle growth.`;
			case 'endurance':
				return `${nums}: higher reps, shorter rest for endurance.`;
			case 'general':
				return `${nums}: balanced mid-range load.`;
			default: {
				const _exhaustive: never = g;
				return _exhaustive;
			}
		}
	}
	switch (g) {
		case 'strength':
			return `${nums}: меньше повторов, длиннее отдых под силу.`;
		case 'hypertrophy':
			return `${nums}: средние повторы под рост мышц.`;
		case 'endurance':
			return `${nums}: больше повторов, короче отдых под выносливость.`;
		case 'general':
			return `${nums}: сбалансированная средняя нагрузка.`;
		default: {
			const _exhaustive: never = g;
			return _exhaustive;
		}
	}
}

/** Exported for selfchecks. */
export function parsePrescriptionPayload(
	raw: unknown,
	lang: 'ru' | 'en' = 'ru',
	goal: TuneGoal = 'general'
): TunePrescription {
	return parsePrescriptionPayloadDetailed(raw, lang, goal).prescription;
}

export function parsePrescriptionPayloadDetailed(
	raw: unknown,
	lang: 'ru' | 'en' = 'ru',
	goal: TuneGoal = 'general'
): { prescription: TunePrescription; repaired: boolean } {
	const g = isTuneGoal(goal) ? goal : 'general';
	const parsed = readModelJson(raw);
	const obj = parsed.value;
	if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
		throw new Error('Prescription payload is not an object');
	}
	const rec = obj as Record<string, unknown>;
	const absolute: TunePrescription = {
		...clampTuneAbsolute(Number(rec.sets), Number(rec.reps), Number(rec.restSec)),
		why: ''
	};
	return { prescription: alignPrescriptionToGoal(absolute, g, lang), repaired: parsed.repaired };
}

export async function tunePrescription(
	input: TuneInput,
	trace?: AiTraceContext
): Promise<TuneOk | TuneErr> {
	const exerciseId = String(input.exerciseId ?? '').trim();
	if (!exerciseId) {
		return { ok: false, code: 'invalid_input', error: 'Missing exerciseId' };
	}

	const ctx = await retrievePrescriptionContext(exerciseId);
	if (!ctx) {
		return { ok: false, code: 'invalid_input', error: 'Unknown exerciseId' };
	}

	const cfg = resolveAiConfig();
	if (!cfg) {
		return { ok: false, code: 'unavailable', error: 'AI provider not configured' };
	}
	traceMeta(trace, { provider: cfg.provider, model: cfg.model });

	const lang = input.lang === 'en' ? 'en' : 'ru';
	const system = buildPrescriptionSystemPrompt(ctx, lang);
	const user = buildPrescriptionUserPrompt(input, lang);

	try {
		const modelStarted = Date.now();
		let raw: unknown;
		if (cfg.provider === 'gigachat') {
			const result = await chatCompletion(cfg, {
				messages: [
					{ role: 'system', content: system },
					{ role: 'user', content: user }
				],
				functions: [SUBMIT_PRESCRIPTION_FUNCTION],
				functionCall: { name: 'submit_prescription' },
				promptId: PROMPTS.prescription.id,
				promptVersion: PROMPTS.prescription.version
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
						{ role: 'user', content: user }
					],
					jsonObject: true,
					promptId: PROMPTS.prescription.id,
					promptVersion: PROMPTS.prescription.version
				});
			} catch {
				result = await chatCompletion(cfg, {
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: user }
					],
					promptId: PROMPTS.prescription.id,
					promptVersion: PROMPTS.prescription.version
				});
			}
			raw = result.content ?? '{}';
		}
		traceModel(trace, { latencyMs: Date.now() - modelStarted });

		const goal = input.goal && isTuneGoal(input.goal) ? input.goal : 'general';
		const parsed = parsePrescriptionPayloadDetailed(raw, lang, goal);
		if (parsed.repaired) traceMeta(trace, { repaired: true });
		return {
			ok: true,
			provider: cfg.provider,
			model: cfg.model,
			prescription: parsed.prescription
		};
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'Upstream error';
		if (msg.includes('Prescription') || msg.includes('JSON')) {
			return { ok: false, code: 'invalid_prescription', error: msg };
		}
		return { ok: false, code: 'upstream', error: msg };
	}
}
