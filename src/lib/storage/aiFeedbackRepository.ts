/**
 * Local mirror of the athlete's plan feedback, plus a fire-and-forget POST to
 * the server sink. The local copy keeps the report readable on a self-host
 * without Supabase, and survives offline.
 */
import { browser } from '$app/environment';
import {
	appendFeedback,
	normalizeFeedback,
	readFeedbackList,
	type AiFeedbackEvent,
	type AiFeedbackVerdict
} from '$lib/domain/aiFeedback';
import { aiFetch } from '$lib/api/aiClient';

const KEY = 'repdraft:ai-feedback:v1';

export function listAiFeedback(): AiFeedbackEvent[] {
	if (!browser) return [];
	try {
		return readFeedbackList(localStorage.getItem(KEY));
	} catch {
		return [];
	}
}

function remember(event: AiFeedbackEvent): void {
	if (!browser) return;
	try {
		localStorage.setItem(KEY, JSON.stringify(appendFeedback(listAiFeedback(), event)));
	} catch {
		/* quota / private mode */
	}
}

export async function submitAiFeedback(input: {
	traceId: string;
	promptId: string;
	verdict: AiFeedbackVerdict | null;
	kept?: boolean | null;
}): Promise<void> {
	const event = normalizeFeedback({
		traceId: input.traceId,
		promptId: input.promptId,
		verdict: input.verdict,
		kept: input.kept ?? null
	});
	if (!event) return;
	remember(event);
	if (!browser) return;
	try {
		await aiFetch('/api/ai/feedback', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(event)
		});
	} catch {
		/* offline: the local copy is enough */
	}
}
