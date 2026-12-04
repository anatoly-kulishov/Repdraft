import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
	CaretRight
} from 'phosphor-react-native';
import { formatKgInt } from '@repdraft/domain/format';
import type { ProgressOverview, ProgressPeriod } from '@repdraft/domain/progressOverview';
import { useLocale } from '../state/locale';
import { useAppColors } from '../state/theme';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../theme';

type Props = {
	overview: ProgressOverview;
	period: ProgressPeriod;
	onOpen: () => void;
};

/** Period summary cards (workouts + volume) with period-over-period deltas, shared with /progress. */
export function HomeProgressCards({ overview, period, onOpen }: Props) {
	const { tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const cards = overview.cards;

	const periodNoun =
		period === 7
			? tt('progress.periodPastWeek')
			: period === 30 || period === 90
				? tt('progress.periodPastDays', { n: period })
				: '';

	const title =
		period === 'all'
			? tt('home.progressTitleAll')
			: tt('home.progressTitleDays', { n: period });

	const workoutsDelta =
		cards.workoutsDelta == null
			? ''
			: cards.workoutsDelta === 0
				? tt('progress.deltaNone')
				: tt('progress.deltaWorkouts', {
						sign: cards.workoutsDelta > 0 ? '+' : '',
						n: cards.workoutsDelta,
						p: periodNoun
					});
	const volumeDelta =
		cards.volumeKgDelta == null
			? ''
			: cards.volumeKgDelta === 0
				? tt('progress.deltaNone')
				: tt('progress.deltaVolume', {
						sign: cards.volumeKgDelta > 0 ? '+' : '',
						n: formatKgInt(cards.volumeKgDelta)
					});

	return (
		<View style={styles.section}>
			<View style={styles.sectionHead}>
				<Text style={styles.sectionTitle}>{title}</Text>
				<Pressable
					accessibilityRole="button"
					style={styles.sectionLink}
					onPress={onOpen}
				>
					<Text style={styles.sectionLinkText}>{tt('home.progressOpen')}</Text>
					<CaretRight color={colors.mutedSoft} size={16} weight="bold" />
				</Pressable>
			</View>
			<View style={styles.row}>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={tt('nav.progress')}
					style={({ pressed }) => [styles.card, pressed && styles.pressed]}
					onPress={onOpen}
				>
					<Text style={styles.label}>{tt('progress.cardWorkouts')}</Text>
					<Text style={styles.value}>{cards.workouts}</Text>
					<Text
						style={[
							styles.delta,
							(cards.workoutsDelta ?? 0) <= 0 && styles.deltaFlat
						]}
					>
						{workoutsDelta}
					</Text>
				</Pressable>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={tt('nav.progress')}
					style={({ pressed }) => [styles.card, pressed && styles.pressed]}
					onPress={onOpen}
				>
					<Text style={styles.label}>{tt('progress.cardVolume')}</Text>
					<Text style={styles.valueSm}>
						{formatKgInt(cards.volumeKg)} {tt('common.kg')}
					</Text>
					<Text
						style={[styles.delta, (cards.volumeKgDelta ?? 0) <= 0 && styles.deltaFlat]}
					>
						{volumeDelta}
					</Text>
				</Pressable>
			</View>
		</View>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		section: { gap: space.md },
		sectionHead: {
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'space-between',
			minHeight: touchMin
		},
		sectionTitle: {
			fontSize: 17,
			lineHeight: 22,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			letterSpacing: -0.2,
			color: colors.text
		},
		sectionLink: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: 2,
			minHeight: touchMin,
			paddingHorizontal: space.sm
		},
		sectionLinkText: {
			fontSize: 14,
			lineHeight: 18,
			fontWeight: '500',
			fontFamily: fontFamily.medium,
			color: colors.mutedSoft
		},
		row: { flexDirection: 'row', gap: space.md },
		card: {
			flex: 1,
			gap: space.xs,
			minHeight: 88,
			backgroundColor: colors.panel,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			paddingHorizontal: space.lg,
			paddingVertical: space.md,
			justifyContent: 'center'
		},
		label: {
			fontSize: 12,
			lineHeight: 16,
			fontWeight: '500',
			fontFamily: fontFamily.medium,
			letterSpacing: -0.1,
			color: colors.muted
		},
		value: {
			fontSize: 18,
			lineHeight: 22,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			color: colors.text
		},
		valueSm: {
			fontSize: 18,
			lineHeight: 22,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			color: colors.text
		},
		delta: {
			fontSize: 12,
			lineHeight: 16,
			fontWeight: '400',
			fontFamily: fontFamily.regular,
			color: colors.success
		},
		deltaFlat: { color: colors.mutedSoft },
		pressed: { opacity: 0.85 }
	});
}
