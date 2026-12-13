/**
 * Allow http(s), mailto, hash, and relative paths. Drop other schemes
 * (`javascript:`, `data:`, protocol-relative `//…`, etc.).
 */
export function sanitizeMarkdownHref(raw: string): string | null {
	const href = raw.trim();
	if (!href) return null;
	if (href.startsWith('//')) return null;

	let decoded = href;
	try {
		decoded = decodeURIComponent(href).trim();
	} catch {
		decoded = href;
	}

	const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(decoded)?.[1]?.toLowerCase();
	if (scheme) {
		if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') return href;
		return null;
	}
	return href;
}

export function runMarkdownHrefSelfCheck(): void {
	if (sanitizeMarkdownHref('/catalog/legs') !== '/catalog/legs') {
		throw new Error('sanitizeMarkdownHref relative failed');
	}
	if (sanitizeMarkdownHref('https://www.repdraft.xyz/x') == null) {
		throw new Error('sanitizeMarkdownHref https failed');
	}
	if (sanitizeMarkdownHref('mailto:a@b.c') == null) {
		throw new Error('sanitizeMarkdownHref mailto failed');
	}
	if (sanitizeMarkdownHref('javascript:alert(1)') !== null) {
		throw new Error('sanitizeMarkdownHref should block javascript:');
	}
	if (sanitizeMarkdownHref('data:text/html,x') !== null) {
		throw new Error('sanitizeMarkdownHref should block data:');
	}
	if (sanitizeMarkdownHref('//evil.com') !== null) {
		throw new Error('sanitizeMarkdownHref should block protocol-relative');
	}
	if (sanitizeMarkdownHref('java%73cript:alert(1)') !== null) {
		throw new Error('sanitizeMarkdownHref should block encoded javascript:');
	}
}
