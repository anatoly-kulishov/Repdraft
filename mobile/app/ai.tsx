import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
	Keyboard,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View
} from 'react-native';
import { appendAthleteProfileToBrief } from '@repdraft/domain/athleteProfile';
import { proFromAppMetadata } from '@repdraft/domain/entitlement';
import { appendHomeKitToBrief } from '@repdraft/domain/homeKit';
import { AI_BRIEF_MAX, sanitizeAiBrief } from '@repdraft/domain/inputLimits';
import { labelTarget } from '@repdraft/domain/labels.ru';
import {
	prepareTodaySessionRequest,
	TODAY_CANDIDATE_MIN
} from '@repdraft/domain/sessionFreshness';
import { addExercise, createEmptyDraft, resolveHomeNextPlan, updateExercise } from '@repdraft/domain/workout';
import {
	aiAuthHeaders,
	billingSubscribeUrl,
	fetchAiAvailability,
	fetchBillingStatus,
	type AiAccess
} from '../src/auth/accountApi';
import { getSupabase } from '../src/auth/supabase';
import { loadExerciseIndex } from '../src/catalog/loadIndex';
import { aiCoachEndpoint, aiPlanEndpoint } from '../src/catalog/mediaUrl';
import { Panel } from '../src/components/Panel';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { useBottomChromePad, useStackHeaderOffset } from '../src/layout/safe';
import { RecognizeProgramSheet } from '../src/program/RecognizeProgramSheet';
import { useLocale } from '../src/state/locale';
import { getAthleteProfile, getHomeKitSelection } from '../src/state/prefs';
import { readHomeNextPlanId } from '../src/live/homeNext';
import { plansRepo } from '../src/storage/plansRepo';
import { sessionsRepo } from '../src/storage/sessionsRepo';
import { aiFeedbackRepo } from '../src/storage/aiFeedbackRepo';
import { pushPlan } from '../src/sync/cloudSync';
import { useAppColors } from '../src/state/theme';
import { fontFamily, radius, space, touchMin, type, type ColorPalette } from '../src/theme';

type AiExercise = {
	exerciseId: string;
	sets: number;
	reps: number;
	restSec: number;
};

type AiPlanPayload = {
	name: string;
	exercises: AiExercise[];
};

type AiOk = {
	ok: true;
	provider: string;
	model: string;
	plan: AiPlanPayload;
	droppedUnknownIds: number;
	traceId?: string;
};

type AiErr = {
	ok: false;
	code:
		| 'unavailable'
		| 'invalid_brief'
		| 'invalid_plan'
		| 'upstream'
		| 'rate_limit'
		| 'auth'
		| 'pro';
	error?: string;
	limit?: number;
	/** Free tier hit its smaller cap: the copy points at Pro. */
	proUpgrade?: boolean;
};

type Example = {
	key: string;
	labelRu: string;
	labelEn: string;
	briefRu: string;
	briefEn: string;
};

const EXAMPLES: Example[] = [
	{ key: 'fullbody', labelRu: 'Всё тело', labelEn: 'Full body', briefRu: 'всё тело, 60 минут, смешанное оборудование', briefEn: 'full body, 60 minutes, mixed equipment' },
	{ key: 'upper', labelRu: 'Верх', labelEn: 'Upper body', briefRu: 'верх тела, 55 минут, штанга и гантели', briefEn: 'upper body, 55 minutes, barbell and dumbbells' },
	{ key: 'lower', labelRu: 'Низ', labelEn: 'Lower body', briefRu: 'низ тела, 55 минут, штанга и тренажёры', briefEn: 'lower body, 55 minutes, barbell and machines' },
	{ key: 'chestTri', labelRu: 'Грудь + трицепс', labelEn: 'Chest + triceps', briefRu: 'грудь и трицепс, 45 минут, штанга и гантели', briefEn: 'chest and triceps, 45 minutes, barbell and dumbbells' },
	{ key: 'backBi', labelRu: 'Спина + бицепс', labelEn: 'Back + biceps', briefRu: 'спина и бицепс, 50 минут, штанга и тяга', briefEn: 'back and biceps, 50 minutes, barbell and rows' },
	{ key: 'legs', labelRu: 'Ноги', labelEn: 'Legs', briefRu: 'ноги, 60 минут, штанга и тренажёры', briefEn: 'legs, 60 minutes, barbell and machines' },
	{ key: 'shoulders', labelRu: 'Плечи', labelEn: 'Shoulders', briefRu: 'плечи, 40 минут, гантели и кабель', briefEn: 'shoulders, 40 minutes, dumbbells and cable' }
];

function exampleLabel(ex: Example, locale: string): string {
	return locale === 'en' ? ex.labelEn : ex.labelRu;
}

function exampleBrief(ex: Example, locale: string): string {
	return locale === 'en' ? ex.briefEn : ex.briefRu;
}

export default function AiDraftScreen() {
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const router = useRouter();
	const params = useLocalSearchParams<{ mode?: string }>();
	const todayMode = params.mode === 'today';
	const todayBooted = useRef(false);
	const bottomPad = useBottomChromePad(space.md);
	const headerOffset = useStackHeaderOffset();
	const [brief, setBrief] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [plan, setPlan] = useState<AiPlanPayload | null>(null);
	const [planMeta, setPlanMeta] = useState<{ provider: string; model: string; dropped: number } | null>(null);
	const [planTraceId, setPlanTraceId] = useState<string | null>(null);
	const [feedbackVerdict, setFeedbackVerdict] = useState<'up' | 'down' | null>(null);
	const [feedbackSent, setFeedbackSent] = useState(false);
	const [index, setIndex] = useState<Map<string, { name: string; name_ru?: string; target: string }>>(new Map());
	const [recognizeOpen, setRecognizeOpen] = useState(false);
	const [isPro, setIsPro] = useState(false);
	const [signedIn, setSignedIn] = useState(false);
	/** Server policy: `open` (no identity), `auth` (signed in) or `pro` (paid). */
	const [access, setAccess] = useState<AiAccess>('auth');
	/** Nothing is known before the first session + billing probe: do not flash a paywall. */
	const [accessKnown, setAccessKnown] = useState(false);
	const [aiMode, setAiMode] = useState<'draft' | 'coach'>('draft');
	const [coachInput, setCoachInput] = useState('');
	const [coachBusy, setCoachBusy] = useState(false);
	const [coachError, setCoachError] = useState<string | null>(null);
	const [coachMessages, setCoachMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>(
		[]
	);
	const [coachProposal, setCoachProposal] = useState<AiPlanPayload & { summary?: string } | null>(null);

	useEffect(() => {
		void (async () => {
			const sb = getSupabase();
			if (!sb) {
				setIsPro(false);
				setAccessKnown(true);
				return;
			}
			const { data } = await sb.auth.getSession();
			setSignedIn(Boolean(data.session));
			const metaPro = proFromAppMetadata(
				data.session?.user?.app_metadata as Record<string, unknown> | undefined
			).pro;
			const remote = await fetchBillingStatus();
			setIsPro(remote?.pro ?? metaPro);
			const info = await fetchAiAvailability();
			setAccess(info.access);
			setAccessKnown(true);
		})();
	}, []);

	useEffect(() => {
		const list = loadExerciseIndex();
		const map = new Map(list.map((item) => [item.id, item] as const));
		setIndex(map);
	}, []);

	function localizeError(err: AiErr): string {
		switch (err.code) {
			case 'unavailable':
				return tt('aiDraft.unavailable');
			case 'invalid_brief':
				return tt('aiDraft.emptyBrief');
			case 'invalid_plan':
				return err.error || tt('aiDraft.generateFailed');
			case 'rate_limit':
				return tt(err.proUpgrade ? 'aiDraft.rateLimitFree' : 'aiDraft.rateLimit');
			case 'auth':
				return tt('ai.needAuth');
			case 'pro':
				return tt('ai.proRequired');
			case 'upstream':
			default:
				return tt('aiDraft.upstreamError');
		}
	}

	async function generate(opts: { forceToday?: boolean } = {}) {
		Keyboard.dismiss();
		setError(null);
		setPlanTraceId(null);
		setFeedbackVerdict(null);
		setFeedbackSent(false);
		const useToday = opts.forceToday || todayMode;
		setBusy(true);
		try {
			const kit = await getHomeKitSelection();
			const profile = await getAthleteProfile();
			let requestBrief = '';
			let candidateIds: string[] = [];
			if (useToday) {
				const catalog = loadExerciseIndex();
				const sessions = (await sessionsRepo.list()).filter((s) => Boolean(s.finishedAt));
				const planList = await plansRepo.list();
				const pinnedNext = await readHomeNextPlanId();
				const next = resolveHomeNextPlan(
					planList,
					sessions[0]?.planId ?? null,
					pinnedNext
				);
				const prepared = prepareTodaySessionRequest({
					sessions,
					catalog,
					trainingPlace: profile.trainingPlace,
					homeKitOptional: kit,
					sessionMinutes: profile.sessionMinutes,
					locale,
					nextPlanExerciseIds: next?.exercises.map((ex) => ex.exerciseId) ?? []
				});
				if (prepared.candidateIds.length < TODAY_CANDIDATE_MIN) {
					setError(tt('aiDraft.todayShortlistEmpty'));
					return;
				}
				const withProfile = appendAthleteProfileToBrief(prepared.brief, profile, locale);
				requestBrief =
					profile.trainingPlace === 'home'
						? appendHomeKitToBrief(withProfile, kit, locale)
						: withProfile;
				candidateIds = prepared.candidateIds;
				setBrief(sanitizeAiBrief(prepared.brief));
			} else {
				const cleaned = sanitizeAiBrief(brief);
				if (!cleaned) {
					setError(tt('aiDraft.emptyBrief'));
					return;
				}
				const withProfile = appendAthleteProfileToBrief(cleaned, profile, locale);
				requestBrief =
					profile.trainingPlace === 'home'
						? appendHomeKitToBrief(withProfile, kit, locale)
						: withProfile;
			}
			const res = await fetch(aiPlanEndpoint(), {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json',
					...(await aiAuthHeaders())
				},
				body: JSON.stringify(
					useToday
						? { brief: requestBrief, mode: 'today', candidateIds }
						: { brief: requestBrief }
				)
			});
			const data = (await res.json()) as AiOk | AiErr;
			if (!res.ok || !data || !('ok' in data) || !data.ok) {
				const err = data as AiErr;
				setError(localizeError(err));
				return;
			}
			const ok = data as AiOk;
			setPlan(ok.plan);
			setPlanMeta({ provider: ok.provider, model: ok.model, dropped: ok.droppedUnknownIds });
			setPlanTraceId(ok.traceId ?? null);
		} catch {
			setError(tt('aiDraft.unavailable'));
		} finally {
			setBusy(false);
		}
	}

	useEffect(() => {
		if (!todayMode || todayBooted.current || !accessKnown || busy || plan) return;
		const needsAuth = access !== 'open' && !signedIn;
		const needsPro = access === 'pro' && signedIn && !isPro;
		if (needsAuth || needsPro) return;
		todayBooted.current = true;
		setAiMode('draft');
		void generate({ forceToday: true });
	}, [todayMode, accessKnown, access, signedIn, isPro, busy, plan]);

	async function applyPlanPayload(payload: AiPlanPayload, opts?: { traceId?: string | null }) {
		let draft = createEmptyDraft(payload.name);
		for (const ex of payload.exercises) {
			const added = addExercise(draft, ex.exerciseId);
			draft = updateExercise(added.plan, ex.exerciseId, {
				sets: ex.sets,
				reps: ex.reps,
				restSec: ex.restSec
			});
		}
		draft = { ...draft, updatedAt: new Date().toISOString() };
		await plansRepo.save(draft);
		try {
			await pushPlan(draft);
		} catch {
			/* offline */
		}
		if (opts?.traceId) {
			void aiFeedbackRepo.submit({
				traceId: opts.traceId,
				promptId: 'ai.plan',
				verdict: feedbackVerdict,
				kept: true
			});
		}
		router.replace(`/builder/${draft.id}`);
	}

	async function applyPlan() {
		if (!plan) return;
		await applyPlanPayload(plan, { traceId: planTraceId });
	}

	async function sendCoach() {
		await sendCoachWithText(coachInput);
	}

	function ratePlan(verdict: 'up' | 'down') {
		if (!planTraceId) return;
		setFeedbackVerdict(verdict);
		setFeedbackSent(true);
		void aiFeedbackRepo.submit({
			traceId: planTraceId,
			promptId: 'ai.plan',
			verdict,
			/* A thumb is an opinion, not a decision: only "apply" says kept. */
			kept: null
		});
	}

	function exerciseMeta(id: string): { title: string; targetLabel: string } | null {
		const ex = index.get(id);
		if (!ex) return null;
		const title = locale === 'en' ? ex.name || ex.name_ru || id : ex.name_ru || ex.name;
		return { title: title || id, targetLabel: labelTarget(ex.target, locale) };
	}

	function estimatePlanMinutes(exercises: AiExercise[]): number {
		let sec = 0;
		for (const e of exercises) {
			const workPerSet = Math.min(60, Math.max(20, e.reps * 3));
			sec += e.sets * workPerSet + Math.max(0, e.sets - 1) * e.restSec;
		}
		return Math.max(1, Math.round(sec / 60));
	}

	/** The server would answer 401/403: show the wall instead of the form. */
	const needsSignIn = access !== 'open' && !signedIn;
	const needsPro = access === 'pro' && signedIn && !isPro;
	const locked = accessKnown && (needsSignIn || needsPro);
	/** Recognition needs a session (its quota is per user); Pro only under `pro`. */
	const canRecognize = signedIn && (access !== 'pro' || isPro);

	const coachPrompts = [
		{ key: 'tune', label: 'aiCoach.promptTuneLabel' as const, text: 'aiCoach.promptTune' as const },
		{ key: 'plan', label: 'aiCoach.promptPlanLabel' as const, text: 'aiCoach.promptPlan' as const },
		{
			key: 'search',
			label: 'aiCoach.promptSearchLabel' as const,
			text: 'aiCoach.promptSearch' as const
		}
	] as const;

	async function sendCoachPrompt(textKey: (typeof coachPrompts)[number]['text']) {
		await sendCoachWithText(tt(textKey));
	}

	async function sendCoachWithText(raw: string) {
		Keyboard.dismiss();
		const cleaned = sanitizeAiBrief(raw);
		if (!cleaned || coachBusy) return;
		setCoachError(null);
		const nextMessages = [
			...coachMessages,
			{ role: 'user' as const, content: cleaned }
		].slice(-12) as Array<{ role: 'user' | 'assistant'; content: string }>;
		setCoachMessages(nextMessages);
		setCoachInput('');
		setCoachBusy(true);
		setCoachProposal(null);
		try {
			const planList = await plansRepo.list();
			const first = planList[0];
			const sessions = (await sessionsRepo.list())
				.filter((s) => s.finishedAt)
				.slice(0, 3)
				.map((s) => ({
					finishedAt: s.finishedAt as string,
					exercises: s.exercises.map((ex) => ({
						exerciseId: ex.exerciseId,
						sets: ex.sets
							.filter(
								(set) => set.completed && set.weightKg != null && set.reps != null
							)
							.map((set) => ({
								weightKg: set.weightKg as number,
								reps: set.reps as number
							}))
					}))
				}));
			const res = await fetch(aiCoachEndpoint(), {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json',
					...(await aiAuthHeaders())
				},
				body: JSON.stringify({
					messages: nextMessages,
					context: {
						...(first
							? {
									plan: {
										name: first.name,
										exercises: first.exercises.map((ex) => ({
											exerciseId: ex.exerciseId,
											sets: ex.sets,
											reps: ex.reps,
											restSec: ex.restSec
										}))
									}
								}
							: {}),
						recentSessions: sessions
					}
				})
			});
			const data = (await res.json()) as {
				ok: boolean;
				reply?: string;
				proposal?: {
					kind: string;
					name: string;
					summary?: string;
					exercises: AiExercise[];
				} | null;
				code?: string;
				proUpgrade?: boolean;
				error?: string;
			};
			if (!res.ok || !data.ok || !data.reply) {
				if (data.code === 'rate_limit') {
					setCoachError(tt(data.proUpgrade ? 'aiDraft.rateLimitFree' : 'aiDraft.rateLimit'));
				} else if (data.code === 'unavailable') {
					setCoachError(tt('aiCoach.unavailable'));
				} else if (data.code === 'max_steps') {
					setCoachError(tt('aiCoach.failSteps'));
				} else if (data.code === 'upstream') {
					setCoachError(tt('aiCoach.failUpstream'));
				} else if (data.code === 'auth' || data.code === 'pro') {
					setCoachError(
						localizeError({
							ok: false,
							code: data.code,
							proUpgrade: data.proUpgrade,
							error: data.error
						})
					);
				} else {
					setCoachError(tt('aiCoach.fail'));
				}
				return;
			}
			const withReply = [
				...nextMessages,
				{ role: 'assistant' as const, content: data.reply }
			].slice(-12) as Array<{ role: 'user' | 'assistant'; content: string }>;
			setCoachMessages(withReply);
			if (data.proposal?.exercises?.length) {
				setCoachProposal({
					name: data.proposal.name,
					exercises: data.proposal.exercises,
					summary: data.proposal.summary
				});
			}
		} catch {
			setCoachError(tt('aiCoach.fail'));
		} finally {
			setCoachBusy(false);
		}
	}

	return (
		<KeyboardAvoidingView
			style={styles.root}
			behavior={Platform.OS === 'ios' ? 'padding' : undefined}
			keyboardVerticalOffset={Platform.OS === 'ios' ? headerOffset : 0}
		>
			<ScrollView
				style={styles.flex}
				contentContainerStyle={[
					styles.scroll,
					{
						paddingBottom:
							!locked && aiMode === 'coach' ? space.md : bottomPad
					}
				]}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
			>
				<Text style={styles.title}>{tt('ai.title')}</Text>

				{locked ? (
					<Panel accent>
						<Text style={styles.lockTitle}>
							{tt(needsSignIn ? 'ai.needAuth' : 'ai.proLockedTitle')}
						</Text>
						<Text style={styles.lockLead}>
							{tt(needsSignIn ? 'ai.signInLead' : 'ai.proLockedLead')}
						</Text>
						<PrimaryButton
							label={tt(needsSignIn ? 'ai.proLockedSignIn' : 'ai.proLockedCta')}
							onPress={() => {
								if (needsSignIn) router.push('/auth');
								else void WebBrowser.openBrowserAsync(billingSubscribeUrl());
							}}
						/>
					</Panel>
				) : (
				<>
				<View
					style={styles.modeSeg}
					accessibilityRole="tablist"
					accessibilityLabel={tt('aiCoach.modesLabel')}
				>
					<Pressable
						accessibilityRole="tab"
						accessibilityState={{ selected: aiMode === 'draft' }}
						style={({ pressed }) => [
							styles.modeBtn,
							aiMode === 'draft' && styles.modeBtnActive,
							pressed && styles.pressed
						]}
						onPress={() => setAiMode('draft')}
					>
						<Text style={[styles.modeBtnText, aiMode === 'draft' && styles.modeBtnTextActive]}>
							{tt('aiCoach.modeDraft')}
						</Text>
					</Pressable>
					<Pressable
						accessibilityRole="tab"
						accessibilityState={{ selected: aiMode === 'coach' }}
						style={({ pressed }) => [
							styles.modeBtn,
							aiMode === 'coach' && styles.modeBtnActive,
							pressed && styles.pressed
						]}
						onPress={() => setAiMode('coach')}
					>
						<Text style={[styles.modeBtnText, aiMode === 'coach' && styles.modeBtnTextActive]}>
							{tt('aiCoach.modeChat')}
						</Text>
					</Pressable>
				</View>

				{aiMode === 'coach' ? (
					<>
						{coachMessages.length === 0 && !coachBusy ? (
							<>
								<Panel>
									<Text style={styles.coachLead}>{tt('aiCoach.lead')}</Text>
									<Text style={styles.hint}>{tt('aiCoach.empty')}</Text>
								</Panel>
								<View
									style={styles.chips}
									accessibilityLabel={tt('aiCoach.promptsLabel')}
								>
									{coachPrompts.map((prompt) => (
										<Pressable
											key={prompt.key}
											style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
											onPress={() => void sendCoachPrompt(prompt.text)}
											disabled={coachBusy}
										>
											<Text style={styles.chipText}>{tt(prompt.label)}</Text>
										</Pressable>
									))}
								</View>
							</>
						) : (
							<View style={styles.coachThread}>
								{coachMessages.map((msg, i) => (
									<View
										key={`${msg.role}-${i}-${msg.content.slice(0, 12)}`}
										style={[
											styles.coachBubble,
											msg.role === 'user' && styles.coachBubbleUser
										]}
									>
										<Text style={styles.coachBubbleText}>{msg.content}</Text>
									</View>
								))}
								{coachBusy ? (
									<View style={[styles.coachBubble, styles.coachBubbleBusy]}>
										<Text style={styles.hint}>{tt('aiCoach.sending')}</Text>
									</View>
								) : null}
							</View>
						)}
						{coachProposal ? (
							<Panel accent>
								<Text style={styles.planTitle}>{coachProposal.name}</Text>
								{coachProposal.summary ? (
									<Text style={styles.planMeta}>{coachProposal.summary}</Text>
								) : null}
								{coachProposal.exercises.slice(0, 5).map((ex, i) => {
									const meta = exerciseMeta(ex.exerciseId);
									return (
										<View key={`${ex.exerciseId}-${i}`} style={styles.exerciseRow}>
											<Text style={styles.exerciseNum}>{i + 1}</Text>
											<View style={styles.exerciseBody}>
												<Text style={styles.exerciseTitle} numberOfLines={2}>
													{meta?.title ?? ex.exerciseId}
												</Text>
												<View style={styles.exerciseMeta}>
													{meta?.targetLabel ? (
														<Text style={styles.badge}>{meta.targetLabel}</Text>
													) : null}
													<Text style={styles.spec}>
														{tt('aiDraft.exerciseSpec', {
															sets: String(ex.sets),
															reps: String(ex.reps),
															rest: String(ex.restSec)
														})}
													</Text>
												</View>
											</View>
										</View>
									);
								})}
								<Text style={styles.planMeta}>
									{tt('aiDraft.exerciseCount', {
										n: String(coachProposal.exercises.length)
									})}
									{coachProposal.exercises.length > 5
										? ` · +${coachProposal.exercises.length - 5}`
										: ''}
								</Text>
								<View style={styles.planAction}>
									<PrimaryButton
										label={tt('aiCoach.applyProposal')}
										onPress={() => void applyPlanPayload(coachProposal)}
									/>
								</View>
							</Panel>
						) : null}
						{coachError ? <Text style={styles.error}>{coachError}</Text> : null}
					</>
				) : (
				<>
				<Text style={styles.lead}>
					{tt(todayMode ? 'aiDraft.todayLead' : 'aiDraft.lead')}
				</Text>
				{todayMode && busy && !plan ? (
					<Text style={styles.preparing} accessibilityLiveRegion="polite">
						{tt('aiDraft.todayPreparing')}
					</Text>
				) : null}
				{!todayMode ? (
					<View style={styles.chips}>
						{EXAMPLES.map((ex) => (
							<Pressable
								key={ex.key}
								style={({ pressed }) => [
									styles.chip,
									brief.trim() === exampleBrief(ex, locale) && styles.chipActive,
									pressed && styles.pressed
								]}
								onPress={() => setBrief(exampleBrief(ex, locale))}
							>
								<Text
									style={[
										styles.chipText,
										brief.trim() === exampleBrief(ex, locale) && styles.chipTextActive
									]}
								>
									{exampleLabel(ex, locale)}
								</Text>
							</Pressable>
						))}
					</View>
				) : null}
				{!todayMode ? (
					<PrimaryButton
						label={tt('aiDraft.todayCta')}
						onPress={() => void generate({ forceToday: true })}
						disabled={busy}
					/>
				) : null}

				{!todayMode || plan || error ? (
					<View style={styles.field}>
						<View style={styles.labelRow}>
							<Text style={styles.label}>{tt('aiDraft.briefLabel')}</Text>
							<View style={styles.labelEnd}>
								<Text style={styles.counter}>{tt('aiDraft.chars', { n: String(brief.length) })}</Text>
								{brief.trim() && !todayMode ? (
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={tt('a11y.clearField')}
										hitSlop={8}
										onPress={() => setBrief('')}
										style={styles.clearBtn}
									>
										<Text style={styles.clearText}>×</Text>
									</Pressable>
								) : null}
							</View>
						</View>
						<TextInput
							style={styles.input}
							multiline
							value={brief}
							onChangeText={(v) => setBrief(v.slice(0, AI_BRIEF_MAX))}
							placeholder={tt('aiDraft.briefPlaceholder')}
							placeholderTextColor={colors.muted}
							textAlignVertical="top"
							maxLength={AI_BRIEF_MAX}
							editable={!busy && !todayMode}
						/>
						{!plan && !busy && !todayMode ? (
							<Text style={styles.hint}>{tt('aiDraft.briefHint')}</Text>
						) : null}
						{error ? <Text style={styles.error}>{error}</Text> : null}
					</View>
				) : null}

				{busy ? (
					<View style={styles.skeleton}>
						<View style={[styles.bone, styles.boneTitle]} />
						<View style={[styles.bone, styles.boneMeta]} />
						<View style={[styles.bone, styles.boneRow]} />
						<View style={[styles.bone, styles.boneRow]} />
						<View style={[styles.bone, styles.boneRow]} />
					</View>
				) : null}

				{plan && !busy ? (
					<Panel style={styles.planPanel}>
						<Text style={styles.planTitle}>{plan.name}</Text>
						<Text style={styles.planMeta}>
							{tt('aiDraft.planSummary', {
								min: String(estimatePlanMinutes(plan.exercises)),
								n: String(plan.exercises.length)
							})}
						</Text>
						{planMeta && planMeta.dropped > 0 ? (
							<Text style={styles.planMetaSub}>
								{tt('aiDraft.dropped', { n: String(planMeta.dropped) })}
							</Text>
						) : null}
						{plan.exercises.map((ex, i) => {
							const meta = exerciseMeta(ex.exerciseId);
							return (
								<Pressable
									key={`${ex.exerciseId}-${i}`}
									accessibilityRole="link"
									accessibilityLabel={tt('aiDraft.openExercise', {
										name: meta?.title ?? ex.exerciseId
									})}
									onPress={() => router.push(`/exercise/${ex.exerciseId}`)}
									style={({ pressed }) => [styles.exerciseRow, pressed && styles.pressed]}
								>
									<Text style={styles.exerciseNum}>{i + 1}</Text>
									<View style={styles.exerciseBody}>
										<Text style={styles.exerciseTitle} numberOfLines={2}>
											{meta?.title ?? ex.exerciseId}
										</Text>
										<View style={styles.exerciseMeta}>
											{meta?.targetLabel ? (
												<Text style={styles.badge}>{meta.targetLabel}</Text>
											) : null}
											<Text style={styles.spec}>
												{tt('aiDraft.exerciseSpec', {
													sets: String(ex.sets),
													reps: String(ex.reps),
													rest: String(ex.restSec)
												})}
											</Text>
										</View>
									</View>
								</Pressable>
							);
						})}
						<View style={styles.planAction}>
							<PrimaryButton
								label={tt('aiDraft.addToBuilder')}
								onPress={() => void applyPlan()}
							/>
						</View>
						{planTraceId ? (
							<View style={styles.feedbackRow}>
								<Text style={styles.feedbackLabel}>{tt('aiDraft.feedbackQuestion')}</Text>
								<Pressable
									accessibilityRole="button"
									accessibilityState={{ selected: feedbackVerdict === 'up' }}
									onPress={() => ratePlan('up')}
									style={({ pressed }) => [
										styles.feedbackBtn,
										feedbackVerdict === 'up' && styles.feedbackBtnActive,
										pressed && styles.pressed
									]}
								>
									<Text style={styles.feedbackBtnText}>👍 {tt('aiDraft.feedbackUp')}</Text>
								</Pressable>
								<Pressable
									accessibilityRole="button"
									accessibilityState={{ selected: feedbackVerdict === 'down' }}
									onPress={() => ratePlan('down')}
									style={({ pressed }) => [
										styles.feedbackBtn,
										feedbackVerdict === 'down' && styles.feedbackBtnActive,
										pressed && styles.pressed
									]}
								>
									<Text style={styles.feedbackBtnText}>👎 {tt('aiDraft.feedbackDown')}</Text>
								</Pressable>
								{feedbackSent ? (
									<Text style={styles.feedbackThanks}>{tt('aiDraft.feedbackThanks')}</Text>
								) : null}
							</View>
						) : null}
					</Panel>
				) : null}

				{plan ? (
					<PrimaryButton
						label={tt('aiDraft.regenerate')}
						variant="ghost"
						onPress={() => void generate()}
						disabled={busy || !brief.trim()}
					/>
				) : todayMode ? (
					error ? (
						<PrimaryButton
							label={tt('aiDraft.todayCta')}
							onPress={() => void generate({ forceToday: true })}
							disabled={busy}
						/>
					) : null
				) : (
					<>
						<PrimaryButton
							label={busy ? tt('aiDraft.generating') : tt('aiDraft.generate')}
							onPress={() => void generate()}
							disabled={busy || !brief.trim()}
						/>
						{!busy && canRecognize ? (
							<View style={styles.recognizeWrap}>
								<PrimaryButton
									label={tt('recognize.cta')}
									variant="ghost"
									onPress={() => setRecognizeOpen(true)}
								/>
							</View>
						) : null}
					</>
				)}
				</>
				)}
				</>
				)}
			</ScrollView>
			{!locked && aiMode === 'coach' ? (
				<View style={[styles.coachComposer, { paddingBottom: bottomPad }]}>
					<View style={styles.coachComposerCard}>
						<TextInput
							style={styles.coachInput}
							value={coachInput}
							onChangeText={setCoachInput}
							placeholder={tt('aiCoach.placeholder')}
							placeholderTextColor={colors.muted}
							multiline
							editable={!coachBusy}
							maxLength={AI_BRIEF_MAX}
						/>
						<View style={styles.coachActions}>
							{coachMessages.length > 0 ? (
								<PrimaryButton
									label={tt('aiCoach.clearChat')}
									variant="ghost"
									onPress={() => {
										setCoachMessages([]);
										setCoachProposal(null);
										setCoachError(null);
									}}
									disabled={coachBusy}
								/>
							) : null}
							<PrimaryButton
								label={coachBusy ? '…' : tt('aiCoach.send')}
								onPress={() => void sendCoach()}
								disabled={coachBusy || !coachInput.trim()}
							/>
						</View>
					</View>
				</View>
			) : null}
			<RecognizeProgramSheet open={recognizeOpen} onDismiss={() => setRecognizeOpen(false)} />
		</KeyboardAvoidingView>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		root: { flex: 1, backgroundColor: colors.bg },
		flex: { flex: 1 },
		scroll: {
			paddingTop: space.sm,
			paddingHorizontal: space.page,
			gap: space.sm,
			flexGrow: 1
		},
		title: { ...type.title, color: colors.text },
		lead: { ...type.lead, color: colors.muted, marginBottom: space.xs },
		preparing: {
			...type.lead,
			color: colors.mutedSoft,
			marginBottom: space.xs
		},
		lockTitle: { ...type.section, color: colors.text },
		lockLead: { ...type.lead, color: colors.muted },
		modeSeg: {
			flexDirection: 'row',
			gap: 4,
			padding: 4,
			borderRadius: radius.pill,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.panel
		},
		modeBtn: {
			flex: 1,
			minHeight: touchMin,
			borderRadius: radius.pill,
			alignItems: 'center',
			justifyContent: 'center',
			paddingHorizontal: space.md
		},
		modeBtnActive: {
			backgroundColor: colors.accentDim,
			borderWidth: 1,
			borderColor: colors.accent
		},
		modeBtnText: {
			color: colors.muted,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			fontSize: 15
		},
		modeBtnTextActive: {
			color: colors.accentText,
			fontFamily: fontFamily.semibold
		},
		chips: {
			flexDirection: 'row',
			flexWrap: 'wrap',
			gap: space.sm
		},
		chip: {
			minHeight: touchMin,
			paddingHorizontal: space.md,
			paddingVertical: space.sm,
			borderRadius: radius.pill,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.panel,
			justifyContent: 'center'
		},
		chipActive: {
			borderColor: colors.accent,
			backgroundColor: colors.accentDim
		},
		chipText: { color: colors.text, fontWeight: '600', fontFamily: fontFamily.semibold },
		chipTextActive: { color: colors.accentText, fontFamily: fontFamily.semibold },
		pressed: { opacity: 0.85 },
		field: { gap: space.xs },
		labelEnd: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
		clearBtn: {
			minWidth: 24,
			minHeight: 24,
			alignItems: 'center',
			justifyContent: 'center'
		},
		clearText: {
			color: colors.muted,
			fontSize: 18,
			lineHeight: 20,
			fontFamily: fontFamily.regular
		},
		hint: {
			color: colors.muted,
			fontSize: 12,
			lineHeight: 16,
			fontFamily: fontFamily.regular
		},
		labelRow: {
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'space-between'
		},
		label: { ...type.meta, color: colors.muted },
		counter: { ...type.meta, color: colors.muted },
		input: {
			minHeight: 160,
			borderRadius: radius.xl,
			borderWidth: 1.5,
			borderColor: colors.accent,
			backgroundColor: colors.panel,
			color: colors.text,
			padding: space.lg,
			fontSize: 16,
			textAlignVertical: 'top',
			fontFamily: fontFamily.regular
		},
		error: { color: colors.danger, fontSize: 14, marginTop: space.xs, fontFamily: fontFamily.regular },
		skeleton: { gap: space.sm, marginVertical: space.sm },
		bone: {
			backgroundColor: colors.panel,
			borderRadius: radius.sm
		},
		boneTitle: { height: 22, width: '80%' },
		boneMeta: { height: 14, width: '50%', backgroundColor: colors.panelRaised },
		boneRow: { height: 56, borderRadius: radius.md },
		planPanel: { gap: space.sm },
		planTitle: { ...type.title, color: colors.text, fontSize: 20, fontFamily: fontFamily.extrabold },
		planMeta: { ...type.meta, color: colors.muted },
		planMetaSub: { color: colors.accentLink, fontSize: 13, fontWeight: '600', fontFamily: fontFamily.semibold },
		exerciseRow: {
			flexDirection: 'row',
			alignItems: 'flex-start',
			gap: space.sm,
			paddingVertical: space.sm
		},
		exerciseNum: {
			width: 24,
			color: colors.muted,
			fontWeight: '800',
			fontSize: 14,
			textAlign: 'center',
			fontFamily: fontFamily.extrabold
		},
		exerciseBody: { flex: 1, gap: 2 },
		exerciseTitle: { color: colors.text, fontWeight: '700', fontSize: 15, fontFamily: fontFamily.bold },
		exerciseMeta: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
		badge: {
			color: colors.accentText,
			backgroundColor: colors.accent,
			paddingHorizontal: space.sm,
			paddingVertical: 2,
			borderRadius: radius.pill,
			fontSize: 11,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		spec: { color: colors.muted, fontSize: 13, fontFamily: fontFamily.regular },
		planAction: { marginTop: space.sm },
		feedbackRow: {
			flexDirection: 'row',
			flexWrap: 'wrap',
			alignItems: 'center',
			gap: space.sm,
			marginTop: space.sm,
			paddingTop: space.sm,
			borderTopWidth: StyleSheet.hairlineWidth,
			borderTopColor: colors.border
		},
		feedbackLabel: { ...type.meta, color: colors.muted },
		feedbackBtn: {
			minHeight: touchMin,
			paddingHorizontal: space.md,
			paddingVertical: space.sm,
			borderRadius: radius.pill,
			borderWidth: 1,
			borderColor: colors.border,
			justifyContent: 'center'
		},
		feedbackBtnActive: { borderColor: colors.accentLink, backgroundColor: colors.panelRaised },
		feedbackBtnText: { ...type.meta, color: colors.text, fontFamily: fontFamily.semibold },
		feedbackThanks: { ...type.meta, color: colors.accentLink, fontFamily: fontFamily.semibold },
		recognizeWrap: { marginTop: space.sm },
		coachThread: { gap: space.sm },
		coachBubble: {
			paddingVertical: space.md,
			paddingHorizontal: space.md,
			borderRadius: radius.lg,
			borderBottomLeftRadius: 6,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.panel,
			alignSelf: 'flex-start',
			maxWidth: '88%'
		},
		coachBubbleUser: {
			alignSelf: 'flex-end',
			borderBottomLeftRadius: radius.lg,
			borderBottomRightRadius: 6,
			borderColor: colors.accent,
			backgroundColor: colors.accentDim
		},
		coachBubbleText: {
			color: colors.text,
			fontSize: 15,
			lineHeight: 21,
			fontFamily: fontFamily.regular,
			flexShrink: 1
		},
		coachLead: {
			...type.section,
			color: colors.text,
			fontSize: 15,
			marginBottom: space.xs,
			fontFamily: fontFamily.semibold
		},
		coachBubbleBusy: {
			backgroundColor: colors.panelRaised
		},
		coachComposer: {
			backgroundColor: colors.bg,
			paddingTop: space.sm,
			paddingHorizontal: space.page,
			gap: space.sm
		},
		coachComposerCard: {
			borderWidth: 1,
			borderColor: colors.border,
			borderRadius: radius.xl,
			backgroundColor: colors.panel,
			padding: space.sm,
			gap: space.sm
		},
		coachActions: {
			flexDirection: 'row',
			flexWrap: 'wrap',
			justifyContent: 'flex-end',
			gap: space.sm
		},
		coachInput: {
			minHeight: 112,
			borderRadius: radius.lg,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.bg,
			color: colors.text,
			padding: space.md,
			fontSize: 16,
			lineHeight: 22,
			textAlignVertical: 'top',
			fontFamily: fontFamily.regular
		}
	});
}
