import { nextWeightHint } from '$lib/domain/sessionPayoff';
import type { LoggedSet, WorkoutSession } from '$lib/domain/types';
import { catalogWhitelist, loadExerciseIndex } from '../../catalog';
import type { CoachAthleteContext, CoachToolResult } from '../types';

function toSessions(ctx: CoachAthleteContext): WorkoutSession[] {
	const raw = ctx.recentSessions ?? [];
	return raw.map((s, i) => ({
		id: `ctx-${i}`,
		planId: null,
		planName: '',
		startedAt: s.finishedAt,
		finishedAt: s.finishedAt,
		exercises: s.exercises.map((ex) => {
			const sets: LoggedSet[] = ex.sets.map((set) => ({
				weightKg: Number.isFinite(set.weightKg) ? set.weightKg : null,
				reps: Number.isFinite(set.reps) ? set.reps : null,
				completed: true
			}));
			return {
				exerciseId: ex.exerciseId,
				targetSets: sets.length,
				targetReps: sets[0]?.reps ?? 0,
				restSec: 90,
				sets
			};
		})
	}));
}

export async function runGetAthleteContext(
	ctx: CoachAthleteContext
): Promise<CoachToolResult> {
	const index = loadExerciseIndex();
	const byId = new Map(index.map((e) => [e.id, e]));
	const allowed = catalogWhitelist(index);
	const sessions = toSessions(ctx);

	const plan = ctx.plan
		? {
				name: ctx.plan.name,
				exercises: ctx.plan.exercises
					.filter((ex) => allowed.has(ex.exerciseId))
					.map((ex) => ({
						...ex,
						name: byId.get(ex.exerciseId)?.name_ru || byId.get(ex.exerciseId)?.name || ex.exerciseId
					}))
			}
		: null;

	const hintIds = new Set<string>();
	for (const ex of ctx.plan?.exercises ?? []) hintIds.add(ex.exerciseId);
	for (const s of ctx.recentSessions ?? []) {
		for (const ex of s.exercises) hintIds.add(ex.exerciseId);
	}

	const hints: Array<{ exerciseId: string; name: string; weightKg: number; kind: string }> = [];
	for (const id of [...hintIds].slice(0, 12)) {
		if (!allowed.has(id)) continue;
		const hint = nextWeightHint(sessions, id);
		if (!hint) continue;
		hints.push({
			exerciseId: id,
			name: byId.get(id)?.name_ru || byId.get(id)?.name || id,
			weightKg: hint.weightKg,
			kind: hint.kind
		});
	}

	return {
		name: 'get_athlete_context',
		ok: true,
		data: {
			hasPlan: plan != null,
			plan,
			sessionCount: sessions.length,
			hints
		}
	};
}
