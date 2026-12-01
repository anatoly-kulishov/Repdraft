/**
 * Coach queue state: what the coach parked or already handled.
 *
 * Nothing here schedules or sends anything — it only keeps the "today" list from
 * nagging. The visibility rule itself lives in the domain module so RN behaves
 * identically; this store just persists it in localStorage.
 */
import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import {
	emptyQueueMute,
	nextLocalMidnight,
	queueItemVisible,
	type CoachQueueMute
} from '$lib/domain/coachQueue';

export const COACH_QUEUE_STORAGE_KEY = 'repdraft:coach-queue';

export type CoachQueueState = CoachQueueMute & { version: 1 };

function emptyState(): CoachQueueState {
	return { version: 1, ...emptyQueueMute() };
}

function readState(): CoachQueueState {
	if (!browser) return emptyState();
	try {
		const raw = localStorage.getItem(COACH_QUEUE_STORAGE_KEY);
		if (!raw) return emptyState();
		const parsed = JSON.parse(raw) as CoachQueueState;
		if (parsed?.version !== 1 || typeof parsed.hiddenUntil !== 'object') return emptyState();
		return {
			version: 1,
			hiddenUntil: parsed.hiddenUntil ?? {},
			sentAt: parsed.sentAt ?? {}
		};
	} catch {
		return emptyState();
	}
}

function writeState(state: CoachQueueState) {
	if (!browser) return;
	try {
		localStorage.setItem(COACH_QUEUE_STORAGE_KEY, JSON.stringify(state));
	} catch {
		/* quota — the queue still works, it just forgets hides */
	}
}

export { nextLocalMidnight, queueItemVisible };

const store = writable<CoachQueueState>(readState());

if (browser) store.subscribe((state) => writeState(state));

export const coachQueueState = { subscribe: store.subscribe };

export const coachQueue = {
	hideUntilTomorrow(id: string, now: Date = new Date()) {
		store.update((state) => ({
			...state,
			hiddenUntil: { ...state.hiddenUntil, [id]: nextLocalMidnight(now).toISOString() }
		}));
	},
	/** The coach copied the draft: the card rests instead of asking again tomorrow. */
	markSent(id: string, now: Date = new Date()) {
		store.update((state) => ({
			...state,
			sentAt: { ...state.sentAt, [id]: now.toISOString() }
		}));
	},
	reset() {
		store.set(emptyState());
	},
	visible(id: string, now: Date = new Date()): boolean {
		return queueItemVisible(get(store), id, now);
	}
};
