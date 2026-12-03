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
		code?: 'rate_limit' | 'unavailable' | 'upstream' | 'max_steps' | 'invalid_input' | string;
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
				} else if (errBody.code === 'unavailable') {
					error = translate(lang, 'aiCoach.unavailable');
				} else if (errBody.code === 'max_steps') {
					error = translate(lang, 'aiCoach.failSteps');
				} else if (errBody.code === 'upstream') {
					error = translate(lang, 'aiCoach.failUpstream');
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

<div class="ai-coach" class:ai-coach--busy={busy} class:ai-coach--threaded={messages.length > 0}>
	<div class="ai-coach__body">
		{#if messages.length === 0 && !busy}
			<div class="ai-coach__cue" aria-live="polite">
				<span class="ai-coach__bot">
					<BotAvatar mood="idle" size={32} label={translate(lang, 'aiCoach.modeChat')} />
				</span>
				<div class="ai-coach__cue-copy">
					<p class="ai-coach__lead">{translate(lang, 'aiCoach.lead')}</p>
					<p class="ai-coach__empty">{translate(lang, 'aiCoach.empty')}</p>
				</div>
			</div>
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
					<li class="ai-coach__bubble ai-coach__bubble--busy" aria-busy="true">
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
		<div class="ai-coach__composer">
			<AppTextarea
				class="pr-note-field ai-coach__input min-h-[5.5rem] field-sizing-fixed"
				bind:value={input}
				rows={3}
				maxlength={AI_BRIEF_MAX}
				disabled={busy}
				placeholder={translate(lang, 'aiCoach.placeholder')}
				onkeydown={onKeydown}
			/>
			<div class="ai-coach__actions">
				{#if messages.length > 0}
					<AppButton
						type="button"
						variant="ghost"
						class="ai-coach__clear"
						disabled={busy}
						aria-label={translate(lang, 'aiCoach.clearChat')}
						onclick={clearChat}
					>
						<LucideIcon icon={Trash} size={ICON_BUTTON} />
						<span class="ai-coach__clear-label">{translate(lang, 'aiCoach.clearChat')}</span>
					</AppButton>
				{/if}
				<AppButton
					type="submit"
					variant="primary"
					class="ai-coach__send"
					disabled={busy || !input.trim()}
					aria-busy={busy}
				>
					{#if busy}
						<ThinkingOrbs mode="composing" size={20} label={translate(lang, 'aiCoach.sending')} />
					{:else}
						<LucideIcon icon={Send} size={ICON_BUTTON} />
						{translate(lang, 'aiCoach.send')}
					{/if}
				</AppButton>
			</div>
		</div>
	</form>
</div>

<style>
	.ai-coach {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.ai-coach__body {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
	}
	.ai-coach__cue {
		display: flex;
		align-items: flex-start;
		gap: 0.65rem;
		padding: 0.85rem 0.9rem;
		border-radius: var(--radius-panel, 1rem);
		border: 1px solid var(--color-border);
		background: var(--color-surface);
	}
	.ai-coach__bot {
		flex-shrink: 0;
		margin-top: 0.05rem;
	}
	.ai-coach__cue-copy {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		min-width: 0;
	}
	.ai-coach__lead {
		margin: 0;
		color: var(--color-ink);
		font-size: 0.95rem;
		font-weight: 600;
		line-height: 1.35;
	}
	.ai-coach__empty,
	.ai-coach__proposal-summary,
	.ai-coach__proposal-meta {
		margin: 0;
		color: var(--color-muted);
		font-size: 0.875rem;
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
		background: var(--color-surface);
		color: var(--color-ink);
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
		background: var(--color-accent-muted);
	}
	.ai-coach__thread {
		list-style: none;
		margin: 0;
		padding: 0.15rem 0;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		max-height: min(52vh, 28rem);
		overflow: auto;
		overscroll-behavior: contain;
	}
	.ai-coach__bubble {
		margin: 0;
		padding: 0.7rem 0.85rem;
		border-radius: 1rem 1rem 1rem 0.35rem;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-ink);
		font-size: 0.95rem;
		line-height: 1.45;
		max-width: min(88%, 22rem);
		align-self: flex-start;
		overflow-wrap: anywhere;
		word-break: break-word;
	}
	.ai-coach__bubble--user {
		align-self: flex-end;
		border-radius: 1rem 1rem 0.35rem 1rem;
		border-color: color-mix(in srgb, var(--color-accent) 32%, var(--color-border));
		background: var(--color-accent-muted);
		color: var(--color-ink);
	}
	.ai-coach__bubble--busy {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 48px;
		color: var(--color-muted);
		background: var(--color-surface-muted);
	}
	.ai-coach__proposal {
		padding: 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.ai-coach__proposal-title {
		margin: 0;
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-muted);
	}
	.ai-coach__proposal-name {
		margin: 0;
		font-weight: 700;
		color: var(--color-ink);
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
		color: var(--color-muted);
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
		color: var(--color-ink);
		overflow-wrap: anywhere;
	}
	.ai-coach__proposal-ex-meta {
		margin: 0.15rem 0 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem 0.55rem;
		font-size: 0.8rem;
		color: var(--color-muted);
	}
	.ai-coach__proposal-badge {
		display: inline-flex;
		align-items: center;
		padding: 0.1rem 0.45rem;
		border-radius: 999px;
		background: var(--color-accent-muted);
		color: var(--color-accent-text);
		font-size: 0.7rem;
		font-weight: 700;
	}
	.ai-coach__error {
		margin: 0;
		padding: 0.65rem 0.8rem;
		border-radius: 0.75rem;
		border: 1px solid color-mix(in srgb, var(--color-danger) 35%, var(--color-border));
		background: var(--color-danger-bg, color-mix(in srgb, var(--color-danger) 10%, transparent));
		color: var(--color-danger);
		font-size: 0.875rem;
		line-height: 1.35;
	}
	.ai-coach__form {
		position: sticky;
		bottom: 0;
		z-index: 3;
		margin-top: 0.25rem;
		padding: 0.35rem 0 0;
		background: transparent;
	}
	.ai-coach__composer {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		padding: 0.65rem;
		border-radius: var(--radius-panel, 1rem);
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		box-shadow: 0 10px 28px color-mix(in srgb, var(--color-ink) 8%, transparent);
	}
	.ai-coach__composer :global(textarea.pr-note-field.ai-coach__input) {
		width: 100%;
		/* Beat shadcn min-h-12 / field-sizing-content so placeholder is never clipped. */
		min-height: 5.5rem !important;
		height: auto;
		field-sizing: fixed !important;
		border-color: var(--color-border);
		background: var(--color-bg);
		color: var(--color-ink);
		box-shadow: none;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
		resize: none;
	}
	.ai-coach__composer :global(textarea.pr-note-field.ai-coach__input:focus-visible) {
		border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border));
		outline: none;
	}
	.ai-coach__actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		justify-content: flex-end;
	}
	.ai-coach__actions :global(.btn),
	.ai-coach__actions :global(button) {
		min-height: 48px;
		min-width: 48px;
	}
	@media (max-width: 420px) {
		.ai-coach__clear-label {
			position: absolute;
			width: 1px;
			height: 1px;
			padding: 0;
			margin: -1px;
			overflow: hidden;
			clip: rect(0, 0, 0, 0);
			white-space: nowrap;
			border: 0;
		}
	}
</style>
