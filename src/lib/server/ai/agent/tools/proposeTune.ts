import { catalogWhitelist, loadExerciseIndex } from '../../catalog';
import { tuneWorkoutPlan } from '../../tunePlan';
import type { CoachAthleteContext, CoachToolResult } from '../types';
import { proposalFromPlan } from '../validate';

export async function runProposeTune(
	brief: string,
	ctx: CoachAthleteContext
): Promise<CoachToolResult> {
	if (!ctx.plan || ctx.plan.exercises.length === 0) {
		return {
			name: 'propose_tune',
			ok: false,
			data: { error: 'No plan in athlete context', code: 'invalid_input' }
		};
	}

	const result = await tuneWorkoutPlan(
		{
			name: ctx.plan.name,
			exercises: ctx.plan.exercises.map((ex) => ({
				exerciseId: ex.exerciseId,
				sets: ex.sets,
				reps: ex.reps,
				restSec: ex.restSec
			}))
		},
		brief
	);

	if (!result.ok) {
		return {
			name: 'propose_tune',
			ok: false,
			data: { error: result.error, code: result.code }
		};
	}

	const allowed = catalogWhitelist(loadExerciseIndex());
	const { proposal, dropped } = proposalFromPlan(
		'tune',
		result.plan.name,
		result.plan.exercises,
		result.plan.summary,
		allowed
	);

	return {
		name: 'propose_tune',
		ok: proposal != null,
		data: proposal
			? {
					name: proposal.name,
					summary: proposal.summary,
					exerciseCount: proposal.exercises.length,
					exercises: proposal.exercises
				}
			: { error: 'No valid exercises after whitelist' },
		droppedUnknownIds: dropped + result.droppedUnknownIds,
		...(proposal ? { proposal } : {})
	};
}
