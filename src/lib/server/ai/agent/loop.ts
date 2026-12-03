/**
 * Coach agent loop: observe → model → tool → validate → reply (maxSteps).
 * Model and tools are injected so the offline harness can drive fixtures.
 */
import type {
	AgentStepLog,
	CoachAthleteContext,
	CoachChatMessage,
	CoachIntent,
	CoachModelAdapter,
	CoachProposal,
	CoachToolRunner,
	CoachTurnErr,
	CoachTurnInput,
	CoachTurnOk,
	CoachTurnResult
} from './types';

export type CoachLoopDeps = {
	model: CoachModelAdapter;
	runTool: CoachToolRunner;
	systemPrompt: string;
	intent?: CoachIntent | null;
};

function toolMessage(name: string, data: unknown): CoachChatMessage {
	return {
		role: 'tool',
		name,
		content: typeof data === 'string' ? data : JSON.stringify(data)
	};
}

export async function runCoachLoop(
	input: CoachTurnInput,
	deps: CoachLoopDeps
): Promise<CoachTurnResult> {
	const steps: AgentStepLog[] = [];
	const messages: CoachChatMessage[] = [...input.messages];
	let proposal: CoachProposal | null = null;
	let droppedUnknownIds = 0;
	const context: CoachAthleteContext = input.context;

	if (!input.messages.length) {
		const err: CoachTurnErr = {
			ok: false,
			code: 'invalid_input',
			error: 'Empty messages',
			steps
		};
		return err;
	}

	const maxSteps = Math.max(1, Math.min(8, input.maxSteps));

	for (let stepIndex = 0; stepIndex < maxSteps; stepIndex += 1) {
		const t0 = Date.now();
		let decision;
		try {
			decision = await deps.model.decide({
				messages,
				system: deps.systemPrompt,
				stepIndex
			});
		} catch (e) {
			steps.push({
				kind: 'model',
				ok: false,
				ms: Date.now() - t0
			});
			return {
				ok: false,
				code: 'upstream',
				error: e instanceof Error ? e.message : 'Model failed',
				steps
			};
		}
		steps.push({
			kind: 'model',
			ok: true,
			ms: Date.now() - t0
		});

		if (decision.type === 'reply') {
			const reply = decision.content.trim();
			if (!reply) {
				return {
					ok: false,
					code: 'upstream',
					error: 'Empty model reply',
					steps
				};
			}
			steps.push({ kind: 'reply', ok: true, ms: 0 });
			const ok: CoachTurnOk = {
				ok: true,
				reply,
				intent: deps.intent ?? null,
				proposal,
				provider: deps.model.provider,
				model: deps.model.model,
				steps,
				droppedUnknownIds
			};
			return ok;
		}

		const toolStart = Date.now();
		let toolResult;
		try {
			toolResult = await deps.runTool(decision.call, context);
		} catch (e) {
			steps.push({
				kind: 'tool',
				name: decision.call.name,
				ok: false,
				ms: Date.now() - toolStart
			});
			messages.push({
				role: 'assistant',
				content: '',
				name: decision.call.name
			});
			messages.push(
				toolMessage(decision.call.name, {
					ok: false,
					error: e instanceof Error ? e.message : 'tool failed'
				})
			);
			continue;
		}

		steps.push({
			kind: 'tool',
			name: decision.call.name,
			ok: toolResult.ok,
			ms: Date.now() - toolStart
		});

		if (toolResult.droppedUnknownIds) {
			droppedUnknownIds += toolResult.droppedUnknownIds;
		}
		if (toolResult.proposal) {
			proposal = toolResult.proposal;
		}

		messages.push({
			role: 'assistant',
			content: `call:${decision.call.name}`,
			name: decision.call.name
		});
		messages.push(
			toolMessage(decision.call.name, {
				ok: toolResult.ok,
				data: toolResult.data
			})
		);
	}

	if (proposal) {
		steps.push({ kind: 'reply', ok: true, ms: 0 });
		return {
			ok: true,
			reply:
				proposal.summary ||
				(proposal.kind === 'tune'
					? 'Подстроил план под сегодня. Проверь и примени, если ок.'
					: 'Собрал черновик плана. Проверь и открой в редакторе, если ок.'),
			intent: deps.intent ?? null,
			proposal,
			provider: deps.model.provider,
			model: deps.model.model,
			steps,
			droppedUnknownIds
		};
	}

	return {
		ok: false,
		code: 'max_steps',
		error: 'Agent reached max steps without a reply',
		steps
	};
}

/** Offline self-check: fake model + tools, no network. */
export async function runCoachLoopSelfCheck(): Promise<void> {
	const model: CoachModelAdapter = {
		provider: 'fixture',
		model: 'fixture-1',
		decide: async ({ stepIndex }) => {
			if (stepIndex === 0) {
				return {
					type: 'tool',
					call: { name: 'search_exercises', arguments: { query: 'грудь' } }
				};
			}
			return { type: 'reply', content: 'Нашёл жимы на грудь. Могу собрать план.' };
		}
	};

	const result = await runCoachLoop(
		{
			messages: [{ role: 'user', content: 'что на грудь?' }],
			context: {},
			maxSteps: 4
		},
		{
			model,
			systemPrompt: 'test',
			intent: 'search',
			runTool: async (call) => ({
				name: call.name,
				ok: true,
				data: { items: [{ exerciseId: 'bench', name: 'Жим лёжа' }] }
			})
		}
	);

	if (!result.ok) throw new Error(`loop self-check failed: ${result.code}`);
	if (!result.reply.includes('грудь') && !result.reply.includes('Жим')) {
		/* reply text is from fixture - just ensure ok path */
	}
	if (result.steps.filter((s) => s.kind === 'tool').length !== 1) {
		throw new Error('loop self-check expected one tool step');
	}
}
