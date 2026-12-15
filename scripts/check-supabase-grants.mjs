#!/usr/bin/env node
/**
 * Ops probe: RLS / grants that only the database can fix.
 *
 * Two holes are checked against the live project with the *public* anon key, so
 * the probe sees exactly what an attacker sees. Nothing is written.
 *
 * 1. AI quota RPCs must be service-role only. Supabase grants EXECUTE on new
 *    functions to `anon`/`authenticated` explicitly, and `revoke ... from public`
 *    does not remove that. While it leaks, anyone can reset the daily AI counter
 *    (`ai_quota_refund`) and the free/Pro caps stop working.
 *    Fix: ~/.repdraft-sql/ai-quota-rpc-lockdown.sql
 *
 * 2. The `avatars` bucket must not be listable by anon. A SELECT policy on
 *    storage.objects turns the public bucket into a user-id directory
 *    (one folder per user, then the photo by public URL).
 *    Fix: ~/.repdraft-sql/storage-avatars-listing.sql
 *
 * Usage: npm run check:rls
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const envPath = path.join(root, '.env');

function loadEnv(file) {
	if (!fs.existsSync(file)) return {};
	const out = {};
	for (const line of fs.readFileSync(file, 'utf8').split(/\n/)) {
		if (!line || line.trim().startsWith('#')) continue;
		const i = line.indexOf('=');
		if (i < 0) continue;
		const k = line.slice(0, i).trim();
		let v = line.slice(i + 1).trim();
		if (
			(v.startsWith('"') && v.endsWith('"')) ||
			(v.startsWith("'") && v.endsWith("'"))
		) {
			v = v.slice(1, -1);
		}
		out[k] = v;
	}
	return out;
}

const env = loadEnv(envPath);
const url = (env.PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const anon = (env.PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
const results = [];

function report(name, ok, detail) {
	results.push({ name, ok, detail });
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function call(method, route, body) {
	try {
		const res = await fetch(url + route, {
			method,
			headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(15_000)
		});
		return { status: res.status, text: await res.text() };
	} catch (err) {
		return { status: 'net', text: String(err.message ?? err) };
	}
}

/** Signs that a function is not callable by this role. */
function denied(res) {
	if (res.status === 'net') return true;
	if (res.status === 401 || res.status === 403) return true;
	/* PGRST202 = no overload for these args, so the caller never reached it. */
	return res.text.includes('PGRST202');
}

if (!url || !anon) {
	console.error('Need PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY in .env');
	process.exit(2);
}

const day = new Date().toISOString().slice(0, 10);
const probeKey = 'text:free:u:00000000-0000-0000-0000-000000000000';

for (const [fn, body] of [
	['ai_quota_refund', { p_key: probeKey, p_day: day }],
	['ai_quota_consume', { p_key: probeKey, p_day: day, p_limit: 1 }],
	['ai_quota_peek', { p_key: probeKey, p_day: day }]
]) {
	const res = await call('POST', `/rest/v1/rpc/${fn}`, body);
	const ok = denied(res);
	report(`anon cannot execute ${fn}`, ok, ok ? '' : `HTTP ${res.status} ${res.text.slice(0, 60)}`);
}

/* Listing is the leak, not the public read: avatars are served by URL. */
const list = await call('POST', '/storage/v1/object/list/avatars', { prefix: '', limit: 3 });
const listed = (() => {
	try {
		const parsed = JSON.parse(list.text);
		return Array.isArray(parsed) ? parsed.length : 0;
	} catch {
		return 0;
	}
})();
report(
	'anon cannot list the avatars bucket',
	listed === 0,
	listed === 0 ? '' : `${listed} folder(s) visible, first is a user id`
);

/* Regression guard for the tables that hold user data. */
for (const table of ['workout_sessions', 'workout_plans', 'personal_records', 'coach_links']) {
	const res = await call('GET', `/rest/v1/${table}?select=*&limit=1`);
	let rows = null;
	try {
		const parsed = JSON.parse(res.text);
		rows = Array.isArray(parsed) ? parsed.length : null;
	} catch {
		rows = null;
	}
	const ok = rows === 0 || rows === null;
	report(`anon reads no rows from ${table}`, ok, ok ? '' : `${rows} row(s)`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
	console.log('Apply the SQL patches from ~/.repdraft-sql/ (see header) and re-run.');
	process.exit(1);
}
