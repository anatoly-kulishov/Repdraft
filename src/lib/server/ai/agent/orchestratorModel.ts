/**
 * Live orchestrator adapter: GigaChat function-calling or Ollama JSON decisions.
 */
import { readModelJson } from '$lib/domain/aiJson';
import { chatCompletion, type ChatMessage } from '../chat';
import { resolveAiConfig, type AiConfig } from '../config';
import { COACH_PROMPT, COACH_TOOL_DEFINITIONS } from './prompts';
import type { CoachChatMessage, CoachModelAdapter, CoachModelDecision } from './types';
import { parseToolCall } from './validate';

function toChatMessages(system: string, messages: CoachChatMessage[]): ChatMessage[] {
	const out: ChatMessage[] = [{ role: 'system', content: system }];
	for (const m of messages) {
		if (m.role === 'tool') {
			out.push({
				role: 'user',
				content: `[tool:${m.name ?? 'tool'}] ${m.content}`
			});
			continue;
		}
		if (m.role === 'system') continue;
		out.push({ role: m.role, content: m.content });
	}
	return out;
}

function decisionFromFunctionArgs(
	name: string | undefined,
	args: string | null,
	content: string | null
): CoachModelDecision {
	if (name && args) {
		const call = parseToolCall(name, args);
		if (call) return { type: 'tool', call };
	}
	const text = (content ?? '').trim();
	if (text) {
		const asJson = readModelJson(text);
		if (asJson.value && typeof asJson.value === 'object') {
			const obj = asJson.value as Record<string, unknown>;
			if (typeof obj.tool === 'string' || typeof obj.name === 'string') {
				const call = parseToolCall(obj.tool ?? obj.name, obj.arguments ?? obj.args ?? {});
				if (call) return { type: 'tool', call };
			}
			if (typeof obj.reply === 'string' && obj.reply.trim()) {
				return { type: 'reply', content: obj.reply.trim() };
			}
		}
		return { type: 'reply', content: text };
	}
	throw new Error('Model returned neither tool call nor reply');
}

export function createOrchestratorAdapter(cfg?: AiConfig | null): CoachModelAdapter | null {
	const resolved = cfg === undefined ? resolveAiConfig() : cfg;
	if (!resolved) return null;

	return {
		provider: resolved.provider,
		model: resolved.model,
		decide: async ({ messages, system }) => {
			const chatMessages = toChatMessages(system, messages);
			if (resolved.provider === 'gigachat' || resolved.provider === 'replay') {
				const result = await chatCompletion(resolved, {
					messages: chatMessages,
					functions: [...COACH_TOOL_DEFINITIONS],
					temperature: 0.2,
					promptId: COACH_PROMPT.id,
					promptVersion: COACH_PROMPT.version
				});
				const fnName =
					result.functionName ??
					(result.functionArguments != null
						? guessFunctionName(result.functionArguments, result.content)
						: undefined);
				return decisionFromFunctionArgs(
					fnName ?? undefined,
					result.functionArguments,
					result.content
				);
			}

			/* Ollama: ask for a JSON envelope. */
			const ollamaSystem = `${system}

Ответь JSON-объектом одного из видов:
{"tool":"get_athlete_context|search_exercises|propose_plan|propose_tune","arguments":{...}}
или
{"reply":"текст для атлета"}`;
			const result = await chatCompletion(resolved, {
				messages: toChatMessages(ollamaSystem, messages),
				temperature: 0.2,
				jsonObject: true,
				promptId: COACH_PROMPT.id,
				promptVersion: COACH_PROMPT.version
			});
			return decisionFromFunctionArgs(undefined, null, result.content);
		}
	};
}

/**
 * GigaChat returns function_call.name separately in the full API, but our
 * chatCompletion only surfaces arguments. Infer name from the known tool list
 * when the model put a "name" field inside arguments, else try content.
 */
function guessFunctionName(args: string, content: string | null): string | undefined {
	try {
		const parsed = JSON.parse(args) as { name?: unknown; tool?: unknown };
		if (typeof parsed.name === 'string') return parsed.name;
		if (typeof parsed.tool === 'string') return parsed.tool;
	} catch {
		/* ignore */
	}
	if (content) {
		for (const def of COACH_TOOL_DEFINITIONS) {
			if (content.includes(def.name)) return def.name;
		}
	}
	/*
	 * Only unambiguous shapes. Never map `{brief}` → propose_plan: that steals
	 * propose_tune. Prefer an explicit name from the provider.
	 */
	try {
		const parsed = JSON.parse(args) as Record<string, unknown>;
		if (typeof parsed.query === 'string') return 'search_exercises';
		if (Object.keys(parsed).length === 0) return 'get_athlete_context';
	} catch {
		/* ignore */
	}
	return undefined;
}
