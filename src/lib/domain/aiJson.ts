/**
 * Model-output parsing with an explicit, observable repair step.
 *
 * Models break JSON in boring, repeated ways: markdown fences, a sentence
 * before the object, a trailing comma, typographic quotes. The old code threw on
 * all of them, which cost the athlete a whole generation. We now repair the
 * known shapes and report `repaired` so traces show how often the prompt itself
 * needs work.
 *
 * Rules: repairs are local and structural. We never invent missing fields and
 * never "fix" values — that is the validator's job, and a validator failure must
 * stay a failure.
 *
 * Lives in the domain (not the server) so the self-check runs without `$env`.
 */

export type JsonPayload = {
	value: unknown;
	repaired: boolean;
};

const FENCE = /^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/;

function withoutFences(text: string): { text: string; changed: boolean } {
	const trimmed = text.trim();
	const fenced = trimmed.match(FENCE);
	if (fenced) return { text: fenced[1].trim(), changed: true };
	// Unterminated fence (truncated stream) — drop the opener.
	if (/^```(?:json|JSON)?\s*/.test(trimmed)) {
		return { text: trimmed.replace(/^```(?:json|JSON)?\s*/, '').trim(), changed: true };
	}
	return { text: trimmed, changed: trimmed !== text };
}

function objectSlice(text: string): { text: string; changed: boolean } {
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start < 0 || end <= start) return { text, changed: false };
	const sliced = text.slice(start, end + 1);
	return { text: sliced, changed: sliced !== text };
}

function normalizeQuotes(text: string): { text: string; changed: boolean } {
	const normalized = text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
	return { text: normalized, changed: normalized !== text };
}

function dropTrailingCommas(text: string): { text: string; changed: boolean } {
	const normalized = text.replace(/,\s*([}\]])/g, '$1');
	return { text: normalized, changed: normalized !== text };
}

/**
 * Parse a model response that should be a JSON object. Throws only when no
 * repair produces valid JSON; `repaired` is true when a repair was needed.
 */
export function readModelJson(raw: unknown): JsonPayload {
	if (typeof raw !== 'string') return { value: raw, repaired: false };

	let text = raw;
	let repaired = false;
	const apply = (step: (input: string) => { text: string; changed: boolean }) => {
		const result = step(text);
		text = result.text;
		if (result.changed) repaired = true;
	};

	try {
		return { value: JSON.parse(text), repaired: false };
	} catch {
		/* fall through to the repair chain */
	}

	apply(withoutFences);
	apply(objectSlice);
	apply(normalizeQuotes);
	apply(dropTrailingCommas);

	return { value: JSON.parse(text), repaired };
}

export function runAiJsonSelfCheck(): void {
	const cases: Array<{ raw: string; repaired: boolean }> = [
		{ raw: '{"a":1}', repaired: false },
		{ raw: '```json\n{"a":1}\n```', repaired: true },
		{ raw: 'Вот план: {"a":1}', repaired: true },
		{ raw: '{"a":1,}', repaired: true },
		{ raw: '{\u201Ca\u201D:1}', repaired: true }
	];
	for (const testCase of cases) {
		const parsed = readModelJson(testCase.raw);
		const value = parsed.value as { a?: number };
		if (value?.a !== 1) throw new Error(`aiJson: ${testCase.raw} did not parse to {a:1}`);
		if (parsed.repaired !== testCase.repaired) {
			throw new Error(`aiJson: repaired flag drifted for ${testCase.raw}`);
		}
	}
	const alreadyObject = readModelJson({ a: 1 });
	if (alreadyObject.repaired || (alreadyObject.value as { a: number }).a !== 1) {
		throw new Error('aiJson: an object payload must pass through untouched');
	}
	let threw = false;
	try {
		readModelJson('no json here');
	} catch {
		threw = true;
	}
	if (!threw) throw new Error('aiJson: unparseable text must throw, not guess');
}
