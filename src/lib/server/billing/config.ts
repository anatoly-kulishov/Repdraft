import { env as privateEnv } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import type { BillingProvider, ProPlan } from '$lib/domain/entitlement';
import { isBillingProvider, isProPlan } from '$lib/domain/entitlement';

function trim(v: string | undefined): string {
	return (v ?? '').trim();
}

export function siteUrl(): string {
	return (
		trim(publicEnv.PUBLIC_SITE_URL) ||
		trim(publicEnv.PUBLIC_WEB_ORIGIN) ||
		'https://www.repdraft.xyz'
	).replace(/\/$/, '');
}

export function billingReturnUrl(result: 'success' | 'cancel'): string {
	return `${siteUrl()}/auth/pro?billing=${result}`;
}

export function defaultBillingProvider(): BillingProvider {
	const raw = trim(privateEnv.BILLING_DEFAULT_PROVIDER).toLowerCase();
	return isBillingProvider(raw) ? raw : 'platega';
}

export type PlategaConfig = {
	merchantId: string;
	secret: string;
	apiBase: string;
	amountMonthly: string;
	amountYearly: string;
	currency: string;
};

export function resolvePlategaConfig(): PlategaConfig | null {
	const merchantId = trim(privateEnv.PLATEGA_MERCHANT_ID);
	const secret = trim(privateEnv.PLATEGA_SECRET);
	if (!merchantId || !secret) return null;
	const apiBase = (
		trim(privateEnv.PLATEGA_API_BASE) || 'https://api.payplatform.cc'
	).replace(/\/$/, '');
	return {
		merchantId,
		secret,
		apiBase,
		amountMonthly: trim(privateEnv.PLATEGA_AMOUNT_MONTHLY) || '149.00',
		amountYearly: trim(privateEnv.PLATEGA_AMOUNT_YEARLY) || '1490.00',
		currency: trim(privateEnv.PLATEGA_CURRENCY) || 'RUB'
	};
}

export function plategaAmount(cfg: PlategaConfig, plan: ProPlan): string {
	return plan === 'monthly' ? cfg.amountMonthly : cfg.amountYearly;
}

/** Legacy YooKassa config (webhook only; checkout is Platega). */
export type YooKassaConfig = {
	shopId: string;
	secretKey: string;
	amountMonthly: string;
	amountYearly: string;
	currency: string;
};

export function resolveYooKassaConfig(): YooKassaConfig | null {
	const shopId = trim(privateEnv.YOOKASSA_SHOP_ID);
	const secretKey = trim(privateEnv.YOOKASSA_SECRET_KEY);
	if (!shopId || !secretKey) return null;
	return {
		shopId,
		secretKey,
		amountMonthly: trim(privateEnv.YOOKASSA_AMOUNT_MONTHLY) || '149.00',
		amountYearly: trim(privateEnv.YOOKASSA_AMOUNT_YEARLY) || '1490.00',
		currency: trim(privateEnv.YOOKASSA_CURRENCY) || 'RUB'
	};
}

export function yooKassaAmount(cfg: YooKassaConfig, plan: ProPlan): string {
	return plan === 'monthly' ? cfg.amountMonthly : cfg.amountYearly;
}

/** Legacy Stripe config (portal/webhook for existing subs). */
export type StripeConfig = {
	secretKey: string;
	webhookSecret: string;
	priceMonthly: string;
	priceYearly: string;
};

export function resolveStripeConfig(): StripeConfig | null {
	const secretKey = trim(privateEnv.STRIPE_SECRET_KEY);
	const webhookSecret = trim(privateEnv.STRIPE_WEBHOOK_SECRET);
	const priceMonthly = trim(privateEnv.STRIPE_PRICE_MONTHLY);
	const priceYearly = trim(privateEnv.STRIPE_PRICE_YEARLY);
	if (!secretKey || !priceMonthly || !priceYearly) return null;
	return { secretKey, webhookSecret, priceMonthly, priceYearly };
}

export function stripePriceId(cfg: StripeConfig, plan: ProPlan): string {
	return plan === 'monthly' ? cfg.priceMonthly : cfg.priceYearly;
}

/**
 * Display prices before checkout. Shown even when merchant keys are missing
 * so the purchase path (tariff + price + Pay) stays visible for bank moderation.
 */
export function billingPrices(): {
	monthly: string;
	yearly: string;
	currency: string;
} {
	const cfg = resolvePlategaConfig();
	if (cfg) {
		return {
			monthly: cfg.amountMonthly,
			yearly: cfg.amountYearly,
			currency: cfg.currency
		};
	}
	const monthly = trim(privateEnv.PLATEGA_AMOUNT_MONTHLY) || '149.00';
	const yearly = trim(privateEnv.PLATEGA_AMOUNT_YEARLY) || '1490.00';
	const currency = (trim(privateEnv.PLATEGA_CURRENCY) || 'RUB').toUpperCase();
	return { monthly, yearly, currency };
}

export function billingAvailability(): {
	platega: boolean;
	yookassa: boolean;
	stripe: boolean;
	defaultProvider: BillingProvider;
} {
	return {
		platega: resolvePlategaConfig() !== null,
		yookassa: false,
		stripe: false,
		defaultProvider: 'platega'
	};
}

/** New checkouts always go through Platega when configured. */
export function resolveCheckoutProvider(
	_requested: unknown
): { provider: 'platega' } | { error: 'unavailable' | 'invalid_provider' } {
	if (resolvePlategaConfig()) return { provider: 'platega' };
	return { error: 'unavailable' };
}

export function parseCheckoutPlan(value: unknown): ProPlan | null {
	return isProPlan(value) ? value : null;
}
