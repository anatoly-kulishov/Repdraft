import { browser } from '$app/environment';
import { goto } from '$app/navigation';

const DEPTH_KEY = 'repdraft:in-app-history-depth';

/** Skip depth++ once after fallback `goto(..., { replaceState: true })`. */
let suppressNextIncrement = false;

function readDepth(): number {
	try {
		const n = Number(sessionStorage.getItem(DEPTH_KEY) ?? '0');
		return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
	} catch {
		return 0;
	}
}

function writeDepth(n: number): void {
	try {
		sessionStorage.setItem(DEPTH_KEY, String(Math.max(0, n)));
	} catch {
		/* private mode / blocked storage */
	}
}

/**
 * Keep an in-app history depth so Back does not leave the site when the
 * previous browser entry is Google (or any external referrer).
 * Wire from root `afterNavigate`.
 */
export function trackInAppNavigation(nav: {
	type: string;
	from: unknown;
}): void {
	if (!browser) return;
	if (nav.type === 'popstate') {
		writeDepth(readDepth() - 1);
		return;
	}
	if (suppressNextIncrement) {
		suppressNextIncrement = false;
		return;
	}
	if (nav.from && (nav.type === 'link' || nav.type === 'goto' || nav.type === 'form')) {
		writeDepth(readDepth() + 1);
	}
}

/**
 * Prefer in-app browser history (swipe-back parity) only when we have moved
 * inside Repdraft this session. Otherwise go to `fallbackHref` in-app so SEO
 * landings do not bounce back to the search engine.
 */
export function navigateBack(fallbackHref: string): void {
	if (!browser) {
		void goto(fallbackHref);
		return;
	}
	if (readDepth() > 0) {
		window.history.back();
		return;
	}
	suppressNextIncrement = true;
	void goto(fallbackHref, { replaceState: true });
}
