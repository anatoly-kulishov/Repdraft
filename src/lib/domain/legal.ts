/**
 * Legal page typography: split a policy/terms section body into numbered
 * clauses and bullet lists. Copy stays in `messages.ts`; this only decides how
 * it is laid out, so line breaks never leak into the rendered prose.
 */

export type LegalBlock =
	| { kind: 'clause'; number: string; text: string; items: string[] }
	| { kind: 'paragraph'; text: string };

const CLAUSE_RE = /^(\d+(?:\.\d+)+)\.\s+(.*)$/;
const BULLET_RE = /^[·•\-–—]\s*/;

export function parseLegalBody(body: string): LegalBlock[] {
	const blocks = body
		.split(/\n{2,}/)
		.map((block) => block.trim())
		.filter(Boolean);

	const parsed: LegalBlock[] = [];
	for (const block of blocks) {
		const lines = block
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean);
		const first = lines[0] ?? '';
		const match = first.match(CLAUSE_RE);
		if (!match) {
			parsed.push({ kind: 'paragraph', text: lines.join(' ') });
			continue;
		}
		parsed.push({
			kind: 'clause',
			number: match[1],
			text: match[2],
			items: lines.slice(1).map((line) => line.replace(BULLET_RE, ''))
		});
	}
	return parsed;
}

/** «Дата публикации: 13 декабря 2026 г.» -> label + value, so the date carries weight. */
export function splitLegalMeta(text: string): { label: string; value: string } | null {
	const index = text.indexOf(':');
	if (index <= 0 || index >= text.length - 1) return null;
	const label = text.slice(0, index).trim();
	const value = text.slice(index + 1).trim();
	return label && value ? { label, value } : null;
}

export type LegalTextPart = { text: string; href: string | null };

/** URLs and emails in legal copy stay tappable; punctuation stays outside the link. */
const LINK_RE =
	/(https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)»]|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

export function linkifyLegal(text: string): LegalTextPart[] {
	const parts: LegalTextPart[] = [];
	let last = 0;
	for (const match of text.matchAll(LINK_RE)) {
		const index = match.index ?? 0;
		if (index > last) parts.push({ text: text.slice(last, index), href: null });
		const value = match[0];
		parts.push({
			text: value,
			href: value.startsWith('http') ? value : `mailto:${value}`
		});
		last = index + value.length;
	}
	if (last < text.length) parts.push({ text: text.slice(last), href: null });
	return parts;
}

export function runLegalSelfCheck(): void {
	const blocks = parseLegalBody('2.1. Типы данных:\n· идентификаторы;\n· техника.\n\nВводный абзац.');
	if (blocks.length !== 2) throw new Error('parseLegalBody: expected 2 blocks');
	const [clause, paragraph] = blocks;
	if (clause.kind !== 'clause' || clause.number !== '2.1') {
		throw new Error('parseLegalBody: clause number lost');
	}
	if (clause.text !== 'Типы данных:') throw new Error('parseLegalBody: clause text lost');
	if (clause.items.length !== 2 || clause.items[0] !== 'идентификаторы;') {
		throw new Error('parseLegalBody: bullet list lost');
	}
	if (paragraph.kind !== 'paragraph' || paragraph.text !== 'Вводный абзац.') {
		throw new Error('parseLegalBody: paragraph lost');
	}

	const linked = linkifyLegal('Почта: a@b.co, сайт https://www.repdraft.xyz/x.');
	if (linked[1].href !== 'mailto:a@b.co') throw new Error('linkifyLegal: email not linked');
	if (linked[3].href !== 'https://www.repdraft.xyz/x') throw new Error('linkifyLegal: url not linked');
	if (linked[linked.length - 1].text !== '.') throw new Error('linkifyLegal: trailing dot in link');

	const meta = splitLegalMeta('Дата публикации: 13 декабря 2026 г.');
	if (meta?.label !== 'Дата публикации' || meta.value !== '13 декабря 2026 г.') {
		throw new Error('splitLegalMeta: ru label/value');
	}
	const en = splitLegalMeta('Published: 13 December 2026.');
	if (en?.label !== 'Published' || en.value !== '13 December 2026.') {
		throw new Error('splitLegalMeta: en label/value');
	}
	if (splitLegalMeta('Без двоеточия') !== null) throw new Error('splitLegalMeta: no-op guard');
}
