#!/usr/bin/env node
/**
 * Apply Platega (and optional AI_ACCESS_POLICY) into local .env without printing secrets.
 * Mirror the same keys in the Vercel project env for production.
 *
 *   PLATEGA_MERCHANT_ID=... PLATEGA_SECRET=... node scripts/apply-billing-env.mjs
 *   AI_ACCESS_POLICY=pro PLATEGA_MERCHANT_ID=... PLATEGA_SECRET=... node scripts/apply-billing-env.mjs --pro
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localEnv = path.join(root, '.env');
const wantPro = process.argv.includes('--pro') || process.env.AI_ACCESS_POLICY === 'pro';

function upsert(envText, key, value) {
	const line = `${key}=${value}`;
	const re = new RegExp(`^${key}=.*$`, 'm');
	if (re.test(envText)) return envText.replace(re, line);
	return `${envText.replace(/\s*$/, '')}\n${line}\n`;
}

const merchantId = (process.env.PLATEGA_MERCHANT_ID ?? '').trim();
const secret = (process.env.PLATEGA_SECRET ?? '').trim();
if (!merchantId || !secret) {
	console.error(
		'Need PLATEGA_MERCHANT_ID and PLATEGA_SECRET in the environment (values are not logged).'
	);
	process.exit(1);
}

function patch(text) {
	let next = text;
	next = upsert(next, 'PLATEGA_MERCHANT_ID', merchantId);
	next = upsert(next, 'PLATEGA_SECRET', secret);
	next = upsert(next, 'BILLING_DEFAULT_PROVIDER', 'platega');
	if (!/^PLATEGA_AMOUNT_MONTHLY=/m.test(next)) {
		next = upsert(next, 'PLATEGA_AMOUNT_MONTHLY', '149.00');
	}
	if (!/^PLATEGA_AMOUNT_YEARLY=/m.test(next)) {
		next = upsert(next, 'PLATEGA_AMOUNT_YEARLY', '1490.00');
	}
	if (!/^PLATEGA_CURRENCY=/m.test(next)) {
		next = upsert(next, 'PLATEGA_CURRENCY', 'RUB');
	}
	if (wantPro) {
		next = upsert(next, 'AI_ACCESS_POLICY', 'pro');
	}
	return next;
}

if (!fs.existsSync(localEnv)) {
	console.error('Missing local .env');
	process.exit(1);
}
const before = fs.readFileSync(localEnv, 'utf8');
fs.writeFileSync(localEnv, patch(before));
console.log('local .env: PLATEGA_* updated' + (wantPro ? ', AI_ACCESS_POLICY=pro' : ''));
console.log('Also set the same keys in the Vercel project env.');
console.log('Probe: npm run check:billing');
console.log('Webhook: https://www.repdraft.xyz/api/billing/webhook/platega');
