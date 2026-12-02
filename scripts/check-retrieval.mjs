#!/usr/bin/env node
/**
 * Retrieval eval: recall@10 / nDCG@10 / MRR for three modes
 * (regex-only, hybrid baseline, hybrid + rerank).
 *
 * Offline and deterministic: candidates are recorded instead of embedding live
 * queries. `--live` is intentionally not implemented here — the point of this
 * script is to gate the merge/rerank logic, not the embedding model.
 *
 *   npm run check:retrieval
 *   npm run check:retrieval -- --update   # rewrite the baseline snapshot
 *   npm run check:retrieval -- --md docs/ai/RETRIEVAL.md
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = join(root, 'tests/fixtures/ai');
const baselineFile = join(fixturesDir, 'retrieval-baseline.json');

const args = process.argv.slice(2);
const update = args.includes('--update');
const mdIndex = args.indexOf('--md');
const mdPath = mdIndex >= 0 ? args[mdIndex + 1] : '';

function compileRanking() {
	const outDir = mkdtempSync(join(tmpdir(), 'repdraft-retrieval-eval-'));
	execFileSync(
		'npx',
		[
			'tsc',
			'src/lib/domain/aiRanking.ts',
			'--ignoreConfig',
			'--ignoreDeprecations',
			'6.0',
			'--rootDir',
			'src/lib/domain',
			'--outDir',
			outDir,
			'--module',
			'commonjs',
			'--target',
			'es2022',
			'--moduleResolution',
			'node10',
			'--skipLibCheck',
			'--esModuleInterop'
		],
		{ cwd: root, stdio: 'inherit' }
	);
	const require = createRequire(import.meta.url);
	return { ranking: require(join(outDir, 'aiRanking.js')), outDir };
}

function rankItem(row) {
	return {
		exerciseId: row.id,
		bodyPart: row.body_part,
		equipment: row.equipment,
		popularity: typeof row.globalPopularity === 'number' ? row.globalPopularity : 25,
		name: row.name_ru || row.name,
		target: row.target
	};
}

function recallAt(top, relevant, k) {
	const set = new Set(relevant);
	const hits = top.slice(0, k).filter((id) => set.has(id)).length;
	return relevant.length ? hits / relevant.length : 0;
}

function mrr(top, relevant) {
	const set = new Set(relevant);
	const index = top.findIndex((id) => set.has(id));
	return index < 0 ? 0 : 1 / (index + 1);
}

function ndcgAt(top, relevant, k) {
	const set = new Set(relevant);
	let dcg = 0;
	for (let i = 0; i < Math.min(k, top.length); i += 1) {
		if (set.has(top[i])) dcg += 1 / Math.log2(i + 2);
	}
	let idcg = 0;
	for (let i = 0; i < Math.min(k, relevant.length); i += 1) idcg += 1 / Math.log2(i + 2);
	return idcg ? dcg / idcg : 0;
}

function average(values) {
	return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function fmt(value) {
	return value.toFixed(3);
}

try {
	const { ranking, outDir } = compileRanking();
	const catalog = JSON.parse(readFileSync(join(root, 'static/data/exercises.index.json'), 'utf8'));
	const { queries } = JSON.parse(readFileSync(join(fixturesDir, 'retrieval.json'), 'utf8'));
	const byId = new Map(catalog.map((row) => [row.id, rankItem(row)]));

	const rows = [];
	const baselineTop = [];
	for (const query of queries) {
		const merged = ranking.mergeCandidates(query.cosine, query.regex);
		const baseline = merged.slice(0, 10).map((hit) => hit.exerciseId);
		const reranked = ranking
			.rerankCandidates(merged, byId, query.hints)
			.slice(0, 10)
			.map((hit) => hit.exerciseId);
		baselineTop.push(baseline);
		rows.push({
			id: query.id,
			relevant: query.relevantIds,
			baseline,
			reranked
		});
	}

	const modes = [
		{
			name: 'hybrid (baseline)',
			top: (row) => row.baseline
		},
		{
			name: 'hybrid + rerank',
			top: (row) => row.reranked
		}
	];
	const summary = modes.map(({ name, top }) => ({
		name,
		recall10: average(rows.map((row) => recallAt(top(row), row.relevant, 10))),
		ndcg10: average(rows.map((row) => ndcgAt(top(row), row.relevant, 10))),
		mrr: average(rows.map((row) => mrr(top(row), row.relevant)))
	}));

	/* Baseline snapshot: any change to mergeCandidates shows up here. */
	if (update) {
		writeFileSync(
			baselineFile,
			`${JSON.stringify({ queries: baselineTop }, null, '\t')}\n`,
			'utf8'
		);
		console.log(`Baseline snapshot written: ${baselineFile}`);
	} else if (existsSync(baselineFile)) {
		const snapshot = JSON.parse(readFileSync(baselineFile, 'utf8')).queries;
		if (JSON.stringify(snapshot) !== JSON.stringify(baselineTop)) {
			console.error('Baseline ranking drifted from the snapshot. Re-run with --update only if intended.');
			process.exitCode = 1;
		} else {
			console.log(`Baseline snapshot: ${baselineTop.length} queries match`);
		}
	} else {
		console.error('No baseline snapshot. Run `npm run check:retrieval -- --update` once.');
		process.exitCode = 1;
	}

	console.log(`\nRetrieval eval (${rows.length} queries, top-10)\n`);
	console.log('mode                  recall@10  nDCG@10  MRR');
	for (const mode of summary) {
		console.log(
			`${mode.name.padEnd(21)}  ${fmt(mode.recall10).padStart(8)}  ${fmt(mode.ndcg10).padStart(7)}  ${fmt(mode.mrr).padStart(5)}`
		);
	}

	const base = summary[0];
	const rerank = summary[1];
	const problems = [];
	if (rerank.recall10 < base.recall10 - 1e-9) problems.push('rerank lost recall@10');
	if (rerank.ndcg10 < base.ndcg10 - 1e-9) problems.push('rerank lost nDCG@10');
	if (rerank.recall10 < 0.8) problems.push(`rerank recall@10 ${fmt(rerank.recall10)} < 0.800`);
	if (rerank.ndcg10 < 0.6) problems.push(`rerank nDCG@10 ${fmt(rerank.ndcg10)} < 0.600`);
	if (problems.length) {
		for (const problem of problems) console.error(`retrieval failed: ${problem}`);
		process.exitCode = 1;
	} else {
		console.log('\nthresholds: rerank ≥ baseline, recall@10 ≥ 0.800, nDCG@10 ≥ 0.600 — OK');
	}

	if (mdPath) {
		const today = new Date().toISOString().slice(0, 10);
		const lines = [
			'# Retrieval eval (generated)',
			'',
			`Generated by \`npm run check:retrieval -- --md docs/ai/RETRIEVAL.md\` on ${today}.`,
			`Queries: ${rows.length} synthetic briefs with recorded cosine candidates.`,
			'',
			'Relevance is the requested-zone pool for each brief (and its kit when one is',
			'named). The fixtures deliberately seed high-similarity hits from the wrong',
			'`body_part`, which is the failure the rerank is built to correct.',
			'',
			'| Mode | recall@10 | nDCG@10 | MRR |',
			'|---|---|---|---|',
			...summary.map(
				(mode) => `| ${mode.name} | ${fmt(mode.recall10)} | ${fmt(mode.ndcg10)} | ${fmt(mode.mrr)} |`
			),
			''
		];
		const target = resolve(root, mdPath);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, lines.join('\n'), 'utf8');
		console.log(`\nWrote ${mdPath}`);
	}

	rmSync(outDir, { recursive: true, force: true });
} catch (err) {
	console.error(err instanceof Error ? err.message : String(err));
	process.exitCode = 1;
}
