/**
 * «Сессия на сегодня»: recovery по зонам (48-72ч) → shortlist id → brief для LLM.
 * Pure domain. History stays on the client; the server only sees brief + candidateIds.
 */
import { catalogZoneForBodyPart, zoneBodyParts } from './bodyZones';
import { exerciseMatchesHomeKit, resolveHomeKitGroups } from './homeKit';
import { labelBodyPart } from './labels.ru';
import type { AppLocale } from '../i18n/locale';
import { sessionSetsByBodyPart } from './trainingLoad';
import type { WorkoutSession } from './types';

/** Fitbod-style window: most groups are ready again after ~2-3 days. */
export const TODAY_RECOVERY_HOURS = 72;

/** Soft floor: one light session is mostly recovered by ~48h. */
export const TODAY_SOFT_RECOVERY_HOURS = 48;

export const TODAY_CANDIDATE_MIN = 6;
export const TODAY_CANDIDATE_MAX = 40;
export const TODAY_SHORTLIST_PER_ZONE = 8;
export const TODAY_FOCUS_ZONE_COUNT = 2;

/** Cold-start focus when history is empty or all zones are equally fresh. */
export const TODAY_DEFAULT_ZONES = ['chest', 'back', 'upper legs'] as const;

export type ZoneFreshness = {
	/** Catalog zone slug (`legs`, `chest`, …). */
	zone: string;
	/** 0-100. Higher = more recovered / safer to train. */
	freshness: number;
	lastTrainedAt: string | null;
	setsInWindow: number;
};

export type TodayCatalogItem = {
	id: string;
	body_part: string;
	equipment: string;
	name?: string | null;
	name_ru?: string | null;
	globalPopularity?: number;
};

export type TodayShortlistInput = {
	catalog: readonly TodayCatalogItem[];
	focusZones: readonly string[];
	trainingPlace?: 'home' | 'gym';
	homeKitOptional?: readonly string[];
	perZone?: number;
	maxTotal?: number;
};

export type PrepareTodaySessionInput = {
	sessions: readonly WorkoutSession[];
	catalog: readonly TodayCatalogItem[];
	trainingPlace?: 'home' | 'gym';
	homeKitOptional?: readonly string[];
	sessionMinutes?: number | null;
	locale?: AppLocale;
	now?: Date;
	/** Override body_part lookup; defaults to catalog id map. */
	bodyPartFor?: (exerciseId: string) => string | null;
};

export type PrepareTodaySessionResult = {
	brief: string;
	candidateIds: string[];
	focusZones: string[];
	freshness: ZoneFreshness[];
};

function clampFreshness(n: number): number {
	if (!Number.isFinite(n)) return 0;
	return Math.min(100, Math.max(0, Math.round(n)));
}

function hoursBetween(later: Date, earlierMs: number): number {
	return Math.max(0, (later.getTime() - earlierMs) / 3_600_000);
}

/**
 * Recovery score for one zone from finished working sets in the window.
 * No sets → 100. More recent / higher volume → lower score.
 */
export function freshnessForZoneActivity(
	setsInWindow: number,
	lastTrainedAt: string | null,
	now: Date = new Date(),
	windowHours: number = TODAY_RECOVERY_HOURS
): number {
	if (setsInWindow <= 0 || !lastTrainedAt) return 100;
	const lastMs = Date.parse(lastTrainedAt);
	if (!Number.isFinite(lastMs)) return 100;
	const hours = hoursBetween(now, lastMs);
	if (hours >= windowHours) return 100;
	/* Extra sets stretch the recovery curve toward the full window. */
	const recoveryHours = Math.min(
		windowHours,
		TODAY_SOFT_RECOVERY_HOURS + Math.min(24, Math.max(0, setsInWindow - 1) * 3)
	);
	return clampFreshness((hours / recoveryHours) * 100);
}

/**
 * Aggregate per-zone freshness from finished sessions (catalog zones, not raw
 * dataset parts). Zones never hit in the window stay at 100.
 */
export function zoneFreshnessFromSessions(
	sessions: readonly WorkoutSession[],
	bodyPartFor: (exerciseId: string) => string | null,
	now: Date = new Date(),
	windowHours: number = TODAY_RECOVERY_HOURS
): ZoneFreshness[] {
	const cutoff = now.getTime() - windowHours * 3_600_000;
	const setsByZone = new Map<string, number>();
	const lastByZone = new Map<string, number>();

	for (const session of sessions) {
		if (!session.finishedAt) continue;
		const finishedMs = Date.parse(session.finishedAt);
		if (!Number.isFinite(finishedMs) || finishedMs < cutoff) continue;
		const partSets = sessionSetsByBodyPart(session, bodyPartFor);
		for (const [zone, sets] of partSets) {
			if (sets <= 0) continue;
			setsByZone.set(zone, (setsByZone.get(zone) ?? 0) + sets);
			const prev = lastByZone.get(zone) ?? 0;
			if (finishedMs > prev) lastByZone.set(zone, finishedMs);
		}
	}

	const zones = new Set([...setsByZone.keys(), ...lastByZone.keys()]);
	const rows: ZoneFreshness[] = [];
	for (const zone of zones) {
		const setsInWindow = setsByZone.get(zone) ?? 0;
		const lastMs = lastByZone.get(zone);
		const lastTrainedAt =
			lastMs != null ? new Date(lastMs).toISOString() : null;
		rows.push({
			zone,
			freshness: freshnessForZoneActivity(setsInWindow, lastTrainedAt, now, windowHours),
			lastTrainedAt,
			setsInWindow
		});
	}

	rows.sort(
		(a, b) =>
			b.freshness - a.freshness ||
			a.setsInWindow - b.setsInWindow ||
			a.zone.localeCompare(b.zone)
	);
	return rows;
}

/**
 * Freshest zones for today's focus. Cold start / all-fresh → default push pull legs.
 */
export function pickFreshZones(
	rows: readonly ZoneFreshness[],
	opts: { topN?: number; minFreshness?: number } = {}
): string[] {
	const topN = opts.topN ?? TODAY_FOCUS_ZONE_COUNT;
	const minFreshness = opts.minFreshness ?? 40;
	const eligible = rows.filter((row) => row.freshness >= minFreshness);
	const picked = (eligible.length ? eligible : [...rows])
		.slice(0, Math.max(1, topN))
		.map((row) => row.zone)
		.filter(Boolean);
	if (picked.length > 0) return picked;
	return [...TODAY_DEFAULT_ZONES].slice(0, Math.max(1, topN));
}

function popularityOf(item: TodayCatalogItem): number {
	return item.globalPopularity ?? 0;
}

/**
 * Cap catalog ids for the LLM: focus zones ∩ equipment (home kit when at home).
 */
export function buildTodayShortlist(input: TodayShortlistInput): string[] {
	const perZone = input.perZone ?? TODAY_SHORTLIST_PER_ZONE;
	const maxTotal = Math.min(
		TODAY_CANDIDATE_MAX,
		Math.max(TODAY_CANDIDATE_MIN, input.maxTotal ?? TODAY_CANDIDATE_MAX)
	);
	const focus = input.focusZones.length
		? input.focusZones
		: [...TODAY_DEFAULT_ZONES];
	const atHome = input.trainingPlace === 'home';
	const homeGroups = atHome
		? resolveHomeKitGroups(input.homeKitOptional ?? [])
		: null;

	const matchesPlace = (item: TodayCatalogItem): boolean => {
		if (!homeGroups) return true;
		return exerciseMatchesHomeKit(
			{
				equipment: item.equipment,
				name: item.name,
				name_ru: item.name_ru
			},
			homeGroups
		);
	};

	const poolForZones = (zones: readonly string[]): Map<string, TodayCatalogItem[]> => {
		const allowedParts = new Set<string>();
		for (const zone of zones) {
			for (const part of zoneBodyParts(zone)) allowedParts.add(part);
		}
		const byZone = new Map<string, TodayCatalogItem[]>();
		for (const item of input.catalog) {
			if (!allowedParts.has(item.body_part)) continue;
			if (!matchesPlace(item)) continue;
			const zone = catalogZoneForBodyPart(item.body_part);
			const list = byZone.get(zone) ?? [];
			list.push(item);
			byZone.set(zone, list);
		}
		return byZone;
	};

	const takeFrom = (
		zones: readonly string[],
		byZone: Map<string, TodayCatalogItem[]>,
		picked: string[],
		seen: Set<string>
	) => {
		for (const zone of zones) {
			const pool = (byZone.get(zone) ?? []).slice().sort((a, b) => {
				const diff = popularityOf(b) - popularityOf(a);
				if (diff !== 0) return diff;
				return a.id.localeCompare(b.id);
			});
			let taken = 0;
			for (const item of pool) {
				if (taken >= perZone || picked.length >= maxTotal) break;
				if (seen.has(item.id)) continue;
				seen.add(item.id);
				picked.push(item.id);
				taken += 1;
			}
			if (picked.length >= maxTotal) break;
		}
	};

	const picked: string[] = [];
	const seen = new Set<string>();
	const primary = poolForZones(focus);
	takeFrom(focus, primary, picked, seen);

	/* Underfilled focus: widen to defaults, then any place-matched catalog row. */
	if (picked.length < TODAY_CANDIDATE_MIN) {
		const widened = [...new Set([...focus, ...TODAY_DEFAULT_ZONES])];
		const widePool = poolForZones(widened);
		takeFrom(widened, widePool, picked, seen);
	}
	if (picked.length < TODAY_CANDIDATE_MIN) {
		const rest = input.catalog
			.filter(matchesPlace)
			.slice()
			.sort((a, b) => {
				const diff = popularityOf(b) - popularityOf(a);
				if (diff !== 0) return diff;
				return a.id.localeCompare(b.id);
			});
		for (const item of rest) {
			if (picked.length >= maxTotal) break;
			if (seen.has(item.id)) continue;
			seen.add(item.id);
			picked.push(item.id);
		}
	}

	return picked.slice(0, maxTotal);
}

/** Gym-plain brief the model sees; zones are already recovered/focus. */
export function buildTodayBrief(opts: {
	minutes: number;
	zones: readonly string[];
	locale?: AppLocale;
}): string {
	const locale = opts.locale ?? 'ru';
	const ru = locale === 'ru';
	const minutes = Math.min(180, Math.max(15, Math.round(opts.minutes) || 45));
	const zones = opts.zones.length ? opts.zones : [...TODAY_DEFAULT_ZONES];
	const labels = zones.map((z) => labelBodyPart(z, locale)).join(ru ? ', ' : ', ');
	return ru
		? `Сессия на сегодня: ${labels}, ~${minutes} мин. Только упражнения из списка. Свежие мышцы, без вчерашних зон.`
		: `Today's session: ${labels}, ~${minutes} min. Only exercises from the list. Fresh muscles, skip yesterday's zones.`;
}

/** Unique trimmed ids, capped for the wire. */
export function normalizeTodayCandidateIds(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const out: string[] = [];
	const seen = new Set<string>();
	for (const item of raw.slice(0, TODAY_CANDIDATE_MAX * 2)) {
		const id = String(item ?? '').trim();
		if (!id || seen.has(id)) continue;
		seen.add(id);
		out.push(id);
		if (out.length >= TODAY_CANDIDATE_MAX) break;
	}
	return out;
}

/**
 * Stricter today-mode guard: every surviving row must sit in the shortlist.
 * Empty after filter → caller fails the request (no silent foreign pad).
 */
export function filterPlanToTodayShortlist<T extends { exerciseId: string }>(
	exercises: readonly T[],
	shortlist: ReadonlySet<string>
): { kept: T[]; dropped: number } {
	const kept: T[] = [];
	let dropped = 0;
	const seen = new Set<string>();
	for (const row of exercises) {
		const id = row.exerciseId?.trim() ?? '';
		if (!id || seen.has(id)) {
			dropped += 1;
			continue;
		}
		if (!shortlist.has(id)) {
			dropped += 1;
			continue;
		}
		seen.add(id);
		kept.push(row);
	}
	return { kept, dropped };
}

export function prepareTodaySessionRequest(
	input: PrepareTodaySessionInput
): PrepareTodaySessionResult {
	const locale = input.locale ?? 'ru';
	const now = input.now ?? new Date();
	const byId = new Map(input.catalog.map((item) => [item.id, item]));
	const bodyPartFor =
		input.bodyPartFor ??
		((exerciseId: string) => byId.get(exerciseId)?.body_part ?? null);

	const freshness = zoneFreshnessFromSessions(input.sessions, bodyPartFor, now);
	const focusZones = pickFreshZones(freshness, { topN: TODAY_FOCUS_ZONE_COUNT });
	const candidateIds = buildTodayShortlist({
		catalog: input.catalog,
		focusZones,
		trainingPlace: input.trainingPlace ?? 'gym',
		homeKitOptional: input.homeKitOptional,
		maxTotal: TODAY_CANDIDATE_MAX
	});
	const minutes =
		input.sessionMinutes != null && Number.isFinite(input.sessionMinutes)
			? input.sessionMinutes
			: 45;
	const brief = buildTodayBrief({ minutes, zones: focusZones, locale });
	return { brief, candidateIds, focusZones, freshness };
}

export function runSessionFreshnessSelfCheck(): void {
	const now = new Date('2026-03-10T12:00:00.000Z');
	const bodyPartFor = (id: string) => {
		if (id.startsWith('chest')) return 'chest';
		if (id.startsWith('back')) return 'back';
		if (id.startsWith('leg')) return 'upper legs';
		return null;
	};

	const makeSession = (
		id: string,
		finishedAt: string,
		exerciseId: string,
		sets: number
	): WorkoutSession => ({
		id,
		planId: null,
		planName: 'Plan',
		startedAt: finishedAt,
		finishedAt,
		exercises: [
			{
				exerciseId,
				targetSets: sets,
				targetReps: 8,
				restSec: 90,
				sets: Array.from({ length: sets }, () => ({
					weightKg: 60,
					reps: 8,
					completed: true,
					kind: 'work' as const
				}))
			}
		]
	});

	const freshEmpty = freshnessForZoneActivity(0, null, now);
	if (freshEmpty !== 100) throw new Error('sessionFreshness: empty must be 100');

	const justTrained = freshnessForZoneActivity(
		6,
		'2026-03-10T10:00:00.000Z',
		now
	);
	if (justTrained >= 40) throw new Error('sessionFreshness: recent heavy must be low');

	const recovered = freshnessForZoneActivity(
		3,
		'2026-03-07T10:00:00.000Z',
		now
	);
	if (recovered !== 100) throw new Error('sessionFreshness: 72h+ must be full');

	const sessions = [
		makeSession('s1', '2026-03-09T18:00:00.000Z', 'chest-1', 8),
		makeSession('s2', '2026-03-07T18:00:00.000Z', 'back-1', 4)
	];
	const rows = zoneFreshnessFromSessions(sessions, bodyPartFor, now);
	const chest = rows.find((r) => r.zone === 'chest');
	const back = rows.find((r) => r.zone === 'back');
	if (!chest || !back) throw new Error('sessionFreshness: expected chest+back rows');
	if (back.freshness <= chest.freshness) {
		throw new Error('sessionFreshness: older back should outrank recent chest');
	}

	const focus = pickFreshZones(rows, { topN: 2 });
	if (focus[0] !== 'back') throw new Error('sessionFreshness: pickFreshZones order');

	const cold = pickFreshZones([]);
	if (cold.length < 1 || cold[0] !== 'chest') {
		throw new Error('sessionFreshness: cold start defaults');
	}

	const catalog: TodayCatalogItem[] = [
		{
			id: 'c1',
			body_part: 'chest',
			equipment: 'barbell',
			name: 'Bench Press',
			globalPopularity: 90
		},
		{
			id: 'c2',
			body_part: 'chest',
			equipment: 'dumbbell',
			name: 'Dumbbell Fly',
			globalPopularity: 40
		},
		{
			id: 'b1',
			body_part: 'back',
			equipment: 'barbell',
			name: 'Barbell Row',
			globalPopularity: 80
		},
		{
			id: 'l1',
			body_part: 'upper legs',
			equipment: 'barbell',
			name: 'Squat',
			globalPopularity: 95
		},
		{
			id: 'bw1',
			body_part: 'chest',
			equipment: 'body weight',
			name: 'Push-up',
			globalPopularity: 70
		},
		{
			id: 'bw2',
			body_part: 'back',
			equipment: 'body weight',
			name: 'Superman',
			globalPopularity: 30
		},
		{
			id: 'bw3',
			body_part: 'upper legs',
			equipment: 'body weight',
			name: 'Bodyweight Squat',
			globalPopularity: 50
		}
	];

	const gymList = buildTodayShortlist({
		catalog,
		focusZones: ['chest', 'back'],
		trainingPlace: 'gym',
		perZone: 2,
		maxTotal: 10
	});
	if (!gymList.includes('c1') || !gymList.includes('b1')) {
		throw new Error('sessionFreshness: gym shortlist must keep staples');
	}

	const homeList = buildTodayShortlist({
		catalog,
		focusZones: ['chest', 'back', 'upper legs'],
		trainingPlace: 'home',
		homeKitOptional: [],
		perZone: 4,
		maxTotal: 20
	});
	if (homeList.some((id) => id === 'c1' || id === 'b1' || id === 'l1')) {
		throw new Error('sessionFreshness: home kit must drop barbell');
	}
	if (!homeList.includes('bw1')) {
		throw new Error('sessionFreshness: home kit must keep push-up');
	}

	const prepared = prepareTodaySessionRequest({
		sessions,
		catalog: [
			...catalog,
			{
				id: 'chest-1',
				body_part: 'chest',
				equipment: 'barbell',
				name: 'Chest History',
				globalPopularity: 10
			},
			{
				id: 'back-1',
				body_part: 'back',
				equipment: 'barbell',
				name: 'Back History',
				globalPopularity: 10
			}
		],
		trainingPlace: 'gym',
		sessionMinutes: 45,
		locale: 'ru',
		now
	});
	if (!prepared.brief.includes('Сессия на сегодня')) {
		throw new Error('sessionFreshness: RU brief');
	}
	if (prepared.candidateIds.length < TODAY_CANDIDATE_MIN) {
		throw new Error('sessionFreshness: shortlist too small for fixtures');
	}
	if (prepared.focusZones[0] !== 'back') {
		throw new Error('sessionFreshness: prepare focus');
	}

	const filtered = filterPlanToTodayShortlist(
		[
			{ exerciseId: 'c1' },
			{ exerciseId: 'nope' },
			{ exerciseId: 'c1' },
			{ exerciseId: 'b1' }
		],
		new Set(['c1', 'b1'])
	);
	if (filtered.kept.length !== 2 || filtered.dropped !== 2) {
		throw new Error('sessionFreshness: shortlist filter');
	}

	const normalized = normalizeTodayCandidateIds([' a ', 'a', '', 'b', 1]);
	if (normalized.join(',') !== 'a,b,1') {
		throw new Error('sessionFreshness: normalize candidates');
	}
}
