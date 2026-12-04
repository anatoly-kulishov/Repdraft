import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { FlatList } from 'react-native-gesture-handler';
import { CaretRight, Clock, Plus, FadersHorizontal } from 'phosphor-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { proFromAppMetadata } from '@repdraft/domain/entitlement';
import { buildDemoPlan } from '@repdraft/domain/onboarding';
import {
	collectPlanTargetFacets,
	createEmptyDraft,
	duplicatePlan,
	planExerciseSlotCount,
	planHasTarget,
	planTargetSummary,
	resolveHomeNextPlan,
	sortPlansByUserOrder
} from '@repdraft/domain/workout';
import { PLANS_PAGE_SIZE } from '@repdraft/domain/home';
import { cycleProgressNow, cycleWeeksSummary, type Mesocycle } from '@repdraft/domain/cycle';
import type { WorkoutPlan, WorkoutSession } from '@repdraft/domain/types';
import { fetchBillingStatus } from '../../src/auth/accountApi';
import { getSupabase } from '../../src/auth/supabase';
import { loadExerciseIndex } from '../../src/catalog/loadIndex';
import { EmptyState } from '../../src/components/EmptyState';
import { MuscleFilterSheet } from '../../src/components/MuscleFilterSheet';
import { PageSkeleton } from '../../src/components/PageSkeleton';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import { SwipeableRow } from '../../src/components/SwipeableRow';
import { RecognizeProgramSheet } from '../../src/program/RecognizeProgramSheet';
import { useLocale } from '../../src/state/locale';
import { readCycle } from '../../src/state/cycle';
import { useTabScreenPad } from '../../src/layout/safe';
import { useAppColors } from '../../src/state/theme';
import { readHomeNextPlanId, writeHomeNextPlanId } from '../../src/live/homeNext';
import { readPlanOrder, writePlanOrder } from '../../src/live/planOrder';
import { plansRepo } from '../../src/storage/plansRepo';
import { sessionsRepo } from '../../src/storage/sessionsRepo';
import { deletePlanRemote, pushPlan } from '../../src/sync/cloudSync';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../../src/theme';

export default function WorkoutsTab() {
	const router = useRouter();
	const navigation = useNavigation();
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const tabPad = useTabScreenPad(space.lg);
	const [plans, setPlans] = useState<WorkoutPlan[]>([]);
	const [recentPlanId, setRecentPlanId] = useState<string | null>(null);
	const [pinnedNextId, setPinnedNextId] = useState<string | null>(null);
	const [planOrder, setPlanOrder] = useState<string[]>([]);
	const [loading, setLoading] = useState(true);
	const [searchQuery, setSearchQuery] = useState('');
	const [plansVisibleLimit, setPlansVisibleLimit] = useState(PLANS_PAGE_SIZE);
	const [muscleFilter, setMuscleFilter] = useState('');
	const [muscleSheetOpen, setMuscleSheetOpen] = useState(false);
	const [isPro, setIsPro] = useState(false);
	const [signedIn, setSignedIn] = useState(false);
	const [recognizeOpen, setRecognizeOpen] = useState(false);
	const [cycle, setCycle] = useState<Mesocycle | null>(null);
	const [cycleSessions, setCycleSessions] = useState<WorkoutSession[]>([]);

	useLayoutEffect(() => {
		navigation.setOptions({
			headerRight: () => (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={tt('workouts.openHistory')}
					hitSlop={8}
					onPress={() => router.push('/history')}
					style={({ pressed }) => [styles.headerIconBtn, pressed && styles.pressed]}
				>
					<Clock color={colors.text} size={20} weight="bold" />
				</Pressable>
			)
		});
	}, [navigation, router, tt, colors.text, styles.headerIconBtn, styles.pressed]);

	const reload = useCallback(async () => {
		const [list, sessions, order, pinned, storedCycle] = await Promise.all([
			plansRepo.list(),
			sessionsRepo.list(),
			readPlanOrder(),
			readHomeNextPlanId(),
			readCycle()
		]);
		const ordered = sortPlansByUserOrder(list, order);
		const nextOrder = order.length > 0 ? order : ordered.map((p) => p.id);
		if (order.length === 0 && ordered.length > 0) {
			await writePlanOrder(nextOrder);
		}
		const lastFinished = sessions.find((s) => s.finishedAt && s.planId);
		setPlanOrder(nextOrder);
		setPlans(ordered);
		setRecentPlanId(lastFinished?.planId ?? null);
		setPinnedNextId(pinned);
		setCycle(storedCycle);
		setCycleSessions(sessions.filter((session) => session.finishedAt));
		const sb = getSupabase();
		if (sb) {
			const { data } = await sb.auth.getSession();
			const user = data.session?.user ?? null;
			setSignedIn(Boolean(user));
			const metaPro = proFromAppMetadata(
				user?.app_metadata as Record<string, unknown> | undefined
			).pro;
			const remote = await fetchBillingStatus();
			setIsPro(remote?.pro ?? metaPro);
		} else {
			setSignedIn(false);
			setIsPro(false);
		}
		setLoading(false);
	}, []);

	useFocusEffect(
		useCallback(() => {
			void reload();
		}, [reload])
	);

	async function createBlank() {
		try {
			const plan = createEmptyDraft(tt('workouts.newName'));
			await plansRepo.save(plan);
			const check = await plansRepo.get(plan.id);
			if (!check) {
				Alert.alert(tt('builder.saveFail'));
				return;
			}
			router.push(`/builder/${plan.id}`);
		} catch {
			Alert.alert(tt('builder.saveFail'));
		}
	}

	async function quickStart() {
		try {
			const plan = buildDemoPlan(tt('workouts.quick'));
			await plansRepo.save(plan);
			router.push(`/plan/${plan.id}`);
		} catch {
			Alert.alert(tt('builder.saveFail'));
		}
	}

	async function duplicate(plan: WorkoutPlan) {
		const copy = duplicatePlan(plan);
		await plansRepo.save(copy);
		try {
			await pushPlan(copy);
		} catch {
			/* offline */
		}
		router.push(`/builder/${copy.id}`);
	}

	async function movePlan(plan: WorkoutPlan, direction: -1 | 1) {
		const idx = planOrder.indexOf(plan.id);
		if (idx < 0) return;
		const nextIdx = idx + direction;
		if (nextIdx < 0 || nextIdx >= planOrder.length) return;
		const next = [...planOrder];
		[next[idx], next[nextIdx]] = [next[nextIdx], next[idx]];
		await writePlanOrder(next);
		void reload();
	}

	function confirmDelete(plan: WorkoutPlan) {
		Alert.alert(tt('records.delete'), plan.name || tt('workouts.duplicate'), [
			{ text: tt('common.cancel'), style: 'cancel' },
			{
				text: tt('records.delete'),
				style: 'destructive',
				onPress: () => {
					void (async () => {
						await plansRepo.remove(plan.id);
						try {
							await deletePlanRemote(plan.id);
						} catch {
							/* offline */
						}
						void reload();
					})();
				}
			}
		]);
	}

	const next = useMemo(
		() => resolveHomeNextPlan(plans, recentPlanId, pinnedNextId),
		[plans, recentPlanId, pinnedNextId]
	);
	const indexById = useMemo(
		() => new Map(loadExerciseIndex().map((item) => [item.id, item] as const)),
		[]
	);
	const muscleFacets = useMemo(
		() => collectPlanTargetFacets(plans, indexById, locale),
		[plans, indexById, locale]
	);
	const filteredPlans = useMemo(() => {
		let list = plans;
		const q = searchQuery.trim().toLowerCase();
		if (q) list = list.filter((p) => (p.name ?? '').toLowerCase().includes(q));
		if (muscleFilter) list = list.filter((p) => planHasTarget(p, indexById, muscleFilter));
		return list;
	}, [plans, searchQuery, muscleFilter, indexById]);
	const visiblePlans = useMemo(
		() => filteredPlans.slice(0, plansVisibleLimit),
		[filteredPlans, plansVisibleLimit]
	);
	const filtersActive = searchQuery.trim().length > 0 || muscleFilter !== '';
	const hasPlans = plans.length > 0;

	const cycleWeeks = useMemo(
		() => (cycle ? cycleWeeksSummary(cycle, cycleSessions) : []),
		[cycle, cycleSessions]
	);
	const cycleNow = useMemo(() => (cycle ? cycleProgressNow(cycle) : null), [cycle]);
	const cycleDone = useMemo(
		() => cycleWeeks.reduce((sum, week) => sum + week.done, 0),
		[cycleWeeks]
	);
	const cyclePlanned = cycle ? cycle.weeks * cycle.planIds.length : 0;

	function loadMorePlans() {
		if (plansVisibleLimit >= filteredPlans.length) return;
		setPlansVisibleLimit(Math.min(filteredPlans.length, plansVisibleLimit + PLANS_PAGE_SIZE));
	}

	function clearFilters() {
		setSearchQuery('');
		setMuscleFilter('');
		setPlansVisibleLimit(PLANS_PAGE_SIZE);
	}

	if (loading && plans.length === 0) {
		return <PageSkeleton variant="home" />;
	}

	return (
		<View style={styles.root}>
			<FlatList
				style={styles.flexList}
				data={visiblePlans}
				keyExtractor={(item) => item.id}
				ListHeaderComponent={
					<View style={styles.headerWrap}>
						<Text style={styles.leadHint}>
							{signedIn ? tt('workouts.cloud') : tt('workouts.local')}
						</Text>
						{cycle && cycleNow ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={tt('cycle.open')}
								onPress={() => router.push('/cycle')}
								style={({ pressed }) => [
									styles.cycleCard,
									styles.cycleCardAccent,
									pressed && styles.pressed
								]}
							>
								<View style={styles.cycleCardMain}>
									<View style={styles.cycleCardHead}>
										<Text style={styles.cycleCardKicker}>{tt('cycle.cardTitle')}</Text>
										<Text style={styles.cycleCardWeek}>
											{tt('cycle.cardWeek', {
												week: cycleNow.week,
												total: cycle.weeks
											})}
										</Text>
									</View>
									{cycle.name.trim().toLowerCase() !==
									tt('cycle.cardTitle').trim().toLowerCase() ? (
										<Text style={styles.cycleCardName} numberOfLines={1}>
											{cycle.name}
										</Text>
									) : null}
									<Text style={styles.cycleCardMeta}>
										{tt('cycle.cardMeta', { done: cycleDone, planned: cyclePlanned })}
									</Text>
								</View>
								<CaretRight color={colors.mutedSoft} size={16} weight="bold" />
							</Pressable>
						) : (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={tt('cycle.open')}
								onPress={() => router.push('/cycle')}
								style={({ pressed }) => [styles.cycleCard, pressed && styles.pressed]}
							>
								<View style={styles.cycleCardMain}>
									<Text style={styles.cycleCardKicker}>{tt('cycle.cardTitle')}</Text>
									<Text style={styles.cycleCardName}>{tt('cycle.cardEmptyTitle')}</Text>
									<Text style={styles.cycleCardMeta}>{tt('cycle.cardEmptyHint')}</Text>
								</View>
								<CaretRight color={colors.mutedSoft} size={16} weight="bold" />
							</Pressable>
						)}
						{hasPlans ? (
							<View style={styles.searchBlock}>
								<View style={styles.filterRow}>
									<TextInput
										value={searchQuery}
										onChangeText={(v) => {
											setSearchQuery(v);
											setPlansVisibleLimit(PLANS_PAGE_SIZE);
										}}
										placeholder={tt('workouts.searchPh')}
										placeholderTextColor={colors.muted}
										style={styles.search}
										autoCapitalize="none"
										autoCorrect={false}
										clearButtonMode="while-editing"
									/>
									{muscleFacets.length > 0 ? (
										<Pressable
											accessibilityRole="button"
											accessibilityLabel={tt('workouts.muscleFilter')}
											style={({ pressed }) => [
												styles.filterBtn,
												Boolean(muscleFilter) && styles.filterBtnActive,
												pressed && styles.pressed
											]}
											onPress={() => setMuscleSheetOpen(true)}
										>
											<FadersHorizontal color={colors.text} size={20} weight="bold" />
											{muscleFilter ? <View style={styles.filterDot} /> : null}
										</Pressable>
									) : null}
								</View>
								{filtersActive && filteredPlans.length > 0 ? (
									<Text style={styles.matchCount}>
										{tt('workouts.plansMatches', { n: filteredPlans.length })}
									</Text>
								) : null}
							</View>
						) : null}
					</View>
				}
				ListEmptyComponent={
					<View>
						{hasPlans && filtersActive ? (
							<EmptyState
								title={tt('workouts.plansFilterEmptyTitle')}
								description={tt('workouts.plansFilterEmptyDesc')}
								actionLabel={tt('catalog.reset')}
								onAction={clearFilters}
							/>
						) : (
							<>
								<EmptyState
									title={tt('workouts.emptyTitle')}
									description={tt('workouts.emptyDesc')}
									actionLabel={tt('workouts.create')}
									onAction={() => void createBlank()}
								/>
								{isPro ? (
									<View style={styles.emptyRecognize}>
										<PrimaryButton
											label={tt('recognize.cta')}
											variant="ghost"
											onPress={() => setRecognizeOpen(true)}
										/>
									</View>
								) : (
									<View style={styles.emptyRecognize}>
										<PrimaryButton
											label={tt('workouts.quick')}
											variant="secondary"
											onPress={() => void quickStart()}
										/>
									</View>
								)}
							</>
						)}
					</View>
				}
				onEndReached={loadMorePlans}
				onEndReachedThreshold={0.5}
				contentContainerStyle={[styles.list, { paddingBottom: tabPad }]}
				ItemSeparatorComponent={() => <View style={styles.rowGap} />}
				renderItem={({ item }) => {
					const muscles = planTargetSummary(item, indexById, locale);
					const isNext = next?.id === item.id;
					const slots = planExerciseSlotCount(item);
					return (
						<SwipeableRow
							style={[styles.rowShell, isNext && styles.rowShellNext]}
							deleteLabel={tt('workouts.delete')}
							onDelete={() => confirmDelete(item)}
						>
							<Pressable
								accessibilityRole="button"
								style={({ pressed }) => [styles.row, pressed && styles.pressed]}
								onPress={() => router.push(`/plan/${item.id}`)}
								onLongPress={() => {
									Alert.alert(item.name || tt('workouts.duplicate'), undefined, [
										{ text: tt('common.cancel'), style: 'cancel' },
										{
											text: tt('workouts.pinNext'),
											onPress: () => {
												void writeHomeNextPlanId(item.id).then(() => {
													Alert.alert(
														tt('common.ok'),
														tt('home.setNextPlanDone', {
															name: item.name || tt('workouts.duplicate')
														})
													);
													return reload();
												});
											}
										},
										{ text: tt('workouts.duplicate'), onPress: () => void duplicate(item) },
										{ text: tt('builder.moveUp'), onPress: () => void movePlan(item, -1) },
										{ text: tt('builder.moveDown'), onPress: () => void movePlan(item, 1) }
									]);
								}}
							>
								<View style={styles.rowBody}>
									<Text style={styles.rowTitle} numberOfLines={1}>
										{item.name || '-'}
									</Text>
									<Text style={styles.rowMeta} numberOfLines={2}>
										{muscles || ' '}
									</Text>
									<View style={styles.rowMetaRow}>
										<Text style={styles.rowMeta}>
											{tt('workouts.exCount', { n: slots })}
										</Text>
										{isNext ? (
											<Text style={styles.nextBadge}>{tt('home.nextPlanBadge')}</Text>
										) : null}
									</View>
								</View>
								<CaretRight color={colors.muted} size={16} weight="bold" />
							</Pressable>
						</SwipeableRow>
					);
				}}
			/>
			{hasPlans ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={tt('workouts.newWorkout')}
					onPress={() => void createBlank()}
					style={({ pressed }) => [
						styles.fabWrap,
						{ bottom: tabPad - space.md },
						pressed && styles.pressed
					]}
				>
					<LinearGradient
						colors={[colors.accentGradientStart, colors.accentFill]}
						start={{ x: 0, y: 1 }}
						end={{ x: 1, y: 0 }}
						style={styles.fab}
					>
						<Plus color={colors.accentInk} size={26} weight="bold" />
					</LinearGradient>
				</Pressable>
			) : null}
			<RecognizeProgramSheet open={recognizeOpen} onDismiss={() => setRecognizeOpen(false)} />
			<MuscleFilterSheet
				open={muscleSheetOpen}
				selected={muscleFilter}
				targets={muscleFacets}
				onSelect={(target) => {
					setMuscleFilter(target);
					setPlansVisibleLimit(PLANS_PAGE_SIZE);
				}}
				onClear={() => {
					setMuscleFilter('');
					setPlansVisibleLimit(PLANS_PAGE_SIZE);
				}}
				onDismiss={() => setMuscleSheetOpen(false)}
			/>
		</View>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		flexList: { flex: 1 },
		list: {
			flexGrow: 1,
			paddingTop: space.sm,
			paddingHorizontal: space.page
		},
		headerWrap: { paddingBottom: 0 },
		headerIconBtn: {
			minWidth: touchMin,
			minHeight: touchMin,
			alignItems: 'center',
			justifyContent: 'center',
			marginRight: space.xs
		},
		leadHint: {
			minHeight: 20,
			marginBottom: space.sm,
			fontSize: 14,
			lineHeight: 20,
			fontWeight: '400',
			fontFamily: fontFamily.regular,
			color: colors.muted
		},
		/* Web `.cycle-card` + margin under card before search. */
		cycleCard: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: 10,
			paddingVertical: 11,
			paddingHorizontal: 14,
			marginBottom: 14,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.panel
		},
		cycleCardAccent: {
			borderColor: colors.accent
		},
		cycleCardMain: {
			flex: 1,
			minWidth: 0,
			gap: 3
		},
		cycleCardHead: {
			flexDirection: 'row',
			alignItems: 'baseline',
			justifyContent: 'space-between',
			gap: space.md
		},
		cycleCardKicker: {
			fontSize: 12,
			lineHeight: 16,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			letterSpacing: 0.3,
			textTransform: 'uppercase',
			color: colors.muted
		},
		cycleCardWeek: {
			color: colors.accentText,
			fontSize: 13,
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		cycleCardName: {
			color: colors.text,
			fontSize: 15,
			lineHeight: 20,
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		cycleCardMeta: {
			fontSize: 13,
			lineHeight: 18,
			fontFamily: fontFamily.regular,
			color: colors.muted
		},
		searchBlock: {
			marginBottom: 14,
			gap: space.xs
		},
		filterRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
		search: {
			flex: 1,
			minHeight: touchMin,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			backgroundColor: colors.panel,
			color: colors.text,
			paddingHorizontal: space.md,
			fontSize: 16,
			fontFamily: fontFamily.regular
		},
		filterBtn: {
			minHeight: touchMin,
			minWidth: touchMin,
			alignItems: 'center',
			justifyContent: 'center',
			borderRadius: radius.control,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			backgroundColor: colors.panel
		},
		filterBtnActive: { borderColor: colors.accent, backgroundColor: colors.accentDim },
		filterDot: {
			position: 'absolute',
			top: 10,
			right: 10,
			width: 7,
			height: 7,
			borderRadius: 4,
			backgroundColor: colors.accent
		},
		matchCount: {
			fontSize: 13,
			lineHeight: 18,
			color: colors.muted,
			fontFamily: fontFamily.regular
		},
		rowGap: { height: 8 },
		rowShell: {
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			backgroundColor: colors.panel,
			overflow: 'hidden'
		},
		rowShellNext: {
			borderColor: colors.accent
		},
		row: {
			minHeight: 90,
			backgroundColor: colors.panel,
			paddingHorizontal: space.lg,
			paddingVertical: space.md,
			flexDirection: 'row',
			alignItems: 'flex-start',
			gap: space.md
		},
		rowBody: { flex: 1, minWidth: 0, gap: 2, paddingTop: 2 },
		rowTitle: {
			color: colors.text,
			fontSize: 17,
			lineHeight: 22,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			letterSpacing: -0.2
		},
		rowMeta: {
			color: colors.muted,
			fontSize: 13,
			lineHeight: 18,
			fontFamily: fontFamily.regular
		},
		rowMetaRow: {
			flexDirection: 'row',
			flexWrap: 'wrap',
			alignItems: 'center',
			gap: 6,
			minHeight: 18,
			marginTop: 2
		},
		nextBadge: {
			color: colors.accentText,
			backgroundColor: colors.accentDim,
			overflow: 'hidden',
			paddingHorizontal: 7,
			paddingVertical: 2,
			borderRadius: radius.pill,
			fontSize: 10,
			fontWeight: '700',
			fontFamily: fontFamily.bold,
			letterSpacing: 0.2
		},
		pressed: { opacity: 0.85 },
		fabWrap: {
			position: 'absolute',
			right: space.page,
			zIndex: 5
		},
		fab: {
			width: 56,
			height: 56,
			borderRadius: radius.xl,
			alignItems: 'center',
			justifyContent: 'center',
			shadowColor: colors.accent,
			shadowOpacity: 0.35,
			shadowRadius: 14,
			shadowOffset: { width: 0, height: 6 },
			elevation: 8
		},
		emptyRecognize: {
			marginHorizontal: space.md,
			marginTop: space.sm
		}
	});
}
