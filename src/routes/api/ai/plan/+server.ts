import type { RequestHandler } from './$types';
import { sanitizeAiBrief } from '$lib/domain/inputLimits';
import {
	normalizeTodayCandidateIds,
	TODAY_CANDIDATE_MIN
} from '$lib/domain/sessionFreshness';
import {
	aiQuotaKey,
	aiDailyLimit,
	consumeAiDailyQuota,
	refundAiDailyQuota
} from '$lib/server/ai/aiDailyQuota';
import { aiAvailability } from '$lib/server/ai/config';
import { generateWorkoutPlan, type GeneratePlanMode } from '$lib/server/ai/generatePlan';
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
			access: aiPolicy()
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
			{ ok: false, code: 'invalid_brief', error: 'Invalid JSON body' },
			{ status: 400 }
		);
	}

	const rec = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
	const briefRaw = 'brief' in rec ? String(rec.brief ?? '') : '';
	/* Cap before auth/quota so a megabyte brief never reaches the model or the trace hash. */
	const brief = sanitizeAiBrief(briefRaw);
	if (!brief) {
		return corsJson(
			{ ok: false, code: 'invalid_brief', error: 'Brief is required' },
			{ status: 400 }
		);
	}

	const mode: GeneratePlanMode = rec.mode === 'today' ? 'today' : 'plan';
	const candidateIds = mode === 'today' ? normalizeTodayCandidateIds(rec.candidateIds) : [];
	if (mode === 'today' && candidateIds.length < TODAY_CANDIDATE_MIN) {
		return corsJson(
			{
				ok: false,
				code: 'invalid_brief',
				error: 'Today mode needs a recovery shortlist'
			},
			{ status: 400 }
		);
	}

	// Access gate before the quota and the model: no token leaves without a verified caller.
	const access = await requireAi(request);
	if (!access.ok) {
		return corsJson(
			{ ok: false, code: access.code, error: access.errorKey },
			{ status: access.status }
		);
	}

	const key = access.userId ? `u:${access.userId}` : await aiQuotaKey(request);
	const trace = startAiTrace({
		route: 'plan',
		tier: access.tier,
		brief,
		promptId: PROMPTS.plan.id,
		promptVersion: PROMPTS.plan.version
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

	const result = await generateWorkoutPlan(brief, trace, { mode, candidateIds });
	if (!result.ok) {
		/* No provider configured: the model was never asked, give the call back. */
		if (result.code === 'unavailable') await refundAiDailyQuota(key, access.tier);
		finishAiTrace(trace, result.code);
		const status =
			result.code === 'unavailable'
				? 503
				: result.code === 'invalid_brief'
					? 400
					: result.code === 'invalid_plan'
						? 422
						: 502;
		return corsJson(result, { status });
	}
	finishAiTrace(trace, 'ok');
	return corsJson({
		...result,
		remaining: quota.remaining,
		limit: quota.limit,
		traceId: trace.trace_id
	});
};
