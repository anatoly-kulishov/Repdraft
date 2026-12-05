import type { AppLocale } from '../i18n/locale';

/** Live / sheet technique cue preview length (full list stays on the exercise card). */
export const TECHNIQUE_STEPS_PREVIEW_CAP = 5;

type InstructionSource = {
	instruction_steps?: Record<string, string[] | undefined> | null;
	instructions?: Record<string, string | undefined> | null;
};

function cleanSteps(list: readonly string[]): string[] {
	return list.map((s) => s.trim()).filter(Boolean);
}

/**
 * Locale → ru → en for step arrays, then plain `instructions` text split by newlines.
 * Shared by web Live/detail and RN technique sheet / exercise card.
 */
export function stepsFromExerciseLocale(
	source: InstructionSource | null | undefined,
	locale: AppLocale
): string[] {
	if (!source) return [];
	const map = source.instruction_steps;
	for (const key of [locale, 'ru', 'en'] as const) {
		const list = map?.[key];
		if (Array.isArray(list) && list.length) return cleanSteps(list);
	}
	const instr =
		source.instructions?.[locale] ||
		source.instructions?.en ||
		source.instructions?.ru;
	if (typeof instr === 'string' && instr.trim()) {
		return cleanSteps(instr.split(/\n+/));
	}
	return [];
}

/** Trim empty lines and cap for sheet / Live preview. */
export function pickTechniquePreviewSteps(
	steps: readonly string[] | null | undefined,
	cap = TECHNIQUE_STEPS_PREVIEW_CAP
): string[] {
	if (!steps?.length || cap <= 0) return [];
	return cleanSteps(steps).slice(0, cap);
}

/** Steps for a sheet: locale resolution + preview cap in one call. */
export function techniquePreviewStepsForLocale(
	source: InstructionSource | null | undefined,
	locale: AppLocale,
	cap = TECHNIQUE_STEPS_PREVIEW_CAP
): string[] {
	return pickTechniquePreviewSteps(stepsFromExerciseLocale(source, locale), cap);
}

export function runTechniquePreviewSelfCheck(): void {
	if (pickTechniquePreviewSteps([' a ', '', 'b', 'c'], 2).join('|') !== 'a|b') {
		throw new Error('pickTechniquePreviewSteps trim/cap failed');
	}
	if (pickTechniquePreviewSteps(null).length !== 0) {
		throw new Error('pickTechniquePreviewSteps null failed');
	}
	if (TECHNIQUE_STEPS_PREVIEW_CAP < 1) {
		throw new Error('TECHNIQUE_STEPS_PREVIEW_CAP invalid');
	}
	const enSteps = { instruction_steps: { en: [' Stand ', 'Press'] } };
	if (stepsFromExerciseLocale(enSteps, 'ru').join('|') !== 'Stand|Press') {
		throw new Error('stepsFromExerciseLocale should fall back to en steps');
	}
	if (stepsFromExerciseLocale(enSteps, 'en').join('|') !== 'Stand|Press') {
		throw new Error('stepsFromExerciseLocale en steps failed');
	}
	const onlyInstr = { instructions: { ru: 'раз\nдва' } };
	if (stepsFromExerciseLocale(onlyInstr, 'ru').join('|') !== 'раз|два') {
		throw new Error('stepsFromExerciseLocale instructions fallback failed');
	}
	if (techniquePreviewStepsForLocale(enSteps, 'en', 1).join('|') !== 'Stand') {
		throw new Error('techniquePreviewStepsForLocale cap failed');
	}
}
