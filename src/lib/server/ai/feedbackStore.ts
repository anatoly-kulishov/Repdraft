/**
 * Feedback sink, mirroring the trace sink so one env switch turns both on:
 *
 * - `AI_FEEDBACK_SINK` (falls back to `AI_TRACE_SINK`): off | jsonl | supabase
 * - jsonl → `AI_FEEDBACK_DIR` (default `data/ai-feedback`), read by `npm run ai:report`
 * - supabase → `ai_feedback` table (SQL lives outside this public repo)
 *
 * Best-effort: a feedback write never fails the athlete's request.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { env as privateEnv } from '$env/dynamic/private';
import type { AiFeedbackEvent } from '$lib/domain/aiFeedback';
import { getSupabaseAdmin } from '$lib/server/supabase/admin';

type Sink = 'off' | 'jsonl' | 'supabase';

function sink(): Sink {
	const raw = (privateEnv.AI_FEEDBACK_SINK ?? privateEnv.AI_TRACE_SINK ?? '')
		.trim()
		.toLowerCase();
	if (raw === 'off' || raw === 'jsonl' || raw === 'supabase') return raw;
	if ((privateEnv.AI_FEEDBACK_DIR ?? '').trim()) return 'jsonl';
	return 'off';
}

function feedbackDir(): string {
	return (privateEnv.AI_FEEDBACK_DIR ?? '').trim() || 'data/ai-feedback';
}

export function recordAiFeedback(event: AiFeedbackEvent): void {
	const target = sink();
	if (target === 'off') return;
	try {
		if (target === 'jsonl') {
			const dir = feedbackDir();
			mkdirSync(dir, { recursive: true });
			appendFileSync(
				join(dir, `${event.createdAt.slice(0, 10)}.jsonl`),
				`${JSON.stringify(event)}\n`,
				'utf8'
			);
			return;
		}
		const admin = getSupabaseAdmin();
		if (!admin) return;
		void (async () => {
			try {
				await admin.from('ai_feedback').insert(event);
			} catch {
				/* best-effort */
			}
		})();
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.warn('ai feedback: dropped an event:', message.slice(0, 200));
	}
}
