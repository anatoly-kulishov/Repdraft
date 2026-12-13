import { env as privateEnv } from '$env/dynamic/private';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function turnstileSecretConfigured(): boolean {
	return Boolean((privateEnv.TURNSTILE_SECRET_KEY ?? '').trim());
}

/**
 * Verify a Cloudflare Turnstile token. When the secret is unset (local / e2e),
 * verification is skipped so the form still works without captcha.
 */
export async function verifyTurnstileToken(
	token: string | null | undefined,
	remoteip?: string | null
): Promise<boolean> {
	const secret = (privateEnv.TURNSTILE_SECRET_KEY ?? '').trim();
	if (!secret) return true;

	const trimmed = (token ?? '').trim();
	if (!trimmed) return false;

	const body = new URLSearchParams();
	body.set('secret', secret);
	body.set('response', trimmed);
	const ip = (remoteip ?? '').trim();
	if (ip && ip !== 'unknown') body.set('remoteip', ip);

	try {
		const res = await fetch(SITEVERIFY, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body
		});
		if (!res.ok) return false;
		const json = (await res.json()) as { success?: boolean };
		return json.success === true;
	} catch {
		return false;
	}
}
