/**
 * Deterministic record/replay for the model boundary.
 *
 * The eval harness (`npm run check:ai`) must run on CI without secrets, so a
 * model call can be answered from a recorded response instead of a provider.
 * Keys are the prompt id plus a hash of the exact messages, which means a prompt
 * or catalog change invalidates the replay on purpose: re-record with
 * `npm run check:ai:record` and review the diff.
 *
 * Replay is explicitly opt-in: `AI_PROVIDER=replay` + `AI_REPLAY_DIR`, and it is
 * refused in production unless `ALLOW_AI_REPLAY=1` is set by CI.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { env as privateEnv } from '$env/dynamic/private';

export type ReplayMessage = {
	role: string;
	content: string;
	attachments?: string[];
};

export type ReplayResult = {
	content: string | null;
	functionArguments: string | null;
	usage?: { prompt_tokens?: number; completion_tokens?: number };
	finishReason?: string | null;
};

export type ReplayFile = {
	prompt_id: string;
	model: string;
	saved_at: string;
	result: ReplayResult;
};

function flag(name: string): boolean {
	return /^(1|true|yes)$/i.test((privateEnv[name] ?? '').trim());
}

export type PromptRef = { id: string; version: number };

export function replayDir(): string | null {
	const raw = (privateEnv.AI_REPLAY_DIR ?? '').trim();
	if (!raw) return null;
	if ((privateEnv.NODE_ENV ?? '').trim() === 'production' && !flag('ALLOW_AI_REPLAY')) {
		return null;
	}
	return resolve(process.cwd(), raw);
}

export function isReplayRecording(): boolean {
	return flag('AI_REPLAY_RECORD') && replayDir() !== null;
}

/**
 * Prompt id + version + the last user turn. The user turn is what identifies a
 * case, and the version bump is the explicit "the prompt changed" signal — a
 * catalog edit alone does not invalidate a recording, a prompt edit must bump
 * the version and re-record.
 */
export function replayKey(ref: PromptRef, messages: readonly ReplayMessage[]): string {
	const lastUser = [...messages].reverse().find((m) => m.role === 'user');
	const canonical = `${ref.id}@v${ref.version}\n${lastUser?.content ?? ''}\n${lastUser?.attachments?.length ?? 0}`;
	return createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}

function replayPath(dir: string, promptId: string, key: string): string {
	return resolve(dir, promptId, `${key}.json`);
}

export function replayCompletion(
	ref: PromptRef,
	messages: readonly ReplayMessage[],
	model: string
): ReplayResult {
	const dir = replayDir();
	if (!dir) {
		throw new Error('replay_miss: AI_REPLAY_DIR is not configured');
	}
	const key = replayKey(ref, messages);
	const file = replayPath(dir, ref.id, key);
	if (!existsSync(file)) {
		throw new Error(`replay_miss: no recording for ${ref.id}@v${ref.version}/${key}`);
	}
	const parsed = JSON.parse(readFileSync(file, 'utf8')) as ReplayFile;
	return parsed.result;
}

/** Called on the live path when `AI_REPLAY_RECORD=1`; keeps the recording next to the fixtures. */
export function saveReplay(
	ref: PromptRef,
	messages: readonly ReplayMessage[],
	result: ReplayResult,
	model: string
): void {
	const dir = replayDir();
	if (!dir) return;
	try {
		const key = replayKey(ref, messages);
		const file = replayPath(dir, ref.id, key);
		mkdirSync(resolve(dir, ref.id), { recursive: true });
		const payload: ReplayFile = {
			prompt_id: ref.id,
			model,
			saved_at: new Date().toISOString(),
			result
		};
		writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.warn('ai replay: could not save a recording:', message.slice(0, 200));
	}
}
