import type { LoggedSet, SetKind } from './types';

export function loggedSetKind(set: LoggedSet): SetKind {
	return set.kind ?? 'work';
}

/** i18n key for set type labels (live + history). */
export function setKindMessageKey(kind: SetKind): string {
	switch (kind) {
		case 'work':
			return 'live.setKindWork';
		case 'warmup':
			return 'live.setKindWarmup';
		case 'drop':
			return 'live.setKindDrop';
		case 'failure':
			return 'live.setKindFailure';
		default: {
			const _exhaustive: never = kind;
			return _exhaustive;
		}
	}
}

/** Working sets drive “last time” / progress memory (skip warm-up). */
export function isProgressSet(set: LoggedSet): boolean {
	return loggedSetKind(set) !== 'warmup';
}

/** Picker order in the live set sheet (web + RN). One copy on purpose. */
export const SET_KINDS: readonly SetKind[] = ['work', 'warmup', 'drop', 'failure'];
