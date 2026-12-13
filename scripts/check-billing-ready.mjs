#!/usr/bin/env node
/**
 * Ops probe: which Pro billing env keys are present (names only).
 * Does not print secret values. Exit 0 when Platega can checkout.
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
const keys = [
	'BILLING_DEFAULT_PROVIDER',
	'PLATEGA_MERCHANT_ID',
	'PLATEGA_SECRET',
	'PLATEGA_API_BASE',
	'PLATEGA_AMOUNT_MONTHLY',
	'PLATEGA_AMOUNT_YEARLY',
	'PLATEGA_CURRENCY',
	'SUPABASE_SERVICE_ROLE_KEY',
	'AI_VISION_MODEL',
	'AI_ACCESS_POLICY'
];

console.log('Repdraft Pro billing readiness (.env names only)\n');
for (const k of keys) {
	const v = (env[k] ?? '').trim();
	const state = !(k in env) ? 'MISSING' : v ? `SET (len=${v.length})` : 'EMPTY';
	console.log(`  ${k}: ${state}`);
}

const platega = Boolean(env.PLATEGA_MERCHANT_ID?.trim() && env.PLATEGA_SECRET?.trim());
const def = (env.BILLING_DEFAULT_PROVIDER || 'platega').trim().toLowerCase();
const ready = platega;

const policy = (env.AI_ACCESS_POLICY || 'auth').trim().toLowerCase() || 'auth';

console.log('\n  platega checkout:', platega ? 'ready' : 'not configured');
console.log('  default provider:', def);
console.log('  AI_ACCESS_POLICY:', policy);
console.log('  overall:', ready ? 'OK' : 'BLOCKED - set PLATEGA_MERCHANT_ID + PLATEGA_SECRET');
if (ready && policy !== 'pro') {
	console.log(
		'  note: checkout ready but AI_ACCESS_POLICY is not `pro` (signed-in free users still get AI under `auth`)'
	);
}
console.log('\nProduction also needs the same keys in Vercel env + webhook URL:');
console.log('  https://www.repdraft.xyz/api/billing/webhook/platega');
console.log('SQL (already local): ~/.repdraft-sql/billing-entitlements.sql');
console.log(
	'Apply keys: PLATEGA_MERCHANT_ID=… PLATEGA_SECRET=… npm run billing:apply -- --pro'
);

process.exit(ready ? 0 : 1);
