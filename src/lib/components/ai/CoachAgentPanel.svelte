<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import AppButton from '$lib/components/AppButton.svelte';
	import AppTextarea from '$lib/components/AppTextarea.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import { ICON_BUTTON } from '$lib/components/icons/sizes';
	import { BotAvatar, ThinkingOrbs } from '$lib/components/fx';
	import { aiFetch, aiGateFailure } from '$lib/api/aiClient';
	import { loadExerciseIndex } from '$lib/data/loadExercises';
	import { labelTarget } from '$lib/domain/labels.ru';
	import { createEmptyDraft } from '$lib/domain/workout';
	import { AI_BRIEF_MAX, sanitizeAiBrief } from '$lib/domain/inputLimits';
	import { translate } from '$lib/i18n/messages';
	import { draft } from '$lib/stores/draft';
	import { resolvedLocale } from '$lib/stores/locale';
	import { plans } from '$lib/stores/plans';
	import { toasts } from '$lib/stores/toasts';
	import { localSessionRepository } from '$lib/storage/localSessionRepository';
	import { PaperPlaneRight as Send, Trash } from 'phosphor-svelte';
	import { onMount, tick } from 'svelte';
	import { get } from 'svelte/store';

	type ChatMsg = { role: 'user' | 'assistant'; content: string };

	type Proposal = {
		kind: 'plan' | 'tune';
		name: string;
		summary: string;
		exercises: Array<{ exerciseId: string; sets: number; reps: number; restSec: number }>;
	};

	type CoachOk = {
		ok: true;
		reply: string;
		proposal: Proposal | null;
	};

	type CoachErr = {
		ok: false;
		code?: string;
		error?: string;
		proUpgrade?: boolean;
	};

	type CoachSnap = {
		messages: ChatMsg[];
		proposal: Proposal | null;
	};

	type IndexItem = {
		id: string;
		name: string;
		name_ru?: string;
		target: string;
	};

	const COACH_SESSION_KEY = 'repdraft:ai-coach:v1';
	const MAX_CLIENT_MESSAGES = 12;
	const PROPOSAL_PREVIEW = 5;

	const PROMPTS = [
		{ key: 'tune', label: 'aiCoach.promptTuneLabel' as const, text: 'aiCoach.promptTune' as const },
		{ key: 'plan', label: 'aiCoach.promptPlanLabel' as const, text: 'aiCoach.promptPlan' as const },
		{
			key: 'search',
			label: 'aiCoach.promptSearchLabel' as const,
			text: 'aiCoach.promptSearch' as const
		}
	];

	let lang = $derived($resolvedLocale);
	let input = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let messages = $state<ChatMsg[]>([]);
	let proposal = $state<Proposal | null>(null);
	let ready = $state(false);
	let index = $state<Map<string, IndexItem>>(new Map());
	let threadEl = $state<HTMLUListElement | null>(null);

	function readSession(): CoachSnap | null {
		if (!browser) return null;
		try {
			const raw = sessionStorage.getItem(COACH_SESSION_KEY);
			if (!raw) return null;
			const parsed = JSON.parse(raw) as CoachSnap;
			if (!Array.isArray(parsed?.messages)) return null;
			return parsed;
		} catch {
			return null;
		}
	}

	function writeSession(snap: CoachSnap): void {
		if (!browser) return;
		try {
			sessionStorage.setItem(COACH_SESSION_KEY, JSON.stringify(snap));
		} catch {
			/* quota / private mode */
		}
	}

	function exerciseTitle(id: string): string {
		const ex = index.get(id);
		if (!ex) return id;
		return lang === 'en' ? ex.name || ex.name_ru || id : ex.name_ru || ex.name || id;
	}

	function exerciseTarget(id: string): string | null {
		const ex = index.get(id);
		if (!ex) return null;
		return labelTarget(ex.target, lang);
	}

	async function scrollThreadEnd() {
		await tick();
		threadEl?.scrollTo({ top: threadEl.scrollHeight, behavior: 'smooth' });
	}

	onMount(() => {
		const snap = readSession();
		if (snap) {
			messages = snap.messages.filter(
				(m) =>
					(m.role === 'user' || m.role === 'assistant') &&
					typeof m.content === 'string' &&
					m.content.trim()
			);
			proposal = snap.proposal;
		}
		ready = true;
		void plans.refresh({ cloud: false });
		void loadExerciseIndex()
			.then((list) => {
				index = new Map(
					list.map((ex) => [
						ex.id,
						{ id: ex.id, name: ex.name, name_ru: ex.name_ru, target: ex.target }
					])
				);
			})
			.catch(() => undefined);
	});

	$effect(() => {
		if (!ready) return;
		writeSession({ messages, proposal });
	});

	$effect(() => {
		if (messages.length || busy) void scrollThreadEnd();
	});

	async function athleteContext() {
		await plans.refresh({ cloud: false }).catch(() => undefined);
		const planList = get(plans);
		const plan = planList[0];
		const sessions = (await localSessionRepository.list())
			.filter((s) => s.finishedAt)
			.sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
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

		return {
			...(plan
				? {
						plan: {
							name: plan.name,
							exercises: plan.exercises.map((ex) => ({
								exerciseId: ex.exerciseId,
								sets: ex.sets,
								reps: ex.reps,
								restSec: ex.restSec
							}))
						}
					}
				: {}),
			recentSessions: sessions
		};
	}

	async function sendText(raw: string) {
		const text = sanitizeAiBrief(raw);
		if (!text || busy) return;
		error = null;
		const nextMessages = (
			[...messages, { role: 'user' as const, content: text }] satisfies ChatMsg[]
		).slice(-MAX_CLIENT_MESSAGES);
		messages = nextMessages;
		input = '';
		busy = true;
		proposal = null;
		try {
			const res = await aiFetch('/api/ai/coach', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					messages: nextMessages,
					context: await athleteContext()
				})
			});
			const body = (await res.json()) as CoachOk | CoachErr;
			const gate = aiGateFailure(res.status, !body.ok ? body.code : undefined);
			if (gate) {
				error = translate(lang, gate);
				return;
			}
			if (!res.ok || !body.ok) {
				const errBody = body as CoachErr;
				if (errBody.code === 'rate_limit') {
					error = translate(
						lang,
						errBody.proUpgrade ? 'aiDraft.rateLimitFree' : 'aiDraft.rateLimit'
					);
				} else {
					error = translate(lang, 'aiCoach.fail');
				}
				return;
			}
			messages = (
				[...nextMessages, { role: 'assistant' as const, content: body.reply }] satisfies ChatMsg[]
			).slice(-MAX_CLIENT_MESSAGES);
			proposal = body.proposal;
		} catch {
			error = translate(lang, 'aiCoach.fail');
		} finally {
			busy = false;
		}
	}

	async function send() {
		await sendText(input);
	}

	function applyPrompt(textKey: (typeof PROMPTS)[number]['text']) {
		if (busy) return;
		void sendText(translate(lang, textKey));
	}

	function applyProposal() {
		if (!proposal || proposal.exercises.length === 0) return;
		const base = createEmptyDraft(proposal.name);
		draft.loadPlanIntoDraft({
			...base,
			name: proposal.name,
			exercises: proposal.exercises.map((ex) => ({
				exerciseId: ex.exerciseId,
				sets: ex.sets,
				reps: ex.reps,
				restSec: ex.restSec
			}))
		});
		toasts.show(translate(lang, 'aiDraft.addedToast'), 'success');
		void goto('/builder');
	}

	function clearChat() {
		messages = [];
		proposal = null;
		error = null;
		if (browser) {
			try {
				sessionStorage.removeItem(COACH_SESSION_KEY);
			} catch {
				/* ignore */
			}
		}
	}

	function onKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy && input.trim()) {
			e.preventDefault();
			void send();
		}
	}

	let previewExercises = $derived((proposal?.exercises ?? []).slice(0, PROPOSAL_PREVIEW));
	let previewMore = $derived(Math.max(0, (proposal?.exercises.length ?? 0) - PROPOSAL_PREVIEW));
</script>

<div class="ai-coach">
	<div class="ai-coach__body">
		<div class="ai-coach__cue" aria-live="polite">
			<span class="ai-coach__cue-badge">
				<span class="ai-coach__bot">
					<BotAvatar mood="idle" size={28} label={translate(lang, 'aiCoach.modeChat')} />
				</span>
				{translate(lang, 'aiCoach.lead')}
			</span>
		</div>

		{#if messages.length === 0 && !busy}
			<p class="ai-coach__empty">{translate(lang, 'aiCoach.empty')}</p>
			<div class="ai-coach__prompts" role="group" aria-label={translate(lang, 'aiCoach.promptsLabel')}>
				{#each PROMPTS as prompt (prompt.key)}
					<button
						type="button"
						class="ai-coach__prompt min-h-[48px] min-w-[48px]"
						disabled={busy}
						onclick={() => applyPrompt(prompt.text)}
					>
						{translate(lang, prompt.label)}
					</button>
				{/each}
			</div>
		{:else}
			<ul class="ai-coach__thread" bind:this={threadEl} aria-live="polite">
				{#each messages as msg, i (i + msg.role + msg.content.slice(0, 24))}
					<li class="ai-coach__bubble" class:ai-coach__bubble--user={msg.role === 'user'}>
						{msg.content}
					</li>
				{/each}
				{#if busy}
					<li class="ai-coach__bubble ai-coach__bubble--busy">
						<ThinkingOrbs mode="composing" size={20} label={translate(lang, 'aiCoach.sending')} />
						{translate(lang, 'aiCoach.sending')}
					</li>
				{/if}
			</ul>
		{/if}

		{#if proposal && proposal.exercises.length > 0}
			<section class="ai-coach__proposal panel">
				<h2 class="ai-coach__proposal-title">{translate(lang, 'aiCoach.proposalTitle')}</h2>
				<p class="ai-coach__proposal-name">{proposal.name}</p>
				{#if proposal.summary}
					<p class="ai-coach__proposal-summary">{proposal.summary}</p>
				{/if}
				<ul class="ai-coach__proposal-list">
					{#each previewExercises as ex, i (ex.exerciseId + String(i))}
						<li class="ai-coach__proposal-row">
							<span class="ai-coach__proposal-num">{i + 1}</span>
							<div class="ai-coach__proposal-ex">
								<p class="ai-coach__proposal-ex-title">{exerciseTitle(ex.exerciseId)}</p>
								<p class="ai-coach__proposal-ex-meta">
									{#if exerciseTarget(ex.exerciseId)}
										<span class="ai-coach__proposal-badge">{exerciseTarget(ex.exerciseId)}</span>
									{/if}
									<span>
										{translate(lang, 'aiDraft.exerciseSpec', {
											sets: String(ex.sets),
											reps: String(ex.reps),
											rest: String(ex.restSec)
										})}
									</span>
								</p>
							</div>
						</li>
					{/each}
				</ul>
				<p class="ai-coach__proposal-meta">
					{translate(lang, 'aiDraft.exerciseCount', { n: String(proposal.exercises.length) })}
					{#if previewMore > 0}
						· +{previewMore}
					{/if}
				</p>
				<AppButton variant="primary" block onclick={applyProposal}>
					{translate(lang, 'aiCoach.applyProposal')}
				</AppButton>
			</section>
		{/if}

		{#if error}
			<p class="ai-coach__error" role="alert">{error}</p>
		{/if}
	</div>

	<form
		class="ai-coach__form"
		onsubmit={(e) => {
			e.preventDefault();
			void send();
		}}
	>
		<AppTextarea
			class="pr-note-field ai-coach__input"
			bind:value={input}
			rows={2}
			maxlength={AI_BRIEF_MAX}
			disabled={busy}
			placeholder={translate(lang, 'aiCoach.placeholder')}
			onkeydown={onKeydown}
		/>
		<div class="ai-coach__actions">
			{#if messages.length > 0}
				<AppButton type="button" variant="ghost" disabled={busy} onclick={clearChat}>
					<LucideIcon icon={Trash} size={ICON_BUTTON} />
					{translate(lang, 'aiCoach.clearChat')}
				</AppButton>
			{/if}
			<AppButton type="submit" variant="primary" disabled={busy || !input.trim()}>
				{#if busy}
					<ThinkingOrbs mode="composing" size={20} label={translate(lang, 'aiCoach.sending')} />
				{:else}
					<LucideIcon icon={Send} size={ICON_BUTTON} />
				{/if}
				{busy ? translate(lang, 'aiCoach.sending') : translate(lang, 'aiCoach.send')}
			</AppButton>
		</div>
	</form>
</div>

<style>
	.ai-coach {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		min-height: min(70vh, 36rem);
	}
	.ai-coach__body {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		flex: 1;
		min-height: 0;
	}
	.ai-coach__cue {
		min-width: 0;
	}
	.ai-coach__cue-badge {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
		margin: 0;
		color: var(--color-muted, #a1a1aa);
		font-size: 0.9rem;
		line-height: 1.4;
	}
	.ai-coach__bot {
		flex-shrink: 0;
		margin-top: 0.1rem;
	}
	.ai-coach__empty,
	.ai-coach__proposal-summary,
	.ai-coach__proposal-meta {
		margin: 0;
		color: var(--color-muted, #a1a1aa);
		font-size: 0.9rem;
		line-height: 1.4;
	}
	.ai-coach__prompts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.ai-coach__prompt {
		appearance: none;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-panel, var(--color-surface));
		color: var(--color-text);
		padding: 0.55rem 0.9rem;
		font-size: 0.875rem;
		font-weight: 600;
		line-height: 1.2;
		cursor: pointer;
	}
	.ai-coach__prompt:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.ai-coach__prompt:hover:not(:disabled) {
		border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border));
	}
	.ai-coach__thread {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		max-height: min(46vh, 26rem);
		overflow: auto;
		overscroll-behavior: contain;
	}
	.ai-coach__bubble {
		margin: 0;
		padding: 0.75rem 0.9rem;
		border-radius: 0.75rem;
		background: var(--color-surface-2, #18181b);
		font-size: 0.95rem;
		line-height: 1.45;
		min-height: 48px;
		overflow-wrap: anywhere;
		word-break: break-word;
	}
	.ai-coach__bubble--user {
		align-self: flex-end;
		background: var(--color-accent-soft, #27272a);
		max-width: 92%;
	}
	.ai-coach__bubble--busy {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--color-muted, #a1a1aa);
	}
	.ai-coach__proposal {
		padding: 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.ai-coach__proposal-title {
		margin: 0;
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-muted, #a1a1aa);
	}
	.ai-coach__proposal-name {
		margin: 0;
		font-weight: 600;
	}
	.ai-coach__proposal-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.ai-coach__proposal-row {
		display: flex;
		align-items: flex-start;
		gap: 0.55rem;
		min-width: 0;
	}
	.ai-coach__proposal-num {
		width: 1.25rem;
		flex-shrink: 0;
		text-align: center;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--color-muted, #a1a1aa);
		line-height: 1.45;
	}
	.ai-coach__proposal-ex {
		min-width: 0;
		flex: 1;
	}
	.ai-coach__proposal-ex-title {
		margin: 0;
		font-size: 0.9rem;
		font-weight: 650;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.ai-coach__proposal-ex-meta {
		margin: 0.15rem 0 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem 0.55rem;
		font-size: 0.8rem;
		color: var(--color-muted, #a1a1aa);
	}
	.ai-coach__proposal-badge {
		display: inline-flex;
		align-items: center;
		padding: 0.1rem 0.45rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--color-accent) 18%, transparent);
		color: var(--color-accent-text, var(--color-text));
		font-size: 0.7rem;
		font-weight: 700;
	}
	.ai-coach__error {
		margin: 0;
		color: var(--color-danger, #f87171);
		font-size: 0.9rem;
	}
	.ai-coach__form {
		position: sticky;
		bottom: 0.35rem;
		z-index: 3;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-top: auto;
		padding: 0.55rem 0 0.15rem;
		background:
			linear-gradient(
				180deg,
				color-mix(in srgb, var(--color-bg, #09090b) 0%, transparent) 0%,
				var(--color-bg, #09090b) 28%
			);
	}
	.ai-coach__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		justify-content: flex-end;
	}
	.ai-coach__actions :global(.btn),
	.ai-coach__actions :global(button) {
		min-height: 48px;
		min-width: 48px;
	}
</style>
