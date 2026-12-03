/**
 * Support ticket triage via System One (future support bot).
 * Pure labels + parse - no network, no UI.
 */
import type { SystemOneChoiceAnswer } from './parseAnswers';

export type SystemOneQuestion = {
	type: 'choice';
	instructions: string;
	criteria: Record<string, string | null>;
};

export type SupportTicketType = 'bug' | 'idea' | 'billing' | 'auth' | 'ai' | 'other';

export type SupportUrgency = 'routine' | 'soon' | 'immediate';

export const SUPPORT_TYPE_CRITERIA: Record<SupportTicketType, string> = {
	bug: 'Ошибка, падение, не сохраняется, сломан экран или данные',
	idea: 'Идея улучшения или новая функция',
	billing: 'Оплата, подписка Pro, возврат, списание',
	auth: 'Вход, регистрация, magic link, пароль, аккаунт',
	ai: 'ИИ-черновик, тренер-чат, распознавание плана, лимиты ИИ',
	other: 'Прочее, не подходит под остальные метки'
};

export const SUPPORT_URGENCY_CRITERIA: Record<SupportUrgency, string> = {
	routine: 'Нет давления по времени',
	soon: 'Неудобно, нужен ответ в ближайшие дни',
	immediate: 'Критично: нельзя тренироваться или потеряны данные / деньги'
};

export function supportTriageQuestions(): Record<string, SystemOneQuestion> {
	return {
		type: {
			type: 'choice',
			instructions: 'Какой тип обращения в поддержку Repdraft?',
			criteria: { ...SUPPORT_TYPE_CRITERIA }
		},
		urgency: {
			type: 'choice',
			instructions: 'Насколько срочно нужен ответ?',
			criteria: { ...SUPPORT_URGENCY_CRITERIA }
		}
	};
}

function parseType(raw: string): SupportTicketType | null {
	const v = raw.trim().toLowerCase();
	return v in SUPPORT_TYPE_CRITERIA ? (v as SupportTicketType) : null;
}

function parseUrgency(raw: string): SupportUrgency | null {
	const v = raw.trim().toLowerCase();
	return v in SUPPORT_URGENCY_CRITERIA ? (v as SupportUrgency) : null;
}

export type SupportTriageDecision = {
	type: SupportTicketType | null;
	urgency: SupportUrgency | null;
	typeConfidence: number;
	urgencyConfidence: number;
};

export function decideSupportTriage(input: {
	type: SystemOneChoiceAnswer | null;
	urgency: SystemOneChoiceAnswer | null;
	minConfidence: number;
}): SupportTriageDecision {
	const typeConf = input.type?.confidence ?? 0;
	const urgConf = input.urgency?.confidence ?? 0;
	const type =
		input.type && typeConf >= input.minConfidence ? parseType(input.type.choice) : null;
	const urgency =
		input.urgency && urgConf >= input.minConfidence
			? parseUrgency(input.urgency.choice)
			: null;
	return {
		type,
		urgency,
		typeConfidence: typeConf,
		urgencyConfidence: urgConf
	};
}

export function runSupportTriageSelfCheck(): void {
	const d = decideSupportTriage({
		type: {
			type: 'choice',
			choice: 'billing',
			probabilities: { billing: 0.95 },
			confidence: 0.9
		},
		urgency: {
			type: 'choice',
			choice: 'soon',
			probabilities: { soon: 0.7 },
			confidence: 0.6
		},
		minConfidence: 0.35
	});
	if (d.type !== 'billing' || d.urgency !== 'soon') {
		throw new Error('support triage self-check failed');
	}
}
