/**
 * Client side of the AI access gate: attach the session token (the server
 * checks identity, not the IP) and read the policy flag for the UI.
 */
import { getSupabase } from '$lib/supabase/client';

export async function aiAccessToken(): Promise<string | null> {
	const supabase = getSupabase();
	if (!supabase) return null;
	try {
		const {
			data: { session }
		} = await supabase.auth.getSession();
		return session?.access_token ?? null;
	} catch {
		return null;
	}
}

/** fetch with `Authorization`, so the AI routes can verify the caller instead of guessing by IP. */
export async function aiFetch(input: string, init: RequestInit = {}): Promise<Response> {
	const token = await aiAccessToken();
	const headers = new Headers(init.headers);
	headers.set('Accept', 'application/json');
	if (token) headers.set('Authorization', `Bearer ${token}`);
	return fetch(input, { ...init, headers });
}

export type AiGateFailureKey = 'ai.needAuth' | 'ai.proRequired' | null;

/** Map a failed AI response to the copy key, or null when it is not a gate. */
export function aiGateFailure(status: number, code?: string): AiGateFailureKey {
	if (code === 'pro' || status === 403) return 'ai.proRequired';
	if (code === 'auth' || status === 401) return 'ai.needAuth';
	return null;
}

/** Mirrors `domain/aiAccess`: who the server will let in. */
export type AiAccess = 'open' | 'auth' | 'pro';

export type AiAvailability = {
	available: boolean;
	provider: string | null;
	/** `open` = no identity; `auth` = signed in is enough; `pro` = paid entitlement. */
	access: AiAccess;
};

function asAccess(value: unknown): AiAccess | null {
	return value === 'open' || value === 'auth' || value === 'pro' ? value : null;
}

/** Public availability + policy. Does not need a session. */
export async function fetchAiAvailability(): Promise<AiAvailability> {
	try {
		const res = await fetch('/api/ai/plan', { headers: { Accept: 'application/json' } });
		const body = (await res.json()) as {
			available?: boolean;
			provider?: string;
			access?: unknown;
			/** Older payloads advertised the paid policy as a boolean. */
			proRequired?: boolean;
		};
		return {
			available: Boolean(body.available),
			provider: body.provider ?? null,
			access: asAccess(body.access) ?? (body.proRequired === true ? 'pro' : 'auth')
		};
	} catch {
		return { available: false, provider: null, access: 'auth' };
	}
}

/** Pro flag for the screen: metadata is instant, the entitlements row wins. */
export async function fetchProAccess(): Promise<boolean | null> {
	const token = await aiAccessToken();
	if (!token) return false;
	try {
		const res = await fetch('/api/billing/status', {
			headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
		});
		if (!res.ok) return null;
		const body = (await res.json()) as { pro?: boolean };
		return typeof body.pro === 'boolean' ? body.pro : null;
	} catch {
		return null;
	}
}

/**
 * `true` when this browser must not see an AI action: provider down, policy
 * needs a session this visitor does not have, or policy needs Pro without it.
 * Entry points use it to hide a button that would only answer 401/403; the
 * server still decides on every call.
 */
export async function aiLocked(): Promise<boolean> {
	const info = await fetchAiAvailability();
	if (!info.available) return true;
	if (info.access === 'open') return false;
	if (!(await aiAccessToken())) return true;
	if (info.access === 'auth') return false;
	return (await fetchProAccess()) !== true;
}
