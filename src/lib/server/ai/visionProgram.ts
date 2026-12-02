/**
 * Extract a workout program from a photo via GigaChat Vision.
 * Returns raw names + sets/reps — catalog match happens on the client.
 */
import type { RecognizedProgram, RecognizedRow } from '$lib/domain/recognizeProgram';
import { clampPlanName } from '$lib/domain/inputLimits';
import { chatCompletion, deleteFile, uploadFile } from './chat';
import { resolveVisionAiConfig, type AiProvider } from './config';
import {
	SUBMIT_PROGRAM_FUNCTION,
	VISION_SYSTEM_PROMPT,
	VISION_USER_PROMPT
} from './prompts/vision';
import { PROMPTS } from './prompts/registry';
import { readModelJson } from '$lib/domain/aiJson';
import { traceMeta, traceModel, type AiTraceContext } from './trace';

export type VisionProgramOk = {
	ok: true;
	provider: AiProvider;
	model: string;
	program: RecognizedProgram;
};

export type VisionProgramErr = {
	ok: false;
	code: 'unavailable' | 'no_program' | 'upstream';
	error: string;
};

function parseProgramPayloadDetailed(
	raw: string
): { program: RecognizedProgram; repaired: boolean } | null {
	let data: unknown;
	let repaired = false;
	try {
		const parsed = readModelJson(raw);
		data = parsed.value;
		repaired = parsed.repaired;
	} catch {
		return null;
	}
	if (!data || typeof data !== 'object') return null;
	const obj = data as { name?: unknown; exercises?: unknown };
	const name = clampPlanName(typeof obj.name === 'string' ? obj.name : 'Program');
	if (!Array.isArray(obj.exercises)) return null;

	const rows: RecognizedRow[] = [];
	for (const item of obj.exercises) {
		if (!item || typeof item !== 'object') continue;
		const row = item as {
			name?: unknown;
			sets?: unknown;
			reps?: unknown;
			restSec?: unknown;
		};
		const exName = typeof row.name === 'string' ? row.name.trim() : '';
		if (!exName) continue;
		const sets = Number(row.sets);
		const reps = Number(row.reps);
		if (!Number.isFinite(sets) || !Number.isFinite(reps)) continue;
		const rest =
			row.restSec == null || row.restSec === ''
				? undefined
				: Number(row.restSec);
		rows.push({
			name: exName,
			sets,
			reps,
			...(Number.isFinite(rest) ? { restSec: rest as number } : {})
		});
	}
	if (rows.length === 0) return null;
	return { program: { name, rows }, repaired };
}

export async function recognizeProgramFromImage(
	bytes: Buffer,
	filename: string,
	contentType: string,
	trace?: AiTraceContext
): Promise<VisionProgramOk | VisionProgramErr> {
	const cfg = resolveVisionAiConfig();
	if (!cfg) {
		return { ok: false, code: 'unavailable', error: 'Vision AI not configured' };
	}
	traceMeta(trace, { provider: cfg.provider, model: cfg.model });

	let fileId: string | null = null;
	const modelStarted = Date.now();
	try {
		fileId = await uploadFile(cfg, bytes, filename, contentType);
		const result = await chatCompletion(cfg, {
			messages: [
				{ role: 'system', content: VISION_SYSTEM_PROMPT },
				{
					role: 'user',
					content: VISION_USER_PROMPT,
					attachments: [fileId]
				}
			],
			functions: [SUBMIT_PROGRAM_FUNCTION],
			functionCall: { name: 'submit_program' },
			temperature: 0.1,
			promptId: PROMPTS.vision.id,
			promptVersion: PROMPTS.vision.version
		});
		traceModel(trace, { latencyMs: Date.now() - modelStarted, usage: result.usage });
		const raw = result.functionArguments ?? result.content;
		if (!raw) {
			return { ok: false, code: 'upstream', error: 'Vision model returned empty response' };
		}
		const parsed = parseProgramPayloadDetailed(raw);
		if (!parsed) {
			return { ok: false, code: 'no_program', error: 'No program found on image' };
		}
		if (parsed.repaired) traceMeta(trace, { repaired: true });
		return {
			ok: true,
			provider: cfg.provider,
			model: cfg.model,
			program: parsed.program
		};
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return { ok: false, code: 'upstream', error: msg.slice(0, 300) };
	} finally {
		if (fileId) void deleteFile(cfg, fileId);
	}
}

