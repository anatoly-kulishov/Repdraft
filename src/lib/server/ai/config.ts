import { env as privateEnv } from '$env/dynamic/private';
import { replayDir } from './replay';

export type AiProvider = 'gigachat' | 'ollama' | 'replay';

export type AiConfig = {
	provider: AiProvider;
	baseUrl: string;
	model: string;
	apiKey: string;
	oauthUrl: string;
	scope: string;
	sslVerify: boolean;
};

function trim(v: string | undefined): string {
	return (v ?? '').trim();
}

export function ollamaConfig(model: string): AiConfig {
	const baseUrl = (trim(privateEnv.OLLAMA_BASE_URL) || 'http://127.0.0.1:11434/v1').replace(
		/\/$/,
		''
	);
	return {
		provider: 'ollama',
		baseUrl,
		model,
		apiKey: trim(privateEnv.OLLAMA_API_KEY) || 'ollama',
		oauthUrl: '',
		scope: '',
		sslVerify: true
	};
}

function gigachatConfig(model: string): AiConfig | null {
	const apiKey = trim(privateEnv.GIGACHAT_API_KEY || privateEnv.LLM_API_KEY).replace(/^sk-/, '');
	if (!apiKey) return null;
	// GigaChat OAuth expects Basic credentials (often already base64), never a URL.
	if (/^https?:\/\//i.test(apiKey)) return null;
	return {
		provider: 'gigachat',
		baseUrl: (trim(privateEnv.GIGACHAT_BASE_URL) || 'https://api.giga.chat/v1').replace(
			/\/$/,
			''
		),
		model,
		apiKey,
		oauthUrl:
			trim(privateEnv.GIGACHAT_OAUTH_URL) ||
			'https://ngw.devices.sberbank.ru:9443/api/v2/oauth',
		scope: trim(privateEnv.GIGACHAT_SCOPE) || 'GIGACHAT_API_PERS',
		sslVerify: /^(1|true|yes)$/i.test(trim(privateEnv.GIGACHAT_SSL_VERIFY) || 'false')
	};
}

/**
 * Replay profile: used by the offline eval harness and never in a real product
 * path (production requires an explicit `ALLOW_AI_REPLAY=1`).
 */
function replayConfig(model: string): AiConfig {
	return {
		provider: 'replay',
		baseUrl: 'replay://model',
		model,
		apiKey: '',
		oauthUrl: '',
		scope: '',
		sslVerify: true
	};
}

/** Private env dual profile (GigaChat RF / Ollama local / recorded replay). */
export function resolveAiConfig(): AiConfig | null {
	const raw = trim(privateEnv.AI_PROVIDER || privateEnv.LLM_PROVIDER).toLowerCase() || 'gigachat';
	if (raw === 'replay') {
		return replayDir() ? replayConfig(trim(privateEnv.AI_REPLAY_MODEL) || 'replay-chat') : null;
	}
	const provider: AiProvider = raw === 'ollama' ? 'ollama' : 'gigachat';
	if (provider === 'ollama') {
		return ollamaConfig(trim(privateEnv.OLLAMA_MODEL) || 'qwen2.5:3b');
	}
	return gigachatConfig(trim(privateEnv.GIGACHAT_MODEL) || 'GigaChat-2');
}

/** Vision-capable GigaChat model (GigaChat-2 has no vision; default Max). */
export function resolveVisionAiConfig(): AiConfig | null {
	const base = resolveAiConfig();
	if (!base) return null;
	if (base.provider === 'replay') {
		return { ...base, model: trim(privateEnv.AI_REPLAY_VISION_MODEL) || 'replay-vision' };
	}
	if (base.provider !== 'gigachat') return null;
	const model = trim(privateEnv.AI_VISION_MODEL) || 'GigaChat-2-Max';
	return { ...base, model };
}

export function aiAvailability(): {
	available: boolean;
	provider: AiProvider | null;
	reason: string | null;
} {
	const cfg = resolveAiConfig();
	if (!cfg) {
		return {
			available: false,
			provider: null,
			reason: 'missing_credentials'
		};
	}
	return { available: true, provider: cfg.provider, reason: null };
}

/** Photo recognition needs GigaChat + vision model credentials. */
export function aiVisionAvailability(): {
	available: boolean;
	provider: AiProvider | null;
	reason: string | null;
} {
	const cfg = resolveVisionAiConfig();
	if (!cfg) {
		const base = resolveAiConfig();
		if (!base) {
			return { available: false, provider: null, reason: 'missing_credentials' };
		}
		return { available: false, provider: base.provider, reason: 'vision_unavailable' };
	}
	return { available: true, provider: cfg.provider, reason: null };
}

/**
 * Embeddings profile (separate from chat).
 * Default: Ollama `nomic-embed-text` — GigaChat embeddings often 402 on PERS scope.
 * Override: EMBEDDINGS_PROVIDER=gigachat|ollama, EMBEDDINGS_MODEL=…
 */
export function resolveEmbeddingsConfig(): AiConfig | null {
	const forced = trim(privateEnv.EMBEDDINGS_PROVIDER).toLowerCase();
	const provider: AiProvider =
		forced === 'gigachat' ? 'gigachat' : forced === 'ollama' ? 'ollama' : 'ollama';
	if (provider === 'ollama') {
		return ollamaConfig(trim(privateEnv.EMBEDDINGS_MODEL) || 'nomic-embed-text');
	}
	return gigachatConfig(trim(privateEnv.EMBEDDINGS_MODEL) || 'Embeddings');
}

/** Hardcoded Ollama defaults when chat embeddings path fails (no env re-read). */
export function ollamaEmbeddingsFallback(): AiConfig {
	return {
		provider: 'ollama',
		baseUrl: 'http://127.0.0.1:11434/v1',
		model: 'nomic-embed-text',
		apiKey: 'ollama',
		oauthUrl: '',
		scope: '',
		sslVerify: true
	};
}
