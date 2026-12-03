/**
 * Specialist router: narrow tasks → Ollama when enabled, else skip.
 * Intent prefers a System One (Jev) decision model when configured.
 */
import { env as privateEnv } from '$env/dynamic/private';
import { ollamaConfig, type AiConfig } from '../config';
import type { SpecialistRole } from './types';

function trim(v: string | undefined): string {
	return (v ?? '').trim();
}

export function specialistsEnabled(): boolean {
	return trim(privateEnv.AI_SPECIALISTS).toLowerCase() === 'ollama';
}

export function agentMaxSteps(): number {
	const n = Number(trim(privateEnv.AI_AGENT_MAX_STEPS) || '4');
	if (!Number.isFinite(n)) return 4;
	return Math.max(1, Math.min(8, Math.round(n)));
}

/** Min System One confidence to accept a specialist label (0..1). */
export function decisionMinConfidence(): number {
	const n = Number(trim(privateEnv.AI_DECISION_MIN_CONFIDENCE) || '0.35');
	if (!Number.isFinite(n)) return 0.35;
	return Math.max(0, Math.min(1, n));
}

/**
 * Decision-model config for System One (`/v1/systemone`).
 * Default `tev1:0.8b` (small); override with `OLLAMA_DECISION_MODEL=nimble`.
 */
export function resolveDecisionConfig(): AiConfig | null {
	if (!specialistsEnabled()) return null;
	const model =
		trim(privateEnv.OLLAMA_DECISION_MODEL) ||
		trim(privateEnv.OLLAMA_SPECIALIST_MODEL) ||
		'tev1:0.8b';
	return ollamaConfig(model);
}

/** Chat-completion specialist (legacy JSON fallback when System One is down). */
export function resolveSpecialistConfig(role: SpecialistRole): AiConfig | null {
	if (!specialistsEnabled()) return null;
	const model =
		trim(privateEnv.OLLAMA_SPECIALIST_MODEL) ||
		trim(privateEnv.OLLAMA_MODEL) ||
		'qwen2.5:3b';
	void role;
	return ollamaConfig(model);
}
