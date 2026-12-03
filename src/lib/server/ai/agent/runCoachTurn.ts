/**
 * High-level coach turn: specialists → orchestrator loop → structural log.
 */
import { resolveAiConfig } from '../config';
import { buildCoachTurnLog, emitCoachTurnLog } from './log';
import { runCoachLoop } from './loop';
import { createOrchestratorAdapter } from './orchestratorModel';
import { buildCoachSystemPrompt } from './prompts';
import { agentMaxSteps, specialistsEnabled } from './router';
import { classifyCoachIntent } from './specialists';
import { runCoachTool } from './tools/registry';
import type { CoachAthleteContext, CoachChatMessage, CoachTurnResult } from './types';
import { inferCoachIntent } from './validate';

export async function runCoachTurn(input: {
	messages: CoachChatMessage[];
	context: CoachAthleteContext;
	maxSteps?: number;
}): Promise<CoachTurnResult> {
	const lastUser = [...input.messages].reverse().find((m) => m.role === 'user');
	const hasPlan = Boolean(input.context.plan?.exercises?.length);
	let intent = null;
	const prefixSteps = [];
	if (specialistsEnabled()) {
		const classified = await classifyCoachIntent(lastUser?.content ?? '');
		intent = classified.intent;
		prefixSteps.push(classified.step);
	}
	if (!intent) {
		intent = inferCoachIntent(lastUser?.content ?? '', hasPlan);
	}
	const adapter = createOrchestratorAdapter(resolveAiConfig(), { intent, hasPlan });
	if (!adapter) {
		const result: CoachTurnResult = {
			ok: false,
			code: 'unavailable',
			error: 'AI provider not configured',
			steps: []
		};
		emitCoachTurnLog(buildCoachTurnLog({ result, messageCount: input.messages.length }));
		return result;
	}

	const system = buildCoachSystemPrompt({
		hasPlan,
		intent
	});

	const result = await runCoachLoop(
		{
			messages: input.messages,
			context: input.context,
			maxSteps: input.maxSteps ?? agentMaxSteps()
		},
		{
			model: adapter,
			runTool: runCoachTool,
			systemPrompt: system,
			intent
		}
	);

	result.steps = [...prefixSteps, ...result.steps];
	emitCoachTurnLog(buildCoachTurnLog({ result, messageCount: input.messages.length }));
	return result;
}
