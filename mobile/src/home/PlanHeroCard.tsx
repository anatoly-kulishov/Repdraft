import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Play } from 'phosphor-react-native';
import { translatePlural } from '@repdraft/i18n/messages';
import type { WorkoutPlan, WorkoutSession } from '@repdraft/domain/types';
import { useLocale } from '../state/locale';
import { useAppColors } from '../state/theme';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../theme';

type HeroMeta = {
	exercises: number;
	minutes: number;
	summary: string;
};

type Props = {
	active: WorkoutSession | null;
	continueMeta: string | null;
	next: WorkoutPlan | null;
	heroMeta: HeroMeta | null;
	/** «Неделя 3 из 10» when today's plan is part of the active wave cycle. */
	cycleBadge: string | null;
	onContinue: (planId: string) => void;
	onOpenPlan: (planId: string) => void;
};

/**
 * Primary home CTA. Continue matches web `.home-continue-card`
 * (accent rail + compact play orb). Next plan keeps the same rhythm.
 */
export function PlanHeroCard({
	active,
	continueMeta,
	next,
	heroMeta,
	cycleBadge,
	onContinue,
	onOpenPlan
}: Props) {
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);

	if (active && continueMeta) {
		const planId = active.planId ?? 'active';
		return (
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={tt('home.continueWorkout')}
				onPress={() => onContinue(planId)}
				style={({ pressed }) => [styles.card, styles.continue, pressed && styles.pressed]}
			>
				<View style={styles.accentRail} />
				<View style={styles.row}>
					<View style={styles.body}>
						<Text style={styles.eyebrow}>{tt('home.workoutInProgress')}</Text>
						<Text style={styles.title} numberOfLines={1}>
							{active.planName || '-'}
						</Text>
						<Text style={styles.meta} numberOfLines={2}>
							{continueMeta}
						</Text>
					</View>
					<CompactPlay
						onPress={() => onContinue(planId)}
						colors={colors}
						label={tt('home.continue')}
					/>
				</View>
			</Pressable>
		);
	}

	if (!next || !heroMeta) return null;

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={tt('home.startWorkoutNamed', { name: next.name })}
			onPress={() => onOpenPlan(next.id)}
			style={({ pressed }) => [styles.card, pressed && styles.pressed]}
		>
			<View style={styles.row}>
				<View style={styles.body}>
					<Text style={styles.kicker}>{tt('home.planToday')}</Text>
					<Text style={styles.titleNext} numberOfLines={2}>
						{next.name || '-'}
					</Text>
					{cycleBadge ? <Text style={styles.cycle}>{cycleBadge}</Text> : null}
					<View style={styles.pills}>
						<Pill label={translatePlural(locale, 'home.pillExercises', heroMeta.exercises)} />
						{heroMeta.minutes > 0 ? (
							<Pill label={tt('home.pillMinutes', { n: heroMeta.minutes })} />
						) : null}
						{heroMeta.summary ? <Pill label={heroMeta.summary} accent /> : null}
					</View>
				</View>
				<CompactPlay
					onPress={() => onOpenPlan(next.id)}
					colors={colors}
					label={tt('home.begin')}
				/>
			</View>
		</Pressable>
	);
}

function Pill({ label, accent }: { label: string; accent?: boolean }) {
	const colors = useAppColors();
	const styles = useMemo(() => pillStyles(colors), [colors]);
	return (
		<View style={[styles.pill, accent && styles.pillAccent]}>
			<Text style={[styles.text, accent && styles.textAccent]} numberOfLines={1}>
				{label}
			</Text>
		</View>
	);
}

function CompactPlay({
	onPress,
	colors,
	label
}: {
	onPress: () => void;
	colors: ColorPalette;
	label: string;
}) {
	const styles = useMemo(() => playStyles(colors), [colors]);
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			onPress={onPress}
			hitSlop={4}
			style={({ pressed }) => [styles.wrap, pressed && styles.pressed]}
		>
			<LinearGradient
				colors={[colors.accentGradientStart, colors.accentFill]}
				start={{ x: 0, y: 1 }}
				end={{ x: 1, y: 0 }}
				style={styles.orb}
			>
				<Play color={colors.accentInk} size={20} weight="fill" />
			</LinearGradient>
		</Pressable>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		card: {
			backgroundColor: colors.panel,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			paddingVertical: space.lg,
			paddingHorizontal: space.lg,
			overflow: 'hidden'
		},
		continue: {
			paddingLeft: space.lg + 4
		},
		accentRail: {
			position: 'absolute',
			left: 0,
			top: 10,
			bottom: 10,
			width: 3,
			borderRadius: 999,
			backgroundColor: colors.accent
		},
		row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
		body: { flex: 1, minWidth: 0, gap: 4 },
		eyebrow: {
			fontSize: 12,
			lineHeight: 16,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			letterSpacing: 0.1,
			color: colors.accentText
		},
		kicker: {
			fontSize: 13,
			lineHeight: 17,
			fontWeight: '500',
			fontFamily: fontFamily.medium,
			letterSpacing: -0.1,
			color: colors.muted
		},
		title: {
			color: colors.text,
			fontSize: 17,
			lineHeight: 22,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			letterSpacing: -0.2
		},
		titleNext: {
			color: colors.text,
			fontSize: 17,
			lineHeight: 22,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			letterSpacing: -0.3
		},
		meta: {
			marginTop: 2,
			color: colors.muted,
			fontSize: 13,
			lineHeight: 18,
			fontFamily: fontFamily.regular
		},
		cycle: {
			color: colors.accentText,
			fontSize: 13,
			lineHeight: 18,
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 4 },
		pressed: { opacity: 0.85 }
	});
}

function pillStyles(colors: ColorPalette) {
	return StyleSheet.create({
		pill: {
			borderRadius: radius.tag,
			backgroundColor: colors.panelRaised,
			paddingHorizontal: space.sm,
			paddingVertical: 4
		},
		pillAccent: { backgroundColor: colors.accentDim },
		text: {
			fontSize: 12,
			lineHeight: 16,
			fontWeight: '500',
			fontFamily: fontFamily.medium,
			color: colors.text
		},
		textAccent: { color: colors.secondary }
	});
}

function playStyles(colors: ColorPalette) {
	return StyleSheet.create({
		wrap: {
			alignItems: 'center',
			justifyContent: 'center',
			minWidth: touchMin,
			minHeight: touchMin
		},
		orb: {
			width: touchMin,
			height: touchMin,
			borderRadius: 999,
			alignItems: 'center',
			justifyContent: 'center',
			paddingLeft: 2,
			shadowColor: colors.accent,
			shadowOpacity: 0.28,
			shadowRadius: 10,
			shadowOffset: { width: 0, height: 3 },
			elevation: 4
		},
		pressed: { opacity: 0.85 }
	});
}
