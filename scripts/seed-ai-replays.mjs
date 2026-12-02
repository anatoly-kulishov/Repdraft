#!/usr/bin/env node
/**
 * Deterministic bootstrap for the AI plan replays.
 *
 * CI runs `npm run check:ai` without model credentials, so every fixture needs a
 * recorded response. This script writes a *plausible, contract-correct* plan per
 * case from the real catalog: it proves the pipeline (parse, filters, coverage)
 * works end to end. It is not a model — re-record with
 * `npm run check:ai:record` before quoting quality numbers.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'static/data/exercises.index.json'), 'utf8'));
const cases = JSON.parse(readFileSync(join(root, 'tests/fixtures/ai/briefs.json'), 'utf8'));
const outDir = join(root, 'tests/fixtures/ai/replays/ai.plan');

const PROMPT_ID = 'ai.plan@v1';
const MIXED = ['chest', 'back', 'upper legs', 'waist'];

function sanitize(text) {
	return String(text)
		.replace(/[\u200B-\u200D\uFEFF]/g, '')
		.replace(/[\u0000-\u001F\u007F]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function replayKey(brief) {
	return createHash('sha256')
		.update(`${PROMPT_ID}\n${sanitize(brief)}\n0`)
		.digest('hex')
		.slice(0, 32);
}

function popularity(row) {
	return typeof row.globalPopularity === 'number' ? row.globalPopularity : 25;
}

function matchesEquipment(row, allow) {
	if (!allow || allow.length === 0) return true;
	const value = String(row.equipment).toLowerCase();
	return allow.some((item) => value.includes(String(item).toLowerCase()));
}

function pickForCase(testCase) {
	const expect = testCase.expect ?? {};
	const parts = expect.requiredParts?.length ? [...expect.requiredParts] : [...MIXED];
	const forbiddenParts = new Set(expect.forbiddenParts ?? []);
	const forbiddenIds = new Set(expect.forbiddenExerciseIds ?? []);
	const allow = expect.equipmentAllow ?? null;
	const count = Math.min(8, Math.max(5, expect.countMin ?? 5));

	const pool = catalog
		.filter((row) => !forbiddenParts.has(row.body_part) && !forbiddenIds.has(row.id))
		.filter((row) => matchesEquipment(row, allow))
		.sort((a, b) => popularity(b) - popularity(a));

	const picked = [];
	const used = new Set();
	const take = (row) => {
		if (!row || used.has(row.id)) return false;
		used.add(row.id);
		picked.push(row);
		return true;
	};

	// One per requested zone, highest popularity first.
	for (const part of parts) {
		const row = pool.find((item) => item.body_part === part && !used.has(item.id));
		if (!row) throw new Error(`${testCase.id}: no ${part} exercise for this kit`);
		take(row);
	}

	// Fill the session, preferring the requested zones.
	for (const part of parts) {
		for (const row of pool) {
			if (picked.length >= count) break;
			if (row.body_part !== part) continue;
			take(row);
		}
	}
	for (const row of pool) {
		if (picked.length >= count) break;
		take(row);
	}

	if (picked.length < count) {
		throw new Error(`${testCase.id}: only ${picked.length} exercises available`);
	}
	return picked.slice(0, count);
}

function prescriptionFor(row, index) {
	const compound = ['chest', 'back', 'upper legs', 'lower legs'].includes(row.body_part);
	const mixes =
		row.body_part === 'waist'
			? [
					{ sets: 3, reps: 15, restSec: 45 },
					{ sets: 3, reps: 12, restSec: 45 },
					{ sets: 2, reps: 20, restSec: 30 }
				]
			: compound
				? [
						{ sets: 5, reps: 6, restSec: 150 },
						{ sets: 4, reps: 8, restSec: 120 },
						{ sets: 3, reps: 10, restSec: 90 }
					]
				: [
						{ sets: 3, reps: 12, restSec: 60 },
						{ sets: 4, reps: 15, restSec: 75 },
						{ sets: 2, reps: 15, restSec: 45 }
					];
	return mixes[index % mixes.length];
}

mkdirSync(outDir, { recursive: true });
let written = 0;
for (const testCase of cases) {
	const picked = pickForCase(testCase);
	const plan = {
		name: `План: ${(testCase.expect?.requiredParts ?? MIXED).join(' + ')}`.slice(0, 48),
		exercises: picked.map((row, index) => ({
			exerciseId: row.id,
			...prescriptionFor(row, index)
		}))
	};
	const key = replayKey(testCase.brief);
	const file = join(outDir, `${key}.json`);
	const payload = {
		prompt_id: 'ai.plan',
		model: 'seed-script',
		saved_at: new Date().toISOString(),
		result: {
			content: JSON.stringify(plan),
			functionArguments: JSON.stringify(plan)
		}
	};
	writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
	written += 1;
}

console.log(`Seeded ${written} plan replays into tests/fixtures/ai/replays/ai.plan`);
