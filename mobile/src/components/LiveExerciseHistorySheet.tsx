import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
	exerciseLogWeightDelta,
	recentExerciseLogs,
	setKindMessageKey
} from '@repdraft/domain/session';
import type { WorkoutSession } from '@repdraft/domain/types';
import { formatRelativeDay } from '@repdraft/i18n/format';
import { useLocale } from '../state/locale';
import { useAppColors } from '../state/theme';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../theme';
import { BottomSheet } from './BottomSheet';

const SESSION_PAGE = 5;
const SETS_PREVIEW = 4;

type Props = {
	open: boolean;
	exerciseId: string | null;
	history: readonly WorkoutSession[];
	onOpenSession?: (sessionId: string) => void;
	onDismiss: () => void;
};

function formatSet(weightKg: number | null, reps: number | null, dash: string): string {
	if (weightKg == null && reps == null) return dash;
	const w = weightKg != null ? String(weightKg) : dash;
	const r = reps != null ? String(reps) : dash;
	return `${w}×${r}`;
}

/** Twin of web LiveExerciseHistorySheet for in-session glance at past sets. */
export function LiveExerciseHistorySheet({
	open,
	exerciseId,
	history,
	onOpenSession,
	onDismiss
}: Props) {
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const logs = useMemo(
		() => (exerciseId ? recentExerciseLogs([...history], exerciseId, SESSION_PAGE) : []),
		[exerciseId, history]
	);
	const [expandedSessions, setExpandedSessions] = useState<Record<string, boolean>>({});

	useEffect(() => {
		setExpandedSessions({});
	}, [exerciseId, open]);

	return (
		<BottomSheet
			open={open && Boolean(exerciseId)}
			raised
			onDismiss={onDismiss}
			label={tt('live.historyTitle')}
			maxHeight="78%"
			fillMaxHeight
		>
			<Text style={styles.title}>{tt('live.historyTitle')}</Text>
			<ScrollView
				style={styles.scroll}
				contentContainerStyle={styles.scrollContent}
				keyboardShouldPersistTaps="handled"
			>
				{logs.length === 0 ? (
					<Text style={styles.empty}>{tt('live.historyEmpty')}</Text>
				) : (
					logs.map((log, li) => {
						const delta =
							li + 1 < logs.length ? exerciseLogWeightDelta(log, logs[li + 1]!) : null;
						const expanded = Boolean(expandedSessions[log.sessionId]);
						const preview = expanded ? log.sets : log.sets.slice(0, SETS_PREVIEW);
						const more = log.sets.length - SETS_PREVIEW;
						const head = (
							<>
								<View style={styles.rowHead}>
									<Text style={styles.when}>{formatRelativeDay(log.finishedAt, locale)}</Text>
									{delta != null && delta !== 0 ? (
										<Text
											style={[
												styles.delta,
												delta > 0 ? styles.deltaUp : styles.deltaDown
											]}
										>
											{tt(delta > 0 ? 'exercise.deltaUp' : 'exercise.deltaDown', {
												delta: Math.abs(delta)
											})}
										</Text>
									) : null}
								</View>
								<Text style={styles.plan} numberOfLines={1}>
									{log.planName}
								</Text>
							</>
						);
						return (
							<View key={log.sessionId} style={styles.card}>
								{onOpenSession ? (
									<Pressable
										accessibilityRole="button"
										onPress={() => onOpenSession(log.sessionId)}
									>
										{head}
									</Pressable>
								) : (
									head
								)}
								{preview.map((set, si) => {
									const kind = set.kind ?? 'work';
									return (
										<View key={si} style={styles.setLine}>
											<Text style={styles.setIdx}>#{si + 1}</Text>
											<Text style={styles.setVal}>
												{formatSet(set.weightKg, set.reps, tt('exercise.dash'))}
											</Text>
											{kind !== 'work' ? (
												<Text style={styles.setKind}>{tt(setKindMessageKey(kind))}</Text>
											) : null}
										</View>
									);
								})}
								{more > 0 ? (
									<Pressable
										accessibilityRole="button"
										accessibilityState={{ expanded }}
										accessibilityLabel={
											expanded
												? tt('a11y.collapseHistorySets')
												: tt('a11y.expandHistorySets', { n: more })
										}
										onPress={() =>
											setExpandedSessions((prev) => ({
												...prev,
												[log.sessionId]: !prev[log.sessionId]
											}))
										}
										style={({ pressed }) => [styles.moreSetsBtn, pressed && styles.pressed]}
									>
										<Text style={styles.moreSets}>
											{expanded
												? tt('exercise.historyCollapseSets')
												: tt('exercise.historyMoreSets', { n: more })}
										</Text>
									</Pressable>
								) : null}
							</View>
						);
					})
				)}
			</ScrollView>
		</BottomSheet>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		title: {
			color: colors.text,
			fontSize: 20,
			fontWeight: '800',
			fontFamily: fontFamily.extrabold
		},
		scroll: { flexGrow: 1, flexShrink: 1 },
		scrollContent: { gap: space.md, paddingBottom: space.md },
		empty: {
			color: colors.muted,
			fontSize: 15,
			lineHeight: 22,
			fontFamily: fontFamily.regular
		},
		card: {
			gap: space.xs,
			padding: space.md,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.bg,
			minHeight: touchMin
		},
		rowHead: {
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'space-between',
			gap: space.sm
		},
		when: {
			color: colors.text,
			fontSize: 15,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		delta: { fontSize: 13, fontWeight: '700', fontFamily: fontFamily.bold },
		deltaUp: { color: colors.success },
		deltaDown: { color: colors.danger },
		plan: {
			color: colors.muted,
			fontSize: 13,
			fontFamily: fontFamily.medium
		},
		setLine: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: space.sm,
			minHeight: 28
		},
		setIdx: {
			width: 28,
			color: colors.muted,
			fontSize: 13,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		setVal: {
			flex: 1,
			color: colors.text,
			fontSize: 15,
			fontVariant: ['tabular-nums'],
			fontFamily: fontFamily.semibold
		},
		setKind: {
			color: colors.muted,
			fontSize: 12,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		moreSetsBtn: {
			alignSelf: 'flex-start',
			justifyContent: 'center',
			minHeight: touchMin,
			minWidth: touchMin,
			marginTop: space.xs
		},
		moreSets: {
			color: colors.accent,
			fontSize: 14,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		pressed: { opacity: 0.75 }
	});
}
