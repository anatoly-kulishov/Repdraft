#!/usr/bin/env node
/**
 * AI run report: reads the JSONL trace sink and prints the numbers the eval and
 * the release notes are built on. No network, no database, no brief text.
 *
 * Usage:
 *   node scripts/ai-report.mjs                     # data/ai-runs
 *   node scripts/ai-report.mjs --dir other/dir
 *   node scripts/ai-report.mjs --file run.jsonl
 *   node scripts/ai-report.mjs --md docs/ai/EVALS.md
 *   node scripts/ai-report.mjs --json
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(dirname(new URL(import.meta.url).pathname), '..');

function parseArgs(argv) {
	const out = { dir: 'data/ai-runs', file: '', md: '', json: false, since: '', feedbackDir: 'data/ai-feedback' };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		const next = () => {
			i += 1;
			if (i >= argv.length) throw new Error(`${arg} needs a value`);
			return argv[i];
		};
		if (arg === '--dir') out.dir = next();
		else if (arg === '--file') out.file = next();
		else if (arg === '--md') out.md = next();
		else if (arg === '--since') out.since = next();
		else if (arg === '--feedback-dir') out.feedbackDir = next();
		else if (arg === '--json') out.json = true;
		else if (arg === '--help' || arg === '-h') out.help = true;
		else throw new Error(`Unknown argument: ${arg}`);
	}
	return out;
}

function filesToRead(args) {
	if (args.file) return [resolve(root, args.file)];
	return jsonlFiles(resolve(root, args.dir));
}

function jsonlFiles(dir) {
	if (!existsSync(dir)) return [];
	const stat = statSync(dir);
	if (!stat.isDirectory()) return [dir];
	return readdirSync(dir)
		.filter((name) => name.endsWith('.jsonl'))
		.sort()
		.map((name) => join(dir, name));
}

function readEntries(files, since) {
	const entries = [];
	for (const file of files) {
		const text = readFileSync(file, 'utf8');
		for (const line of text.split('\n')) {
			const trimmed = line.trim();
			if (!trimmed) continue;
			try {
				const entry = JSON.parse(trimmed);
				if (!entry || typeof entry !== 'object' || !entry.ts) continue;
				if (since && String(entry.ts).slice(0, 10) < since) continue;
				entries.push(entry);
			} catch {
				/* a torn last line is expected after a crash */
			}
		}
	}
	return entries;
}

function percentile(values, p) {
	if (!values.length) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
	return sorted[index];
}

function countBy(entries, key) {
	const map = new Map();
	for (const entry of entries) {
		const value = entry[key] ?? 'null';
		map.set(value, (map.get(value) ?? 0) + 1);
	}
	return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function pct(part, total) {
	if (!total) return '—';
	return `${((part / total) * 100).toFixed(1)}%`;
}

function num(value) {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function buildFeedbackReport(events) {
	/* One row per trace: a thumb followed by "applied" is the same opinion,
	   refined. The latest event wins, exactly like the client-side store. */
	const latest = new Map();
	for (const event of events) {
		const id = String(event.traceId ?? event.trace_id ?? '');
		if (!id) continue;
		const prev = latest.get(id);
		if (!prev || String(event.createdAt ?? '') >= String(prev.createdAt ?? '')) {
			latest.set(id, event);
		}
	}
	let up = 0;
	let down = 0;
	let keptKnown = 0;
	let kept = 0;
	const prompts = new Map();
	for (const event of latest.values()) {
		if (event.verdict === 'up') up += 1;
		else if (event.verdict === 'down') down += 1;
		if (typeof event.kept === 'boolean') {
			keptKnown += 1;
			if (event.kept) kept += 1;
		}
		const key = String(event.promptId ?? event.prompt_id ?? '?');
		prompts.set(key, (prompts.get(key) ?? 0) + 1);
	}
	return {
		total: latest.size,
		up,
		down,
		thumbUpRatio: up + down ? up / (up + down) : null,
		keptRate: keptKnown ? kept / keptKnown : null,
		keptKnown,
		prompts: [...prompts.entries()].sort((a, b) => b[1] - a[1])
	};
}

function readFeedback(args, since) {
	const events = [];
	for (const file of jsonlFiles(resolve(root, args.feedbackDir))) {
		const text = readFileSync(file, 'utf8');
		for (const line of text.split('\n')) {
			const trimmed = line.trim();
			if (!trimmed) continue;
			try {
				const event = JSON.parse(trimmed);
				if (!event || typeof event !== 'object') continue;
				const day = String(event.createdAt ?? '').slice(0, 10);
				if (since && day && day < since) continue;
				events.push(event);
			} catch {
				/* torn line */
			}
		}
	}
	return events;
}

function buildReport(entries) {
	const total = entries.length;
	const latency = entries.map((e) => num(e.latency_ms)).filter((v) => v !== null);
	const modelLatency = entries.map((e) => num(e.model_ms)).filter((v) => v !== null);
	const outcomes = countBy(entries, 'outcome');
	const routes = countBy(entries, 'route');
	const models = countBy(entries, 'model');
	const prompts = new Map();
	for (const entry of entries) {
		const key = `${entry.prompt_id ?? '?'}@v${entry.prompt_version ?? '?'}`;
		prompts.set(key, (prompts.get(key) ?? 0) + 1);
	}
	const cacheHits = entries.filter((e) => e.cache_hit === true).length;
	const tokenIn = entries.reduce((sum, e) => sum + (num(e.tokens_in) ?? 0), 0);
	const tokenOut = entries.reduce((sum, e) => sum + (num(e.tokens_out) ?? 0), 0);
	const dropped = entries.reduce((sum, e) => sum + (num(e.dropped_unknown_ids) ?? 0), 0);
	const withDrops = entries.filter((e) => (num(e.dropped_unknown_ids) ?? 0) > 0).length;
	const rateLimited = entries.filter((e) => e.outcome === 'rate_limit').length;
	const retrieve = countBy(entries, 'retrieve_mode');
	const quotaUsed = entries.reduce((sum, e) => sum + (num(e.quota_used) ?? 0), 0);

	return {
		total,
		latency: {
			p50: percentile(latency, 50),
			p95: percentile(latency, 95),
			modelP95: percentile(modelLatency, 95)
		},
		outcomes,
		routes,
		models,
		prompts: [...prompts.entries()].sort((a, b) => b[1] - a[1]),
		cacheHits,
		cacheHitRate: total ? cacheHits / total : null,
		tokens: { in: tokenIn, out: tokenOut },
		dropped,
		withDrops,
		rateLimited,
		retrieve,
		quotaUsed
	};
}

function ratio(value) {
	return value === null ? '—' : `${(value * 100).toFixed(1)}%`;
}

function printHuman(report, files) {
	if (!report.total && !report.feedback.total) {
		console.log(`No AI runs found in ${files.length ? files.join(', ') : 'the trace directory'}.`);
		console.log('Enable tracing with AI_TRACE_SINK=jsonl, then make a request.');
		return;
	}
	const lines = [];
	lines.push(`AI runs: ${report.total} (${files.length} file(s))`);
	lines.push(
		`Latency: p50 ${report.latency.p50 ?? '—'} ms · p95 ${report.latency.p95 ?? '—'} ms · model p95 ${report.latency.modelP95 ?? '—'} ms`
	);
	lines.push(
		`Cache hit: ${report.cacheHits}/${report.total} (${pct(report.cacheHits, report.total)})`
	);
	lines.push(`Tokens: ${report.tokens.in} in / ${report.tokens.out} out`);
	lines.push(
		`Dropped unknown ids: ${report.dropped} total, ${report.withDrops}/${report.total} calls (${pct(report.withDrops, report.total)})`
	);
	lines.push(`Rate limited: ${report.rateLimited} (${pct(report.rateLimited, report.total)})`);
	const names = { ok: 'ok', invalid_plan: 'invalid_plan', invalid_brief: 'invalid_brief', invalid_input: 'invalid_input', invalid_prescription: 'invalid_prescription', no_program: 'no_program', upstream: 'upstream', rate_limit: 'rate_limit', unavailable: 'unavailable' };
	for (const [name, count] of report.outcomes) {
		lines.push(`  outcome ${names[name] ?? name}: ${count} (${pct(count, report.total)})`);
	}
	lines.push('Routes:');
	for (const [name, count] of report.routes) lines.push(`  ${name}: ${count}`);
	lines.push('Models:');
	for (const [name, count] of report.models) lines.push(`  ${name}: ${count}`);
	lines.push('Prompts:');
	for (const [name, count] of report.prompts) lines.push(`  ${name}: ${count}`);
	if (report.retrieve.length) {
		lines.push('Retrieval:');
		for (const [name, count] of report.retrieve) lines.push(`  ${name}: ${count}`);
	}
	if (report.feedback.total) {
		lines.push('Feedback:');
		lines.push(
			`  events: ${report.feedback.total} · thumbs up ${report.feedback.up}/${report.feedback.up + report.feedback.down} (${ratio(report.feedback.thumbUpRatio)})`
		);
		lines.push(
			`  kept: ${report.feedback.keptKnown} answered, ${ratio(report.feedback.keptRate)}`
		);
	}
	console.log(lines.join('\n'));
}

function markdown(report) {
	const today = new Date().toISOString().slice(0, 10);
	const rows = [
		`| Calls | ${report.total} |`,
		`| Latency p50 / p95 | ${report.latency.p50 ?? '—'} / ${report.latency.p95 ?? '—'} ms |`,
		`| Model latency p95 | ${report.latency.modelP95 ?? '—'} ms |`,
		`| Cache hit rate | ${pct(report.cacheHits, report.total)} |`,
		`| Tokens in / out | ${report.tokens.in} / ${report.tokens.out} |`,
		`| Calls with dropped ids | ${report.withDrops} (${pct(report.withDrops, report.total)}) |`,
		`| Rate limited | ${report.rateLimited} (${pct(report.rateLimited, report.total)}) |`,
		`| Feedback events | ${report.feedback.total} |`,
		`| Thumb-up ratio | ${ratio(report.feedback.thumbUpRatio)} |`,
		`| Kept rate | ${ratio(report.feedback.keptRate)} |`
	];
	const outcomeRows = report.outcomes.map(([name, count]) => `| ${name} | ${count} |`);
	return [
		'# AI telemetry (generated)',
		'',
		`Generated by \`npm run ai:report -- --md docs/ai/EVALS.md\` on ${today}.`,
		'No brief text or personal data is stored in traces.',
		'',
		'| Metric | Value |',
		'|---|---|',
		...rows,
		'',
		'## Outcomes',
		'',
		'| Outcome | Calls |',
		'|---|---|',
		...outcomeRows,
		'',
		'## Routes',
		'',
		'| Route | Calls |',
		'|---|---|',
		...report.routes.map(([name, count]) => `| ${name} | ${count} |`),
		'',
		'## Feedback',
		'',
		`Events: ${report.feedback.total} · thumbs up: ${report.feedback.up} · thumbs down: ${report.feedback.down}`,
		'',
		`Kept rate: ${ratio(report.feedback.keptRate)} (${report.feedback.keptKnown} answered) · thumb-up ratio: ${ratio(report.feedback.thumbUpRatio)}`,
		''
	].join('\n');
}

try {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		console.log('Usage: node scripts/ai-report.mjs [--dir DIR] [--file FILE] [--feedback-dir DIR] [--since YYYY-MM-DD] [--md FILE] [--json]');
		process.exit(0);
	}
	const files = filesToRead(args);
	const entries = readEntries(files, args.since);
	const feedback = buildFeedbackReport(readFeedback(args, args.since));
	const report = { ...buildReport(entries), feedback };
	if (args.json) console.log(JSON.stringify(report, null, 2));
	else printHuman(report, files);
	if (args.md) {
		const target = resolve(root, args.md);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, markdown(report), 'utf8');
		console.log(`\nWrote ${args.md}`);
	}
} catch (err) {
	console.error(err instanceof Error ? err.message : String(err));
	process.exitCode = 1;
}
