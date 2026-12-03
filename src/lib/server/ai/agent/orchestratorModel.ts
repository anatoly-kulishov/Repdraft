/**
 * Live orchestrator adapter: GigaChat function-calling or Ollama JSON decisions.
 */
import { readModelJson } from '$lib/domain/aiJson';
import { chatCompletion, type ChatMessage } from '../chat';
import { resolveAiConfig, type AiConfig } from '../config';
import { COACH_PROMPT, COACH_TOOL_DEFINITIONS } from './prompts';
import type {
	CoachChatMessage,
	CoachIntent,
	CoachModelAdapter,
	CoachModelDecision,
	CoachToolName
} from './types';
import { parseToolCall } from './validate';

export type OrchestratorHints = {
	intent?: CoachIntent | null;
	hasPlan?: boolean;
};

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

function lastUserText(messages: CoachChatMessage[]): string {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const m = messages[i];
		if (m?.role === 'user' && m.content.trim()) return m.content.trim();
	}
	return '';
}

/** GigaChat often returns empty when free multi-tool calling is allowed; force plan/tune. */
function forcedToolName(hints: OrchestratorHints): CoachToolName | null {
	if (hints.intent === 'plan') return 'propose_plan';
	if (hints.intent === 'tune' && hints.hasPlan) return 'propose_tune';
	return null;
}

function fallbackToolDecision(
	hints: OrchestratorHints,
	brief: string
): CoachModelDecision | null {
	const trimmed = brief.trim().slice(0, 500);
	if (!trimmed) return null;
	const name = forcedToolName(hints);
	if (!name) return null;
	const call = parseToolCall(name, { brief: trimmed });
	return call ? { type: 'tool', call } : null;
}

function decisionFromFunctionArgs(
	name: string | undefined,
	args: string | null,
	content: string | null,
	hints: OrchestratorHints,
	briefFallback: string
): CoachModelDecision {
	if (name && args) {
		const call = parseToolCall(name, args);
		if (call) return { type: 'tool', call };
	}
	if (!name && args) {
		const guessed = guessFunctionName(args, content, hints);
		if (guessed) {
			const call = parseToolCall(guessed, args);
			if (call) return { type: 'tool', call };
		}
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
	const fallback = fallbackToolDecision(hints, briefFallback);
	if (fallback) return fallback;
	throw new Error('Model returned neither tool call nor reply');
}

export function createOrchestratorAdapter(
	cfg?: AiConfig | null,
	hints: OrchestratorHints = {}
): CoachModelAdapter | null {
	const resolved = cfg === undefined ? resolveAiConfig() : cfg;
	if (!resolved) return null;

	return {
		provider: resolved.provider,
		model: resolved.model,
		decide: async ({ messages, system, stepIndex }) => {
			const chatMessages = toChatMessages(system, messages);
			const brief = lastUserText(messages);
			const forced = stepIndex === 0 ? forcedToolName(hints) : null;

			if (resolved.provider === 'gigachat' || resolved.provider === 'replay') {
				const result = await chatCompletion(resolved, {
					messages: chatMessages,
					functions: [...COACH_TOOL_DEFINITIONS],
					...(forced ? { functionCall: { name: forced } } : {}),
					temperature: 0.2,
					promptId: COACH_PROMPT.id,
					promptVersion: COACH_PROMPT.version
				});
				const fnName =
					result.functionName ??
					forced ??
					(result.functionArguments != null
						? guessFunctionName(result.functionArguments, result.content, hints)
						: undefined);
				try {
					return decisionFromFunctionArgs(
						fnName ?? undefined,
						result.functionArguments,
						result.content,
						hints,
						brief
					);
				} catch (err) {
					const fallback = fallbackToolDecision(hints, brief);
					if (fallback) return fallback;
					throw err;
				}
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
			try {
				return decisionFromFunctionArgs(undefined, null, result.content, hints, brief);
			} catch (err) {
				const fallback = fallbackToolDecision(hints, brief);
				if (fallback) return fallback;
				throw err;
			}
		}
	};
}

/**
 * Infer tool name when the provider omitted function_call.name.
 * `{brief}` alone is ambiguous (plan vs tune): use intent / hasPlan hints.
 */
export function guessFunctionName(
	args: string,
	content: string | null,
	hints: OrchestratorHints = {}
): string | undefined {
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
	try {
		const parsed = JSON.parse(args) as Record<string, unknown>;
		if (typeof parsed.query === 'string') return 'search_exercises';
		if (Object.keys(parsed).length === 0) return 'get_athlete_context';
		if (typeof parsed.brief === 'string') {
			if (hints.intent === 'tune') return 'propose_tune';
			if (hints.intent === 'plan') return 'propose_plan';
			return hints.hasPlan ? 'propose_tune' : 'propose_plan';
		}
	} catch {
		/* ignore */
	}
	return undefined;
}
