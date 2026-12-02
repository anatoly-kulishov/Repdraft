/**
 * Workout goal vocabulary, shared by the prescription prompt and the service.
 *
 * Kept in the domain so the prompt builder can import it without a cycle back
 * into the server module that calls the model.
 */

export type TuneGoal = 'strength' | 'hypertrophy' | 'endurance' | 'general';

export const TUNE_GOALS: readonly TuneGoal[] = [
	'strength',
	'hypertrophy',
	'endurance',
	'general'
];

export function isTuneGoal(v: unknown): v is TuneGoal {
	return typeof v === 'string' && (TUNE_GOALS as readonly string[]).includes(v);
}
