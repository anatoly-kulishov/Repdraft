/**
 * Narrow local heads. Prefer System One (Jev) for intent; soft-fail → null.
 * Chat JSON is a fallback when System One is unavailable.
 */
import { readModelJson } from '$lib/domain/aiJson';
import { chatCompletion } from '../chat';
import { PROMPTS } from '../prompts/registry';
import { systemOneDecide } from '../systemOne';
import {
	COACH_INTENT_QUESTION_KEY,
	coachIntentQuestions,
	decideCoachIntentFromChoice
} from './decisions/coachIntent';
import { readChoiceAnswer } from './decisions/parseAnswers';
import {
	decisionMinConfidence,
	resolveDecisionConfig,
	resolveSpecialistConfig
} from './router';
import type { AgentStepLog, CoachIntent } from './types';
import { parseCoachIntent } from './validate';

const INTENT_SYSTEM = `Классифицируй сообщение атлета для тренерского ассистента Repdraft.
Верни только JSON: {"intent":"tune"|"plan"|"advise"|"search"}.
- tune: подстроить текущий план (болит, легче, акцент на зону сегодня)
- plan: собрать новый план / тренировку с нуля
- search: найти упражнение или заменить движение
- advise: вопрос без генерации плана (техника, отдых, что делать дальше)`;

async function classifyIntentViaChat(
	userText: string,
	t0: number
): Promise<{ intent: CoachIntent | null; step: AgentStepLog }> {
	const cfg = resolveSpecialistConfig('intent');
	if (!cfg) {
		return {
			intent: null,
			step: { kind: 'specialist', name: 'intent', ok: false, ms: Date.now() - t0 }
		};
	}
	try {
		const result = await chatCompletion(cfg, {
			messages: [
				{ role: 'system', content: INTENT_SYSTEM },
				{ role: 'user', content: userText.slice(0, 500) }
			],
			temperature: 0,
			jsonObject: true,
			promptId: PROMPTS.coachIntent.id,
			promptVersion: PROMPTS.coachIntent.version
		});
		const raw = result.content ?? result.functionArguments ?? '';
		const parsed = readModelJson(raw);
		const intent = parseCoachIntent(
			parsed.value && typeof parsed.value === 'object'
				? (parsed.value as { intent?: unknown }).intent
				: null
		);
		return {
			intent,
			step: {
				kind: 'specialist',
				name: 'intent',
				ok: intent != null,
				ms: Date.now() - t0
			}
		};
	} catch {
		return {
			intent: null,
			step: { kind: 'specialist', name: 'intent', ok: false, ms: Date.now() - t0 }
		};
	}
}

export async function classifyCoachIntent(
	userText: string
): Promise<{ intent: CoachIntent | null; step: AgentStepLog; confidence?: number }> {
	const t0 = Date.now();
	const decisionCfg = resolveDecisionConfig();
	const minConf = decisionMinConfidence();
	const state = userText.trim().slice(0, 500);
	if (!state) {
		return {
			intent: null,
			step: { kind: 'specialist', name: 'intent', ok: false, ms: Date.now() - t0 }
		};
	}

	if (decisionCfg) {
		try {
			const res = await systemOneDecide(decisionCfg, {
				state,
				questions: coachIntentQuestions()
			});
			const choice = readChoiceAnswer(res.answers, COACH_INTENT_QUESTION_KEY);
			const decided = decideCoachIntentFromChoice(choice, minConf);
			return {
				intent: decided.intent,
				confidence: decided.confidence,
				step: {
					kind: 'specialist',
					name: 'intent',
					ok: decided.intent != null,
					ms: Date.now() - t0
				}
			};
		} catch {
			/* System One down or old Ollama: fall through to chat JSON. */
		}
	}

	return classifyIntentViaChat(state, t0);
}
