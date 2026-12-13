/**
 * Soft daily quotas for capped AI paths, per tier.
 *
 * Storage:
 * - memory Map (default / local without service role);
 * - Supabase RPC `ai_quota_*` when `SUPABASE_SERVICE_ROLE_KEY` is set
 *   (SQL: `~/.repdraft-sql/ai-daily-quota.sql`), shared across replicas.
 *
 * Two kinds × two tiers:
 * - text: plan / smart tune / builder tune / coach;
 * - recognize: photo vision. Excel/CSV is local and free.
 *
 * Env (optional): `AI_PLAN_DAILY_LIMIT` (Pro text, default 10),
 * `AI_FREE_PLAN_DAILY_LIMIT` (default 3), `AI_RECOGNIZE_DAILY_LIMIT`
 * (Pro photo, default 4), `AI_FREE_RECOGNIZE_DAILY_LIMIT` (default 1).
 */
import { env as privateEnv } from '$env/dynamic/private';
import { requireUser } from '$lib/server/auth/requireUser';
import { clientIp } from '$lib/server/clientIp';
import { getSupabaseAdmin } from '$lib/server/supabase/admin';

export type AiTier = 'free' | 'pro';
export type AiQuotaKind = 'text' | 'recognize';

const DEFAULT_TEXT_LIMIT = 10;
const DEFAULT_FREE_TEXT_LIMIT = 3;
const DEFAULT_RECOGNIZE_LIMIT = 4;
const DEFAULT_FREE_RECOGNIZE_LIMIT = 1;

export type AiQuotaStatus = { limit: number; remaining: number; used: number };

export type AiQuotaResult =
	| { ok: true; limit: number; remaining: number; used: number }
	| { ok: false; limit: number; remaining: 0; used: number };

type Bucket = { day: string; count: number };

/** Shared counter API used by memory and Supabase backends. */
export type AiQuotaStore = {
	peek(quotaKey: string, day: string): Promise<number>;
	consume(quotaKey: string, day: string, limit: number): Promise<AiQuotaResult>;
	refund(quotaKey: string, day: string): Promise<void>;
	reset(): void;
};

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

function storageKey(kind: AiQuotaKind, tier: AiTier, key: string): string {
	return `${kind}:${tier}:${key}`;
}

function limitOf(kind: AiQuotaKind, tier: AiTier): number {
	return kind === 'text' ? aiDailyLimit(tier) : aiRecognizeDailyLimit(tier);
}

/** In-process ledger. Injectable so self-check can share one Map across two facades. */
export function createMemoryQuotaStore(): AiQuotaStore {
	const buckets = new Map<string, Bucket>();

	return {
		async peek(quotaKey, day) {
			const prev = buckets.get(quotaKey);
			return prev && prev.day === day ? prev.count : 0;
		},
		async consume(quotaKey, day, limit) {
			const prev = buckets.get(quotaKey);
			const used = prev && prev.day === day ? prev.count : 0;
			if (used >= limit) {
				return { ok: false, limit, remaining: 0, used };
			}
			const next = used + 1;
			buckets.set(quotaKey, { day, count: next });
			if (buckets.size > 4000) {
				for (const [k, b] of buckets) {
					if (b.day !== day) buckets.delete(k);
				}
			}
			return { ok: true, limit, remaining: Math.max(0, limit - next), used: next };
		},
		async refund(quotaKey, day) {
			const prev = buckets.get(quotaKey);
			if (!prev || prev.day !== day || prev.count <= 0) return;
			if (prev.count === 1) buckets.delete(quotaKey);
			else buckets.set(quotaKey, { day: prev.day, count: prev.count - 1 });
		},
		reset() {
			buckets.clear();
		}
	};
}

function createSupabaseQuotaStore(): AiQuotaStore | null {
	const admin = getSupabaseAdmin();
	if (!admin) return null;

	return {
		async peek(quotaKey, day) {
			const { data, error } = await admin.rpc('ai_quota_peek', {
				p_key: quotaKey,
				p_day: day
			});
			if (error) throw error;
			const n = typeof data === 'number' ? data : Number(data);
			return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
		},
		async consume(quotaKey, day, limit) {
			const { data, error } = await admin.rpc('ai_quota_consume', {
				p_key: quotaKey,
				p_day: day,
				p_limit: limit
			});
			if (error) throw error;
			const row = (data ?? {}) as {
				ok?: boolean;
				used?: number;
				remaining?: number;
				limit?: number;
			};
			const used = Math.max(0, Math.floor(Number(row.used) || 0));
			const lim = Math.max(0, Math.floor(Number(row.limit) || limit));
			if (row.ok) {
				return {
					ok: true,
					limit: lim,
					used,
					remaining: Math.max(0, lim - used)
				};
			}
			return { ok: false, limit: lim, remaining: 0, used };
		},
		async refund(quotaKey, day) {
			const { error } = await admin.rpc('ai_quota_refund', {
				p_key: quotaKey,
				p_day: day
			});
			if (error) throw error;
		},
		reset() {
			/* durable store: tests use memory */
		}
	};
}

const memoryStore = createMemoryQuotaStore();
let resolvedStore: AiQuotaStore | null = null;

function activeStore(): AiQuotaStore {
	if (resolvedStore) return resolvedStore;
	try {
		const remote = createSupabaseQuotaStore();
		resolvedStore = remote ?? memoryStore;
	} catch {
		resolvedStore = memoryStore;
	}
	return resolvedStore;
}

/** Tests / self-check: force a store (shared Map proves multi-replica semantics). */
export function setAiQuotaStoreForTests(store: AiQuotaStore | null): void {
	resolvedStore = store;
}

async function withStore<T>(
	run: (store: AiQuotaStore) => Promise<T>,
	fallback: (store: AiQuotaStore) => Promise<T>
): Promise<T> {
	const store = activeStore();
	try {
		return await run(store);
	} catch (err) {
		if (store === memoryStore) throw err;
		const message = err instanceof Error ? err.message : String(err);
		console.warn('ai quota: durable store failed, falling back to memory:', message.slice(0, 200));
		return fallback(memoryStore);
	}
}

async function peekKind(
	kind: AiQuotaKind,
	key: string,
	tier: AiTier,
	now = new Date()
): Promise<AiQuotaStatus> {
	const limit = limitOf(kind, tier);
	const day = utcDay(now);
	const qk = storageKey(kind, tier, key);
	const used = await withStore(
		(s) => s.peek(qk, day),
		(s) => s.peek(qk, day)
	);
	return { limit, used, remaining: Math.max(0, limit - used) };
}

async function consumeKind(
	kind: AiQuotaKind,
	key: string,
	tier: AiTier,
	now = new Date()
): Promise<AiQuotaResult> {
	const limit = limitOf(kind, tier);
	const day = utcDay(now);
	const qk = storageKey(kind, tier, key);
	return withStore(
		(s) => s.consume(qk, day, limit),
		(s) => s.consume(qk, day, limit)
	);
}

async function refundKind(
	kind: AiQuotaKind,
	key: string,
	tier: AiTier,
	now = new Date()
): Promise<void> {
	const day = utcDay(now);
	const qk = storageKey(kind, tier, key);
	await withStore(
		(s) => s.refund(qk, day),
		(s) => s.refund(qk, day)
	);
}

export function peekAiDailyQuota(key: string, tier: AiTier, now?: Date): Promise<AiQuotaStatus> {
	return peekKind('text', key, tier, now);
}

export function consumeAiDailyQuota(key: string, tier: AiTier, now?: Date): Promise<AiQuotaResult> {
	return consumeKind('text', key, tier, now);
}

export function refundAiDailyQuota(key: string, tier: AiTier, now?: Date): Promise<void> {
	return refundKind('text', key, tier, now);
}

export function peekAiRecognizeQuota(
	key: string,
	tier: AiTier,
	now?: Date
): Promise<AiQuotaStatus> {
	return peekKind('recognize', key, tier, now);
}

export function consumeAiRecognizeQuota(
	key: string,
	tier: AiTier,
	now?: Date
): Promise<AiQuotaResult> {
	return consumeKind('recognize', key, tier, now);
}

export function refundAiRecognizeQuota(key: string, tier: AiTier, now?: Date): Promise<void> {
	return refundKind('recognize', key, tier, now);
}

/** Test helper: clear memory buckets between checks. */
export function resetAiDailyQuotaForTests(): void {
	memoryStore.reset();
	setAiQuotaStoreForTests(null);
}

export async function runAiDailyQuotaSelfCheck(): Promise<void> {
	/*
	 * Always pin an in-memory store. `resetAiDailyQuotaForTests()` used to null
	 * the override, then `activeStore()` reattached to Supabase when a service
	 * role is set - leftover `test:*` rows made the first consume fail and
	 * crashed `vite dev` via an unhandled rejection.
	 */
	const isolated = createMemoryQuotaStore();
	setAiQuotaStoreForTests(isolated);
	try {
		const day = new Date('2026-06-01T12:00:00.000Z');
		const nextDay = new Date('2026-06-02T01:00:00.000Z');

		const kinds = [
			{ name: 'text' as const, limitOf: aiDailyLimit },
			{ name: 'recognize' as const, limitOf: aiRecognizeDailyLimit }
		];

		for (const kind of kinds) {
			for (const tier of ['free', 'pro'] as const) {
				const key = `test:${kind.name}:${tier}`;
				const limit = kind.limitOf(tier);
				for (let i = 0; i < limit; i++) {
					const r = await consumeKind(kind.name, key, tier, day);
					if (!r.ok) {
						throw new Error(`aiDailyQuota: ${kind.name}/${tier} should allow within limit`);
					}
				}
				if ((await peekKind(kind.name, key, tier, day)).used !== limit) {
					throw new Error(`aiDailyQuota: ${kind.name}/${tier} peek should not spend`);
				}
				if ((await consumeKind(kind.name, key, tier, day)).ok) {
					throw new Error(`aiDailyQuota: ${kind.name}/${tier} should block over limit`);
				}
				if (!(await consumeKind(kind.name, key, tier, nextDay)).ok) {
					throw new Error(`aiDailyQuota: ${kind.name}/${tier} should reset next UTC day`);
				}
				await refundKind(kind.name, key, tier, nextDay);
				if ((await peekKind(kind.name, key, tier, nextDay)).used !== 0) {
					throw new Error(`aiDailyQuota: ${kind.name}/${tier} refund should return the call`);
				}
				await refundKind(kind.name, key, tier, nextDay);
				if ((await peekKind(kind.name, key, tier, nextDay)).used !== 0) {
					throw new Error(`aiDailyQuota: ${kind.name}/${tier} refund must not go negative`);
				}
			}

			const sharedKey = `test:${kind.name}:shared`;
			await consumeKind(kind.name, sharedKey, 'free', day);
			if ((await peekKind(kind.name, sharedKey, 'pro', day)).used !== 0) {
				throw new Error(`aiDailyQuota: ${kind.name} tiers must not share a bucket`);
			}
		}

		/* Two facades, one store: models multi-replica without multiplying the limit. */
		isolated.reset();
		const shared = createMemoryQuotaStore();
		setAiQuotaStoreForTests(shared);
		const aKey = 'test:replica';
		await consumeKind('text', aKey, 'free', day);
		setAiQuotaStoreForTests(shared);
		const after = await peekKind('text', aKey, 'free', day);
		if (after.used !== 1) {
			throw new Error('aiDailyQuota: shared store should see the other replica consume');
		}
		const freeLimit = aiDailyLimit('free');
		for (let i = 1; i < freeLimit; i++) {
			if (!(await consumeKind('text', aKey, 'free', day)).ok) {
				throw new Error('aiDailyQuota: shared store should allow remaining slots');
			}
		}
		if ((await consumeKind('text', aKey, 'free', day)).ok) {
			throw new Error('aiDailyQuota: shared store must enforce one global free ceiling');
		}
	} finally {
		resetAiDailyQuotaForTests();
	}
}
