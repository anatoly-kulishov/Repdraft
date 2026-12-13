#!/usr/bin/env node
/**
 * Проверка доступности сайта из текущей сети (РФ без VPN).
 *
 * Зачем: в некоторых сетях РФ обрываются крупные ответы (~16 КБ). Скрипт гоняет
 * главную (в т.ч. gzip-бюджет HTML), JS и медиа несколько раз.
 *
 *   node scripts/check-rf-access.mjs                 # прод
 *   node scripts/check-rf-access.mjs https://host    # другой хост
 *   node scripts/check-rf-access.mjs --json          # машинный вывод
 *
 * Код возврата 1, если главная/JS нестабильны или gzip HTML >= 12 КБ.
 */
import { gunzipSync } from 'node:zlib';

const DEFAULT_TARGET = 'https://www.repdraft.xyz';
const CONTROL_TARGET = 'https://github.com/';
const TIMEOUT_MS = 12_000;
const ATTEMPTS = 3;
/** Soft budget after slim HTML; RF cut often around ~16 KB gzip. */
const HTML_GZIP_BUDGET = 12 * 1024;

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const target = args.find((arg) => !arg.startsWith('--')) ?? DEFAULT_TARGET;

/** @param {string} url @param {RequestInit} init */
async function once(url, init = {}) {
	const started = performance.now();
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const response = await fetch(url, { redirect: 'follow', signal: controller.signal, ...init });
		const body = await response.arrayBuffer();
		return {
			ok: true,
			status: response.status,
			bytes: body.byteLength,
			ms: Math.round(performance.now() - started),
			server: response.headers.get('server') ?? '',
			encoding: response.headers.get('content-encoding') ?? ''
		};
	} catch (error) {
		return {
			ok: false,
			status: 0,
			bytes: 0,
			ms: Math.round(performance.now() - started),
			server: '',
			encoding: '',
			error: error instanceof Error ? error.name : 'unknown'
		};
	} finally {
		clearTimeout(timer);
	}
}

/** @param {string} url */
async function readText(url) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			redirect: 'follow',
			signal: controller.signal,
			headers: { 'Accept-Encoding': 'gzip' }
		});
		if (!response.ok) return '';
		return await response.text();
	} catch {
		return '';
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Wire size of `/` with Accept-Encoding: gzip (decoded body length is not the RF budget).
 * Uses Identity/manual gunzip of raw bytes when the runtime auto-decompresses.
 */
async function measureHtmlGzip(url) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			redirect: 'follow',
			signal: controller.signal,
			headers: { 'Accept-Encoding': 'gzip', Accept: 'text/html' }
		});
		if (!response.ok) return { ok: false, gzipBytes: 0, rawBytes: 0 };
		const buf = Buffer.from(await response.arrayBuffer());
		const encoding = (response.headers.get('content-encoding') || '').toLowerCase();
		const { gzipSync } = await import('node:zlib');
		if (encoding.includes('gzip')) {
			try {
				return { ok: true, gzipBytes: buf.byteLength, rawBytes: gunzipSync(buf).byteLength };
			} catch {
				/* Runtime already decoded despite the header; fall through. */
			}
		}
		/* fetch may have already decoded; re-gzip estimate for budget signal. */
		const gz = gzipSync(buf, { level: 6 });
		return { ok: true, gzipBytes: gz.byteLength, rawBytes: buf.byteLength, recomputed: true };
	} catch {
		return { ok: false, gzipBytes: 0, rawBytes: 0 };
	} finally {
		clearTimeout(timer);
	}
}

/**
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string, string> }} init
 * @param {(result: { ok: boolean, status: number, bytes: number }) => boolean} isGood
 */
async function repeat(url, init, isGood) {
	if (!url) return { passed: 0, attempts: 0, bytes: 0, ms: 0, stable: false, dead: true };
	const runs = [];
	for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
		runs.push(await once(url, init));
	}
	const passed = runs.filter((run) => run.ok && run.status < 400 && isGood(run)).length;
	const bytes = Math.max(...runs.map((run) => run.bytes));
	const ms = Math.round(runs.reduce((sum, run) => sum + run.ms, 0) / runs.length);
	const server = runs.find((run) => run.server)?.server ?? '';
	return { passed, attempts: ATTEMPTS, bytes, ms, server, stable: passed === ATTEMPTS, dead: passed === 0 };
}

const anyBody = () => true;
const browserHeaders = { 'Accept-Encoding': 'gzip, br' };

const html = await readText(`${target}/`);
const assets = [...html.matchAll(/\/_app\/immutable\/[^"']+\.js/g)].map((match) => match[0]);
const entryAsset = assets.find((path) => path.includes('/entry/')) ?? assets[0] ?? '';
const chunkAsset = assets.find((path) => path.includes('/chunks/')) ?? assets[1] ?? '';
const htmlGzip = await measureHtmlGzip(`${target}/`);

const checks = [
	{
		label: 'HEAD / (только заголовки)',
		run: () => repeat(`${target}/`, { method: 'HEAD' }, anyBody)
	},
	{
		label: 'GET /robots.txt',
		run: () => repeat(`${target}/robots.txt`, {}, anyBody)
	},
	{
		label: 'GET / range 8 КБ',
		run: () => repeat(`${target}/`, { headers: { Range: 'bytes=0-8191' } }, (r) => r.bytes >= 8192)
	},
	{
		label: 'GET / главная целиком',
		run: () => repeat(`${target}/`, {}, anyBody)
	},
	{
		label: 'GET / как браузер (gzip)',
		run: () => repeat(`${target}/`, { headers: browserHeaders }, anyBody)
	},
	{
		label: 'GET JS entry (gzip)',
		run: () => repeat(entryAsset ? `${target}${entryAsset}` : '', { headers: browserHeaders }, anyBody)
	},
	{
		label: 'GET JS chunk (gzip)',
		run: () => repeat(chunkAsset ? `${target}${chunkAsset}` : '', { headers: browserHeaders }, anyBody)
	},
	{
		label: 'GET /og-image.jpg',
		run: () => repeat(`${target}/og-image.jpg`, {}, anyBody)
	}
];

const results = [];
for (const check of checks) {
	results.push({ label: check.label, ...(await check.run()) });
}

const control = await repeat(CONTROL_TARGET, {}, anyBody);

const page = results.find((r) => r.label.includes('главная'));
const entry = results.find((r) => r.label.includes('JS entry'));
const smallOk = results.slice(0, 3).every((r) => r.passed > 0);
const gzipOk = htmlGzip.ok && htmlGzip.gzipBytes > 0 && htmlGzip.gzipBytes < HTML_GZIP_BUDGET;
const healthy = Boolean(page?.stable && entry?.stable && gzipOk);
const behindCloudflare = results.some((r) => /cloudflare/i.test(r.server));

if (asJson) {
	console.log(
		JSON.stringify(
			{ target, healthy, behindCloudflare, htmlGzip, htmlGzipBudget: HTML_GZIP_BUDGET, control, results },
			null,
			2
		)
	);
	process.exit(healthy ? 0 : 1);
}

function fmt(result) {
	if (result.attempts === 0) return '- (не нашлось в разметке)';
	if (result.dead) return `x 0/${result.attempts} · обрыв через ${result.ms} мс`;
	const mark = result.stable ? 'ok' : '!';
	return `${mark} ${result.passed}/${result.attempts} · ${result.bytes} Б · ~${result.ms} мс`;
}

console.log(`\nДоступность ${target} из этой сети\n`);
for (const result of results) {
	console.log(`  ${result.label.padEnd(30)} ${fmt(result)}`);
}
if (htmlGzip.ok) {
	const mark = gzipOk ? 'ok' : '!';
	const note = htmlGzip.recomputed ? ' (пересчёт gzip)' : '';
	console.log(
		`  ${'HTML gzip бюджет'.padEnd(30)} ${mark} ${htmlGzip.gzipBytes} Б / ${HTML_GZIP_BUDGET} Б${note}`
	);
} else {
	console.log(`  ${'HTML gzip бюджет'.padEnd(30)} x не измерили`);
}
console.log(
	`\n  ${'контроль: github.com'.padEnd(30)} ${
		control.passed > 0 ? `ok ${control.passed}/${control.attempts} · ${control.bytes} Б` : 'x недоступен'
	}\n`
);

if (healthy) {
	console.log('Итог: главная, JS и gzip HTML в бюджете - доступ из этой сети в порядке.\n');
	process.exit(0);
}

if (control.passed === 0) {
	console.log('Итог: не открывается даже контрольный сайт - проблема в сети, а не в приложении.\n');
	process.exit(1);
}

if (htmlGzip.ok && !gzipOk) {
	console.log(
		`Итог: gzip HTML ${htmlGzip.gzipBytes} Б >= бюджета ${HTML_GZIP_BUDGET} Б (порог обрезки ~16 КБ). Ужми app.html / SSR.\n`
	);
	process.exit(1);
}

if (smallOk && (page?.dead || entry?.dead || page?.passed < page?.attempts)) {
	const parts = [
		'Итог: маленькие ответы проходят, крупные - обрываются или приходят не всегда.',
		'Ограничение привязано к домену (SNI) и размеру ответа.',
		'Прод на Vercel (www.repdraft.xyz). Следующий платный шаг: RF VPS / geo-DNS.'
	];
	if (behindCloudflare) {
		parts.push('Ответ идёт через Cloudflare: проверь, что прокси не режет тело.');
	}
	if (entry && entry.dead) {
		parts.push('Браузер получит HTML, но не загрузит JS - страница останется без интерактива.');
	}
	console.log(`${parts.join('\n')}\n`);
	process.exit(1);
}

console.log('Итог: сайт недоступен целиком - смотри DNS и статус деплоя на Vercel.\n');
process.exit(1);
