/**
 * Soft daily quotas for the capped AI paths, per tier.
 * In-memory per process: good enough to curb casual abuse on warm instances;
 * not a hard global ledger across all serverless isolates.
 *
 * Two kinds x two tiers:
 * - text: plan / smart tune / builder tune, shared by three routes;
 * - recognize: photo vision, ~10x a text call. Excel/CSV is local and free.
 *
 * Free accounts keep a small taste of every AI feature; Pro raises the ceiling.
 * Env (all optional): `AI_PLAN_DAILY_LIMIT` (Pro text, default 10),
 * `AI_FREE_PLAN_DAILY_LIMIT` (default 3), `AI_RECOGNIZE_DAILY_LIMIT`
 * (Pro photo, default 4), `AI_FREE_RECOGNIZE_DAILY_LIMIT` (default 1).
 */
import { env as privateEnv } from '$env/dynamic/private';
import { requireUser } from '$lib/server/auth/requireUser';
import { clientIp } from '$lib/server/clientIp';

export type AiTier = 'free' | 'pro';

const DEFAULT_TEXT_LIMIT = 10;
const DEFAULT_FREE_TEXT_LIMIT = 3;
const DEFAULT_RECOGNIZE_LIMIT = 4;
const DEFAULT_FREE_RECOGNIZE_LIMIT = 1;

type Bucket = { day: string; count: number };

export type AiQuotaStatus = { limit: number; remaining: number; used: number };

export type AiQuotaResult =
	| { ok: true; limit: number; remaining: number; used: number }
	| { ok: false; limit: number; remaining: 0; used: number };

function utcDay(now = new Date()): string {
	return now.toISOString().slice(0, 10);
}

function limitFromEnv(name: string, fallback: number): number {
	const raw = Number((privateEnv[name] ?? '').trim());
	if (Number.isFinite(raw) && raw >= 1 && raw <= 1000) return Math.floor(raw);
	return fallback;
}

export function aiDailyLimit(tier: AiTier): number {
	return tier === 'free'
		? limitFromEnv('AI_FREE_PLAN_DAILY_LIMIT', DEFAULT_FREE_TEXT_LIMIT)
		: limitFromEnv('AI_PLAN_DAILY_LIMIT', DEFAULT_TEXT_LIMIT);
}

export function aiRecognizeDailyLimit(tier: AiTier): number {
	return tier === 'free'
		? limitFromEnv('AI_FREE_RECOGNIZE_DAILY_LIMIT', DEFAULT_FREE_RECOGNIZE_LIMIT)
		: limitFromEnv('AI_RECOGNIZE_DAILY_LIMIT', DEFAULT_RECOGNIZE_LIMIT);
}

/** Prefer verified user id; fall back to IP (only reachable under the open policy). */
export async function aiQuotaKey(request: Request): Promise<string> {
	const authHeader = request.headers.get('authorization') ?? request.headers.get('Authorization');
	if (authHeader?.toLowerCase().startsWith('bearer ')) {
		const gate = await requireUser(request);
		if (gate.ok) return `u:${gate.user.id}`;
	}
	return `ip:${clientIp(request)}`;
}

type Quota = {
	peek(key: string, now?: Date): AiQuotaStatus;
	consume(key: string, now?: Date): AiQuotaResult;
	refund(key: string, now?: Date): void;
	reset(): void;
};

/** ponytail: process Map; ceiling = multi-instance drift. Upgrade: Redis/Supabase counter. */
function createQuota(limitOf: () => number): Quota {
	const buckets = new Map<string, Bucket>();

	/** Read-only view, for serving a cached reply without spending a call. */
	function peek(key: string, now = new Date()): AiQuotaStatus {
		const limit = limitOf();
		const day = utcDay(now);
		const prev = buckets.get(key);
		const used = prev && prev.day === day ? prev.count : 0;
		return { limit, used, remaining: Math.max(0, limit - used) };
	}

	/**
	 * Give a call back when the model was never asked (no provider configured).
	 * Never refund `upstream`/`invalid_plan`: those happened after the provider call.
	 */
	function refund(key: string, now = new Date()): void {
		const prev = buckets.get(key);
		if (!prev || prev.day !== utcDay(now) || prev.count <= 0) return;
		if (prev.count === 1) buckets.delete(key);
		else buckets.set(key, { day: prev.day, count: prev.count - 1 });
	}

	/**
	 * Atomically check+consume one call for the day.
	 * Call only when you are about to hit the LLM.
	 */
	function consume(key: string, now = new Date()): AiQuotaResult {
		const limit = limitOf();
		const day = utcDay(now);
		const prev = buckets.get(key);
		const used = prev && prev.day === day ? prev.count : 0;
		if (used >= limit) {
			return { ok: false, limit, remaining: 0, used };
		}
		const next = used + 1;
		buckets.set(key, { day, count: next });
		/* Occasional prune of stale days (keep map small on long-lived Node). */
		if (buckets.size > 4000) {
			for (const [k, b] of buckets) {
				if (b.day !== day) buckets.delete(k);
			}
		}
		return { ok: true, limit, remaining: Math.max(0, limit - next), used: next };
	}

	return { peek, consume, refund, reset: () => buckets.clear() };
}

const textQuota: Record<AiTier, Quota> = {
	free: createQuota(() => aiDailyLimit('free')),
	pro: createQuota(() => aiDailyLimit('pro'))
};
const recognizeQuota: Record<AiTier, Quota> = {
	free: createQuota(() => aiRecognizeDailyLimit('free')),
	pro: createQuota(() => aiRecognizeDailyLimit('pro'))
};

export function peekAiDailyQuota(key: string, tier: AiTier, now?: Date): AiQuotaStatus {
	return textQuota[tier].peek(key, now);
}

export function consumeAiDailyQuota(key: string, tier: AiTier, now?: Date): AiQuotaResult {
	return textQuota[tier].consume(key, now);
}

export function refundAiDailyQuota(key: string, tier: AiTier, now?: Date): void {
	textQuota[tier].refund(key, now);
}

export function peekAiRecognizeQuota(key: string, tier: AiTier, now?: Date): AiQuotaStatus {
	return recognizeQuota[tier].peek(key, now);
}

export function consumeAiRecognizeQuota(key: string, tier: AiTier, now?: Date): AiQuotaResult {
	return recognizeQuota[tier].consume(key, now);
}

export function refundAiRecognizeQuota(key: string, tier: AiTier, now?: Date): void {
	recognizeQuota[tier].refund(key, now);
}

/** Test helper: clear buckets between checks. */
export function resetAiDailyQuotaForTests(): void {
	for (const tier of ['free', 'pro'] as const) {
		textQuota[tier].reset();
		recognizeQuota[tier].reset();
	}
}

export function runAiDailyQuotaSelfCheck(): void {
	resetAiDailyQuotaForTests();
	const day = new Date('2026-06-01T12:00:00.000Z');
	const nextDay = new Date('2026-06-02T01:00:00.000Z');

	const kinds = [
		{
			name: 'text',
			limitOf: aiDailyLimit,
			quota: {
				consume: consumeAiDailyQuota,
				peek: peekAiDailyQuota,
				refund: refundAiDailyQuota
			}
		},
		{
			name: 'recognize',
			limitOf: aiRecognizeDailyLimit,
			quota: {
				consume: consumeAiRecognizeQuota,
				peek: peekAiRecognizeQuota,
				refund: refundAiRecognizeQuota
			}
		}
	] as const;

	for (const kind of kinds) {
		for (const tier of ['free', 'pro'] as const) {
			const key = `test:${kind.name}:${tier}`;
			const limit = kind.limitOf(tier);
			for (let i = 0; i < limit; i++) {
				if (!kind.quota.consume(key, tier, day).ok) {
					throw new Error(`aiDailyQuota: ${kind.name}/${tier} should allow within limit`);
				}
			}
			if (kind.quota.peek(key, tier, day).used !== limit) {
				throw new Error(`aiDailyQuota: ${kind.name}/${tier} peek should not spend`);
			}
			if (kind.quota.consume(key, tier, day).ok) {
				throw new Error(`aiDailyQuota: ${kind.name}/${tier} should block over limit`);
			}
			if (!kind.quota.consume(key, tier, nextDay).ok) {
				throw new Error(`aiDailyQuota: ${kind.name}/${tier} should reset next UTC day`);
			}
			kind.quota.refund(key, tier, nextDay);
			if (kind.quota.peek(key, tier, nextDay).used !== 0) {
				throw new Error(`aiDailyQuota: ${kind.name}/${tier} refund should return the call`);
			}
			kind.quota.refund(key, tier, nextDay);
			if (kind.quota.peek(key, tier, nextDay).used !== 0) {
				throw new Error(`aiDailyQuota: ${kind.name}/${tier} refund must not go negative`);
			}
		}

		/* Same key, different tiers: buckets must not leak into each other. */
		const sharedKey = `test:${kind.name}:shared`;
		kind.quota.consume(sharedKey, 'free', day);
		if (kind.quota.peek(sharedKey, 'pro', day).used !== 0) {
			throw new Error(`aiDailyQuota: ${kind.name} tiers must not share a bucket`);
		}
	}

	resetAiDailyQuotaForTests();
}
