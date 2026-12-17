import { isBodyPart } from './filters';
import { labelBodyPart } from './labels.ru';
import { VIRTUAL_CATALOG_ZONES } from './bodyZones';
import type { AppLocale } from '../i18n/locale';
import type { BodyPart } from './types';

export { isSafeFromPath, withFromParam } from './navigation';
export { VIRTUAL_CATALOG_ZONES } from './bodyZones';

export type CatalogZoneSlug = BodyPart | keyof typeof VIRTUAL_CATALOG_ZONES;

/** Canonical zone list (sitemap / presence). Hub grid order is by exercise count. */
const HUB_ZONE_ORDER: CatalogZoneSlug[] = [
	'back',
	'chest',
	'legs',
	'shoulders',
	'upper arms',
	'waist',
	'lower arms',
	'cardio',
	'neck'
];

/** Hub grid card count — skeleton grid matches live. */
export const CATALOG_HUB_ZONE_COUNT = HUB_ZONE_ORDER.length;

/** Public catalog zone paths for sitemap.xml (hub zones + flat list). */
export function catalogHubSitemapPaths(): string[] {
	return ['all', ...HUB_ZONE_ORDER].map((zone) => `/catalog/${encodeURIComponent(zone)}`);
}

/** Primary catalog zone for a target muscle (by exercise count in index). */
const TARGET_PRIMARY_ZONE: Record<string, CatalogZoneSlug> = {
	abs: 'waist',
	quads: 'legs',
	lats: 'back',
	calves: 'legs',
	pectorals: 'chest',
	glutes: 'legs',
	hamstrings: 'legs',
	adductors: 'legs',
	abductors: 'legs',
	triceps: 'upper arms',
	'cardiovascular system': 'cardio',
	spine: 'back',
	'upper back': 'back',
	biceps: 'upper arms',
	delts: 'shoulders',
	forearms: 'lower arms',
	traps: 'back',
	'serratus anterior': 'chest',
	'levator scapulae': 'neck'
};

export function isCatalogZone(value: string): value is CatalogZoneSlug {
	return isBodyPart(value) || value in VIRTUAL_CATALOG_ZONES;
}

export function catalogZoneBodyParts(slug: string): string[] {
	if (slug in VIRTUAL_CATALOG_ZONES) return [...VIRTUAL_CATALOG_ZONES[slug]];
	if (isBodyPart(slug)) return [slug];
	return [];
}

export function labelCatalogZone(slug: string, locale: AppLocale = 'ru'): string {
	if (slug === 'legs') return locale === 'ru' ? 'Ноги' : 'Legs';
	return labelBodyPart(slug, locale);
}

/** Hub cards: merge upper/lower legs into one «Ноги» entry. */
export function hubCatalogZones(bodyParts: string[]): CatalogZoneSlug[] {
	const set = new Set(bodyParts);
	const hasLegs = set.has('upper legs') || set.has('lower legs');
	return HUB_ZONE_ORDER.filter((zone) => {
		if (zone === 'legs') return hasLegs;
		return set.has(zone);
	});
}

export function catalogZonePath(
	bodyPart: string,
	params?: { equipment?: string; target?: string; q?: string; browse?: string }
): string {
	const slug = encodeURIComponent(bodyPart);
	const search = new URLSearchParams();
	if (params?.q?.trim()) search.set('q', params.q.trim());
	if (params?.equipment) search.set('equipment', params.equipment);
	if (params?.target) search.set('target', params.target);
	if (params?.browse) search.set('browse', params.browse);
	const qs = search.toString();
	return qs ? `/catalog/${slug}?${qs}` : `/catalog/${slug}`;
}

export function catalogEquipmentPath(bodyPart: string, equipment: string): string {
	return catalogZonePath(bodyPart, { equipment });
}

/** Target muscle whose home hub zone is `slug` (e.g. pectorals → chest). */
export function catalogTargetPrimaryZone(target: string): CatalogZoneSlug | undefined {
	return TARGET_PRIMARY_ZONE[target];
}

export function catalogTargetPath(target: string, bodyPartHint?: string): string {
	const zone =
		bodyPartHint && isCatalogZone(bodyPartHint)
			? bodyPartHint
			: (TARGET_PRIMARY_ZONE[target] ?? null);
	return zone ? catalogZonePath(zone, { target }) : catalogZonePath('all', { target });
}

/** Constructor «add exercise» opens the catalog hub (zones), not a flat list. */
export const BUILDER_ADD_EXERCISE_HREF = '/exercises?from=%2Fbuilder';

/** Start a blank draft (clears leftover name/exercises from a previous edit). */
export const BUILDER_NEW_HREF = '/builder?new=1';

/** Product AI draft (brief → plan → builder). */
export const AI_DRAFT_HREF = '/ai';

/** Recovery shortlist → LLM picks today's session (preview on /ai). */
export const AI_TODAY_HREF = '/ai?mode=today';

export const WORKOUTS_HREF = '/workouts';
export const WORKOUTS_HISTORY_HREF = '/workouts?tab=history';

export function isBuilderReturnPath(from: string | null | undefined): boolean {
	return from === '/builder' || Boolean(from?.startsWith('/builder?'));
}
