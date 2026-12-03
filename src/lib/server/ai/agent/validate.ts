/**
 * Guardrails for coach agent inputs and tool payloads (старший мастер).
 * Pure module - offline harness imports this without $env.
 */
import type {
	CoachAthleteContext,
	CoachChatMessage,
	CoachIntent,
	CoachPlanExercise,
	CoachProposal,
	CoachToolCall,
	CoachToolName
} from './types';

const TOOL_NAMES = new Set<CoachToolName>([
	'get_athlete_context',
	'search_exercises',
	'propose_plan',
	'propose_tune'
]);

const INTENTS = new Set<CoachIntent>(['tune', 'plan', 'advise', 'search']);

const MAX_MESSAGES = 24;
const MAX_CONTENT_CHARS = 2_000;
const MAX_EXERCISES = 16;

export function isCoachToolName(value: unknown): value is CoachToolName {
	return typeof value === 'string' && TOOL_NAMES.has(value as CoachToolName);
}

export function parseCoachIntent(raw: unknown): CoachIntent | null {
	if (typeof raw !== 'string') return null;
	const v = raw.trim().toLowerCase();
	return INTENTS.has(v as CoachIntent) ? (v as CoachIntent) : null;
}

/**
 * Cheap RU/EN heuristic when local specialists are off (prod default).
 * Prefer explicit plan/tune cues; otherwise null (let the model talk).
 */
export function inferCoachIntent(text: string, hasPlan: boolean): CoachIntent | null {
	const t = text.trim().toLowerCase();
	if (!t) return null;

	const wantsSearch =
		/(найд|замен|вместо|swap|find.*(exercise|move)|replace)/i.test(t) &&
		!/(собери|составь|сделай план|новый план|день на)/i.test(t);
	if (wantsSearch) return 'search';

	const wantsTune = /(болит|подстрой|сегодня|полегче|без нагруз|травм|tune|shoulder hurts)/i.test(
		t
	);
	if (wantsTune && hasPlan) return 'tune';

	const wantsPlan =
		/(собери|составь|сделай|новый план|день на|тренировк|full body|upper|lower|build.*(day|plan)|make.*(workout|plan))/i.test(
			t
		);
	if (wantsPlan) return 'plan';

	/* Tune request without a plan still needs a plan first. */
	if (wantsTune && !hasPlan) return 'plan';

	return null;
}

export function sanitizeMessages(raw: unknown): CoachChatMessage[] | null {
	if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) return null;
	const out: CoachChatMessage[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object') return null;
		const role = (item as { role?: unknown }).role;
		const content = (item as { content?: unknown }).content;
		if (role !== 'user' && role !== 'assistant') return null;
		if (typeof content !== 'string') return null;
		const trimmed = content.trim().slice(0, MAX_CONTENT_CHARS);
		if (!trimmed) return null;
		out.push({ role, content: trimmed });
	}
	if (out[out.length - 1]?.role !== 'user') return null;
	return out;
}

function asExercise(raw: unknown): CoachPlanExercise | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const exerciseId = typeof o.exerciseId === 'string' ? o.exerciseId.trim() : '';
	if (!exerciseId) return null;
	const sets = Number(o.sets);
	const reps = Number(o.reps);
	const restSec = Number(o.restSec);
	if (!Number.isFinite(sets) || !Number.isFinite(reps) || !Number.isFinite(restSec)) return null;
	const weightKg =
		o.weightKg == null
			? undefined
			: Number.isFinite(Number(o.weightKg))
				? Number(o.weightKg)
				: undefined;
	return {
		exerciseId,
		sets: Math.max(1, Math.min(12, Math.round(sets))),
		reps: Math.max(1, Math.min(50, Math.round(reps))),
		restSec: Math.max(0, Math.min(600, Math.round(restSec))),
		...(weightKg != null ? { weightKg } : {})
	};
}

export function sanitizeAthleteContext(raw: unknown): CoachAthleteContext {
	if (!raw || typeof raw !== 'object') return {};
	const o = raw as Record<string, unknown>;
	const ctx: CoachAthleteContext = {};

	if (o.plan && typeof o.plan === 'object') {
		const p = o.plan as Record<string, unknown>;
		const name = typeof p.name === 'string' ? p.name.trim().slice(0, 80) : 'План';
		const exercisesRaw = Array.isArray(p.exercises) ? p.exercises : [];
		const exercises: CoachPlanExercise[] = [];
		for (const row of exercisesRaw.slice(0, MAX_EXERCISES)) {
			const ex = asExercise(row);
			if (ex) exercises.push(ex);
		}
		if (exercises.length) ctx.plan = { name: name || 'План', exercises };
	}

	if (Array.isArray(o.recentSessions)) {
		const sessions = [];
		for (const s of o.recentSessions.slice(0, 5)) {
			if (!s || typeof s !== 'object') continue;
			const finishedAt =
				typeof (s as { finishedAt?: unknown }).finishedAt === 'string'
					? String((s as { finishedAt: string }).finishedAt)
					: '';
			if (!finishedAt) continue;
			const exercisesRaw = Array.isArray((s as { exercises?: unknown }).exercises)
				? ((s as { exercises: unknown[] }).exercises)
				: [];
			const exercises = [];
			for (const ex of exercisesRaw.slice(0, MAX_EXERCISES)) {
				if (!ex || typeof ex !== 'object') continue;
				const exerciseId =
					typeof (ex as { exerciseId?: unknown }).exerciseId === 'string'
						? String((ex as { exerciseId: string }).exerciseId).trim()
						: '';
				if (!exerciseId) continue;
				const setsRaw = Array.isArray((ex as { sets?: unknown }).sets)
					? ((ex as { sets: unknown[] }).sets)
					: [];
				const sets = setsRaw.slice(0, 12).flatMap((set) => {
					if (!set || typeof set !== 'object') return [];
					const weightKg = Number((set as { weightKg?: unknown }).weightKg);
					const reps = Number((set as { reps?: unknown }).reps);
					if (!Number.isFinite(weightKg) || !Number.isFinite(reps)) return [];
					return [{ weightKg, reps: Math.max(0, Math.round(reps)) }];
				});
				exercises.push({ exerciseId, sets });
			}
			sessions.push({ finishedAt, exercises });
		}
		if (sessions.length) ctx.recentSessions = sessions;
	}

	return ctx;
}

export function parseToolCall(
	name: unknown,
	argsRaw: unknown
): CoachToolCall | null {
	if (!isCoachToolName(name)) return null;
	let args: Record<string, unknown> = {};
	if (typeof argsRaw === 'string') {
		try {
			const parsed = JSON.parse(argsRaw) as unknown;
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				args = parsed as Record<string, unknown>;
			}
		} catch {
			return null;
		}
	} else if (argsRaw && typeof argsRaw === 'object' && !Array.isArray(argsRaw)) {
		args = argsRaw as Record<string, unknown>;
	} else if (argsRaw != null) {
		return null;
	}

	switch (name) {
		case 'get_athlete_context':
			return { name, arguments: {} };
		case 'search_exercises': {
			const query = typeof args.query === 'string' ? args.query.trim() : '';
			if (!query) return null;
			return { name, arguments: { query: query.slice(0, 200) } };
		}
		case 'propose_plan':
		case 'propose_tune': {
			const brief = typeof args.brief === 'string' ? args.brief.trim() : '';
			if (!brief) return null;
			return { name, arguments: { brief: brief.slice(0, 500) } };
		}
		default: {
			const _exhaustive: never = name;
			return _exhaustive;
		}
	}
}

export function filterKnownExerciseIds<T extends { exerciseId: string }>(
	rows: readonly T[],
	allowed: ReadonlySet<string>
): { kept: T[]; dropped: number } {
	const kept: T[] = [];
	let dropped = 0;
	for (const row of rows) {
		if (allowed.has(row.exerciseId)) kept.push(row);
		else dropped += 1;
	}
	return { kept, dropped };
}

export function proposalFromPlan(
	kind: CoachProposal['kind'],
	name: string,
	exercises: CoachPlanExercise[],
	summary: string,
	allowed: ReadonlySet<string>
): { proposal: CoachProposal | null; dropped: number } {
	const { kept, dropped } = filterKnownExerciseIds(exercises, allowed);
	if (!kept.length) return { proposal: null, dropped };
	return {
		proposal: {
			kind,
			name: name.trim().slice(0, 80) || 'План',
			summary: summary.trim().slice(0, 240) || '',
			exercises: kept.slice(0, MAX_EXERCISES)
		},
		dropped
	};
}

/** Offline self-check for the harness / domain guard. */
export function runCoachValidateSelfCheck(): void {
	const msgs = sanitizeMessages([
		{ role: 'user', content: 'подстрой план, болит плечо' }
	]);
	if (!msgs || msgs.length !== 1) throw new Error('sanitizeMessages basic');

	if (sanitizeMessages([{ role: 'assistant', content: 'hi' }]) != null) {
		throw new Error('sanitizeMessages must end with user');
	}

	const call = parseToolCall('search_exercises', '{"query":"жим лёжа"}');
	if (!call || call.arguments.query !== 'жим лёжа') {
		throw new Error('parseToolCall search');
	}
	if (parseToolCall('propose_plan', '{}') != null) {
		throw new Error('propose_plan requires brief');
	}
	if (parseCoachIntent('TUNE') !== 'tune') throw new Error('parseCoachIntent');
	if (
		inferCoachIntent('Собери день на спину и бицепс, 50 минут, штанга и тяга', false) !== 'plan'
	) {
		throw new Error('inferCoachIntent plan');
	}
	if (inferCoachIntent('Болит плечо, подстрой план', true) !== 'tune') {
		throw new Error('inferCoachIntent tune');
	}

	const allowed = new Set(['a', 'b']);
	const filtered = filterKnownExerciseIds(
		[
			{ exerciseId: 'a', sets: 3, reps: 8, restSec: 90 },
			{ exerciseId: 'x', sets: 3, reps: 8, restSec: 90 }
		],
		allowed
	);
	if (filtered.kept.length !== 1 || filtered.dropped !== 1) {
		throw new Error('filterKnownExerciseIds');
	}
}
