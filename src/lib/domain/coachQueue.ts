/**
 * Coach morning queue: the coach's "what needs me today" list.
 *
 * Two layers, deliberately separated:
 * - **Signal**: a pure fact from the client's data (silence, stalled load, missed
 *   prescription, skipped exercise, no sessions at all).
 * - **Draft**: text the coach edits and sends *themselves*. Nothing leaves the app
 *   automatically — the queue only prepares a message and a next step. That trust
 *   boundary is the product decision, not a missing integration.
 *
 * Deep signals (stall / ease / skipped) need per-set history and reuse
 * `buildCoachInsights`, so thresholds stay in one place. Without session detail
 * (cloud MVP) only the summary-level signals fire.
 */
import {
	daysSinceLastSession,
	type CoachSessionSummary
} from './coach';
import {
	buildCoachInsights,
	type CoachInsight,
	type CoachInsightOptions
} from './coachInsights';
import type { WorkoutSession } from './types';

/** Silence that deserves a nudge (the list already turns stale at 5 days). */
export const COACH_QUEUE_IDLE_DAYS = 5;
/** Silence that reads as churn risk, not a busy week. */
export const COACH_QUEUE_RISK_DAYS = 10;
/** Cards evaluated per client before the global sort. */
const QUEUE_PER_CLIENT_LIMIT = 4;
/** Default size of the "today" slice; the screen can show the rest on demand. */
export const COACH_QUEUE_LIMIT = 8;
/** A copied draft counts as handled for this long, so the same nudge does not repeat. */
export const COACH_QUEUE_SENT_REST_DAYS = 3;
const DAY_MS = 86_400_000;

export type CoachQueueSignal = 'newcomer' | 'idle' | 'stall' | 'ease' | 'skipped';

export type CoachQueueItem = {
	/** Stable across rebuilds: one card per client + signal + exercise. */
	id: string;
	clientUserId: string;
	clientLabel: string;
	signal: CoachQueueSignal;
	severity: 'risk' | 'attention';
	/** Higher first. */
	priority: number;
	titleKey: string;
	titleParams: Record<string, string | number>;
	whyKey: string;
	whyParams: Record<string, string | number>;
	/** Draft message; the screen resolves exercise names into the params. */
	draftKey: string;
	draftParams: Record<string, string | number>;
	/** Deep signal target, so the UI can name the exercise in the draft. */
	exerciseId: string | null;
	/** Replacement suggested by the insight, if any. */
	altExerciseId: string | null;
	/** Days since the last finished session, when known. */
	days: number | null;
};

export type CoachQueueClient = {
	clientUserId: string;
	label: string;
	summary: CoachSessionSummary;
	/** Finished sessions with per-set detail. Omit when only rollups are available. */
	sessions?: readonly WorkoutSession[];
};

export type CoachQueueOptions = {
	now?: Date;
	bodyPartFor?: (exerciseId: string) => string | null;
	equipmentFor?: (exerciseId: string) => string | null;
	limit?: number;
};

/**
 * Local record of what the coach already handled: date-scoped hides and drafts
 * that were copied/sent. Shared by web (localStorage) and RN (AsyncStorage) so
 * both clients agree on when a card may come back.
 */
export type CoachQueueMute = {
	/** Item id → ISO moment when it may reappear. */
	hiddenUntil: Record<string, string>;
	/** Item id → ISO moment the coach copied/sent the draft. */
	sentAt: Record<string, string>;
};

export function emptyQueueMute(): CoachQueueMute {
	return { hiddenUntil: {}, sentAt: {} };
}

/** Next local midnight: \"hide until tomorrow\" must not need a time picker. */
export function nextLocalMidnight(now: Date): Date {
	const next = new Date(now);
	next.setHours(24, 0, 0, 0);
	return next;
}

/** Pure so the rule is testable without a browser or a device. */
export function queueItemVisible(
	mute: CoachQueueMute,
	id: string,
	now: Date = new Date()
): boolean {
	const until = mute.hiddenUntil[id];
	if (until && Date.parse(until) > now.getTime()) return false;
	const sent = mute.sentAt[id];
	if (sent && Date.parse(sent) + COACH_QUEUE_SENT_REST_DAYS * DAY_MS > now.getTime()) {
		return false;
	}
	return true;
}

const WEEK_SIGNAL: Record<Exclude<CoachQueueSignal, 'newcomer' | 'idle'>, number> = {
	stall: 90,
	ease: 84,
	skipped: 75
};

function draftKeyFor(signal: CoachQueueSignal): string {
	switch (signal) {
		case 'newcomer':
			return 'coach.queueDraftNewcomer';
		case 'idle':
			return 'coach.queueDraftIdle';
		case 'stall':
			return 'coach.queueDraftStall';
		case 'ease':
			return 'coach.queueDraftEase';
		case 'skipped':
			return 'coach.queueDraftSkipped';
	}
}

function summaryItems(
	client: CoachQueueClient,
	now: Date
): CoachQueueItem[] {
	const out: CoachQueueItem[] = [];
	const days = daysSinceLastSession(client.summary, now);

	if (client.summary.sessions === 0) {
		out.push({
			id: `${client.clientUserId}:newcomer`,
			clientUserId: client.clientUserId,
			clientLabel: client.label,
			signal: 'newcomer',
			severity: 'attention',
			priority: 98,
			titleKey: 'coach.queueNewcomerTitle',
			titleParams: {},
			whyKey: 'coach.queueNewcomerWhy',
			whyParams: {},
			draftKey: draftKeyFor('newcomer'),
			draftParams: { name: client.label },
			exerciseId: null,
			altExerciseId: null,
			days: null
		});
		return out;
	}

	if (days != null && days >= COACH_QUEUE_IDLE_DAYS) {
		const risk = days >= COACH_QUEUE_RISK_DAYS;
		const plan = client.summary.lastPlanName?.trim();
		out.push({
			id: `${client.clientUserId}:idle`,
			clientUserId: client.clientUserId,
			clientLabel: client.label,
			signal: 'idle',
			severity: risk ? 'risk' : 'attention',
			priority: risk ? 100 : 86,
			titleKey: risk ? 'coach.queueIdleRiskTitle' : 'coach.queueIdleTitle',
			titleParams: { days },
			whyKey: plan ? 'coach.queueIdleWhyPlan' : 'coach.queueIdleWhy',
			whyParams: plan ? { days, plan } : { days },
			draftKey: draftKeyFor('idle'),
			draftParams: plan ? { name: client.label, days, plan } : { name: client.label, days },
			exerciseId: null,
			altExerciseId: null,
			days
		});
	}

	return out;
}

function insightSignal(insight: CoachInsight): Exclude<CoachQueueSignal, 'newcomer' | 'idle'> | null {
	if (insight.kind === 'progress') return 'stall';
	if (insight.kind === 'ease') return 'ease';
	if (insight.kind === 'skipped') return 'skipped';
	return null;
}

function deepItems(
	client: CoachQueueClient,
	options: CoachQueueOptions
): CoachQueueItem[] {
	const sessions = client.sessions ?? [];
	if (sessions.every((session) => session.finishedAt == null)) return [];

	const planExerciseIds = [
		...new Set(sessions.flatMap((session) => session.exercises.map((ex) => ex.exerciseId)))
	];
	const insightOptions: CoachInsightOptions = {
		now: options.now,
		planExerciseIds,
		bodyPartFor: options.bodyPartFor ?? (() => null),
		equipmentFor: options.equipmentFor,
		limit: QUEUE_PER_CLIENT_LIMIT
	};
	const insights = buildCoachInsights(sessions, insightOptions);

	return insights.flatMap((insight): CoachQueueItem[] => {
		const signal = insightSignal(insight);
		if (signal == null) return [];
		const altExerciseId =
			insight.action.type === 'replace' ? insight.action.toExerciseId : null;
		return [
			{
				id: `${client.clientUserId}:${signal}:${insight.scope}`,
				clientUserId: client.clientUserId,
				clientLabel: client.label,
				signal,
				// Red is reserved for churn risk: a stalled lift is an opportunity, not danger.
				severity: 'attention',
				priority: WEEK_SIGNAL[signal],
				titleKey: insight.titleKey,
				titleParams: insight.titleParams,
				whyKey: insight.whyKey,
				whyParams: insight.whyParams,
				draftKey: draftKeyFor(signal),
				draftParams: { name: client.label, ...insight.whyParams },
				exerciseId: insight.exerciseId,
				altExerciseId,
				days: null
			}
		];
	});
}

/**
 * One card per client: the queue answers "who needs me today", and the client's
 * own row carries the rest. A silent client with a stalled lift gets the idle
 * card — a load tweak is not the thing to discuss before they come back.
 */
export function buildCoachQueue(
	clients: readonly CoachQueueClient[],
	options: CoachQueueOptions = {}
): CoachQueueItem[] {
	const now = options.now ?? new Date();
	const limit = Math.max(1, options.limit ?? COACH_QUEUE_LIMIT);
	const perClient = clients.flatMap((client) => [
		...summaryItems(client, now),
		...deepItems(client, { ...options, now })
	]);

	const best = new Map<string, CoachQueueItem>();
	for (const item of perClient) {
		const current = best.get(item.clientUserId);
		if (!current || item.priority > current.priority) best.set(item.clientUserId, item);
	}

	const items = [...best.values()];
	items.sort(
		(a, b) =>
			b.priority - a.priority ||
			(b.days ?? 0) - (a.days ?? 0) ||
			a.clientLabel.localeCompare(b.clientLabel)
	);
	return items.slice(0, limit);
}

/** Guard: summary signals, deep signals and the risk ordering stay stable. */
export function runCoachQueueSelfCheck(): void {
	const now = new Date('2026-03-10T09:00:00.000Z');
	const daysAgo = (n: number) =>
		new Date(now.getTime() - n * 86_400_000).toISOString();

	const summary = (
		patch: Partial<CoachSessionSummary> = {}
	): CoachSessionSummary => ({
		sessions: 3,
		sets: 30,
		volumeKg: 4000,
		lastSessionAt: daysAgo(1),
		sessions7d: 2,
		activeRecently: true,
		lastSessionId: 's1',
		lastPlanName: 'Push',
		...patch
	});

	const session = (id: string, finishedAt: string): WorkoutSession => ({
		id,
		planId: null,
		planName: 'Push',
		startedAt: finishedAt,
		finishedAt,
		exercises: [
			{
				exerciseId: 'bench',
				targetSets: 3,
				targetReps: 8,
				restSec: 90,
				sets: [
					{ weightKg: 60, reps: 8, completed: true },
					{ weightKg: 60, reps: 8, completed: true },
					{ weightKg: 60, reps: 8, completed: true }
				]
			}
		]
	});

	const queue = buildCoachQueue(
		[
			{
				clientUserId: 'idle',
				label: 'Анна',
				summary: summary({ lastSessionAt: daysAgo(12) }),
				// Same flat load as the stall client, but silence wins the card.
				sessions: [12, 14, 16, 18].map((d) => session(`i${d}`, daysAgo(d)))
			},
			{ clientUserId: 'new', label: 'Илья', summary: summary({ sessions: 0, lastSessionAt: null }) },
			{
				clientUserId: 'stall',
				label: 'Марина',
				summary: summary(),
				sessions: [0, 2, 4, 6].map((d) => session(`s${d}`, daysAgo(d)))
			},
			{ clientUserId: 'ok', label: 'Ольга', summary: summary({ lastSessionAt: daysAgo(1) }) }
		],
		{ now }
	);

	const first = queue[0];
	if (first?.clientUserId !== 'idle' || first.signal !== 'idle' || first.severity !== 'risk') {
		throw new Error('coach queue: churn risk must lead the list');
	}
	if (first.draftKey !== 'coach.queueDraftIdle' || first.whyKey !== 'coach.queueIdleWhyPlan') {
		throw new Error('coach queue: idle draft must mention the last plan');
	}
	const newcomer = queue.find((item) => item.signal === 'newcomer');
	if (!newcomer || newcomer.severity !== 'attention') {
		throw new Error('coach queue: a client with zero sessions needs a first-workout card');
	}
	const stall = queue.find((item) => item.signal === 'stall');
	if (!stall || stall.exerciseId !== 'bench') {
		throw new Error('coach queue: four flat exposures must produce a stall card');
	}
	if (queue.some((item) => item.clientUserId === 'ok')) {
		throw new Error('coach queue: an up-to-date client must stay quiet');
	}
	// A silent client with a stalled lift gets one card, not two.
	if (queue.filter((item) => item.clientUserId === 'idle').length !== 1) {
		throw new Error('coach queue: one card per client');
	}

	// Without per-set history only summary signals fire (cloud MVP boundary).
	const light = buildCoachQueue(
		[{ clientUserId: 'stall', label: 'Марина', summary: summary() }],
		{ now }
	);
	if (light.length !== 0) throw new Error('coach queue: summary-only input must not invent cards');

	// Handled cards stay away: hidden until midnight, or 3 days after a copy.
	const idleId = first.id;
	const mute = emptyQueueMute();
	if (!queueItemVisible(mute, idleId, now)) {
		throw new Error('coach queue: a fresh card must be visible');
	}
	const hidden = { ...mute, hiddenUntil: { [idleId]: nextLocalMidnight(now).toISOString() } };
	if (queueItemVisible(hidden, idleId, now)) {
		throw new Error('coach queue: hidden-until-tomorrow cards must not show today');
	}
	const tomorrow = new Date(nextLocalMidnight(now).getTime() + 60_000);
	if (!queueItemVisible(hidden, idleId, tomorrow)) {
		throw new Error('coach queue: hidden cards must come back the next day');
	}
	const sent = { ...mute, sentAt: { [idleId]: now.toISOString() } };
	if (queueItemVisible(sent, idleId, now)) {
		throw new Error('coach queue: a copied draft must rest instead of asking again');
	}
	if (!queueItemVisible(sent, idleId, new Date(now.getTime() + 4 * 86_400_000))) {
		throw new Error('coach queue: a copied draft must not rest forever');
	}
}
