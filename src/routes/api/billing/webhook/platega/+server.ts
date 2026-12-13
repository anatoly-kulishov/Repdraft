import { getSupabaseAdmin } from '$lib/server/supabase/admin';
import { plategaAmount, resolvePlategaConfig } from '$lib/server/billing/config';
import {
	decodePlategaPayload,
	fetchPlategaTransaction,
	parsePlategaCallback,
	plategaPaymentMatchesPlan,
	plategaVerifiedAmount,
	verifyPlategaCallbackHeaders
} from '$lib/server/billing/platega';
import {
	grantStackedPeriodEnd,
	loadEntitlementRow,
	upsertEntitlement
} from '$lib/server/billing/syncEntitlement';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Platega callback endpoint.
 * Cabinet → Settings → Callback URLs → https://www.repdraft.xyz/api/billing/webhook/platega
 * Auth: X-MerchantId + X-Secret. Never trust body alone: re-fetch the transaction.
 */
export const POST: RequestHandler = async ({ request }) => {
	const admin = getSupabaseAdmin();
	const cfg = resolvePlategaConfig();
	if (!admin || !cfg) {
		return json({ error: 'unavailable' }, { status: 503 });
	}

	if (!verifyPlategaCallbackHeaders(request)) {
		return json({ error: 'unauthorized' }, { status: 401 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'invalid' }, { status: 400 });
	}

	const parsed = parsePlategaCallback(body);
	if (!parsed?.id) {
		return json({ error: 'invalid' }, { status: 400 });
	}

	/* Only CONFIRMED grants Pro; other statuses ack with 200 so retries stop. */
	if (parsed.status !== 'CONFIRMED') {
		return json({ ok: true, ignored: parsed.status });
	}

	const verified = await fetchPlategaTransaction(parsed.id);
	if (!verified) {
		console.error('platega webhook: transaction fetch failed', parsed.id);
		return json({ error: 'verify_failed' }, { status: 502 });
	}

	const verifiedStatus = (verified.status || '').toUpperCase();
	if (verifiedStatus && verifiedStatus !== 'CONFIRMED') {
		return json({ ok: true, ignored: 'not_confirmed', status: verifiedStatus });
	}

	const fromPayload = decodePlategaPayload(parsed.payload || verified.payload);
	const userId = fromPayload.userId;
	const plan = fromPayload.plan;
	if (!userId || !plan) {
		console.error('platega webhook: missing payload', parsed.id);
		return json({ error: 'missing_metadata' }, { status: 400 });
	}

	const paid = plategaVerifiedAmount(verified);
	const callbackAmount =
		typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) ? parsed.amount : null;
	const amount = paid.amount ?? callbackAmount;
	const currency = paid.currency || (parsed.currency || '').toUpperCase();
	if (!plategaPaymentMatchesPlan(cfg, plan, amount, currency)) {
		console.error('platega webhook: amount mismatch', {
			id: parsed.id,
			amount,
			expected: plategaAmount(cfg, plan),
			currency
		});
		return json({ error: 'amount_mismatch' }, { status: 400 });
	}

	try {
		const existing = await loadEntitlementRow(admin, userId).catch(() => null);
		/* Idempotent: same transaction must not re-stack on callback retries. */
		if (existing?.providerSubscriptionId === parsed.id) {
			return json({ ok: true, duplicate: true });
		}
		await upsertEntitlement(admin, {
			userId,
			status: 'active',
			plan,
			provider: 'platega',
			providerCustomerId: null,
			providerSubscriptionId: parsed.id,
			currentPeriodEnd: grantStackedPeriodEnd(plan, existing?.currentPeriodEnd)
		});
	} catch (err) {
		console.error('platega webhook upsert', err);
		return json({ error: 'sync_failed' }, { status: 500 });
	}

	return json({ ok: true });
};
