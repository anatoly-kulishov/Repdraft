/**
 * Prompt identity. Every model call names the prompt it used and the version of
 * its text, so quality changes in traces can be tied to a specific revision.
 *
 * The template bodies live in the sibling modules; this file is the stable
 * contract between traces, evals and the code that builds the prompt.
 */
export const PROMPTS = {
	plan: { id: 'ai.plan', version: 1 },
	tune: { id: 'ai.tune', version: 1 },
	prescription: { id: 'ai.prescription', version: 1 },
	vision: { id: 'ai.vision', version: 1 },
	chat: { id: 'ai.chat', version: 1 },
	coach: { id: 'ai.coach', version: 1 },
	coachIntent: { id: 'ai.coach.intent', version: 1 }
} as const;

export type PromptKey = keyof typeof PROMPTS;
export type PromptMeta = (typeof PROMPTS)[PromptKey];
