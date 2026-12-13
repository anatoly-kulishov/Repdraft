import { dev } from '$app/environment';
import type { Handle } from '@sveltejs/kit';
import { runAiDailyQuotaSelfCheck } from '$lib/server/ai/aiDailyQuota';
import { runAlternatesSelfCheck, isEnglishPath } from '$lib/seo/alternates';
import { CANONICAL_SITE_ORIGIN } from '$lib/seo/site';

/* Quota math breaks silently (off-by-one, refund drift), so probe at dev boot.
 * Never let an unhandled rejection take down `vite dev` (durable store leftovers
 * used to crash here); log and keep serving. */
if (dev) {
	void runAiDailyQuotaSelfCheck().catch((err) => {
		console.error('aiDailyQuota self-check failed', err);
	});
	runAlternatesSelfCheck();
}

/** Apex of the public site (Vercel / DNS may also redirect apex → www). */
const CANONICAL_APEX = 'repdraft.xyz';

/** Expiring .ru zone: every host redirects to www.repdraft.xyz until DNS is gone. */
const LEGACY_HOSTS = new Set(['repdraft.ru', 'www.repdraft.ru']);

/**
 * Paths that must return 200 on apex without a 308 (Yandex favicon probe).
 * Keep in sync with static search icons / SEO files.
 */
const APEX_PASSTHROUGH =
	/^\/(favicon\.ico|favicon-\d+x\d+\.png|apple-touch-icon(?:-precomposed)?-v3\.png|robots\.txt|sitemap\.xml|yandex_[a-f0-9]+\.html)$/i;

/** Path + query for redirects. `url.search` throws during prerender. */
function redirectTarget(url: URL, origin: string): URL {
	let search = '';
	try {
		search = url.search;
	} catch {
		search = '';
	}
	return new URL(`${url.pathname}${search}`, origin);
}

/**
 * Drop deep `modulepreload` for `/chunks/*` so RF networks open fewer >16KB
 * parallel fetches. Entry + route nodes stay; chunks load via the import graph.
 */
function trimModulePreloads(html: string): string {
	return html.replace(
		/<link\s+rel="modulepreload"[^>]*href="[^"]*\/_app\/immutable\/chunks\/[^"]*"[^>]*>\s*/gi,
		''
	);
}

function transformHtml(html: string, english: boolean): string {
	let next = trimModulePreloads(html);
	if (english) next = next.replace('<html lang="ru">', '<html lang="en">');
	return next;
}

/**
 * Apex → www for the public domain, plus full cutover of the legacy zone.
 * Favicon Content-Type is set in `src/routes/favicon.ico/+server.ts` (static
 * ICO via mrmime ships empty and Yandex keeps a 1×1 stub).
 */
export const handle: Handle = async ({ event, resolve }) => {
	const host = event.url.hostname.toLowerCase();
	const redirectLegacy = LEGACY_HOSTS.has(host);
	const redirectApex =
		host === CANONICAL_APEX && !APEX_PASSTHROUGH.test(event.url.pathname);

	if (redirectLegacy || redirectApex) {
		return Response.redirect(redirectTarget(event.url, CANONICAL_SITE_ORIGIN), 308);
	}

	const english = isEnglishPath(event.url.pathname);
	return resolve(event, {
		transformPageChunk: ({ html }) => transformHtml(html, english)
	});
};
