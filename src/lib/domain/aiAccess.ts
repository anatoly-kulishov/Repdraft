/**
 * Who may spend AI tokens. Pure decision, shared by the server gate and the
 * screens that render a sign-in / Pro wall, so policy and UI cannot drift.
 *
 * Default is `auth`: any signed-in account may use AI, billing is not checked.
 * That keeps a free tap closed (a guest is one env var away from burning tokens)
 * without selling a subscription before the product proves it.
 *
 * - `open`  - no identity required (self-host / local Ollama, no billing).
 * - `auth`  - a verified session is enough; the daily quota is the brake.
 * - `pro`   - a paid entitlement is required on top of the session.
 */
export type AiPolicy = 'open' | 'auth' | 'pro';
export type AiGate = 'ok' | 'need_auth' | 'need_pro' | 'unavailable';

export type AiGateInput = {
	/** Policy switch: `AI_ACCESS_POLICY` (`open` / `auth` / `pro`), default `auth`. */
	policy: AiPolicy;
	/** Supabase service role present, so a session / entitlement can actually be checked. */
	cloudReady: boolean;
	signedIn: boolean;
	pro: boolean;
};

/**
 * Order matters: `open` needs nothing; `auth` and `pro` need a verifiable
 * session, so without cloud the honest answer is "unavailable" rather than a
 * silent free pass.
 */
export function aiGate(input: AiGateInput): AiGate {
	if (input.policy === 'open') return 'ok';
	if (!input.cloudReady) return 'unavailable';
	if (!input.signedIn) return 'need_auth';
	if (input.policy === 'pro' && !input.pro) return 'need_pro';
	return 'ok';
}

export function isAiPolicy(value: unknown): value is AiPolicy {
	return value === 'open' || value === 'auth' || value === 'pro';
}

export function runAiAccessSelfCheck(): void {
	const base: AiGateInput = {
		policy: 'auth',
		cloudReady: true,
		signedIn: true,
		pro: false
	};

	// Default policy: a signed-in free user passes, a guest is asked to sign in.
	if (aiGate(base) !== 'ok') throw new Error('ai gate: auth policy must accept a signed-in user');
	if (aiGate({ ...base, signedIn: false }) !== 'need_auth') {
		throw new Error('ai gate: auth policy must ask a guest to sign in');
	}
	// Paid policy: pro on top of auth.
	if (aiGate({ ...base, policy: 'pro' }) !== 'need_pro') {
		throw new Error('ai gate: pro policy must ask a free user for Pro');
	}
	if (aiGate({ ...base, policy: 'pro', pro: true }) !== 'ok') {
		throw new Error('ai gate: a Pro user must pass');
	}
	if (aiGate({ ...base, policy: 'pro', signedIn: false }) !== 'need_auth') {
		throw new Error('ai gate: a guest must sign in before Pro');
	}
	// Without cloud nobody can be verified, in either authenticated policy.
	for (const policy of ['auth', 'pro'] as const) {
		if (aiGate({ ...base, policy, cloudReady: false }) !== 'unavailable') {
			throw new Error(`ai gate: ${policy} policy cannot verify without cloud`);
		}
	}
	// Self-host: open to everyone, the per-key quota is the only brake.
	for (const input of [
		{ ...base, policy: 'open' as const, signedIn: false },
		{ ...base, policy: 'open' as const, cloudReady: false, signedIn: false }
	]) {
		if (aiGate(input) !== 'ok') throw new Error('ai gate: open policy must stay open');
	}
}
