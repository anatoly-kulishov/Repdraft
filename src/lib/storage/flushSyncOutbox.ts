import { isNetworkFailure } from '$lib/domain/networkError';
import { CLOUD_REQUEST_MS } from '$lib/domain/networkTimeouts';
import { isCloudPersistableId } from '$lib/domain/id';
import { withTimeout } from '$lib/domain/withTimeout';
import { isCloudMode, isSessionsCloudAvailable } from '$lib/storage/dataAccess';
import { localRecordRepository } from '$lib/storage/localRecordRepository';
import { localSessionRepository } from '$lib/storage/localSessionRepository';
import { localWorkoutRepository } from '$lib/storage/localWorkoutRepository';
import {
	listOutbox,
	removeOutboxEntry,
	type SyncOutboxEntry
} from '$lib/storage/syncOutbox';
import { outboxSyncUi } from '$lib/stores/outboxSyncUi';
import { supabaseRecordRepository } from '$lib/storage/supabaseRecordRepository';
import { supabaseSessionRepository } from '$lib/storage/supabaseSessionRepository';
import { supabaseWorkoutRepository } from '$lib/storage/supabaseWorkoutRepository';

const FLUSH_MS = CLOUD_REQUEST_MS;

export type FlushSyncOutboxOpts = {
	/**
	 * Quiet probe (offline interval / post-finish): no "Syncing…" pill.
	 * Success flash only when at least one entry actually left the outbox.
	 */
	silent?: boolean;
};

let inflight: Promise<void> | null = null;

/**
 * Replay failed cloud mirrors when the network returns.
 * Local data is source of truth; failures leave entries in the outbox.
 */
export async function flushSyncOutbox(opts: FlushSyncOutboxOpts = {}): Promise<void> {
	/* Do NOT bail on `!navigator.onLine`: iOS/Safari often reports a stale "offline"
	 * after the network returns, which used to strand the outbox forever. A real
	 * failure just leaves entries queued (the fetch rejects quickly when offline). */
	if (!isCloudMode()) return;
	if (inflight) return inflight;

	const silent = opts.silent === true;

	inflight = (async () => {
		purgeLocalOnlyOutboxEntries();
		const startedWith = listOutbox().length;
		if (startedWith === 0) {
			if (!silent) outboxSyncUi.markFlushIdle();
			return;
		}

		if (!silent) outboxSyncUi.beginFlush();
		let stalled = false;
		let networkStalled = false;
		const entries = listOutbox();
		for (const entry of entries) {
			try {
				await flushOne(entry);
				removeOutboxEntry(entry);
			} catch (err) {
				if (isNetworkFailure(err)) {
					/* Offline / timeout: later entries will fail the same way. */
					networkStalled = true;
					console.warn('sync outbox flush waiting for network', entry.kind, err);
					break;
				}
				/* Keep the bad row, keep flushing the rest so one bad plan
				 * does not hold every later session behind it. */
				stalled = true;
				console.warn('sync outbox flush skipped entry', entry.kind, err);
			}
		}

		const remaining = listOutbox().length;
		const flushedAny = remaining < startedWith;

		if (networkStalled) {
			/* Offline / timeout: keep pending chip, do not flash Sync failed. */
			outboxSyncUi.markFlushIdle();
			return;
		}
		if (stalled || remaining > 0) {
			if (!silent) outboxSyncUi.markFlushError();
			else outboxSyncUi.markFlushIdle();
			return;
		}
		if (silent && !flushedAny) {
			outboxSyncUi.markFlushIdle();
			return;
		}
		outboxSyncUi.markFlushSuccess();
	})().finally(() => {
		inflight = null;
	});

	return inflight;
}

function purgeLocalOnlyOutboxEntries(): void {
	for (const entry of listOutbox()) {
		if (!shouldFlushOutboxEntry(entry)) removeOutboxEntry(entry);
	}
}

/** Drop demo-plan and other local-only ids from the outbox (safe on boot). */
export function purgeUnsyncableOutboxEntries(): void {
	purgeLocalOnlyOutboxEntries();
}

function shouldFlushOutboxEntry(entry: SyncOutboxEntry): boolean {
	switch (entry.kind) {
		case 'session.save':
		case 'session.delete':
			return isCloudPersistableId(entry.id);
		case 'plan.save':
		case 'plan.delete':
			return isCloudPersistableId(entry.id);
		case 'record.save':
		case 'record.delete':
			return true;
		default: {
			const _exhaustive: never = entry;
			return _exhaustive;
		}
	}
}

async function flushOne(entry: SyncOutboxEntry): Promise<void> {
	if (!shouldFlushOutboxEntry(entry)) return;
	switch (entry.kind) {
		case 'session.save': {
			if (!isSessionsCloudAvailable()) return;
			const session = await localSessionRepository.get(entry.id);
			if (!session) return;
			await withTimeout(supabaseSessionRepository.save(session), FLUSH_MS);
			return;
		}
		case 'session.delete': {
			if (!isSessionsCloudAvailable()) return;
			await withTimeout(supabaseSessionRepository.remove(entry.id), FLUSH_MS);
			return;
		}
		case 'plan.save': {
			const plan = await localWorkoutRepository.get(entry.id);
			if (!plan) return;
			await withTimeout(supabaseWorkoutRepository.save(plan), FLUSH_MS);
			return;
		}
		case 'plan.delete': {
			await withTimeout(supabaseWorkoutRepository.remove(entry.id), FLUSH_MS);
			return;
		}
		case 'record.save': {
			const record = await localRecordRepository.get(entry.exerciseId);
			if (!record) return;
			await withTimeout(supabaseRecordRepository.save(record), FLUSH_MS);
			return;
		}
		case 'record.delete': {
			await withTimeout(supabaseRecordRepository.remove(entry.exerciseId), FLUSH_MS);
			return;
		}
		default: {
			const _exhaustive: never = entry;
			return _exhaustive;
		}
	}
}
