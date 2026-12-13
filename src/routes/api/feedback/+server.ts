import type { RequestHandler } from './$types';
import { env as publicEnv } from '$env/dynamic/public';
import {
	FEEDBACK_HONEYPOT_FIELD,
	FEEDBACK_OPENED_AT_FIELD,
	feedbackDwellOk,
	feedbackKindLabelKey,
	feedbackSpamReason,
	validateFeedback
} from '$lib/domain/feedback';
import { createRateLimitWindow } from '$lib/domain/rateLimitWindow';
import { translate } from '$lib/i18n/messages';
import { corsJson, corsPreflight } from '$lib/server/cors';
import { clientIp } from '$lib/server/clientIp';
import { feedbackFallbackEmail, feedbackMailConfig } from '$lib/server/feedback/config';
import { sendFeedbackMail } from '$lib/server/feedback/sendFeedbackMail';
import {
	turnstileSecretConfigured,
	verifyTurnstileToken
} from '$lib/server/turnstile/verify';

/** 3 messages per hour per IP: a real user never hits it, a spam loop does. */
const limiter = createRateLimitWindow({ limit: 3, windowMs: 60 * 60 * 1000 });
const BODY_LIMIT = 32_000;

function noStore(response: Response): Response {
	response.headers.set('Cache-Control', 'no-store');
	return response;
}

function originOf(value: string | undefined): string | null {
	const raw = (value ?? '').trim();
	if (!raw) return null;
	try {
		return new URL(raw).origin;
	} catch {
		return null;
	}
}

/**
 * Browsers send `Origin` on cross-site POSTs; native clients and curl usually do
 * not. Reject a foreign browser origin, keep the API open for the app.
 */
function originRejected(request: Request): boolean {
	const origin = request.headers.get('origin');
	if (!origin) return false;
	if (origin === 'null') return true;
	try {
		const parsed = new URL(origin);
		if (parsed.origin === new URL(request.url).origin) return false;
		const allowed = new Set(
			[originOf(publicEnv.PUBLIC_SITE_URL), originOf(publicEnv.PUBLIC_WEB_ORIGIN)].filter(
				(value): value is string => Boolean(value)
			)
		);
		if (allowed.has(parsed.origin)) return false;
		if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return false;
		return true;
	} catch {
		return true;
	}
}

/**
 * Modern browsers send Sec-Fetch-Site on navigations/fetches. Require Origin (or
 * same-site Referer) so scripted POSTs without a browser context are harder.
 */
function browserContextRejected(request: Request): boolean {
	const secFetchSite = (request.headers.get('sec-fetch-site') ?? '').toLowerCase();
	if (!secFetchSite) return false;
	if (secFetchSite === 'same-origin' || secFetchSite === 'same-site' || secFetchSite === 'none') {
		return false;
	}
	if (secFetchSite === 'cross-site') {
		return originRejected(request) || !request.headers.get('origin');
	}
	return false;
}

export const OPTIONS: RequestHandler = async () => corsPreflight();

export const POST: RequestHandler = async ({ request }) => {
	const length = Number(request.headers.get('content-length') ?? '0');
	if (Number.isFinite(length) && length > BODY_LIMIT) {
		return noStore(corsJson({ ok: false, error: 'feedback.errorLong' }, { status: 413 }));
	}
	if (originRejected(request) || browserContextRejected(request)) {
		return noStore(corsJson({ ok: false, error: 'feedback.sendFail' }, { status: 403 }));
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return noStore(corsJson({ ok: false, error: 'feedback.errorRequired' }, { status: 400 }));
	}

	const bodyRec =
		body && typeof body === 'object' ? (body as Record<string, unknown>) : ({} as Record<string, unknown>);

	// Honeypot: a bot fills it, a human cannot see it. Pretend success.
	const honeypot = bodyRec[FEEDBACK_HONEYPOT_FIELD];
	if (typeof honeypot === 'string' && honeypot.trim()) {
		console.warn('feedback: honeypot filled, message dropped');
		return noStore(corsJson({ ok: true }));
	}

	if (!feedbackDwellOk(bodyRec[FEEDBACK_OPENED_AT_FIELD])) {
		console.warn('feedback: dwell check failed, message dropped');
		return noStore(corsJson({ ok: true }));
	}

	const validated = validateFeedback(body);
	if (!validated.ok) {
		return noStore(
			corsJson(
				{ ok: false, field: validated.field, error: validated.errorKey },
				{ status: 400 }
			)
		);
	}
	const input = validated.value;

	const spamKey = feedbackSpamReason(input.message);
	if (spamKey) {
		console.warn('feedback: spam heuristic, message dropped');
		return noStore(corsJson({ ok: true }));
	}

	const ip = clientIp(request);
	const gate = limiter.hit(ip);
	if (!gate.ok) {
		const retryAfter = Math.max(1, Math.ceil(gate.retryAfterMs / 1000));
		const response = corsJson(
			{
				ok: false,
				error: 'feedback.rateLimited',
				retryAfter,
				minutes: Math.max(1, Math.ceil(retryAfter / 60))
			},
			{ status: 429 }
		);
		response.headers.set('Retry-After', String(retryAfter));
		return noStore(response);
	}

	if (turnstileSecretConfigured()) {
		const captcha =
			typeof bodyRec.captchaToken === 'string'
				? bodyRec.captchaToken
				: typeof bodyRec.turnstileToken === 'string'
					? bodyRec.turnstileToken
					: null;
		const ok = await verifyTurnstileToken(captcha, ip);
		if (!ok) {
			return noStore(
				corsJson({ ok: false, error: 'auth.errors.captchaRequired' }, { status: 400 })
			);
		}
	}

	const cfg = feedbackMailConfig();
	if (!cfg) {
		return noStore(
			corsJson(
				{ ok: false, error: 'feedback.unavailable', email: feedbackFallbackEmail() },
				{ status: 503 }
			)
		);
	}

	const appVersion =
		String(bodyRec.appVersion ?? '')
			.replace(/[^\d.a-zA-Z-]/g, '')
			.slice(0, 24) || 'unknown';
	const origin = request.headers.get('origin');
	const kindLabel = translate(input.lang, feedbackKindLabelKey(input.kind));

	try {
		await sendFeedbackMail(
			input,
			{
				kindLabel,
				lang: input.lang,
				appVersion,
				origin: origin === null ? null : origin.slice(0, 200),
				userAgent: request.headers.get('user-agent')?.slice(0, 300) ?? null,
				sentAt: new Date()
			},
			cfg
		);
	} catch (err) {
		console.error('feedback: sendMail failed', err);
		return noStore(corsJson({ ok: false, error: 'feedback.sendFail' }, { status: 500 }));
	}

	console.info(`feedback: sent ${input.kind} (${input.message.length} chars)`);
	return noStore(corsJson({ ok: true }));
};
