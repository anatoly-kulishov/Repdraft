/**
 * Per-call AI tracing.
 *
 * One structured record per model-backed request: route, prompt id/version,
 * latency, tokens, cache hit, quota, retrieval mode, dropped ids. Never the
 * brief text or any user content — only a length and a hash.
 *
 * Sinks:
 * - `off`      — default in development;
 * - `jsonl`    — append to `AI_TRACE_DIR` (default `data/ai-runs`), read by `npm run ai:report`;
 * - `supabase` — insert into `ai_runs` (SQL lives outside this public repo).
 *
 * Tracing must never break a request: every sink call is guarded.
 */
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { env as privateEnv } from '$env/dynamic/private';
import { getSupabaseAdmin } from '$lib/server/supabase/admin';

export type AiTraceRoute = 'plan' | 'tune' | 'tune-plan' | 'recognize-plan' | 'chat' | 'coach';
export type AiTraceTier = 'free' | 'pro';
export type AiTraceOutcome =
	| 'ok'
	| 'invalid_brief'
	| 'invalid_input'
	| 'invalid_plan'
	| 'invalid_prescription'
	| 'no_program'
	| 'upstream'
	| 'rate_limit'
	| 'unavailable';

export type AiTraceEntry = {
	ts: string;
	trace_id: string;
	route: AiTraceRoute;
	provider: string;
	model: string;
	prompt_id: string;
	prompt_version: number;
	tier: AiTraceTier;
	latency_ms: number;
	model_ms: number | null;
	tokens_in: number | null;
	tokens_out: number | null;
	cache_hit: boolean;
	quota_used: number | null;
	quota_limit: number | null;
	retrieve_mode: string | null;
	retrieved_count: number | null;
	dropped_unknown_ids: number | null;
	padded: boolean | null;
	repaired: boolean | null;
	outcome: AiTraceOutcome;
	error_code: string | null;
	brief_chars: number;
	brief_hash: string;
};

export type AiTraceContext = {
	trace_id: string;
	route: AiTraceRoute;
	tier: AiTraceTier;
	prompt_id: string;
	prompt_version: number;
	brief_chars: number;
	brief_hash: string;
	started_at: number;
	provider: string | null;
	model: string | null;
	cache_hit: boolean;
	quota_used: number | null;
	quota_limit: number | null;
	model_ms: number | null;
	tokens_in: number | null;
	tokens_out: number | null;
	retrieve_mode: string | null;
	retrieved_count: number | null;
	dropped_unknown_ids: number | null;
	padded: boolean | null;
	repaired: boolean | null;
};

type TraceSink = 'off' | 'jsonl' | 'supabase';

function flag(name: string): boolean {
	return /^(1|true|yes)$/i.test((privateEnv[name] ?? '').trim());
}

function traceSink(): TraceSink {
	const raw = (privateEnv.AI_TRACE_SINK ?? '').trim().toLowerCase();
	if (raw === 'off' || raw === 'jsonl' || raw === 'supabase') return raw;
	/* A configured file/dir is an explicit opt-in, like `AI_TRACE_FILE=...`. */
	if ((privateEnv.AI_TRACE_DIR ?? '').trim() || (privateEnv.AI_TRACE_FILE ?? '').trim()) {
		return 'jsonl';
	}
	return flag('AI_TRACE_ENABLED') ? 'jsonl' : 'off';
}

function traceDir(): string {
	const dir = (privateEnv.AI_TRACE_DIR ?? '').trim();
	return dir || 'data/ai-runs';
}

function jsonlPath(now: Date): string {
	const explicit = (privateEnv.AI_TRACE_FILE ?? '').trim();
	if (explicit) return explicit;
	return join(traceDir(), `${now.toISOString().slice(0, 10)}.jsonl`);
}

function writeJsonl(entry: AiTraceEntry, now: Date): void {
	const file = jsonlPath(now);
	mkdirSync(file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '.', { recursive: true });
	appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8');
}

function writeSupabase(entry: AiTraceEntry): void {
	const admin = getSupabaseAdmin();
	if (!admin) return;
	void (async () => {
		try {
			await admin.from('ai_runs').insert(entry);
		} catch {
			/* tracing is best-effort */
		}
	})();
}

/** Best-effort record. Never throws into the request path. */
export function recordAiRun(entry: AiTraceEntry): void {
	const sink = traceSink();
	if (sink === 'off') return;
	try {
		const now = new Date();
		if (sink === 'jsonl') writeJsonl(entry, now);
		else writeSupabase(entry);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.warn('ai trace: dropped a run record:', message.slice(0, 200));
	}
}

/** Stable brief fingerprint for grouping identical requests without storing text. */
export function hashBrief(brief: string): string {
	return createHash('sha256').update(brief).digest('hex').slice(0, 12);
}

export function startAiTrace(input: {
	route: AiTraceRoute;
	tier: AiTraceTier;
	brief?: string;
	promptId: string;
	promptVersion: number;
	cacheHit?: boolean;
}): AiTraceContext {
	const brief = input.brief ?? '';
	return {
		trace_id: randomUUID(),
		route: input.route,
		tier: input.tier,
		prompt_id: input.promptId,
		prompt_version: input.promptVersion,
		brief_chars: brief.length,
		brief_hash: brief ? hashBrief(brief) : '',
		started_at: Date.now(),
		provider: null,
		model: null,
		cache_hit: input.cacheHit ?? false,
		quota_used: null,
		quota_limit: null,
		model_ms: null,
		tokens_in: null,
		tokens_out: null,
		retrieve_mode: null,
		retrieved_count: null,
		dropped_unknown_ids: null,
		padded: null,
		repaired: null
	};
}

type TraceMeta = Partial<
	Pick<
		AiTraceContext,
		| 'provider'
		| 'model'
		| 'cache_hit'
		| 'quota_used'
		| 'quota_limit'
		| 'retrieve_mode'
		| 'retrieved_count'
		| 'dropped_unknown_ids'
		| 'padded'
		| 'repaired'
	>
>;

export function traceMeta(ctx: AiTraceContext | undefined, meta: TraceMeta): void {
	if (!ctx) return;
	Object.assign(ctx, meta);
}

export function traceModel(
	ctx: AiTraceContext | undefined,
	input: {
		latencyMs: number;
		usage?: { prompt_tokens?: number; completion_tokens?: number };
	}
): void {
	if (!ctx) return;
	ctx.model_ms = Math.max(0, Math.round(input.latencyMs));
	if (typeof input.usage?.prompt_tokens === 'number') ctx.tokens_in = input.usage.prompt_tokens;
	if (typeof input.usage?.completion_tokens === 'number') {
		ctx.tokens_out = input.usage.completion_tokens;
	}
}

export function finishAiTrace(
	ctx: AiTraceContext | undefined,
	outcome: AiTraceOutcome,
	errorCode: string | null = null
): void {
	if (!ctx) return;
	const entry: AiTraceEntry = {
		ts: new Date().toISOString(),
		trace_id: ctx.trace_id,
		route: ctx.route,
		provider: ctx.provider ?? 'unknown',
		model: ctx.model ?? 'unknown',
		prompt_id: ctx.prompt_id,
		prompt_version: ctx.prompt_version,
		tier: ctx.tier,
		latency_ms: Math.max(0, Date.now() - ctx.started_at),
		model_ms: ctx.model_ms,
		tokens_in: ctx.tokens_in,
		tokens_out: ctx.tokens_out,
		cache_hit: ctx.cache_hit,
		quota_used: ctx.quota_used,
		quota_limit: ctx.quota_limit,
		retrieve_mode: ctx.retrieve_mode,
		retrieved_count: ctx.retrieved_count,
		dropped_unknown_ids: ctx.dropped_unknown_ids,
		padded: ctx.padded,
		repaired: ctx.repaired,
		outcome,
		error_code: errorCode,
		brief_chars: ctx.brief_chars,
		brief_hash: ctx.brief_hash
	};
	recordAiRun(entry);
}
