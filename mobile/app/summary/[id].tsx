import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
	Alert,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View
} from 'react-native';
import { CircleCheck } from 'lucide-react-native';
import { pickCatalogExerciseForBodyPart } from '@repdraft/domain/trainingLoad';
import {
	completedExerciseCount,
	completedSetCount,
	loggedSetKind,
	planVsActualParts,
	previousPlanSession,
	sessionDurationMs,
	sessionVolumeKg,
	setKindMessageKey,
	visibleSessionExerciseIndices
} from '@repdraft/domain/session';
import { formatDurationMs } from '@repdraft/i18n/format';
import type { WorkoutSession } from '@repdraft/domain/types';
import { measureOf } from '@repdraft/domain/workout';
import {
	exerciseDisplayName,
	getIndexItem,
	loadExerciseIndex,
	refreshCustomsCache
} from '../../src/catalog/loadIndex';
import { EmptyState } from '../../src/components/EmptyState';
import { SessionRatingPanel } from '../../src/components/SessionRatingPanel';
import { SummaryLoadPanel } from '../../src/components/SummaryLoadPanel';
import { PageSkeleton } from '../../src/components/PageSkeleton';
import { Panel } from '../../src/components/Panel';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import {
	formatHealthSnapshotLine,
	loadLastHealthSnapshot,
	type HealthWorkoutSnapshot
} from '../../src/health';
import { useBottomChromePad } from '../../src/layout/safe';
import { routeParam } from '../../src/nav/params';
import { appendExerciseToHomePlan } from '../../src/lib/planPatch';
import { useLocale } from '../../src/state/locale';
import { useAppColors } from '../../src/state/theme';
import { sessionsRepo } from '../../src/storage/sessionsRepo';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../../src/theme';

export default function SummaryScreen() {
	const { id: idParam } = useLocalSearchParams<{ id: string }>();
	const id = routeParam(idParam);
	const router = useRouter();
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const bottomPad = useBottomChromePad(space.md);
	const scrollPad = bottomPad + 88;
	const [session, setSession] = useState<WorkoutSession | null>(null);
	const [prevVolume, setPrevVolume] = useState<number | null>(null);
	const [healthSnap, setHealthSnap] = useState<HealthWorkoutSnapshot | null>(null);
	const [expanded, setExpanded] = useState<Record<string, boolean>>({});
	const [allSessions, setAllSessions] = useState<WorkoutSession[]>([]);
	const [loaded, setLoaded] = useState(false);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			await refreshCustomsCache();
			const found = id ? await sessionsRepo.get(id) : null;
			if (!cancelled) setSession(found);
			const all = await sessionsRepo.list();
			if (!cancelled) setAllSessions(all);
			if (found) {
				const prev = previousPlanSession(all, found);
				if (!cancelled) setPrevVolume(prev ? sessionVolumeKg(prev) : null);
			}
			if (id) {
				const snap = await loadLastHealthSnapshot(id);
				if (!cancelled) setHealthSnap(snap);
			}
			if (!cancelled) setLoaded(true);
		})();
		return () => {
			cancelled = true;
		};
	}, [id]);

	if (!session) {
		if (!loaded) return <PageSkeleton variant="summary" />;
		/* Unknown/deleted id: web shows an empty state, the phone used to spin forever. */
		return (
			<View style={styles.root}>
				<EmptyState
					title={tt('live.noPlan')}
					description={tt('workouts.emptyDesc')}
					actionLabel={tt('nav.workouts')}
					onAction={() => router.replace('/history')}
				/>
			</View>
		);
	}

	const volume = Math.round(sessionVolumeKg(session));
	const delta = prevVolume != null ? volume - Math.round(prevVolume) : null;
	/* Web lists logged work only: skipped / untouched slots are not a result. */
	const visible = visibleSessionExerciseIndices(session).filter((ei) =>
		session.exercises[ei]?.sets.some((set) => set.completed)
	);

	async function addToPlan(bodyPart: string) {
		const exerciseId = pickCatalogExerciseForBodyPart(loadExerciseIndex(), bodyPart);
		if (!exerciseId) {
			Alert.alert(tt('common.error'), tt('summary.addFail'));
			return;
		}
		const patch = await appendExerciseToHomePlan(exerciseId);
		if (!patch) {
			Alert.alert(tt('common.error'), tt('summary.addFail'));
			return;
		}
		router.push(`/builder/${patch.planId}`);
	}

	return (
		<View style={styles.root}>
			<ScrollView
				style={styles.flex}
				contentContainerStyle={[styles.scroll, { paddingBottom: scrollPad }]}
			>
			<View style={styles.hero}>
				<View style={styles.checkGlow}>
					<CircleCheck size={36} color={colors.accentInk} strokeWidth={2.5} />
				</View>
				<Text style={styles.title} numberOfLines={2}>
					{session.planName}
				</Text>
			</View>
			{healthSnap ? (
					<Panel>
						<Text style={styles.healthTitle}>{tt('health.fromHealth')}</Text>
						<Text style={styles.healthLine}>
							{formatHealthSnapshotLine(healthSnap, tt)}
						</Text>
					</Panel>
				) : null}
				<View style={styles.stats}>
					<View style={styles.stat}>
						<Text style={styles.statLabel}>{tt('summary.duration')}</Text>
						<Text style={styles.statValue}>
							{formatDurationMs(sessionDurationMs(session) ?? 0, { extended: true })}
						</Text>
					</View>
					<View style={styles.stat}>
						<Text style={styles.statLabel}>{tt('summary.exercises')}</Text>
						<Text style={styles.statValue}>{completedExerciseCount(session)}</Text>
					</View>
					<View style={styles.stat}>
						<Text style={styles.statLabel}>{tt('summary.sets')}</Text>
						<Text style={styles.statValue}>{completedSetCount(session)}</Text>
					</View>
					<View style={styles.stat}>
						<Text style={styles.statLabel}>{tt('summary.volume')}</Text>
						<Text style={styles.statValue}>{volume} {tt('pr.kg')}</Text>
						{delta != null && delta !== 0 ? (
							<Text style={styles.delta}>
								{tt(delta > 0 ? 'summary.volumeUp' : 'summary.volumeDown', {
									delta: Math.abs(delta)
								})}
							</Text>
						) : null}
					</View>
				</View>

				{completedSetCount(session) > 0 ? (
					<SessionRatingPanel sessionId={session.id} />
				) : null}

				<SummaryLoadPanel
					session={session}
					allSessions={allSessions}
					bodyPartFor={(id) => getIndexItem(id)?.body_part ?? null}
					onAddToPlan={(part) => void addToPlan(part)}
				/>

				{visible.map((ei) => {
					const ex = session.exercises[ei];
					if (!ex) return null;
					const key = `${ei}:${ex.exerciseId}`;
					const open = expanded[key] ?? true;
					const done = ex.sets.filter((s) => s.completed);
					const fact = planVsActualParts(ex);
					return (
						<Panel key={key} style={styles.card}>
							<Pressable
								style={styles.cardHead}
								onPress={() => setExpanded((m) => ({ ...m, [key]: !open }))}
							>
								<View style={styles.cardTitleWrap}>
									<Text style={styles.cardTitle} numberOfLines={2}>
										{exerciseDisplayName(ex.exerciseId, locale)}
									</Text>
									{fact ? (
										<Text style={[styles.planFact, fact.under && styles.planFactUnder]}>
											{tt('summary.planVsActual', {
												plan: fact.plan,
												actual: fact.actual
											})}
										</Text>
									) : null}
								</View>
								<Text style={styles.cardMeta}>
									{done.length}/{ex.sets.length}
								</Text>
							</Pressable>
							{open
								? done.map((set, si) => {
										const kind = loggedSetKind(set);
										const measure = measureOf(ex, getIndexItem(ex.exerciseId));
										return (
											<Text key={si} style={styles.setLine}>
												{si + 1}.{' '}
												{measure === 'seconds'
													? `${set.reps ?? '-'} ${tt('common.sec')}`
													: measure === 'minutes'
														? `${set.reps ?? '-'} ${tt('common.min')}`
														: `${set.weightKg ?? '-'} × ${set.reps ?? '-'}`}
												{kind !== 'work' ? ` · ${tt(setKindMessageKey(kind))}` : ''}
											</Text>
										);
									})
								: null}
						</Panel>
					);
				})}
			</ScrollView>
			<View style={[styles.footer, { paddingBottom: bottomPad }]}>
				<PrimaryButton label={tt('summary.done')} onPress={() => router.replace('/')} />
				<PrimaryButton
					label={tt('summary.openSession')}
					variant="link"
					onPress={() => router.push(`/history/${session.id}`)}
				/>
			</View>
		</View>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
	root: { flex: 1, backgroundColor: colors.bg },
	flex: { flex: 1 },
		scroll: {
			paddingTop: space.lg,
			paddingHorizontal: space.page,
			gap: space.lg
		},
		hero: { alignItems: 'center', gap: space.md, paddingVertical: space.sm },
		checkGlow: {
			width: 72,
			height: 72,
			borderRadius: radius.pill,
			alignItems: 'center',
			justifyContent: 'center',
			backgroundColor: colors.accentFill,
			shadowColor: colors.accent,
			shadowOpacity: 0.55,
			shadowRadius: 18,
			shadowOffset: { width: 0, height: 0 },
			elevation: 8
		},
		title: {
			color: colors.text,
			fontSize: 22,
			fontWeight: '800',
			fontFamily: fontFamily.extrabold,
			textAlign: 'center'
		},
		healthTitle: { color: colors.text, fontWeight: '700', fontSize: 15, fontFamily: fontFamily.bold },
		healthLine: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fontFamily.regular },
		stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
		stat: {
			width: '47%',
			backgroundColor: colors.panel,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			padding: space.md
		},
		statLabel: { color: colors.muted, fontSize: 12, fontFamily: fontFamily.regular },
		statValue: {
			color: colors.text,
			fontSize: 22,
			fontWeight: '800',
			marginTop: 6,
			fontVariant: ['tabular-nums'],
			fontFamily: fontFamily.extrabold
		},
		delta: { color: colors.muted, marginTop: 4, fontSize: 13, fontWeight: '600', fontFamily: fontFamily.semibold },
		card: { gap: 6 },
		cardHead: {
			minHeight: touchMin,
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'space-between',
			gap: space.sm
		},
		cardTitleWrap: { flex: 1, gap: 2 },
		cardTitle: { color: colors.text, fontWeight: '800', fontSize: 16, fontFamily: fontFamily.extrabold },
		planFact: { color: colors.muted, fontSize: 13, fontWeight: '600', fontFamily: fontFamily.semibold },
		planFactUnder: { color: colors.danger },
		cardMeta: { color: colors.muted, fontWeight: '600', fontFamily: fontFamily.semibold },
		setLine: { color: colors.muted, fontSize: 14, fontFamily: fontFamily.regular },
		footer: {
			paddingHorizontal: space.lg,
			paddingTop: space.md,
			borderTopWidth: 1,
			borderTopColor: colors.border,
			backgroundColor: colors.bg
		}
	});
}
