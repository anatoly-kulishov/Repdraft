import type { RequestHandler } from './$types';
import {
	aiDailyLimit,
	aiQuotaKey,
	consumeAiDailyQuota,
	refundAiDailyQuota
} from '$lib/server/ai/aiDailyQuota';
import { runCoachTurn } from '$lib/server/ai/agent/runCoachTurn';
import {
	sanitizeAthleteContext,
	sanitizeMessages
} from '$lib/server/ai/agent/validate';
import { aiAvailability } from '$lib/server/ai/config';
import { PROMPTS } from '$lib/server/ai/prompts/registry';
import { aiPolicy, requireAi } from '$lib/server/ai/requireAi';
import { finishAiTrace, startAiTrace, traceMeta } from '$lib/server/ai/trace';
import { corsJson, corsPreflight } from '$lib/server/cors';

export const OPTIONS: RequestHandler = async () => corsPreflight();

export const GET: RequestHandler = async () => {
	const status = aiAvailability();
	return corsJson(
		{
			...status,
			dailyLimit: aiDailyLimit('pro'),
			freeDailyLimit: aiDailyLimit('free'),
			access: aiPolicy(),
			agent: true
		},
		{ status: status.available ? 200 : 503 }
	);
};

export const POST: RequestHandler = async ({ request }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return corsJson(
			{ ok: false, code: 'invalid_input', error: 'Invalid JSON body' },
			{ status: 400 }
		);
	}

	const rawMessages =
		body && typeof body === 'object' && 'messages' in body
			? (body as { messages: unknown }).messages
			: null;
	const messages = sanitizeMessages(rawMessages);
	if (!messages) {
		return corsJson(
			{
				ok: false,
				code: 'invalid_input',
				error: 'messages must be a non-empty array ending with a user turn'
			},
			{ status: 400 }
		);
	}

	const context = sanitizeAthleteContext(
		body && typeof body === 'object' && 'context' in body
			? (body as { context: unknown }).context
			: {}
	);

	const access = await requireAi(request);
	if (!access.ok) {
		return corsJson(
			{ ok: false, code: access.code, error: access.errorKey },
			{ status: access.status }
		);
	}

	const lastUser = messages[messages.length - 1]?.content ?? '';
	const key = access.userId ? `u:${access.userId}` : await aiQuotaKey(request);
	const trace = startAiTrace({
		route: 'coach',
		tier: access.tier,
		brief: lastUser,
		promptId: PROMPTS.coach.id,
		promptVersion: PROMPTS.coach.version
	});
	const quota = await consumeAiDailyQuota(key, access.tier);
	traceMeta(trace, { quota_used: quota.used, quota_limit: quota.limit });
	if (!quota.ok) {
		finishAiTrace(trace, 'rate_limit');
		return corsJson(
			{
				ok: false,
				code: 'rate_limit',
				error: access.tier === 'free' ? 'aiDraft.rateLimitFree' : 'aiDraft.rateLimit',
				limit: quota.limit,
				remaining: 0,
				proUpgrade: access.tier === 'free'
			},
			{ status: 429 }
		);
	}

	const result = await runCoachTurn({ messages, context });
	if (!result.ok) {
		/* Do not burn the free daily cap on empty/broken model turns. */
		if (
			result.code === 'unavailable' ||
			result.code === 'upstream' ||
			result.code === 'max_steps'
		) {
			await refundAiDailyQuota(key, access.tier);
		}
		const outcome =
			result.code === 'invalid_input'
				? 'invalid_input'
				: result.code === 'unavailable'
					? 'unavailable'
					: 'upstream';
		finishAiTrace(trace, outcome);
		const status =
			result.code === 'unavailable' ? 503 : result.code === 'invalid_input' ? 400 : 502;
		return corsJson(
			{
				ok: false,
				code: result.code,
				error: result.error,
				steps: result.steps
			},
			{ status }
		);
	}

	traceMeta(trace, {
		provider: result.provider,
		model: result.model,
		dropped_unknown_ids: result.droppedUnknownIds
	});
	finishAiTrace(trace, 'ok');
	return corsJson({
		ok: true,
		reply: result.reply,
		intent: result.intent,
		proposal: result.proposal,
		provider: result.provider,
		model: result.model,
		steps: result.steps.length,
		droppedUnknownIds: result.droppedUnknownIds,
		remaining: quota.remaining,
		limit: quota.limit,
		traceId: trace.trace_id
	});
};
