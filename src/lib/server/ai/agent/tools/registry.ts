import type { CoachAthleteContext, CoachToolCall, CoachToolResult } from '../types';
import { runGetAthleteContext } from './getAthleteContext';
import { runProposePlan } from './proposePlan';
import { runProposeTune } from './proposeTune';
import { runSearchExercises } from './searchExercises';

export async function runCoachTool(
	call: CoachToolCall,
	ctx: CoachAthleteContext
): Promise<CoachToolResult> {
	switch (call.name) {
		case 'get_athlete_context':
			return runGetAthleteContext(ctx);
		case 'search_exercises':
			return runSearchExercises(String(call.arguments.query ?? ''));
		case 'propose_plan':
			return runProposePlan(String(call.arguments.brief ?? ''));
		case 'propose_tune':
			return runProposeTune(String(call.arguments.brief ?? ''), ctx);
		default: {
			const _exhaustive: never = call.name;
			return _exhaustive;
		}
	}
}
