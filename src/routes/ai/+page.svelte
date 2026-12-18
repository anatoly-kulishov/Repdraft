<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import AppButton from '$lib/components/AppButton.svelte';
	import AppLabel from '$lib/components/AppLabel.svelte';
	import AppTextarea from '$lib/components/AppTextarea.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import { ICON_BUTTON, ICON_SMALL } from '$lib/components/icons/sizes';
	import CoachAgentPanel from '$lib/components/ai/CoachAgentPanel.svelte';
	import RecognizeProgramAction from '$lib/components/program/RecognizeProgramAction.svelte';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import Spinner from '$lib/components/Spinner.svelte';
	import {
		BorderBeam,
		BotAvatar,
		LiquidGooey,
		MetalBadge,
		MetalFx,
		ThinkingOrbs,
		WaveSwap,
		type BotMood,
		type ThinkingOrbState
	} from '$lib/components/fx';
	import {
		speechDictationBlockReason,
		speechDictationSupported,
		speechLangFromLocale,
		startSpeechDictation,
		type DictationSession
	} from '$lib/browser/speechDictation';
	import {
		aiFetch,
		aiGateFailure,
		fetchAiAvailability,
		fetchProAccess,
		type AiAccess,
		type AiGateFailureKey
	} from '$lib/api/aiClient';
	import { loadExerciseIndex } from '$lib/data/loadExercises';
	import { createEmptyDraft, resolveHomeNextPlan } from '$lib/domain/workout';
	import { labelTarget } from '$lib/domain/labels.ru';
	import type { AppLocale } from '$lib/i18n/locale';
	import { translate } from '$lib/i18n/messages';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import { auth } from '$lib/stores/auth';
	import { draft } from '$lib/stores/draft';
	import { live } from '$lib/stores/live';
	import { homeNextPlan } from '$lib/stores/homeNextPlan';
	import { plans } from '$lib/stores/plans';
	import { resolvedLocale } from '$lib/stores/locale';
	import { toasts } from '$lib/stores/toasts';
	import { scrollFieldIntoView } from '$lib/dom/scrollFieldIntoView';
	import { appendAthleteProfileToBrief } from '$lib/domain/athleteProfile';
	import { appendHomeKitToBrief } from '$lib/domain/homeKit';
	import { AI_BRIEF_MAX, sanitizeAiBrief } from '$lib/domain/inputLimits';
	import { withFromParam } from '$lib/domain/navigation';
	import {
		prepareTodaySessionRequest,
		TODAY_CANDIDATE_MIN
	} from '$lib/domain/sessionFreshness';
	import { athleteProfile, homeKitSelection } from '$lib/stores/prefs';
	import { submitAiFeedback } from '$lib/storage/aiFeedbackRepository';
	import {
		Microphone as Mic,
		MicrophoneSlash as MicOff,
		ArrowsClockwise as RefreshCw,
		Sparkle as Sparkles,
		ThumbsDown,
		ThumbsUp,
		X,
	} from 'phosphor-svelte';
	import { onMount, tick } from 'svelte';
	import { get } from 'svelte/store';
	import type { Snapshot } from './$types';
	import '$lib/styles/blocks/ai-draft.css';

	type PlanExercise = {
		exerciseId: string;
		sets: number;
		reps: number;
		restSec: number;
	};

	type PlanPayload = {
		name: string;
		exercises: PlanExercise[];
	};

	type AiDraftSnap = {
		brief: string;
		plan: PlanPayload | null;
		planMeta: { provider: string; model: string; dropped: number } | null;
	};

	const AI_DRAFT_SESSION_KEY = 'repdraft:ai-draft:v1';
	const AI_DRAFT_SESSION_LEGACY = 'repdraft:lab-ai:v1';

	function readAiDraftSession(): AiDraftSnap | null {
		if (!browser) return null;
		try {
			const raw =
				sessionStorage.getItem(AI_DRAFT_SESSION_KEY) ??
				sessionStorage.getItem(AI_DRAFT_SESSION_LEGACY);
			if (!raw) return null;
			const parsed = JSON.parse(raw) as AiDraftSnap;
			if (typeof parsed?.brief !== 'string') return null;
			return parsed;
		} catch {
			return null;
		}
	}

	function writeAiDraftSession(snap: AiDraftSnap): void {
		if (!browser) return;
		try {
			sessionStorage.setItem(AI_DRAFT_SESSION_KEY, JSON.stringify(snap));
			sessionStorage.removeItem(AI_DRAFT_SESSION_LEGACY);
		} catch {
			/* quota / private mode */
		}
	}

	type GenerateOk = {
		ok: true;
		provider: string;
		model: string;
		plan: PlanPayload;
		droppedUnknownIds: number;
		traceId?: string;
	};

	type GenerateErr = {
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

	type IndexItem = {
		id: string;
		name: string;
		name_ru?: string;
		target: string;
	};

	type Example = {
		key: string;
		labelRu: string;
		labelEn: string;
		briefRu: string;
		briefEn: string;
	};

	const EXAMPLES: Example[] = [
		{
			key: 'fullbody',
			labelRu: 'Всё тело',
			labelEn: 'Full body',
			briefRu: 'всё тело, 60 минут, смешанное оборудование',
			briefEn: 'full body, 60 minutes, mixed equipment'
		},
		{
			key: 'upper',
			labelRu: 'Верх',
			labelEn: 'Upper body',
			briefRu: 'верх тела, 55 минут, штанга и гантели',
			briefEn: 'upper body, 55 minutes, barbell and dumbbells'
		},
		{
			key: 'lower',
			labelRu: 'Низ',
			labelEn: 'Lower body',
			briefRu: 'низ тела, 55 минут, штанга и тренажёры',
			briefEn: 'lower body, 55 minutes, barbell and machines'
		},
		{
			key: 'chestTri',
			labelRu: 'Грудь + трицепс',
			labelEn: 'Chest + triceps',
			briefRu: 'грудь и трицепс, 45 минут, штанга и гантели',
			briefEn: 'chest and triceps, 45 minutes, barbell and dumbbells'
		},
		{
			key: 'backBi',
			labelRu: 'Спина + бицепс',
			labelEn: 'Back + biceps',
			briefRu: 'спина и бицепс, 50 минут, штанга и тяга',
			briefEn: 'back and biceps, 50 minutes, barbell and rows'
		},
		{
			key: 'legs',
			labelRu: 'Ноги',
			labelEn: 'Legs',
			briefRu: 'ноги, 60 минут, штанга и тренажёры',
			briefEn: 'legs, 60 minutes, barbell and machines'
		},
		{
			key: 'shoulders',
			labelRu: 'Плечи',
			labelEn: 'Shoulders',
			briefRu: 'плечи, 40 минут, гантели и кабель',
			briefEn: 'shoulders, 40 minutes, dumbbells and cable'
		}
	];

	function exampleLabel(ex: Example, locale: AppLocale): string {
		return locale === 'en' ? ex.labelEn : ex.labelRu;
	}

	function exampleBrief(ex: Example, locale: AppLocale): string {
		return locale === 'en' ? ex.briefEn : ex.briefRu;
	}

	let lang = $derived($resolvedLocale);
	let todayMode = $derived($page.url.searchParams.get('mode') === 'today');
	let title = $derived(
		translate(lang, todayMode ? 'aiDraft.todayTitle' : 'aiDraft.title')
	);

	// Empty on SSR; session/snapshot restore on client (avoids hydration mismatch).
	let brief = $state('');
	let busy = $state(false);
	let offline = $state(false);
	let available = $state<boolean | null>(null);
	let providerName = $state<string | null>(null);
	/** Server policy: `open` (no identity), `auth` (signed in) or `pro` (paid). */
	let access = $state<AiAccess>('auth');
	/** null = unknown (billing status failed); the server gate still decides. */
	let proAccess = $state<boolean | null>(null);
	/** Set when the route itself answered 401/403: the form is replaced by the gate. */
	let gateKey = $state<AiGateFailureKey>(null);
	let fieldError = $state<string | null>(null);
	let plan = $state<PlanPayload | null>(null);
	let planMeta = $state<{ provider: string; model: string; dropped: number } | null>(null);
	let planTraceId = $state<string | null>(null);
	let feedbackVerdict = $state<'up' | 'down' | null>(null);
	let feedbackSent = $state(false);
	let index = $state<IndexItem[]>([]);
	/** Full catalog rows for today shortlist (body_part + equipment). */
	let catalogForToday = $state<
		{
			id: string;
			body_part: string;
			equipment: string;
			name?: string;
			name_ru?: string;
			globalPopularity?: number;
		}[]
	>([]);
	let todayCandidateIds = $state<string[]>([]);
	let todayBooted = $state(false);
	let dictationOk = $state(false);
	let dictationBlock = $state<'insecure' | 'unsupported' | null>(null);
	let listening = $state(false);
	let dictationSession: DictationSession | null = null;
	let dictationGen = 0;
	let sessionReady = $state(false);
	let busyOrb = $state<ThinkingOrbState>('composing');
	/** draft = one-shot plan generator; coach = multi-turn agent chat. */
	let aiMode = $state<'draft' | 'coach'>('draft');

	const BUSY_ORB_CYCLE = ['composing', 'weaving', 'searching'] as const;

	let exampleActive = $derived(
		EXAMPLES.findIndex((ex) => brief.trim() === exampleBrief(ex, lang))
	);

	let botMood = $derived.by((): BotMood => {
		if (busy) return 'thinking';
		if (listening) return 'talking';
		if (plan) return 'happy';
		return 'idle';
	});

	let planWaveKey = $derived(plan ? `plan:${plan.name}:${plan.exercises.length}` : busy ? 'busy' : 'idle');

	$effect(() => {
		if (!browser || !busy) {
			busyOrb = 'composing';
			return;
		}
		let i = 0;
		busyOrb = BUSY_ORB_CYCLE[0];
		const id = window.setInterval(() => {
			i = (i + 1) % BUSY_ORB_CYCLE.length;
			busyOrb = BUSY_ORB_CYCLE[i];
		}, 1400);
		return () => window.clearInterval(id);
	});

	$effect(() => {
		if (!sessionReady) return;
		writeAiDraftSession({ brief, plan, planMeta });
	});

	/** Sign-in / sign-out changes the answer: re-read the entitlement either way. */
	$effect(() => {
		if (!browser) return;
		void access;
		void $auth.user?.id;
		void syncProAccess();
	});

	export const snapshot: Snapshot<AiDraftSnap> = {
		capture: () => ({ brief, plan, planMeta }),
		restore: (value) => {
			brief = value.brief;
			plan = value.plan;
			planMeta = value.planMeta;
			writeAiDraftSession(value);
			sessionReady = true;
		}
	};

	function refreshOnline() {
		offline = browser ? !navigator.onLine : false;
	}

	async function checkAvailability() {
		refreshOnline();
		if (offline) {
			available = false;
			providerName = null;
			return;
		}
		const info = await fetchAiAvailability();
		available = info.available;
		providerName = info.provider;
		access = info.access;
	}

	/** Pro state for this screen; the server re-checks it on every AI call. */
	async function syncProAccess() {
		/* Signing in clears the 401 wall without a reload. */
		if (signedIn && gateKey === 'ai.needAuth') gateKey = null;
		/* Only the paid policy needs billing; `auth` must not cost an extra request. */
		if (access !== 'pro') {
			proAccess = null;
			return;
		}
		proAccess = await fetchProAccess();
		/* A fresh entitlement clears a stale 403 (expired token, checkout return). */
		if (proAccess) gateKey = null;
	}

	function stopDictation() {
		dictationGen += 1;
		dictationSession?.stop();
		dictationSession = null;
		listening = false;
	}

	function focusBrief() {
		if (!browser) return;
		const el = document.getElementById('ai-draft-brief') as HTMLTextAreaElement | null;
		el?.focus();
	}

	function clearBrief() {
		stopDictation();
		brief = '';
		plan = null;
		planMeta = null;
		fieldError = null;
		void tick().then(focusBrief);
	}

	function onBriefFocus(e: FocusEvent) {
		const el = e.currentTarget;
		if (el instanceof HTMLElement) scrollFieldIntoView(el);
	}

	async function toggleDictation() {
		if (listening) {
			stopDictation();
			return;
		}
		if (!dictationOk) {
			fieldError = null;
			focusBrief();
			toasts.show(
				dictationBlock === 'insecure'
					? translate(lang, 'aiDraft.dictateInsecure')
					: translate(lang, 'aiDraft.dictateUnsupported'),
				'info'
			);
			return;
		}
		fieldError = null;
		const gen = ++dictationGen;
		listening = true;
		const session = await startSpeechDictation({
			lang: speechLangFromLocale(lang),
			onInterim: (text) => {
				if (gen !== dictationGen) return;
				brief = text.slice(0, AI_BRIEF_MAX);
			},
			onFinal: (text) => {
				if (gen !== dictationGen) return;
				brief = text.slice(0, AI_BRIEF_MAX);
			},
			onError: (code) => {
				if (gen !== dictationGen) return;
				listening = false;
				dictationSession = null;
				if (code === 'aborted' || code === 'no-speech') {
					fieldError = null;
					return;
				}
				if (code === 'not-allowed' || code === 'service-not-allowed') {
					fieldError = translate(lang, 'aiDraft.dictateDenied');
					focusBrief();
					return;
				}
				if (code === 'unavailable') {
					fieldError = translate(lang, 'aiDraft.dictateUnavailable');
					focusBrief();
					return;
				}
				if (code === 'insecure') {
					fieldError = translate(lang, 'aiDraft.dictateInsecure');
					focusBrief();
					return;
				}
				if (code === 'unsupported') {
					fieldError = translate(lang, 'aiDraft.dictateUnsupported');
					focusBrief();
					return;
				}
				fieldError = translate(lang, 'aiDraft.dictateError');
			},
			onEnd: () => {
				if (gen !== dictationGen) return;
				listening = false;
				dictationSession = null;
			}
		});
		if (gen !== dictationGen) {
			session?.stop();
			return;
		}
		if (!session) {
			listening = false;
			return;
		}
		dictationSession = session;
	}

	function applyExample(text: string) {
		brief = text;
		fieldError = null;
		focusBrief();
	}

	function localizeError(err: GenerateErr): string {
		switch (err.code) {
			case 'unavailable':
				return translate(lang, 'aiDraft.unavailable');
			case 'invalid_brief':
				return translate(lang, 'aiDraft.emptyBrief');
			case 'invalid_plan':
				return err.error || translate(lang, 'aiDraft.generateFailed');
			case 'rate_limit':
				return translate(
					lang,
					err.proUpgrade ? 'aiDraft.rateLimitFree' : 'aiDraft.rateLimit'
				);
			case 'auth':
				return translate(lang, 'ai.needAuth');
			case 'pro':
				return translate(lang, 'ai.proRequired');
			case 'upstream':
			default:
				return translate(lang, 'aiDraft.upstreamError');
		}
	}

	onMount(() => {
		if (!sessionReady) {
			const snap = readAiDraftSession();
			if (snap && (snap.brief || snap.plan)) {
				brief = snap.brief;
				plan = snap.plan;
				planMeta = snap.planMeta;
			}
			sessionReady = true;
		}
		dictationOk = speechDictationSupported();
		dictationBlock = speechDictationBlockReason();
		refreshOnline();
		void checkAvailability();
		const onOnline = () => void checkAvailability();
		const onOffline = () => {
			offline = true;
			available = false;
			stopDictation();
		};
		window.addEventListener('online', onOnline);
		window.addEventListener('offline', onOffline);
		void loadExerciseIndex()
			.then((idx) => {
				index = idx.map((ex) => ({
					id: ex.id,
					name: ex.name,
					name_ru: ex.name_ru,
					target: ex.target
				}));
				catalogForToday = idx.map((ex) => ({
					id: ex.id,
					body_part: ex.body_part,
					equipment: ex.equipment,
					name: ex.name,
					name_ru: ex.name_ru,
					globalPopularity: ex.globalPopularity
				}));
			})
			.catch(() => {
				/* labels optional */
			});
		return () => {
			stopDictation();
			window.removeEventListener('online', onOnline);
			window.removeEventListener('offline', onOffline);
		};
	});

	function prepareTodayPayload(): { brief: string; candidateIds: string[] } | null {
		const profile = get(athleteProfile);
		const history = get(live).history;
		const next = resolveHomeNextPlan(
			get(plans),
			history[0]?.planId ?? null,
			get(homeNextPlan)
		);
		const prepared = prepareTodaySessionRequest({
			sessions: history,
			catalog: catalogForToday,
			trainingPlace: profile.trainingPlace,
			homeKitOptional: get(homeKitSelection),
			sessionMinutes: profile.sessionMinutes,
			locale: lang,
			nextPlanExerciseIds: next?.exercises.map((ex) => ex.exerciseId) ?? []
		});
		if (prepared.candidateIds.length < TODAY_CANDIDATE_MIN) return null;
		const withProfile = appendAthleteProfileToBrief(prepared.brief, profile, lang);
		const requestBrief =
			profile.trainingPlace === 'home'
				? appendHomeKitToBrief(withProfile, get(homeKitSelection), lang)
				: withProfile;
		return { brief: requestBrief, candidateIds: prepared.candidateIds };
	}

	async function generate(opts: { forceToday?: boolean } = {}) {
		stopDictation();
		fieldError = null;
		plan = null;
		planMeta = null;
		planTraceId = null;
		feedbackVerdict = null;
		feedbackSent = false;
		refreshOnline();
		if (offline || available === false) {
			fieldError = translate(lang, 'aiDraft.unavailable');
			return;
		}

		const useToday = opts.forceToday || todayMode;
		let requestBrief = '';
		let candidateIds: string[] = [];
		if (useToday) {
			const prepared = prepareTodayPayload();
			if (!prepared) {
				fieldError = translate(lang, 'aiDraft.todayShortlistEmpty');
				return;
			}
			requestBrief = prepared.brief;
			candidateIds = prepared.candidateIds;
			todayCandidateIds = candidateIds;
			brief = sanitizeAiBrief(prepared.brief);
		} else {
			const text = sanitizeAiBrief(brief);
			if (!text) {
				fieldError = translate(lang, 'aiDraft.emptyBrief');
				await tick();
				focusBrief();
				return;
			}
			brief = text;
			const withProfile = appendAthleteProfileToBrief(text, get(athleteProfile), lang);
			requestBrief =
				get(athleteProfile).trainingPlace === 'home'
					? appendHomeKitToBrief(withProfile, get(homeKitSelection), lang)
					: withProfile;
			todayCandidateIds = [];
		}

		busy = true;
		try {
			const res = await aiFetch('/api/ai/plan', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(
					useToday
						? { brief: requestBrief, mode: 'today', candidateIds }
						: { brief: requestBrief }
				)
			});
			const data = (await res.json()) as GenerateOk | GenerateErr;
			if (!res.ok || !data.ok) {
				const err = data as GenerateErr;
				if (err.code === 'unavailable') available = false;
				const gate = aiGateFailure(res.status, err.code);
				if (gate) {
					gateKey = gate;
					return;
				}
				fieldError = localizeError(err);
				return;
			}
			const ok = data as GenerateOk;
			plan = ok.plan;
			planMeta = {
				provider: ok.provider,
				model: ok.model,
				dropped: ok.droppedUnknownIds
			};
			planTraceId = ok.traceId ?? null;
			await tick();
			const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			document
				.getElementById('ai-draft-plan')
				?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
		} catch {
			available = false;
			fieldError = translate(lang, 'aiDraft.unavailable');
		} finally {
			busy = false;
		}
	}

	function applyToDraft() {
		if (!plan) return;
		const base = createEmptyDraft(plan.name);
		draft.loadPlanIntoDraft({
			...base,
			name: plan.name,
			exercises: plan.exercises.map((e) => ({
				exerciseId: e.exerciseId,
				sets: e.sets,
				reps: e.reps,
				restSec: e.restSec
			}))
		});
		if (planTraceId) {
			void submitAiFeedback({
				traceId: planTraceId,
				promptId: 'ai.plan',
				verdict: feedbackVerdict,
				kept: true
			});
		}
		toasts.show(translate(lang, 'aiDraft.addedToast'), 'success');
		void goto('/builder');
	}

	function ratePlan(verdict: 'up' | 'down') {
		if (!planTraceId) return;
		feedbackVerdict = verdict;
		feedbackSent = true;
		void submitAiFeedback({
			traceId: planTraceId,
			promptId: 'ai.plan',
			verdict,
			/* A thumb is an opinion, not a decision: only "apply" says kept. */
			kept: null
		});
	}

	function exerciseMeta(id: string): { title: string; targetLabel: string } | null {
		const ex = index.find((x) => x.id === id);
		if (!ex) return null;
		const title = lang === 'en' ? ex.name || ex.name_ru || id : ex.name_ru || ex.name;
		return { title, targetLabel: labelTarget(ex.target, lang) };
	}

	/** Rough session length: work (~3s/rep) + rests between sets. */
	function estimatePlanMinutes(exercises: PlanExercise[]): number {
		let sec = 0;
		for (const e of exercises) {
			const workPerSet = Math.min(60, Math.max(20, e.reps * 3));
			sec += e.sets * workPerSet + Math.max(0, e.sets - 1) * e.restSec;
		}
		return Math.max(1, Math.round(sec / 60));
	}

	function onKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy && brief.trim()) {
			e.preventDefault();
			void generate();
		}
	}

	let checking = $derived(available === null && !offline);
	let blocked = $derived(offline || available === false);
	let signedIn = $derived(Boolean($auth.user));
	/** Sign-in wall: the policy needs an identity and this visitor has none. */
	let gateSignIn = $derived(
		gateKey === 'ai.needAuth' || (access !== 'open' && $auth.sessionKnown && !signedIn)
	);
	/** Pro wall: only the paid policy can ask, and only from a signed-in user. */
	let gatePro = $derived(
		gateKey === 'ai.proRequired' ||
			(access === 'pro' && $auth.sessionKnown && signedIn && proAccess === false)
	);
	/** Paywall instead of a form that would answer 401/403. */
	let locked = $derived(gateSignIn || gatePro);
	let charCount = $derived(brief.length);
	let planMinutes = $derived(plan ? estimatePlanMinutes(plan.exercises) : 0);

	/** One auto-run when opened as `/ai?mode=today` (after catalog + availability). */
	$effect(() => {
		if (!browser || !todayMode || todayBooted || locked || blocked) return;
		if (available !== true) return;
		if (catalogForToday.length === 0) return;
		if (busy || plan) return;
		todayBooted = true;
		aiMode = 'draft';
		void generate({ forceToday: true });
	});
</script>

<SeoHead {title} noindex />

<div class="content-page content-page--narrow ai-draft-page">
	<ScreenHeader {title} backHref="/workouts" preferHistoryBack />

	{#if checking}
		<div class="ai-draft-page__checking" aria-live="polite">
			<Spinner label={translate(lang, 'aiDraft.providerChecking')} size="sm" />
		</div>
	{:else if blocked}
		<EmptyState
			centered
			title={translate(lang, 'aiDraft.unavailable')}
			description={translate(lang, 'aiDraft.lead')}
			actionHref="/workouts"
			actionLabel={translate(lang, 'aiDraft.back')}
		/>
	{:else if locked}
		<div class="ai-draft-page__gate">
			<EmptyState
				centered
				title={translate(lang, gateSignIn ? 'ai.needAuth' : 'ai.proLockedTitle')}
				description={translate(lang, gateSignIn ? 'ai.signInLead' : 'ai.proLockedLead')}
				actionHref={gateSignIn ? '/auth' : '/auth/pro'}
				actionLabel={translate(lang, gateSignIn ? 'ai.proLockedSignIn' : 'ai.proLockedCta')}
			/>
		</div>
	{:else}
		<div
			class="ai-draft-page__modes"
			role="tablist"
			aria-label={translate(lang, 'aiCoach.modesLabel')}
		>
			<button
				type="button"
				role="tab"
				class="ai-draft-page__mode min-h-[48px] min-w-[48px]"
				class:is-active={aiMode === 'draft'}
				aria-selected={aiMode === 'draft'}
				onclick={() => (aiMode = 'draft')}
			>
				{translate(lang, 'aiCoach.modeDraft')}
			</button>
			<button
				type="button"
				role="tab"
				class="ai-draft-page__mode min-h-[48px] min-w-[48px]"
				class:is-active={aiMode === 'coach'}
				aria-selected={aiMode === 'coach'}
				onclick={() => (aiMode = 'coach')}
			>
				{translate(lang, 'aiCoach.modeChat')}
			</button>
		</div>

		{#if aiMode === 'coach'}
			<CoachAgentPanel />
		{:else}
		<div class="ai-draft-page__ai-bar" class:ai-draft-page__ai-bar--compact={Boolean(plan)} aria-live="polite">
			<span class="ai-draft-page__ai-badge">
				<BotAvatar
					class="ai-draft-page__bot"
					mood={botMood}
					size={plan ? 28 : 36}
					label={translate(lang, 'aiDraft.cueShort')}
				/>
				{plan ? translate(lang, 'aiDraft.cueShort') : translate(lang, 'aiDraft.cue')}
			</span>
			{#if available && providerName}
				<span class="ai-draft-page__provider" translate="no">
					{providerName === 'gigachat' ? 'GigaChat' : providerName}
				</span>
			{:else}
				<MetalBadge>AI</MetalBadge>
			{/if}
		</div>

		<p class="page-lead ai-draft-page__lead">
			{translate(lang, todayMode ? 'aiDraft.todayLead' : 'aiDraft.lead')}
		</p>

		{#if todayMode && busy && !plan}
			<p class="ai-draft-page__preparing" aria-live="polite">
				<Spinner label={translate(lang, 'aiDraft.todayPreparing')} size="sm" />
				{translate(lang, 'aiDraft.todayPreparing')}
			</p>
		{/if}

		{#if !todayMode}
			<section class="ai-draft-page__examples" aria-label={translate(lang, 'aiDraft.examplesTitle')}>
				<LiquidGooey
					activeIndex={exampleActive}
					itemsClass="catalog-filter-chips ai-draft-page__chips"
				>
					{#each EXAMPLES as ex (ex.key)}
						<button
							type="button"
							data-fx-gooey-item
							class="catalog-filter-chip ai-draft-page__chip"
							class:is-active={brief.trim() === exampleBrief(ex, lang)}
							onclick={() => applyExample(exampleBrief(ex, lang))}
						>
							{exampleLabel(ex, lang)}
						</button>
					{/each}
				</LiquidGooey>
			</section>
		{/if}

		<form
			class="ai-draft-page__form"
			onsubmit={(e) => {
				e.preventDefault();
				void generate();
			}}
		>
			{#if !todayMode}
				<AppButton
					type="button"
					variant="secondary"
					block
					class="mb-3"
					disabled={busy}
					onclick={() => void generate({ forceToday: true })}
				>
					{translate(lang, 'aiDraft.todayCta')}
				</AppButton>
			{/if}
			{#if !todayMode || plan || fieldError}
			<div class="ai-draft-page__field">
				<div class="ai-draft-page__label-row">
					<AppLabel for="ai-draft-brief">{translate(lang, 'aiDraft.briefLabel')}</AppLabel>
					<span class="ai-draft-page__counter" aria-hidden="true"
						>{translate(lang, 'aiDraft.chars', { n: String(charCount) })}</span
					>
				</div>
				<div
					class="ai-draft-page__composer"
					class:ai-draft-page__composer--listening={listening}
					class:ai-draft-page__composer--busy={busy}
					class:ai-draft-page__composer--has-clear={brief.length > 0 && !todayMode}
				>
					<AppTextarea
						id="ai-draft-brief"
						class="pr-note-field ai-draft-page__brief"
						name="brief"
						autocomplete="off"
						bind:value={brief}
						rows={1}
						maxlength={AI_BRIEF_MAX}
						disabled={busy || todayMode}
						readonly={todayMode}
						placeholder={translate(lang, 'aiDraft.briefPlaceholder')}
						aria-invalid={fieldError ? 'true' : undefined}
						aria-describedby={fieldError
							? 'ai-draft-error'
							: plan || listening
								? undefined
								: 'ai-draft-hint'}
						onkeydown={onKeydown}
						onfocus={onBriefFocus}
					/>
					{#if brief.length > 0 && !todayMode}
						<button
							type="button"
							class="ai-draft-page__clear"
							disabled={busy}
							aria-label={translate(lang, 'a11y.clearField')}
							title={translate(lang, 'a11y.clearField')}
							onclick={clearBrief}
						>
							<LucideIcon icon={X} size={ICON_SMALL} />
						</button>
					{/if}
					{#if !todayMode}
						<button
							type="button"
							class="ai-draft-page__mic fx-voice-ring"
							class:ai-draft-page__mic--active={listening}
							class:is-active={listening}
							disabled={busy}
							aria-pressed={listening}
							aria-label={listening
								? translate(lang, 'aiDraft.dictateStop')
								: translate(lang, 'aiDraft.dictate')}
							onclick={() => void toggleDictation()}
						>
							<LucideIcon icon={listening ? MicOff : Mic} size={ICON_BUTTON} />
						</button>
					{/if}
				</div>
				{#if listening}
					<p class="ai-draft-page__listening" aria-live="polite">
						<ThinkingOrbs mode="listening" size={20} label={translate(lang, 'aiDraft.listening')} />
						{translate(lang, 'aiDraft.listening')}
					</p>
				{:else if !plan && !todayMode}
					<p id="ai-draft-hint" class="ai-draft-page__hint">{translate(lang, 'aiDraft.briefHint')}</p>
				{/if}
				{#if fieldError}
					<p id="ai-draft-error" class="ai-draft-page__error" role="alert">{fieldError}</p>
				{/if}
			</div>
			{/if}

			{#if plan}
				<AppButton type="submit" variant="secondary" block disabled={busy || !brief.trim()}>
					{#if !busy}
						<LucideIcon icon={RefreshCw} size={ICON_BUTTON} />
					{:else}
						<ThinkingOrbs mode={busyOrb} size={20} label={translate(lang, 'aiDraft.generating')} />
					{/if}
					{busy ? translate(lang, 'aiDraft.generating') : translate(lang, 'aiDraft.regenerate')}
				</AppButton>
			{:else if !todayMode}
				<MetalFx class="w-full">
					<AppButton
						type="submit"
						variant="primary"
						block
						disabled={busy || !brief.trim()}
						class="fx-cta-sheen"
					>
						{#if !busy}
							<LucideIcon icon={Sparkles} size={ICON_BUTTON} />
						{:else}
							<ThinkingOrbs mode={busyOrb} size={20} label={translate(lang, 'aiDraft.generating')} />
						{/if}
						{busy ? translate(lang, 'aiDraft.generating') : translate(lang, 'aiDraft.generate')}
					</AppButton>
				</MetalFx>
			{:else if fieldError}
				<AppButton
					type="button"
					variant="primary"
					block
					disabled={busy}
					onclick={() => void generate({ forceToday: true })}
				>
					{translate(lang, 'aiDraft.todayCta')}
				</AppButton>
			{/if}
		</form>

		{#if !plan && !busy && !todayMode}
			<RecognizeProgramAction variant="ghost" block class="ai-draft-page__recognize" />
		{/if}

		{#if busy || plan}
			<WaveSwap key={planWaveKey} class="ai-draft-page__wave">
				{#if busy}
					<BorderBeam
						size="pulse-inner"
						duration={2.2}
						class="ai-draft-page__skeleton-beam ai-draft-page__skeleton-beam--live"
					>
						<div
							class="ai-draft-page__skeleton"
							aria-busy="true"
							aria-live="polite"
							aria-label={translate(lang, 'aiDraft.generating')}
						>
							<div class="ai-draft-page__orbs">
								<ThinkingOrbs
									mode={busyOrb}
									size={64}
									label={translate(lang, 'aiDraft.generating')}
								/>
							</div>
							<div class="ai-draft-page__skeleton-line ai-draft-page__skeleton-line--title"></div>
							<div class="ai-draft-page__skeleton-line ai-draft-page__skeleton-line--meta"></div>
							{#each [0, 1, 2, 3, 4] as row (row)}
								<div class="ai-draft-page__skeleton-line ai-draft-page__skeleton-line--row"></div>
							{/each}
						</div>
					</BorderBeam>
				{:else if plan}
					<BorderBeam size="sm" class="ai-draft-page__plan-beam">
						<section id="ai-draft-plan" class="ai-draft-page__plan panel" aria-live="polite">
							<div class="ai-draft-page__plan-head">
								<h2 class="ai-draft-page__plan-title">{plan.name}</h2>
								<p class="ai-draft-page__plan-meta">
									{translate(lang, 'aiDraft.planSummary', {
										min: String(planMinutes),
										n: String(plan.exercises.length)
									})}
								</p>
								{#if planMeta && planMeta.dropped > 0}
									<p class="ai-draft-page__plan-meta-sub">
										{translate(lang, 'aiDraft.dropped', { n: String(planMeta.dropped) })}
									</p>
								{/if}
							</div>
							<ol class="ai-draft-page__list">
								{#each plan.exercises as ex, i (ex.exerciseId + i)}
									{@const meta = exerciseMeta(ex.exerciseId)}
									<li class="ai-draft-page__exercise">
										<span class="ai-draft-page__exercise-num" aria-hidden="true">{i + 1}</span>
										<div class="ai-draft-page__exercise-body">
											<a
												class="ai-draft-page__exercise-title"
												href={withFromParam(`/exercise/${ex.exerciseId}`, '/ai')}
												aria-label={translate(lang, 'aiDraft.openExercise', {
													name: meta?.title ?? ex.exerciseId
												})}
											>
												{meta?.title ?? ex.exerciseId}
											</a>
											<div class="ai-draft-page__exercise-meta">
												{#if meta?.targetLabel}
													<span class="ai-draft-page__exercise-badge">{meta.targetLabel}</span>
												{/if}
												<span class="ai-draft-page__exercise-spec"
													>{translate(lang, 'aiDraft.exerciseSpec', {
														sets: String(ex.sets),
														reps: String(ex.reps),
														rest: String(ex.restSec)
													})}</span
												>
											</div>
										</div>
									</li>
								{/each}
							</ol>
							<div class="ai-draft-page__plan-actions">
								<MetalFx class="w-full">
									<AppButton
										type="button"
										variant="primary"
										block
										class="fx-cta-sheen"
										onclick={applyToDraft}
									>
										{translate(lang, 'aiDraft.addToBuilder')}
									</AppButton>
								</MetalFx>
								{#if planTraceId}
									<div class="ai-draft-page__feedback">
										<span class="ai-draft-page__feedback-label">
											{translate(lang, 'aiDraft.feedbackQuestion')}
										</span>
										<button
											type="button"
											class="ai-draft-page__feedback-btn"
											aria-pressed={feedbackVerdict === 'up'}
											onclick={() => ratePlan('up')}
										>
											<ThumbsUp size={16} aria-hidden="true" />
											{translate(lang, 'aiDraft.feedbackUp')}
										</button>
										<button
											type="button"
											class="ai-draft-page__feedback-btn"
											aria-pressed={feedbackVerdict === 'down'}
											onclick={() => ratePlan('down')}
										>
											<ThumbsDown size={16} aria-hidden="true" />
											{translate(lang, 'aiDraft.feedbackDown')}
										</button>
										{#if feedbackSent}
											<span class="ai-draft-page__feedback-thanks" aria-live="polite">
												{translate(lang, 'aiDraft.feedbackThanks')}
											</span>
										{/if}
									</div>
								{/if}
							</div>
						</section>
					</BorderBeam>
				{/if}
			</WaveSwap>
		{/if}
		{/if}
	{/if}
</div>
