/**
 * Coach intent as a System One (Jev) choice question.
 * Pure parse/score helpers for offline harness - no $env.
 */
import type { SystemOneChoiceAnswer } from './parseAnswers';
import type { CoachIntent } from '../types';
import { parseCoachIntent } from '../validate';

export type SystemOneQuestion = {
	type: 'choice';
	instructions: string;
	criteria: Record<string, string | null>;
};

export const COACH_INTENT_QUESTION_KEY = 'intent';

export const COACH_INTENT_CRITERIA: Record<CoachIntent, string> = {
	tune: 'Подстроить текущий план на сегодня: травма, легче, акцент на зону, заменить упражнения в уже собранном плане',
	plan: 'Собрать новый план или тренировку с нуля по зонам, времени и оборудованию',
	search: 'Найти упражнение, заменить движение, спросить про конкретное упражнение из каталога',
	advise: 'Вопрос без генерации плана: техника, отдых, что делать дальше, общий совет'
};

export function coachIntentQuestions(): Record<string, SystemOneQuestion> {
	return {
		[COACH_INTENT_QUESTION_KEY]: {
			type: 'choice',
			instructions:
				'Какое намерение у сообщения атлета для тренерского ассистента дневника тренировок Repdraft?',
			criteria: { ...COACH_INTENT_CRITERIA }
		}
	};
}

export type CoachIntentDecision = {
	intent: CoachIntent | null;
	confidence: number;
	probabilities: Record<string, number>;
};

/** Accept a recorded or live System One choice answer. */
export function decideCoachIntentFromChoice(
	answer: SystemOneChoiceAnswer | null,
	minConfidence: number
): CoachIntentDecision {
	if (!answer) {
		return { intent: null, confidence: 0, probabilities: {} };
	}
	const intent = parseCoachIntent(answer.choice);
	const confidence = Number.isFinite(answer.confidence) ? answer.confidence : 0;
	if (!intent || confidence < minConfidence) {
		return {
			intent: null,
			confidence,
			probabilities: answer.probabilities ?? {}
		};
	}
	return {
		intent,
		confidence,
		probabilities: answer.probabilities ?? {}
	};
}

/** Offline self-check. */
export function runCoachIntentDecisionSelfCheck(): void {
	const ok = decideCoachIntentFromChoice(
		{
			type: 'choice',
			choice: 'tune',
			probabilities: { tune: 0.9, plan: 0.05, search: 0.03, advise: 0.02 },
			confidence: 0.8
		},
		0.35
	);
	if (ok.intent !== 'tune') throw new Error('expect tune');

	const low = decideCoachIntentFromChoice(
		{
			type: 'choice',
			choice: 'plan',
			probabilities: { plan: 0.4, tune: 0.3, search: 0.2, advise: 0.1 },
			confidence: 0.1
		},
		0.35
	);
	if (low.intent != null) throw new Error('low confidence must null intent');

	const bad = decideCoachIntentFromChoice(
		{
			type: 'choice',
			choice: 'unknown',
			probabilities: {},
			confidence: 0.9
		},
		0.35
	);
	if (bad.intent != null) throw new Error('unknown label must null');
}
