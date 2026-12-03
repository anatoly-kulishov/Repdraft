/**
 * Ollama System One (Jev-compatible) decision API: POST /v1/systemone.
 * Typed choice / yes-no / score - not a chat completion.
 * Docs: https://docs.ollama.com/capabilities/decision
 */
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import {
	readChoiceAnswer,
	type SystemOneAnswer,
	type SystemOneChoiceAnswer
} from './agent/decisions/parseAnswers';

export type { SystemOneAnswer, SystemOneChoiceAnswer };
export { readChoiceAnswer };

export type SystemOneChoiceQuestion = {
	type: 'choice';
	instructions: string;
	criteria: Record<string, string | null>;
};

export type SystemOneNoulQuestion = {
	type: 'noul';
	instructions: string;
	criteria?: { true?: string; false?: string };
};

export type SystemOneScoreQuestion = {
	type: 'score';
	instructions: string;
	criteria: string[];
};

export type SystemOneQuestion =
	| SystemOneChoiceQuestion
	| SystemOneNoulQuestion
	| SystemOneScoreQuestion;

export type SystemOneConfig = {
	baseUrl: string;
	model: string;
};

export type SystemOneRequest = {
	model: string;
	state: string | Record<string, unknown> | unknown[];
	questions: Record<string, SystemOneQuestion>;
};

export type SystemOneResponse = {
	model: string;
	answers: Record<string, SystemOneAnswer>;
	usage?: { input_tokens?: number; output_tokens?: number };
};

const TIMEOUT_MS = 15_000;

function systemOneUrl(cfg: SystemOneConfig): string {
	const base = cfg.baseUrl.replace(/\/$/, '');
	if (base.endsWith('/v1')) return `${base}/systemone`;
	return `${base}/v1/systemone`;
}

function requestJson(
	url: string,
	body: string,
	timeoutMs: number
): Promise<{ status: number; text: string }> {
	const u = new URL(url);
	const lib = u.protocol === 'https:' ? https : http;
	return new Promise((resolve, reject) => {
		const req = lib.request(
			{
				protocol: u.protocol,
				hostname: u.hostname,
				port: u.port || (u.protocol === 'https:' ? 443 : 80),
				path: `${u.pathname}${u.search}`,
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json',
					'Content-Length': String(Buffer.byteLength(body))
				}
			},
			(res) => {
				const chunks: Buffer[] = [];
				res.on('data', (c: Buffer) => chunks.push(c));
				res.on('end', () => {
					resolve({
						status: res.statusCode ?? 0,
						text: Buffer.concat(chunks).toString('utf8')
					});
				});
			}
		);
		req.on('error', reject);
		req.setTimeout(timeoutMs, () => {
			req.destroy(new Error(`System One timeout after ${timeoutMs}ms`));
		});
		req.write(body);
		req.end();
	});
}

export async function systemOneDecide(
	cfg: SystemOneConfig,
	input: Omit<SystemOneRequest, 'model'> & { model?: string },
	opts?: { timeoutMs?: number }
): Promise<SystemOneResponse> {
	const payload: SystemOneRequest = {
		model: input.model ?? cfg.model,
		state: input.state,
		questions: input.questions
	};
	const res = await requestJson(
		systemOneUrl(cfg),
		JSON.stringify(payload),
		opts?.timeoutMs ?? TIMEOUT_MS
	);
	if (res.status < 200 || res.status >= 300) {
		throw new Error(`System One failed (${res.status}): ${res.text.slice(0, 200)}`);
	}
	const data = JSON.parse(res.text) as SystemOneResponse;
	if (!data || typeof data !== 'object' || !data.answers) {
		throw new Error('System One: missing answers');
	}
	return data;
}
