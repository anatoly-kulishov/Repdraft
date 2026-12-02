/**
 * Athlete verdict on one generated plan.
 *
 * The event is the smallest thing that can answer two product questions:
 * "do people keep what the model wrote?" (`kept`) and "is the draft worth using?"
 * (`verdict`). It carries a trace id, not a brief: no text, no PII.
 */

export type AiFeedbackVerdict = 'up' | 'down';

export type AiFeedbackEvent = {
	traceId: string;
	promptId: string;
	/** null when the athlete applied the plan without rating it. */
	verdict: AiFeedbackVerdict | null;
	/** True when the plan was sent to the builder / session. */
	kept: boolean | null;
	createdAt: string;
};

export type AiFeedbackStats = {
	total: number;
	up: number;
	down: number;
	/** null until there is at least one thumb, so the report can say "no data". */
	thumbUpRatio: number | null;
	/** null until at least one event carries `kept`. */
	keptRate: number | null;
};

export const AI_FEEDBACK_MAX_EVENTS = 200;

const TRACE_ID = /^[a-zA-Z0-9-]{8,64}$/;
const PROMPT_ID = /^[a-z0-9._-]{1,40}$/i;

export function isAiFeedbackEvent(value: unknown): value is AiFeedbackEvent {
	if (!value || typeof value !== 'object') return false;
	const rec = value as Record<string, unknown>;
	if (typeof rec.traceId !== 'string' || !TRACE_ID.test(rec.traceId)) return false;
	if (typeof rec.promptId !== 'string' || !PROMPT_ID.test(rec.promptId)) return false;
	if (rec.verdict !== 'up' && rec.verdict !== 'down' && rec.verdict !== null) return false;
	if (rec.kept !== null && typeof rec.kept !== 'boolean') return false;
	if (typeof rec.createdAt !== 'string' || Number.isNaN(Date.parse(rec.createdAt))) return false;
	return true;
}

/**
 * Validate the wire payload and stamp the server time. Unknown fields are
 * dropped; a bad trace id or verdict is a rejection, never a guess.
 */
export function normalizeFeedback(input: unknown, now = new Date()): AiFeedbackEvent | null {
	if (!input || typeof input !== 'object') return null;
	const rec = input as Record<string, unknown>;
	const traceId = typeof rec.traceId === 'string' ? rec.traceId.trim() : '';
	const promptId = typeof rec.promptId === 'string' ? rec.promptId.trim() : '';
	if (!TRACE_ID.test(traceId) || !PROMPT_ID.test(promptId)) return null;
	if (rec.verdict !== 'up' && rec.verdict !== 'down' && rec.verdict !== null) return null;
	const kept = typeof rec.kept === 'boolean' ? rec.kept : null;
	const event: AiFeedbackEvent = {
		traceId,
		promptId,
		verdict: rec.verdict as AiFeedbackVerdict | null,
		kept,
		createdAt: now.toISOString()
	};
	return isAiFeedbackEvent(event) ? event : null;
}

/** Newest first, one row per trace (a changed mind replaces the old verdict). */
export function appendFeedback(
	list: readonly AiFeedbackEvent[],
	event: AiFeedbackEvent,
	max = AI_FEEDBACK_MAX_EVENTS
): AiFeedbackEvent[] {
	const rest = list.filter((item) => item.traceId !== event.traceId);
	return [event, ...rest].slice(0, Math.max(1, max));
}

export function readFeedbackList(raw: string | null): AiFeedbackEvent[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(isAiFeedbackEvent).slice(0, AI_FEEDBACK_MAX_EVENTS);
	} catch {
		return [];
	}
}

export function feedbackStats(events: readonly AiFeedbackEvent[]): AiFeedbackStats {
	let up = 0;
	let down = 0;
	let keptKnown = 0;
	let kept = 0;
	for (const event of events) {
		if (event.verdict === 'up') up += 1;
		else if (event.verdict === 'down') down += 1;
		if (event.kept !== null) {
			keptKnown += 1;
			if (event.kept) kept += 1;
		}
	}
	return {
		total: events.length,
		up,
		down,
		thumbUpRatio: up + down ? up / (up + down) : null,
		keptRate: keptKnown ? kept / keptKnown : null
	};
}

export function runAiFeedbackSelfCheck(): void {
	const now = new Date('2026-01-01T00:00:00.000Z');
	const valid = normalizeFeedback(
		{ traceId: 'abc-123-def', promptId: 'ai.plan', verdict: 'up', kept: true },
		now
	);
	if (!valid || valid.createdAt !== now.toISOString()) {
		throw new Error('aiFeedback: a valid event must normalize');
	}
	if (normalizeFeedback({ traceId: 'x', promptId: 'ai.plan', verdict: 'up' })) {
		throw new Error('aiFeedback: a short trace id must be rejected');
	}
	if (normalizeFeedback({ traceId: 'abc-123-def', promptId: 'ai.plan', verdict: 'meh' })) {
		throw new Error('aiFeedback: an unknown verdict must be rejected');
	}

	const older = { ...valid, verdict: 'down' as const, kept: false };
	const list = appendFeedback([older], valid);
	if (list.length !== 1 || list[0].verdict !== 'up') {
		throw new Error('aiFeedback: the latest verdict for a trace must win');
	}

	const stats = feedbackStats([
		valid,
		{ ...valid, traceId: 'abc-123-xyz', verdict: 'down', kept: false }
	]);
	if (stats.total !== 2 || stats.up !== 1 || stats.down !== 1) {
		throw new Error('aiFeedback: verdict counts drifted');
	}
	if (stats.thumbUpRatio !== 0.5 || stats.keptRate !== 0.5) {
		throw new Error('aiFeedback: ratios drifted');
	}
	if (feedbackStats([]).thumbUpRatio !== null || feedbackStats([]).keptRate !== null) {
		throw new Error('aiFeedback: empty stats must be null, not 0');
	}

	const raw = JSON.stringify([valid, { nope: true }]);
	if (readFeedbackList(raw).length !== 1) {
		throw new Error('aiFeedback: storage must drop malformed rows');
	}

	const applied = normalizeFeedback(
		{ traceId: 'abc-123-appl', promptId: 'ai.plan', verdict: null, kept: true },
		now
	);
	if (!applied) throw new Error('aiFeedback: apply-without-rating must be a valid event');
	const appliedStats = feedbackStats([applied]);
	if (appliedStats.thumbUpRatio !== null || appliedStats.keptRate !== 1) {
		throw new Error('aiFeedback: an unrated apply must count for kept, not for thumbs');
	}
}
