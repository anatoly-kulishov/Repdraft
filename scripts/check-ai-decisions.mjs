#!/usr/bin/env node
/**
 * Offline System One (Jev) decision harness.
 * Parses recorded /v1/systemone answers against fixtures. No network by default.
 *
 *   npm run check:ai-decisions
 *   npm run check:ai-decisions -- --live   # optional: hit Ollama System One
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = join(root, 'tests/fixtures/ai/decisions');
const outDir = mkdtempSync(join(tmpdir(), 'repdraft-ai-decisions-'));
const live = process.argv.includes('--live');

function compile() {
	execFileSync(
		'npx',
		[
			'tsc',
			'src/lib/server/ai/agent/types.ts',
			'src/lib/server/ai/agent/validate.ts',
			'src/lib/server/ai/agent/decisions/parseAnswers.ts',
			'src/lib/server/ai/agent/decisions/coachIntent.ts',
			'src/lib/server/ai/agent/decisions/supportTriage.ts',
			'--ignoreConfig',
			'--ignoreDeprecations',
			'6.0',
			'--rootDir',
			'src/lib/server/ai/agent',
			'--outDir',
			outDir,
			'--module',
			'commonjs',
			'--moduleResolution',
			'node',
			'--target',
			'ES2022',
			'--esModuleInterop',
			'--skipLibCheck',
			'--strict'
		],
		{ cwd: root, stdio: 'inherit' }
	);
}

async function liveChoice(state, model, baseUrl, questions) {
	const base = String(baseUrl).replace(/\/$/, '');
	const url = base.endsWith('/v1') ? `${base}/systemone` : `${base}/v1/systemone`;
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
		body: JSON.stringify({ model, state, questions })
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 200)}`);
	return JSON.parse(text);
}

async function main() {
	compile();
	const require = createRequire(import.meta.url);
	const parseAnswers = require(join(outDir, 'decisions/parseAnswers.js'));
	const coachIntent = require(join(outDir, 'decisions/coachIntent.js'));
	const supportTriage = require(join(outDir, 'decisions/supportTriage.js'));

	coachIntent.runCoachIntentDecisionSelfCheck();
	supportTriage.runSupportTriageSelfCheck();

	const intentFixtures = JSON.parse(readFileSync(join(fixturesDir, 'intent.json'), 'utf8'));
	const supportFixtures = JSON.parse(readFileSync(join(fixturesDir, 'support.json'), 'utf8'));
	let failed = 0;

	const liveModel = process.env.OLLAMA_DECISION_MODEL || 'tev1:0.8b';
	const liveBase = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1').replace(/\/$/, '');

	for (const fix of intentFixtures) {
		const minConf = fix.minConfidence ?? 0.35;
		let choice;
		if (live) {
			try {
				const res = await liveChoice(
					fix.state,
					liveModel,
					liveBase,
					coachIntent.coachIntentQuestions()
				);
				choice = parseAnswers.readChoiceAnswer(res.answers, 'intent');
			} catch (err) {
				failed += 1;
				console.error(`FAIL ${fix.id} live:`, err.message || err);
				continue;
			}
		} else {
			choice = parseAnswers.readChoiceAnswer(fix.recorded.answers, 'intent');
		}
		const decided = coachIntent.decideCoachIntentFromChoice(choice, minConf);
		const ok = decided.intent === fix.expect;
		if (!ok) {
			failed += 1;
			console.error(`FAIL intent/${fix.id}: got ${decided.intent}, expect ${fix.expect}`);
		} else {
			console.log(`ok   intent/${fix.id}`);
		}
	}

	for (const fix of supportFixtures) {
		if (live) {
			try {
				const res = await liveChoice(
					fix.state,
					liveModel,
					liveBase,
					supportTriage.supportTriageQuestions()
				);
				const decided = supportTriage.decideSupportTriage({
					type: parseAnswers.readChoiceAnswer(res.answers, 'type'),
					urgency: parseAnswers.readChoiceAnswer(res.answers, 'urgency'),
					minConfidence: 0.35
				});
				const ok =
					decided.type === fix.expectType && decided.urgency === fix.expectUrgency;
				if (!ok) {
					failed += 1;
					console.error(
						`FAIL support/${fix.id} live: got ${decided.type}/${decided.urgency}, expect ${fix.expectType}/${fix.expectUrgency}`
					);
				} else {
					console.log(`ok   support/${fix.id} live`);
				}
			} catch (err) {
				failed += 1;
				console.error(`FAIL support/${fix.id} live:`, err.message || err);
			}
			continue;
		}
		const decided = supportTriage.decideSupportTriage({
			type: parseAnswers.readChoiceAnswer(fix.recorded.answers, 'type'),
			urgency: parseAnswers.readChoiceAnswer(fix.recorded.answers, 'urgency'),
			minConfidence: 0.35
		});
		const ok = decided.type === fix.expectType && decided.urgency === fix.expectUrgency;
		if (!ok) {
			failed += 1;
			console.error(
				`FAIL support/${fix.id}: got ${decided.type}/${decided.urgency}, expect ${fix.expectType}/${fix.expectUrgency}`
			);
		} else {
			console.log(`ok   support/${fix.id}`);
		}
	}

	rmSync(outDir, { recursive: true, force: true });
	if (failed) {
		console.error(`${failed} decision fixture(s) failed`);
		process.exit(1);
	}
	console.log(
		`check:ai-decisions passed (${intentFixtures.length} intent + ${supportFixtures.length} support)${live ? ' [live]' : ''}`
	);
}

main().catch((err) => {
	console.error(err);
	try {
		rmSync(outDir, { recursive: true, force: true });
	} catch {
		/* ignore */
	}
	process.exit(1);
});
