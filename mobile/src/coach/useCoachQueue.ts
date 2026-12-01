import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Share } from 'react-native';
import {
	buildCoachQueue,
	emptyQueueMute,
	nextLocalMidnight,
	queueItemVisible,
	type CoachQueueItem,
	type CoachQueueMute
} from '@repdraft/domain/coachQueue';
import { kvGetJson, kvSetJson } from '../storage/kv';
import { useLocale } from '../state/locale';
import type { CoachClientRow } from './useCoachClients';

const STORAGE_KEY = 'repdraft:coach-queue';
/** Cards on screen before "show more"; the rest of the queue is one tap away. */
const QUEUE_SLICE = 3;

type StoredMute = CoachQueueMute & { version: 1 };

/**
 * Morning queue over the cloud coach data (RN).
 *
 * Deep signals (stalled load, skipped exercise) need per-set history, which the
 * coach RPCs do not expose yet — so RN shows the summary layer (newcomer, idle)
 * and the web preview path adds the rest. Same builder, same priorities.
 */
export function useCoachQueue(rows: CoachClientRow[], onToast: (text: string) => void) {
	const { tt } = useLocale();
	const [mute, setMute] = useState<StoredMute>({ version: 1, ...emptyQueueMute() });
	const [expanded, setExpanded] = useState(false);

	useEffect(() => {
		let alive = true;
		void kvGetJson<StoredMute | null>(STORAGE_KEY, null).then((stored) => {
			if (!alive || !stored || stored.version !== 1) return;
			setMute({
				version: 1,
				hiddenUntil: stored.hiddenUntil ?? {},
				sentAt: stored.sentAt ?? {}
			});
		});
		return () => {
			alive = false;
		};
	}, []);

	const persist = useCallback((next: StoredMute) => {
		setMute(next);
		void kvSetJson(STORAGE_KEY, next);
	}, []);

	const all = useMemo(
		() =>
			buildCoachQueue(
				rows.map((row) => ({
					clientUserId: row.clientUserId,
					label: row.label,
					summary: row.summary
				})),
				{ limit: 12 }
			),
		[rows]
	);

	const items = useMemo(
		() => all.filter((item) => queueItemVisible(mute, item.id)),
		[mute, all]
	);

	const shown = expanded ? items : items.slice(0, QUEUE_SLICE);
	const rest = Math.max(0, items.length - QUEUE_SLICE);

	const draftFor = useCallback(
		(item: CoachQueueItem): string => {
			const params: Record<string, string | number> = { ...item.draftParams };
			if (item.exerciseId && params.exercise == null) {
				params.exercise = tt('coach.queueThisExercise');
			}
			if (item.altExerciseId && params.alt == null) {
				params.alt = tt('coach.queueOtherExercise');
			}
			return tt(item.draftKey, params);
		},
		[tt]
	);

	const copy = useCallback(
		async (item: CoachQueueItem) => {
			try {
				await Clipboard.setStringAsync(draftFor(item));
				persist({ ...mute, sentAt: { ...mute.sentAt, [item.id]: new Date().toISOString() } });
				onToast(tt('coach.queueCopied'));
			} catch {
				onToast(tt('coach.error.unknown'));
			}
		},
		[draftFor, mute, onToast, persist, tt]
	);

	const share = useCallback(
		async (item: CoachQueueItem) => {
			try {
				await Share.share({ message: draftFor(item) });
				// Handed to a messenger = handled for today.
				persist({ ...mute, sentAt: { ...mute.sentAt, [item.id]: new Date().toISOString() } });
			} catch {
				/* dismissed the share sheet */
			}
		},
		[draftFor, mute, persist]
	);

	const hide = useCallback(
		(item: CoachQueueItem) => {
			persist({
				...mute,
				hiddenUntil: { ...mute.hiddenUntil, [item.id]: nextLocalMidnight(new Date()).toISOString() }
			});
			onToast(tt('coach.queueHidden'));
		},
		[mute, onToast, persist, tt]
	);

	return {
		items,
		shown,
		rest,
		expanded,
		toggleExpanded: () => setExpanded((prev) => !prev),
		draftFor,
		copy,
		share,
		hide
	};
}

export type CoachQueueState = ReturnType<typeof useCoachQueue>;
