/**
 * Pure System One answer readers - no Node HTTP (offline harness safe).
 */

export type SystemOneChoiceAnswer = {
	type: 'choice';
	choice: string;
	probabilities: Record<string, number>;
	confidence: number;
};

export type SystemOneNoulAnswer = {
	type: 'noul';
	noul: number;
};

export type SystemOneScoreAnswer = {
	type: 'score';
	score: number;
	probabilities?: Record<string, number>;
	confidence?: number;
};

export type SystemOneAnswer =
	| SystemOneChoiceAnswer
	| SystemOneNoulAnswer
	| SystemOneScoreAnswer;

export function readChoiceAnswer(
	answers: Record<string, SystemOneAnswer>,
	key: string
): SystemOneChoiceAnswer | null {
	const raw = answers[key];
	if (!raw || raw.type !== 'choice') return null;
	if (typeof raw.choice !== 'string' || !raw.choice) return null;
	const confidence = Number(raw.confidence);
	return {
		type: 'choice',
		choice: raw.choice,
		probabilities:
			raw.probabilities && typeof raw.probabilities === 'object' ? raw.probabilities : {},
		confidence: Number.isFinite(confidence) ? confidence : 0
	};
}
