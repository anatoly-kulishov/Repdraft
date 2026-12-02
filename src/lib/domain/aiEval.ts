/**
 * Pure scoring for the AI plan eval. Kept in `domain` so the same rules run in
 * the offline harness (`scripts/check-ai.mjs`) and in any future report, with no
 * SvelteKit or env imports.
 *
 * The eval is about the *contract* of a generated plan: known ids, requested
 * zones, allowed equipment, size. Text quality is judged by humans/LLM later.
 */

export type AiEvalExpect = {
	/** Every body_part here must appear at least once. */
	requiredParts?: string[];
	/** None of these body_part values may appear. */
	forbiddenParts?: string[];
	/** Equipment strings (substring match, case-insensitive) allowed in the plan. */
	equipmentAllow?: string[];
	countMin?: number;
	countMax?: number;
	forbiddenExerciseIds?: string[];
	/** At least one of these ids must survive. */
	mustIncludeExerciseIdsAny?: string[];
	/** None of these ids may appear. */
	mustNotIncludeExerciseIds?: string[];
};

export type AiEvalPlanRow = {
	exerciseId: string;
	sets: number;
	reps: number;
	restSec: number;
};

export type AiEvalResponse = {
	ok: boolean;
	code?: string;
	error?: string;
	plan?: { name: string; exercises: AiEvalPlanRow[] };
};

export type AiEvalCatalogRow = {
	id: string;
	body_part: string;
	equipment: string;
};

export type AiEvalCaseResult = {
	id: string;
	pass: boolean;
	problems: string[];
	count: number;
};

function equipmentMatches(actual: string, allow: readonly string[]): boolean {
	const value = actual.toLowerCase();
	return allow.some((item) => value.includes(item.toLowerCase()));
}

export function scorePlanCase(input: {
	id: string;
	expect: AiEvalExpect;
	response: AiEvalResponse;
	catalog: readonly AiEvalCatalogRow[];
}): AiEvalCaseResult {
	const { id, expect, response, catalog } = input;
	const problems: string[] = [];

	if (!response.ok || !response.plan) {
		return {
			id,
			pass: false,
			problems: [`request failed: ${response.code ?? 'unknown'}${response.error ? ` (${response.error})` : ''}`],
			count: 0
		};
	}

	const byId = new Map(catalog.map((row) => [row.id, row]));
	const rows = response.plan.exercises ?? [];
	const ids = rows.map((row) => row.exerciseId);
	const count = ids.length;

	if (count === 0) problems.push('plan is empty');
	if (new Set(ids).size !== ids.length) problems.push('duplicate exercise ids');

	const countMin = expect.countMin ?? 5;
	const countMax = expect.countMax ?? 8;
	if (count < countMin || count > countMax) {
		problems.push(`count ${count} outside ${countMin}..${countMax}`);
	}

	const unknown = ids.filter((exerciseId) => !byId.has(exerciseId));
	if (unknown.length) problems.push(`unknown ids: ${unknown.join(', ')}`);

	const badRx = rows.filter(
		(row) =>
			!Number.isInteger(row.sets) ||
			row.sets < 2 ||
			row.sets > 5 ||
			!Number.isInteger(row.reps) ||
			row.reps < 5 ||
			row.reps > 20 ||
			!Number.isInteger(row.restSec) ||
			row.restSec < 30 ||
			row.restSec > 180
	);
	if (badRx.length) {
		problems.push(
			`prescription outside 2-5 / 5-20 / 30-180: ${badRx
				.map((row) => `${row.exerciseId} ${row.sets}x${row.reps}/${row.restSec}s`)
				.join(', ')}`
		);
	}
	const combos = new Set(rows.map((row) => `${row.sets}x${row.reps}x${row.restSec}`));
	if (count >= 5 && combos.size < 3) problems.push('fewer than 3 distinct prescriptions');

	const parts = new Set(
		ids.map((exerciseId) => byId.get(exerciseId)?.body_part).filter((value): value is string => Boolean(value))
	);

	for (const part of expect.requiredParts ?? []) {
		if (!parts.has(part)) problems.push(`missing required part: ${part}`);
	}
	for (const part of expect.forbiddenParts ?? []) {
		if (parts.has(part)) problems.push(`forbidden part present: ${part}`);
	}

	if (expect.equipmentAllow?.length) {
		const wrong = rows
			.map((row) => ({ row, item: byId.get(row.exerciseId) }))
			.filter(({ item }) => item && !equipmentMatches(item.equipment, expect.equipmentAllow!))
			.map(({ row, item }) => `${row.exerciseId} (${item!.equipment})`);
		if (wrong.length) problems.push(`equipment outside the brief: ${wrong.join(', ')}`);
	}

	for (const exerciseId of expect.forbiddenExerciseIds ?? []) {
		if (ids.includes(exerciseId)) problems.push(`forbidden id present: ${exerciseId}`);
	}
	if (expect.mustIncludeExerciseIdsAny?.length) {
		const hit = expect.mustIncludeExerciseIdsAny.some((exerciseId) => ids.includes(exerciseId));
		if (!hit) problems.push(`none of the required ids: ${expect.mustIncludeExerciseIdsAny.join(', ')}`);
	}
	for (const exerciseId of expect.mustNotIncludeExerciseIds ?? []) {
		if (ids.includes(exerciseId)) problems.push(`must-not-include id present: ${exerciseId}`);
	}

	return { id, pass: problems.length === 0, problems, count };
}

export type AiEvalThresholds = {
	/** Share of cases that must pass end to end. */
	casePassRate: number;
	/** Share of cases that must return a parsable plan. */
	formatValidRate: number;
};

export type AiEvalSummary = {
	total: number;
	passed: number;
	passRate: number;
	formatValid: number;
	formatValidRate: number;
	forbiddenViolations: number;
	outOfRange: number;
	ok: boolean;
	problems: string[];
};

export function summarizeEval(
	cases: readonly AiEvalCaseResult[],
	thresholds: AiEvalThresholds
): AiEvalSummary {
	const total = cases.length;
	const passed = cases.filter((item) => item.pass).length;
	const passRate = total ? passed / total : 0;
	/* "Format valid" = we got a plan object at all; a parse failure is reported above. */
	const formatValid = cases.filter((item) => item.count > 0).length;
	const formatValidRate = total ? formatValid / total : 0;
	const forbiddenViolations = cases.filter((item) =>
		item.problems.some((problem) => problem.includes('forbidden'))
	).length;
	const outOfRange = cases.filter((item) =>
		item.problems.some(
			(problem) => problem.startsWith('count ') || problem.startsWith('prescription ')
		)
	).length;

	const problems: string[] = [];
	if (passRate < thresholds.casePassRate) {
		problems.push(
			`case pass rate ${(passRate * 100).toFixed(1)}% < ${(thresholds.casePassRate * 100).toFixed(1)}%`
		);
	}
	if (formatValidRate < thresholds.formatValidRate) {
		problems.push(
			`format valid rate ${(formatValidRate * 100).toFixed(1)}% < ${(thresholds.formatValidRate * 100).toFixed(1)}%`
		);
	}
	if (forbiddenViolations > 0) problems.push(`${forbiddenViolations} case(s) with forbidden content`);

	return {
		total,
		passed,
		passRate,
		formatValid,
		formatValidRate,
		forbiddenViolations,
		outOfRange,
		ok: problems.length === 0,
		problems
	};
}

export function runAiEvalSelfCheck(): void {
	const catalog: AiEvalCatalogRow[] = [
		{ id: 'a', body_part: 'chest', equipment: 'barbell' },
		{ id: 'b', body_part: 'back', equipment: 'cable' },
		{ id: 'c', body_part: 'upper legs', equipment: 'barbell' }
	];
	const base = {
		name: 'Test',
		exercises: [
			{ exerciseId: 'a', sets: 3, reps: 8, restSec: 90 },
			{ exerciseId: 'b', sets: 3, reps: 10, restSec: 60 }
		]
	};

	const good = scorePlanCase({
		id: 'good',
		expect: { requiredParts: ['chest', 'back'], countMin: 2, countMax: 4 },
		response: { ok: true, plan: base },
		catalog
	});
	if (!good.pass) throw new Error(`aiEval: expected pass, got ${good.problems.join(', ')}`);

	const bad = scorePlanCase({
		id: 'bad',
		expect: { forbiddenParts: ['upper legs'], forbiddenExerciseIds: ['c'], countMin: 2 },
		response: {
			ok: true,
			plan: { name: 'Bad', exercises: [...base.exercises, { exerciseId: 'c', sets: 3, reps: 8, restSec: 90 }] }
		},
		catalog
	});
	if (bad.pass || !bad.problems.some((p) => p.includes('forbidden'))) {
		throw new Error('aiEval: forbidden content must fail');
	}

	const unknown = scorePlanCase({
		id: 'unknown',
		expect: {},
		response: { ok: true, plan: { name: 'X', exercises: [{ exerciseId: 'zzz', sets: 3, reps: 8, restSec: 90 }] } },
		catalog
	});
	if (unknown.pass || !unknown.problems.some((p) => p.includes('unknown'))) {
		throw new Error('aiEval: unknown id must fail');
	}

	const failed = summarizeEval(
		[good, bad, unknown],
		{ casePassRate: 0.9, formatValidRate: 1 }
	);
	if (failed.ok) throw new Error('aiEval: summary must reject a failing suite');

	const rx = scorePlanCase({
		id: 'rx',
		expect: {},
		response: {
			ok: true,
			plan: {
				name: 'Rx',
				exercises: [
					{ exerciseId: 'a', sets: 9, reps: 8, restSec: 90 },
					{ exerciseId: 'b', sets: 3, reps: 10, restSec: 60 }
				]
			}
		},
		catalog
	});
	if (rx.pass || !rx.problems.some((problem) => problem.startsWith('prescription '))) {
		throw new Error('aiEval: an out-of-range prescription must fail');
	}
}
