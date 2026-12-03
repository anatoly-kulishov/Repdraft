import { catalogWhitelist, loadExerciseIndex } from '../../catalog';
import { generateWorkoutPlan } from '../../generatePlan';
import type { CoachToolResult } from '../types';
import { proposalFromPlan } from '../validate';

export async function runProposePlan(brief: string): Promise<CoachToolResult> {
	const result = await generateWorkoutPlan(brief);
	if (!result.ok) {
		return {
			name: 'propose_plan',
			ok: false,
			data: { error: result.error, code: result.code }
		};
	}

	const allowed = catalogWhitelist(loadExerciseIndex());
	const { proposal, dropped } = proposalFromPlan(
		'plan',
		result.plan.name,
		result.plan.exercises,
		'Черновик плана из каталога',
		allowed
	);

	return {
		name: 'propose_plan',
		ok: proposal != null,
		data: proposal
			? {
					name: proposal.name,
					exerciseCount: proposal.exercises.length,
					exercises: proposal.exercises
				}
			: { error: 'No valid exercises after whitelist' },
		droppedUnknownIds: dropped + result.droppedUnknownIds,
		...(proposal ? { proposal } : {})
	};
}
