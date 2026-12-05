import { FAVICON_ICO } from '$lib/assets/brand/faviconIco.generated';
import type { RequestHandler } from './$types';

/** Classic ICO with an explicit type. Static + mrmime leaves Content-Type empty. */
export const GET: RequestHandler = async () =>
	new Response(FAVICON_ICO, {
		headers: {
			'Content-Type': 'image/x-icon',
			'Cache-Control': 'public, max-age=86400'
		}
	});
