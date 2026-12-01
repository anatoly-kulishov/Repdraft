/**
 * Phase 2 preview store: coach mode on this device only.
 * No backend yet — links and demo clients live in localStorage so the product
 * can be evaluated before the Supabase schema is applied.
 */
import { browser } from '$app/environment';
import {
	INVITE_CODE_ALPHABET,
	INVITE_CODE_LENGTH,
	acceptLink,
	createPendingLink,
	revokeLink,
	summarizeClientSessions,
	type CoachClientLink,
	type CoachSessionSummary
} from '$lib/domain/coach';
import type { WorkoutSession } from '$lib/domain/types';
import { get, writable } from 'svelte/store';

export const COACH_STORAGE_KEY = 'repdraft:coach-preview';
const LOCAL_COACH_ID = 'local-coach';
const DEMO_NAMES = ['Анна К.', 'Дмитрий П.', 'Марина С.', 'Илья В.', 'Ольга Т.'];
const DAY_MS = 86_400_000;

export type DemoClient = {
	link: CoachClientLink;
	displayName: string;
	/** Session history is generated once and stored, so numbers stay stable. */
	sessions: WorkoutSession[];
};

type CoachState = {
	version: 1;
	inviteCode: string | null;
	clients: DemoClient[];
};

function emptyState(): CoachState {
	return { version: 1, inviteCode: null, clients: [] };
}

function readState(): CoachState {
	if (!browser) return emptyState();
	try {
		const raw = localStorage.getItem(COACH_STORAGE_KEY);
		if (!raw) return emptyState();
		const parsed = JSON.parse(raw) as CoachState;
		if (parsed?.version !== 1 || !Array.isArray(parsed.clients)) return emptyState();
		return parsed;
	} catch {
		return emptyState();
	}
}

function writeState(state: CoachState) {
	if (!browser) return;
	try {
		localStorage.setItem(COACH_STORAGE_KEY, JSON.stringify(state));
	} catch {
		/* quota — drop silently, this is a preview surface */
	}
}

/** Crockford-style code: 8 chars, no I/L/O/U. */
export function generateInviteCode(random: () => number = Math.random): string {
	let code = '';
	for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
		code += INVITE_CODE_ALPHABET[Math.floor(random() * INVITE_CODE_ALPHABET.length)] ?? '0';
	}
	return code;
}

type DemoHistory = {
	/** Days since each session; index 0 is the most recent. */
	days: number[];
	/** Top-set load per session, oldest first is irrelevant — aligned with `days`. */
	weights?: number[];
	/** Exercise treated as the story of this client. */
	exerciseId?: string;
	/** Sessions where the exercise was skipped (aligned with `days`). */
	skipped?: boolean[];
	/** Every set closed the rep target (no "target missed" story). */
	allReps?: boolean;
	planName?: string;
};

/** Demo history per persona, so "add demo client" fills the morning queue. */
const DEMO_HISTORIES: DemoHistory[] = [
	// 1. Newcomer: joined, never trained.
	{ days: [] },
	// 2. Silent: two weeks without a session — churn risk.
	{ days: [16, 19, 22, 26], weights: [40, 42.5, 45, 45], planName: 'Push' },
	// 3. Stalled bench: same load closed four sessions in a row.
	{ days: [1, 3, 5, 7, 9], weights: [60, 60, 60, 60, 60], allReps: true, planName: 'Push' },
	// 4. Steady: recent sessions, load creeping up — nothing to do.
	{ days: [1, 3, 6, 8], weights: [40, 42.5, 45, 47.5], allReps: true, planName: 'Pull' },
	// 5. Skipping the accessory: skipped twice in the last three sessions.
	{ days: [2, 5, 9], weights: [12, 12, 12], exerciseId: '0294', skipped: [true, false, true], planName: 'Arms' }
];

function demoSession(
	clientIndex: number,
	index: number,
	now: Date,
	history: DemoHistory
): WorkoutSession {
	const daysAgo = history.days[index] ?? index * 2 + 1;
	const started = new Date(now.getTime() - daysAgo * DAY_MS);
	const finished = new Date(started.getTime() + 55 * 60_000);
	const weight = history.weights?.[index] ?? 40;
	const skipped = history.skipped?.[index] ?? false;
	const missedLastSet = !history.allReps && index % 3 !== 0;
	return {
		id: `demo-session-${clientIndex + 1}-${index + 1}`,
		planId: null,
		planName: history.planName ?? (index % 2 === 0 ? 'Push' : 'Pull'),
		startedAt: started.toISOString(),
		finishedAt: finished.toISOString(),
		exercises: [
			{
				exerciseId: history.exerciseId ?? '0025',
				targetSets: 3,
				targetReps: 8,
				restSec: 90,
				skipped,
				sets: [
					{ weightKg: weight, reps: 8, completed: true },
					{ weightKg: weight, reps: 8, completed: true },
					{ weightKg: weight, reps: missedLastSet ? 6 : 8, completed: !missedLastSet }
				]
			}
		]
	};
}

const store = writable<CoachState>(readState());

if (browser) store.subscribe((state) => writeState(state));

export const coachPreviewState = { subscribe: store.subscribe };

export const coachPreview = {
	/** Creates (or returns) the local invite code shown to a client. */
	createInvite(now: Date = new Date()): string {
		const existing = get(store).inviteCode;
		if (existing) return existing;
		const code = generateInviteCode();
		store.update((state) => ({ ...state, inviteCode: code }));
		return code;
	},
	refreshInvite(): string {
		const code = generateInviteCode();
		store.update((state) => ({ ...state, inviteCode: code }));
		return code;
	},
	addDemoClient(now: Date = new Date()): DemoClient {
		const state = get(store);
		const index = state.clients.length;
		const clientUserId = `demo-client-${index + 1}`;
		const link = acceptLink(
			createPendingLink({
				id: `demo-link-${index + 1}`,
				coachUserId: LOCAL_COACH_ID,
				clientUserId,
				now
			}),
			now
		);
		const history = DEMO_HISTORIES[index % DEMO_HISTORIES.length] ?? { days: [] };
		const sessions = history.days.map((_, i) => demoSession(index, i, now, history));
		const client: DemoClient = {
			link,
			displayName: DEMO_NAMES[index % DEMO_NAMES.length] ?? `Клиент ${index + 1}`,
			sessions
		};
		store.update((s) => ({ ...s, clients: [...s.clients, client] }));
		return client;
	},
	revoke(clientUserId: string, now: Date = new Date()) {
		store.update((state) => ({
			...state,
			clients: state.clients.map((client) =>
				client.link.clientUserId === clientUserId
					? { ...client, link: revokeLink(client.link, now) }
					: client
			)
		}));
	},
	remove(clientUserId: string) {
		store.update((state) => ({
			...state,
			clients: state.clients.filter((c) => c.link.clientUserId !== clientUserId)
		}));
	},
	reset() {
		store.set(emptyState());
	}
};

export type CoachClientRow = {
	client: DemoClient;
	summary: CoachSessionSummary;
};

export function coachClientRows(
	clients: readonly DemoClient[],
	now: Date = new Date()
): CoachClientRow[] {
	return clients
		.filter((client) => client.link.status === 'active')
		.map((client) => ({ client, summary: summarizeClientSessions(client.sessions, now) }))
		.sort((a, b) => (b.summary.lastSessionAt ?? '').localeCompare(a.summary.lastSessionAt ?? ''));
}
