import type { RequestHandler } from './$types';
import { normalizeFeedback } from '$lib/domain/aiFeedback';
import { createRateLimitWindow } from '$lib/domain/rateLimitWindow';
import { recordAiFeedback } from '$lib/server/ai/feedbackStore';
import { clientIp } from '$lib/server/clientIp';
import { corsJson, corsPreflight } from '$lib/server/cors';

export const OPTIONS: RequestHandler = async () => corsPreflight();

/**
 * Athlete verdict on a plan. Not behind the paywall: anyone who got a plan must
 * be able to rate it. Payload is trace id + verdict only. Per-IP window stops
 * anonymous sink flooding (process-local, same pattern as /api/feedback).
 */
const limiter = createRateLimitWindow({
	limit: 30,
	windowMs: 60 * 60 * 1000
});

export const POST: RequestHandler = async ({ request }) => {
	const ip = clientIp(request);
	const gate = limiter.hit(ip);
	if (!gate.ok) {
		const retryAfter = Math.max(1, Math.ceil(gate.retryAfterMs / 1000));
		const response = corsJson(
			{ ok: false, code: 'rate_limit', retryAfter },
			{ status: 429 }
		);
		response.headers.set('Retry-After', String(retryAfter));
		return response;
	}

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
