#!/usr/bin/env node
/**
 * AI plan eval harness.
 *
 * Boots the production bundle with a replay provider (no credentials), sends
 * every golden brief to the real `/api/ai/plan` route, and scores the plan
 * contract against the fixture expectations. Exit 1 on a regression.
 *
 *   npm run check:ai                 replay, offline, CI-safe
 *   npm run check:ai -- --only id    one case
 *   npm run check:ai:live            real provider, manual numbers
 *   npm run check:ai:record          live + save new recordings
 */
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = join(root, 'tests/fixtures/ai');
const replayDir = join(fixturesDir, 'replays');

function parseArgs(argv) {
	const out = {
		live: false,
		record: false,
		only: '',
		port: 4300,
		skipBuild: false,
		keep: false,
		provider: '',
		replayDir: ''
	};
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		const next = () => {
			i += 1;
			if (i >= argv.length) throw new Error(`${arg} needs a value`);
			return argv[i];
		};
		if (arg === '--live') out.live = true;
		else if (arg === '--record') out.record = true;
		else if (arg === '--only') out.only = next();
		else if (arg === '--port') out.port = Number(next());
		else if (arg === '--provider') out.provider = next();
		else if (arg === '--skip-build') out.skipBuild = true;
		else if (arg === '--keep') out.keep = true;
		else if (arg === '--replay-dir') out.replayDir = next();
		else if (arg === '--help' || arg === '-h') out.help = true;
		else throw new Error(`Unknown argument: ${arg}`);
	}
	return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
	console.log(
		'Usage: node scripts/check-ai.mjs [--live] [--record] [--only ID] [--port N] [--skip-build] [--provider gigachat|ollama] [--keep]'
	);
	process.exit(0);
}

function compileScorer() {
	const outDir = mkdtempSync(join(tmpdir(), 'repdraft-ai-eval-'));
	execFileSync(
		'npx',
		[
			'tsc',
			'src/lib/domain/aiEval.ts',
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
	const scorer = require(join(outDir, 'aiEval.js'));
	return { scorer, outDir };
}

function evalEnv() {
	const replay = !args.live && !args.record;
	const provider = args.record || args.live ? args.provider || process.env.AI_PROVIDER || 'gigachat' : 'replay';
	const replayRoot = args.replayDir ? resolve(root, args.replayDir) : replayDir;
	const env = {
		...process.env,
		// Local Node bundle for `node build` (prod adapter is Vercel).
		ADAPTER: 'node',
		PORT: String(args.port),
		HOST: '127.0.0.1',
		ORIGIN: `http://127.0.0.1:${args.port}`,
		NODE_ENV: 'production',
		PUBLIC_SITE_URL: 'https://www.repdraft.xyz',
		// Hermetic: the eval never touches Supabase, billing or a real provider
		// (except explicitly in --live / --record).
		PUBLIC_SUPABASE_URL: '',
		PUBLIC_SUPABASE_ANON_KEY: '',
		SUPABASE_SERVICE_ROLE_KEY: '',
		YOOKASSA_SHOP_ID: '',
		YOOKASSA_SECRET_KEY: '',
		STRIPE_SECRET_KEY: '',
		STRIPE_WEBHOOK_SECRET: '',
		AI_ACCESS_POLICY: 'open',
		AI_PLAN_DAILY_LIMIT: '500',
		AI_FREE_PLAN_DAILY_LIMIT: '500'
	};
	if (replay) {
		env.AI_PROVIDER = 'replay';
		env.AI_REPLAY_DIR = replayRoot;
		env.ALLOW_AI_REPLAY = '1';
	} else {
		env.AI_PROVIDER = provider;
		if (args.record) {
			env.AI_REPLAY_DIR = replayRoot;
			env.AI_REPLAY_RECORD = '1';
			env.ALLOW_AI_REPLAY = '1';
		}
	}
	return env;
}

function build(env) {
	if (args.skipBuild) return;
	console.log('[check:ai] building production bundle...');
	execFileSync('npm', ['run', 'build'], { cwd: root, env, stdio: 'inherit' });
}

async function waitForServer(origin) {
	const deadline = Date.now() + 90_000;
	while (Date.now() < deadline) {
		try {
			const res = await fetch(`${origin}/api/ai/plan`, { headers: { Accept: 'application/json' } });
			if (res.status < 500) return true;
		} catch {
			/* not up yet */
		}
		await new Promise((r) => setTimeout(r, 300));
	}
	return false;
}

function countReplays() {
	if (!existsSync(replayDir)) return 0;
	let count = 0;
	for (const dir of readdirSync(replayDir)) {
		const path = join(replayDir, dir);
		try {
			count += readdirSync(path).filter((name) => name.endsWith('.json')).length;
		} catch {
			/* a file, not a directory */
		}
	}
	return count;
}

async function main() {
	const cases = JSON.parse(readFileSync(join(fixturesDir, 'briefs.json'), 'utf8'));
	const thresholds = JSON.parse(readFileSync(join(fixturesDir, 'thresholds.json'), 'utf8'));
	const selected = args.only ? cases.filter((item) => item.id === args.only) : cases;
	if (!selected.length) throw new Error(`No fixture matches --only ${args.only}`);

	const { scorer, outDir: scorerDir } = compileScorer();
	const env = evalEnv();
	const traceDir = mkdtempSync(join(tmpdir(), 'repdraft-ai-runs-'));
	env.AI_TRACE_SINK = 'jsonl';
	env.AI_TRACE_DIR = traceDir;
	const origin = `http://127.0.0.1:${args.port}`;
	const replaysBefore = countReplays();

	build(env);
	const server = spawn(process.execPath, ['build'], { cwd: root, env, stdio: 'inherit' });
	const cleanup = () => {
		try {
			server.kill('SIGTERM');
		} catch {
			/* already gone */
		}
		if (!args.keep) {
			rmSync(traceDir, { recursive: true, force: true });
			rmSync(scorerDir, { recursive: true, force: true });
		}
	};
	process.on('SIGINT', () => {
		cleanup();
		process.exit(130);
	});

	try {
		const ready = await waitForServer(origin);
		if (!ready) throw new Error('server did not start within 90s');

		const catalog = JSON.parse(readFileSync(join(root, 'static/data/exercises.index.json'), 'utf8'));
		const results = [];
		for (const testCase of selected) {
			let response;
			try {
				const res = await fetch(`${origin}/api/ai/plan`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
					body: JSON.stringify({ brief: testCase.brief })
				});
				const body = await res.json();
				response = body;
				if (!res.ok && body.ok !== false) response = { ok: false, code: `http_${res.status}` };
			} catch (err) {
				response = { ok: false, code: 'network', error: err instanceof Error ? err.message : String(err) };
			}
			const result = scorer.scorePlanCase({
				id: testCase.id,
				expect: testCase.expect ?? {},
				response,
				catalog
			});
			results.push(result);
			if (result.pass) console.log(`✓ ${testCase.id} (${result.count})`);
			else console.log(`✗ ${testCase.id} — ${result.problems.join('; ')}`);
		}

		const summary = scorer.summarizeEval(results, thresholds);
		console.log(
			`\n${summary.passed}/${summary.total} cases passed (${(summary.passRate * 100).toFixed(1)}%), ` +
				`format valid ${(summary.formatValidRate * 100).toFixed(1)}%, ` +
				`forbidden ${summary.forbiddenViolations}, out of range ${summary.outOfRange}`
		);

		/* Trace summary: proves the instrumentation ran and shows the cost shape.
		   It is also the guard that no brief text ever reaches the sink. */
		const traceFile = existsSync(traceDir)
			? readdirSync(traceDir).find((name) => name.endsWith('.jsonl'))
			: null;
		const traceProblems = [];
		if (!traceFile) {
			traceProblems.push('no trace file — instrumentation did not run');
		} else {
			const lines = readFileSync(join(traceDir, traceFile), 'utf8')
				.split('\n')
				.filter(Boolean)
				.map((line) => {
					try {
						return JSON.parse(line);
					} catch {
						return null;
					}
				})
				.filter(Boolean);
			const p95 = (values) => {
				if (!values.length) return '—';
				const sorted = [...values].sort((a, b) => a - b);
				return String(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]);
			};
			const cacheHits = lines.filter((entry) => entry.cache_hit).length;
			const padded = lines.filter((entry) => entry.padded).length;
			console.log(
				`trace: ${lines.length} calls, latency p95 ${p95(lines.map((entry) => entry.latency_ms))} ms, ` +
					`cache hit ${cacheHits}, padded ${padded}, ` +
					`prompts ${[...new Set(lines.map((entry) => `${entry.prompt_id}@v${entry.prompt_version}`))].join(', ')}`
			);
			if (lines.length < selected.length) {
				traceProblems.push(`trace wrote ${lines.length} rows for ${selected.length} cases`);
			}
			if (lines.some((entry) => !entry.trace_id || !entry.prompt_id || !entry.outcome)) {
				traceProblems.push('trace rows are missing trace_id / prompt_id / outcome');
			}
			const traceText = JSON.stringify(lines);
			const leaked = selected.find((testCase) => traceText.includes(testCase.brief));
			if (leaked) traceProblems.push(`brief text leaked into the trace (${leaked.id})`);
		}

		if (args.record) {
			console.log(
				`recordings: ${replaysBefore} → ${countReplays()} (review the new files before committing)`
			);
		}
		if (summary.problems.length) {
			for (const problem of summary.problems) console.error(`eval failed: ${problem}`);
		}
		for (const problem of traceProblems) console.error(`trace failed: ${problem}`);
		const ok = summary.ok && traceProblems.length === 0;
		if (ok) {
			console.log(`thresholds: pass rate ≥ ${thresholds.casePassRate * 100}%, format valid ≥ ${thresholds.formatValidRate * 100}% — OK`);
		}
		process.exitCode = ok ? 0 : 1;
	} finally {
		cleanup();
	}
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : String(err));
	process.exitCode = 1;
});
