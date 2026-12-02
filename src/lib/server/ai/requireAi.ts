/**
 * Server gate for the AI endpoints (text plan / tune and program recognition).
 *
 * The decision itself lives in `domain/aiAccess` - this module only resolves the
 * inputs: policy flag, verified user, entitlement (when the policy is `pro`).
 */
import { env as privateEnv } from '$env/dynamic/private';
import { aiGate, isAiPolicy, type AiPolicy } from '$lib/domain/aiAccess';
import type { AiTier } from '$lib/server/ai/aiDailyQuota';
import { requireUser } from '$lib/server/auth/requireUser';
import { userHasPro } from '$lib/server/billing/requirePro';
import type { SupabaseClient, User } from '@supabase/supabase-js';

export type AiGateOk = { ok: true; userId: string | null; tier: AiTier };
export type AiGateFail = {
	ok: false;
	status: 401 | 403 | 503;
	code: 'auth' | 'pro' | 'unavailable';
	errorKey: string;
};

/**
 * `AI_ACCESS_POLICY` - `open` | `auth` | `pro`, default `auth`.
 * An unknown value falls back to the safe authenticated default.
 */
export function aiPolicy(): AiPolicy {
	const raw = (privateEnv.AI_ACCESS_POLICY ?? '').trim().toLowerCase();
	return isAiPolicy(raw) ? raw : 'auth';
}

export async function requireAi(request: Request): Promise<AiGateOk | AiGateFail> {
	const policy = aiPolicy();
	const gate = await requireUser(request);
	// 401 proves the cloud env exists; 503 means Supabase creds are missing.
	const cloudReady = gate.ok || gate.status === 401;
	/* Entitlement decides the quota tier under `auth`; under `pro` it also gates. */
	const pro = gate.ok ? await userHasPro(gate.admin, gate.user) : false;
	const tier: AiTier = policy === 'open' || pro ? 'pro' : 'free';

	switch (aiGate({ policy, cloudReady, signedIn: gate.ok, pro })) {
		case 'ok':
			return { ok: true, userId: gate.ok ? gate.user.id : null, tier };
		case 'unavailable':
			return { ok: false, status: 503, code: 'unavailable', errorKey: 'errors.cloudOff' };
		case 'need_auth':
			return { ok: false, status: 401, code: 'auth', errorKey: 'ai.needAuth' };
		case 'need_pro':
			return { ok: false, status: 403, code: 'pro', errorKey: 'ai.proRequired' };
	}
}

export type AiUserAccess = { allowed: boolean; tier: AiTier; pro: boolean };

/**
 * Recognition is per-account (quota lives on the user id), so it always needs a
 * session; the policy then decides whether an entitlement is also required, and
 * the entitlement (not the policy) decides the quota tier.
 */
export async function aiUserAccess(admin: SupabaseClient, user: User): Promise<AiUserAccess> {
	const policy = aiPolicy();
	const pro = await userHasPro(admin, user);
	return {
		allowed: policy !== 'pro' || pro,
		tier: policy === 'open' || pro ? 'pro' : 'free',
		pro
	};
}
