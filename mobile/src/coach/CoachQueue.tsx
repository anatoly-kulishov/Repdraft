import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { clientInitials } from '@repdraft/domain/coach';
import type { CoachQueueItem } from '@repdraft/domain/coachQueue';
import { PrimaryButton } from '../components/PrimaryButton';
import { useLocale } from '../state/locale';
import { useAppColors } from '../state/theme';
import { fontFamily, radius, space, type ColorPalette } from '../theme';
import type { CoachClientRow } from './useCoachClients';
import { useCoachQueue } from './useCoachQueue';

type Props = {
	rows: CoachClientRow[];
	onToast: (text: string) => void;
	/** Deep-link into the client row (or the plan picker for a newcomer). */
	onOpen: (row: CoachClientRow) => void;
	/** Newcomer cards lead straight to "assign a plan". */
	onAssign: (row: CoachClientRow) => void;
};

/**
 * "What needs me today" — signal → draft → the coach sends it.
 * The app never messages a client on its own: the draft is copied or shared.
 */
export function CoachQueue({ rows, onToast, onOpen, onAssign }: Props) {
	const { tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const queue = useCoachQueue(rows, onToast);

	if (queue.items.length === 0) return null;

	const rowOf = (item: CoachQueueItem) =>
		rows.find((row) => row.clientUserId === item.clientUserId) ?? null;

	return (
		<View style={styles.block}>
			<View style={styles.head}>
				<Text style={styles.blockTitle}>{tt('coach.queueTitle')}</Text>
				<Text style={styles.count}>{tt('coach.queueCount', { n: queue.items.length })}</Text>
			</View>
			<Text style={styles.trust}>{tt('coach.queueTrust')}</Text>
			<View style={styles.card}>
				{queue.shown.map((item, idx) => {
					const row = rowOf(item);
					return (
						<View key={item.id} style={[styles.item, idx > 0 && styles.itemDivider]}>
							<View style={styles.itemHead}>
								<View style={styles.avatar}>
									<Text style={styles.avatarText}>{clientInitials(item.clientLabel)}</Text>
								</View>
								<View style={styles.itemCopy}>
									<Text style={styles.name} numberOfLines={1}>
										{item.clientLabel}
									</Text>
									<Text
										style={[
											styles.title,
											item.severity === 'risk' && styles.titleRisk
										]}
									>
										{tt(item.titleKey, item.titleParams)}
									</Text>
									<Text style={styles.why}>{tt(item.whyKey, item.whyParams)}</Text>
								</View>
								<View
									style={[
										styles.dot,
										item.severity === 'risk' ? styles.dotRisk : styles.dotAttention
									]}
								/>
							</View>
							<View style={styles.draft}>
								<Text style={styles.draftLabel}>{tt('coach.queueDraftLabel')}</Text>
								<Text style={styles.draftText}>{queue.draftFor(item)}</Text>
							</View>
							<View style={styles.actions}>
								<PrimaryButton
									label={tt('coach.queueCopy')}
									variant="secondary"
									compact
									onPress={() => void queue.copy(item)}
								/>
								<PrimaryButton
									label={tt('coach.queueShare')}
									variant="ghost"
									compact
									onPress={() => void queue.share(item)}
								/>
								<PrimaryButton
									label={
										item.signal === 'newcomer'
											? tt('coach.assignTitle')
											: tt('coach.queueOpen')
									}
									variant="ghost"
									compact
									onPress={() => {
										if (!row) return;
										if (item.signal === 'newcomer') onAssign(row);
										else onOpen(row);
									}}
								/>
							</View>
							<Pressable
								accessibilityRole="button"
								onPress={() => queue.hide(item)}
								style={({ pressed }) => [styles.hide, pressed && styles.pressed]}
							>
								<Text style={styles.hideText}>{tt('coach.queueHide')}</Text>
							</Pressable>
						</View>
					);
				})}
			</View>
			{queue.rest > 0 || queue.expanded ? (
				<Pressable
					accessibilityRole="button"
					onPress={queue.toggleExpanded}
					style={({ pressed }) => [styles.more, pressed && styles.pressed]}
				>
					<Text style={styles.moreText}>
						{queue.expanded
							? tt('coach.queueLess')
							: tt('coach.queueMore', { n: queue.rest })}
					</Text>
				</Pressable>
			) : null}
		</View>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		block: { gap: space.xs },
		head: {
			flexDirection: 'row',
			alignItems: 'baseline',
			justifyContent: 'space-between',
			gap: space.sm
		},
		blockTitle: {
			color: colors.text,
			fontSize: 17,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		count: { color: colors.muted, fontSize: 12, fontFamily: fontFamily.regular },
		trust: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fontFamily.regular },
		card: {
			marginTop: space.xs,
			backgroundColor: colors.panel,
			borderRadius: radius.md,
			overflow: 'hidden'
		},
		item: { padding: space.md, gap: space.sm },
		itemDivider: { borderTopWidth: 1, borderTopColor: colors.bg },
		itemHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
		avatar: {
			width: 36,
			height: 36,
			borderRadius: 18,
			alignItems: 'center',
			justifyContent: 'center',
			backgroundColor: colors.accentDim
		},
		avatarText: {
			color: colors.accentText,
			fontSize: 12,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		itemCopy: { flex: 1, minWidth: 0, gap: 2 },
		name: { color: colors.text, fontSize: 14, fontFamily: fontFamily.semibold },
		title: { color: colors.text, fontSize: 14, lineHeight: 19, fontFamily: fontFamily.semibold },
		titleRisk: { color: colors.danger },
		why: { color: colors.muted, fontSize: 12, lineHeight: 17, fontFamily: fontFamily.regular },
		dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
		dotRisk: { backgroundColor: colors.danger },
		dotAttention: { backgroundColor: colors.accentText },
		draft: {
			borderRadius: radius.control,
			backgroundColor: colors.bg,
			paddingHorizontal: space.sm,
			paddingVertical: space.sm,
			gap: 4
		},
		draftLabel: {
			color: colors.muted,
			fontSize: 10,
			letterSpacing: 0.4,
			textTransform: 'uppercase',
			fontFamily: fontFamily.semibold
		},
		draftText: { color: colors.text, fontSize: 13, lineHeight: 19, fontFamily: fontFamily.regular },
		actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignItems: 'center' },
		hide: { alignSelf: 'flex-start', paddingVertical: 6 },
		hideText: { color: colors.muted, fontSize: 12, fontFamily: fontFamily.regular },
		more: { alignSelf: 'flex-start', paddingVertical: space.xs },
		moreText: { color: colors.accentText, fontSize: 13, fontFamily: fontFamily.semibold },
		pressed: { opacity: 0.6 }
	});
}
