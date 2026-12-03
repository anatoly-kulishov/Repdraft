/**
 * Structural coach-agent step log. No message text / PII - only shapes for ops.
 */
import type { AgentStepLog, CoachTurnResult } from './types';

export type CoachTurnLog = {
	ts: string;
	outcome: 'ok' | CoachTurnResult extends { ok: false; code: infer C } ? C : string;
	provider: string | null;
	model: string | null;
	steps: AgentStepLog[];
	has_proposal: boolean;
	intent: string | null;
	dropped_unknown_ids: number;
	message_count: number;
};

export function buildCoachTurnLog(input: {
	result: CoachTurnResult;
	messageCount: number;
}): CoachTurnLog {
	const { result, messageCount } = input;
	const base = {
		ts: new Date().toISOString(),
		steps: result.steps,
		message_count: messageCount
	};
	if (result.ok) {
		return {
			...base,
			outcome: 'ok',
			provider: result.provider,
			model: result.model,
			has_proposal: result.proposal != null,
			intent: result.intent,
			dropped_unknown_ids: result.droppedUnknownIds
		};
	}
	return {
		...base,
		outcome: result.code,
		provider: null,
		model: null,
		has_proposal: false,
		intent: null,
		dropped_unknown_ids: 0
	};
}

/** Console sink; never throws. */
export function emitCoachTurnLog(entry: CoachTurnLog): void {
	try {
		console.info('[ai.coach]', JSON.stringify(entry));
	} catch {
		/* ignore */
	}
}
