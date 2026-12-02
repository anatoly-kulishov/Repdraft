import type { RequestHandler } from './$types';
import { normalizeFeedback } from '$lib/domain/aiFeedback';
import { recordAiFeedback } from '$lib/server/ai/feedbackStore';
import { corsJson, corsPreflight } from '$lib/server/cors';

export const OPTIONS: RequestHandler = async () => corsPreflight();

/**
 * Athlete verdict on a plan. Deliberately not behind the paywall: someone who
 * was allowed to generate a plan must be able to say it was useless. The
 * payload is validated down to a trace id + verdict — no brief, no PII.
 */
export const POST: RequestHandler = async ({ request }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return corsJson({ ok: false, code: 'invalid_feedback' }, { status: 400 });
	}
	const event = normalizeFeedback(body);
	if (!event) {
		return corsJson({ ok: false, code: 'invalid_feedback' }, { status: 400 });
	}
	recordAiFeedback(event);
	return corsJson({ ok: true });
};
