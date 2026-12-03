#!/usr/bin/env node
/**
 * Offline coach-agent harness: compile validate + loop, drive fixture turns.
 * No network. Exit 1 on regression.
 *
 *   npm run check:ai-agent
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesPath = join(root, 'tests/fixtures/ai/agent/turns.json');
const outDir = mkdtempSync(join(tmpdir(), 'repdraft-ai-agent-'));

function compile() {
	execFileSync(
		'npx',
		[
			'tsc',
			'src/lib/server/ai/agent/types.ts',
			'src/lib/server/ai/agent/validate.ts',
			'src/lib/server/ai/agent/loop.ts',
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

async function main() {
	compile();
	const require = createRequire(import.meta.url);
	const validate = require(join(outDir, 'validate.js'));
	const loop = require(join(outDir, 'loop.js'));

	validate.runCoachValidateSelfCheck();
	await loop.runCoachLoopSelfCheck();

	const fixtures = JSON.parse(readFileSync(fixturesPath, 'utf8'));
	let failed = 0;

	for (const fix of fixtures) {
		let step = 0;
		const model = {
			provider: 'fixture',
			model: fix.id,
			decide: async () => {
				const d = fix.decisions[Math.min(step, fix.decisions.length - 1)];
				step += 1;
				return d;
			}
		};

		const result = await loop.runCoachLoop(
			{
				messages: fix.messages,
				context: {},
				maxSteps: fix.maxSteps ?? 4
			},
			{
				model,
				systemPrompt: 'fixture',
				intent: null,
				runTool: async (call) => ({
					name: call.name,
					ok: fix.toolOk !== false,
					data: { fixture: true },
					...(fix.proposal && call.name.startsWith('propose_')
						? { proposal: fix.proposal }
						: {})
				})
			}
		);

		const exp = fix.expect;
		let ok = true;
		if (exp.ok === true && !result.ok) ok = false;
		if (exp.ok === false && result.ok) ok = false;
		if (exp.code && (result.ok || result.code !== exp.code)) ok = false;
		if (exp.toolSteps != null) {
			const n = result.steps.filter((s) => s.kind === 'tool').length;
			if (n !== exp.toolSteps) ok = false;
		}
		if (exp.replyIncludes && (!result.ok || !result.reply.includes(exp.replyIncludes))) {
			ok = false;
		}
		if (exp.hasProposal && (!result.ok || !result.proposal)) ok = false;

		if (!ok) {
			failed += 1;
			console.error(`FAIL ${fix.id}`, result);
		} else {
			console.log(`ok   ${fix.id}`);
		}
	}

	rmSync(outDir, { recursive: true, force: true });
	if (failed) {
		console.error(`${failed} agent fixture(s) failed`);
		process.exit(1);
	}
	console.log(`check:ai-agent passed (${fixtures.length} fixtures)`);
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
