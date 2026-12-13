import type { ProPlan } from '$lib/domain/entitlement';
import {
	billingReturnUrl,
	plategaAmount,
	resolvePlategaConfig,
	type PlategaConfig
} from './config';

const PAYLOAD_PREFIX = 'repdraft_pro';

export type PlategaTransaction = {
	transactionId?: string;
	id?: string;
	status?: string;
	url?: string;
	redirect?: string;
	paymentDetails?: { amount?: number | string; currency?: string } | string;
	amount?: number | string;
	currency?: string;
	payload?: string;
};

export type PlategaCallback = {
	id?: string;
	amount?: number;
	currency?: string;
	status?: string;
	paymentMethod?: number;
	payload?: string;
};

function authHeaders(cfg: PlategaConfig): Record<string, string> {
	return {
		'Content-Type': 'application/json',
		Accept: 'application/json',
		'X-MerchantId': cfg.merchantId,
		'X-Secret': cfg.secret
	};
}

async function plategaFetch(
	cfg: PlategaConfig,
	path: string,
	init: { method: string; body?: unknown }
): Promise<{ status: number; json: unknown }> {
	const res = await fetch(`${cfg.apiBase}${path}`, {
		method: init.method,
		headers: authHeaders(cfg),
		body: init.body !== undefined ? JSON.stringify(init.body) : undefined
	});
	const text = await res.text();
	let json: unknown = null;
	try {
		json = text ? JSON.parse(text) : null;
	} catch {
		json = { raw: text.slice(0, 400) };
	}
	return { status: res.status, json };
}

/**
 * Real buyer email for Platega metadata (chargebacks / refunds).
 * No synthetic addresses: bank moderation expects a contactable email.
 */
export function plategaBuyerEmail(email?: string | null): string | null {
	const trimmed = (email ?? '').trim().toLowerCase();
	if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
	if (trimmed.endsWith('@repdraft.xyz')) return null;
	return trimmed;
}

export function encodePlategaPayload(userId: string, plan: ProPlan): string {
	return `${PAYLOAD_PREFIX}:${userId}:${plan}`;
}

export function decodePlategaPayload(payload: string | null | undefined): {
	userId: string | null;
	plan: ProPlan | null;
} {
	if (!payload || typeof payload !== 'string') return { userId: null, plan: null };
	const parts = payload.trim().split(':');
	if (parts.length < 3 || parts[0] !== PAYLOAD_PREFIX) return { userId: null, plan: null };
	const userId = parts[1]?.trim() || null;
	const planRaw = parts[2]?.trim();
	const plan = planRaw === 'monthly' || planRaw === 'yearly' ? planRaw : null;
	return { userId, plan };
}

function amountNumber(value: string): number {
	return Number.parseFloat(value);
}

function transactionAmount(tx: PlategaTransaction): { amount: number | null; currency: string } {
	if (tx.paymentDetails && typeof tx.paymentDetails === 'object') {
		const raw = tx.paymentDetails.amount;
		const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''));
		return {
			amount: Number.isFinite(n) ? n : null,
			currency: String(tx.paymentDetails.currency || tx.currency || '').toUpperCase()
		};
	}
	const raw = tx.amount;
	const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''));
	return {
		amount: Number.isFinite(n) ? n : null,
		currency: String(tx.currency || '').toUpperCase()
	};
}

/**
 * Create a Platega payment link (method picker on their hosted form).
 * Docs: POST /v2/transaction/process
 */
export async function createPlategaCheckout(opts: {
	userId: string;
	email?: string | null;
	plan: ProPlan;
}): Promise<{ url: string; paymentId: string }> {
	const cfg = resolvePlategaConfig();
	if (!cfg) throw new Error('billing.unavailable');

	const amountStr = plategaAmount(cfg, opts.plan);
	const amount = amountNumber(amountStr);
	if (!Number.isFinite(amount) || amount <= 0) {
		throw new Error('billing.invalidAmount');
	}

	const buyerEmail = plategaBuyerEmail(opts.email);
	if (!buyerEmail) {
		throw new Error('billing.needEmail');
	}

	const { status, json } = await plategaFetch(cfg, '/v2/transaction/process', {
		method: 'POST',
		body: {
			paymentDetails: {
				amount,
				currency: cfg.currency
			},
			description: `Repdraft Pro (${opts.plan})`,
			return: billingReturnUrl('success'),
			failedUrl: billingReturnUrl('cancel'),
			payload: encodePlategaPayload(opts.userId, opts.plan),
			metadata: {
				userId: opts.userId,
				user_email: buyerEmail,
				product: 'repdraft_pro',
				plan: opts.plan
			}
		}
	});

	if (status < 200 || status >= 300) {
		throw new Error(`Platega payment create failed (${status})`);
	}
	const tx = json as PlategaTransaction;
	const paymentId = tx.transactionId || tx.id;
	const url = tx.redirect || tx.url;
	if (!paymentId || !url) {
		throw new Error('Platega payment missing redirect url');
	}
	return { url, paymentId };
}

export async function fetchPlategaTransaction(
	transactionId: string
): Promise<PlategaTransaction | null> {
	const cfg = resolvePlategaConfig();
	if (!cfg) return null;
	const { status, json } = await plategaFetch(
		cfg,
		`/transaction/${encodeURIComponent(transactionId)}`,
		{ method: 'GET' }
	);
	if (status < 200 || status >= 300) return null;
	return json as PlategaTransaction;
}

export function verifyPlategaCallbackHeaders(request: Request): boolean {
	const cfg = resolvePlategaConfig();
	if (!cfg) return false;
	const merchantId = (request.headers.get('X-MerchantId') || '').trim();
	const secret = (request.headers.get('X-Secret') || '').trim();
	return merchantId === cfg.merchantId && secret === cfg.secret;
}

export function parsePlategaCallback(body: unknown): PlategaCallback | null {
	if (!body || typeof body !== 'object') return null;
	const raw = body as PlategaCallback;
	if (!raw.id || typeof raw.id !== 'string') return null;
	if (!raw.status || typeof raw.status !== 'string') return null;
	return raw;
}

export function plategaPaymentMatchesPlan(
	cfg: PlategaConfig,
	plan: ProPlan,
	paidAmount: number | null,
	paidCurrency: string
): boolean {
	const expected = amountNumber(plategaAmount(cfg, plan));
	if (!Number.isFinite(expected) || paidAmount === null) return false;
	if (Math.abs(paidAmount - expected) > 0.01) return false;
	const cur = (paidCurrency || '').toUpperCase();
	if (cur && cur !== cfg.currency.toUpperCase()) return false;
	return true;
}

export function plategaVerifiedAmount(tx: PlategaTransaction): {
	amount: number | null;
	currency: string;
} {
	return transactionAmount(tx);
}
