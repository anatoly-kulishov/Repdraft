#!/usr/bin/env node
/**
 * Retrieval eval fixtures, generated deterministically from the real catalog.
 *
 * Each query simulates a realistic failure of the raw cosine stage: high-similarity
 * hits from the wrong body_part outrank the relevant exercises. The rerank should
 * lift the relevant ones, which is exactly the before/after the eval reports.
 *
 * Generate once, commit, then `npm run check:retrieval` (and `--update` only when
 * the fixture format itself changes).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'static/data/exercises.index.json'), 'utf8'));
const briefs = JSON.parse(readFileSync(join(root, 'tests/fixtures/ai/briefs.json'), 'utf8'));

function popularity(row) {
	return typeof row.globalPopularity === 'number' ? row.globalPopularity : 25;
}

function matchesEquipment(row, allow) {
	if (!allow || allow.length === 0) return true;
	const value = String(row.equipment).toLowerCase();
	return allow.some((item) => value.includes(String(item).toLowerCase()));
}

/* Small deterministic PRNG so the fixture bytes do not churn between runs. */
function lcg(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 0x100000000;
	};
}

const usable = briefs.filter((item) => item.expect?.requiredParts?.length);
const queries = [];

for (const [index, testCase] of usable.entries()) {
	const expect = testCase.expect;
	const parts = new Set(expect.requiredParts);
	const forbidden = new Set(expect.forbiddenParts ?? []);
	const allow = expect.equipmentAllow ?? null;
	const random = lcg(7919 + index * 104729);

	const inZone = catalog
		.filter((row) => parts.has(row.body_part) && !forbidden.has(row.body_part))
		.sort((a, b) => popularity(b) - popularity(a));
	const relevant = inZone.filter((row) => matchesEquipment(row, allow)).slice(0, 3);
	if (relevant.length < 2) continue;

	const relevantIds = new Set(relevant.map((row) => row.id));
	const distractors = catalog
		.filter((row) => !parts.has(row.body_part) && !forbidden.has(row.body_part))
		.filter((row) => (allow ? !matchesEquipment(row, allow) : true))
		.sort((a, b) => popularity(b) - popularity(a))
		.slice(0, 12);
	if (distractors.length < 6) continue;

	const distractorFloor = 0.8;
	const cosine = [];
	for (const [i, row] of distractors.entries()) {
		cosine.push({
			exerciseId: row.id,
			similarity: Number((0.92 - i * 0.008 + random() * 0.004).toFixed(4))
		});
	}
	for (const [i, row] of relevant.entries()) {
		cosine.push({
			exerciseId: row.id,
			similarity: Number((0.74 - i * 0.02 + random() * 0.01).toFixed(4))
		});
	}

	/* Regex stage: what the keyword slim would offer for this brief. */
	const regexPool = allow ? inZone.filter((row) => matchesEquipment(row, allow)) : inZone;
	const regex = regexPool
		.slice(0, 8)
		.map((row) => ({
			exerciseId: row.id,
			bodyPart: row.body_part,
			equipment: row.equipment,
			popularity: popularity(row),
			name: row.name_ru || row.name,
			target: row.target
		}));

	/* Relevance = belongs to the brief's zones (and its kit when one is named).
	   The seeded high-cosine rows are the ones the rerank must recover from the
	   wrong-zone distractors; the rest of the in-zone pool is equally valid. */
	const allRelevant = [...new Set([...relevantIds, ...regex.map((item) => item.exerciseId)])];

	queries.push({
		id: testCase.id,
		brief: testCase.brief,
		hints: {
			bodyParts: [...parts],
			equipment: allow ?? [],
			excludeParts: [...forbidden]
		},
		relevantIds: allRelevant,
		cosine,
		regex,
		distractorFloor
	});
}

writeFileSync(
	join(root, 'tests/fixtures/ai/retrieval.json'),
	`${JSON.stringify({ generated_from: 'tests/fixtures/ai/briefs.json', queries }, null, '\t')}\n`,
	'utf8'
);
console.log(`Wrote ${queries.length} retrieval queries to tests/fixtures/ai/retrieval.json`);
