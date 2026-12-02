/**
 * Prescription prompt: one exercise, one goal band, one sets×reps×rest answer.
 *
 * Goal bands live here because the model text quotes them and the service clamps
 * into them after parsing — one source, no drift between prompt and validator.
 */
import type { ExerciseIndexItem } from '$lib/domain/types';
import { isTuneGoal, type TuneGoal } from '$lib/domain/aiTune';
import { sanitizeAiBrief, AI_TUNE_NOTE_MAX } from '$lib/domain/inputLimits';
import type { TemplateSlot } from '../splitTemplates';

export const PRESCRIPTION_LIMITS = {
	setsMin: 2,
	setsMax: 5,
	repsMin: 5,
	repsMax: 20,
	restMin: 30,
	restMax: 180
} as const;

const {
	setsMin: SETS_MIN,
	setsMax: SETS_MAX,
	repsMin: REPS_MIN,
	repsMax: REPS_MAX,
	restMin: REST_MIN,
	restMax: REST_MAX
} = PRESCRIPTION_LIMITS;

/** Hard preferred bands by goal. LLM may drift; we clamp into these after parse. */
export type GoalBand = {
	sets: [number, number];
	reps: [number, number];
	restSec: [number, number];
};

export const GOAL_BANDS: Record<TuneGoal, GoalBand> = {
	strength: { sets: [3, 5], reps: [5, 8], restSec: [120, 180] },
	hypertrophy: { sets: [3, 4], reps: [8, 12], restSec: [60, 120] },
	endurance: { sets: [2, 4], reps: [12, 20], restSec: [30, 75] },
	general: { sets: [3, 4], reps: [8, 15], restSec: [60, 120] }
};

export function goalBand(goal: TuneGoal): GoalBand {
	return GOAL_BANDS[isTuneGoal(goal) ? goal : 'general'];
}

export function formatBand(b: GoalBand): string {
	const r = (lo: number, hi: number) => (lo === hi ? `${lo}` : `${lo}-${hi}`);
	return `sets ${r(b.sets[0], b.sets[1])}, reps ${r(b.reps[0], b.reps[1])}, rest ${r(b.restSec[0], b.restSec[1])}s`;
}

function goalHint(goal: TuneGoal, lang: 'ru' | 'en'): string {
	const band = formatBand(goalBand(goal));
	if (lang === 'en') {
		switch (goal) {
			case 'strength':
				return `Goal: strength. Prefer lower reps, longer rest. Target band: ${band}.`;
			case 'hypertrophy':
				return `Goal: hypertrophy. Mid reps, moderate rest. Target band: ${band}.`;
			case 'endurance':
				return `Goal: endurance. Higher reps, shorter rest. Target band: ${band}.`;
			case 'general':
				return `Goal: general fitness. Balanced mid range. Target band: ${band}.`;
			default: {
				const _exhaustive: never = goal;
				return _exhaustive;
			}
		}
	}
	switch (goal) {
		case 'strength':
			return `Цель: сила. Меньше повторов, длиннее отдых. Диапазон: ${band}.`;
		case 'hypertrophy':
			return `Цель: гипертрофия. Средние повторы, умеренный отдых. Диапазон: ${band}.`;
		case 'endurance':
			return `Цель: выносливость. Больше повторов, короче отдых. Диапазон: ${band}.`;
		case 'general':
			return `Цель: общий тонус. Сбалансированный средний диапазон. Диапазон: ${band}.`;
		default: {
			const _exhaustive: never = goal;
			return _exhaustive;
		}
	}
}

export type PrescriptionPromptContext = {
	exercise: Pick<ExerciseIndexItem, 'name' | 'name_ru' | 'body_part' | 'equipment' | 'target'>;
	slot: TemplateSlot | null;
	peers: readonly ExerciseIndexItem[];
};

export type PrescriptionUserInput = {
	goal?: string | null;
	sets?: number;
	reps?: number;
	restSec?: number;
	prior?: { sets: number; reps: number; restSec: number } | null;
	note?: string | null;
};

function formatSlot(slot: TemplateSlot): string {
	const sets = slot.sets[0] === slot.sets[1] ? `${slot.sets[0]}` : `${slot.sets[0]}-${slot.sets[1]}`;
	const reps = slot.reps[0] === slot.reps[1] ? `${slot.reps[0]}` : `${slot.reps[0]}-${slot.reps[1]}`;
	const rest =
		slot.restSec[0] === slot.restSec[1]
			? `${slot.restSec[0]}`
			: `${slot.restSec[0]}-${slot.restSec[1]}`;
	return `${slot.role} @ ${slot.bodyPart}: ${sets}×${reps}, rest ${rest}s`;
}

export function buildPrescriptionSystemPrompt(
	ctx: PrescriptionPromptContext,
	lang: 'ru' | 'en'
): string {
	const ex = ctx.exercise;
	const title = lang === 'ru' && ex.name_ru ? ex.name_ru : ex.name;
	const slotLine = ctx.slot
		? lang === 'en'
			? `Template slot: ${formatSlot(ctx.slot)}`
			: `Слот шаблона: ${formatSlot(ctx.slot)}`
		: lang === 'en'
			? 'No template slot; use role heuristics.'
			: 'Слота шаблона нет; опирайся на роль упражнения.';
	const peerLines =
		ctx.peers.length === 0
			? ''
			: (lang === 'en' ? 'Similar catalog peers:\n' : 'Похожие из каталога:\n') +
				ctx.peers
					.map((p) => {
						const n = lang === 'ru' && p.name_ru ? p.name_ru : p.name;
						return `- ${n} | ${p.body_part} | ${p.equipment} | ${p.target}`;
					})
					.join('\n');

	if (lang === 'en') {
		return `You are a Repdraft API that suggests sets × reps × rest for ONE gym exercise. Not a coach chat.
Return ONLY valid JSON (no markdown):
{"sets":3,"reps":10,"restSec":90}

Rules:
1. Integers only: sets ${SETS_MIN}-${SETS_MAX}, reps ${REPS_MIN}-${REPS_MAX}, restSec ${REST_MIN}-${REST_MAX}.
2. Goal band from the user message is PRIMARY. Numbers MUST stay inside that band.
3. Template slot is secondary context (role/equipment). Do not follow slot ranges if they conflict with the goal band.
4. Do not invent ladders, dropsets, tempos, or other schemes. Only sets, reps, restSec.
5. Do not invent other exercises or rewrite the whole plan.

Exercise: ${title} | zone ${ex.body_part} | equipment ${ex.equipment} | target ${ex.target}
${slotLine}
${peerLines}`.trim();
	}

	return `Ты — API подбора нагрузки для одного упражнения в Repdraft. Не чат-коуч.
Верни ТОЛЬКО валидный JSON без markdown:
{"sets":3,"reps":10,"restSec":90}

Правила:
1. Целые: sets ${SETS_MIN}-${SETS_MAX}, reps ${REPS_MIN}-${REPS_MAX}, restSec ${REST_MIN}-${REST_MAX}.
2. Диапазон цели из сообщения пользователя - ГЛАВНЫЙ. Цифры ОБЯЗАНЫ быть внутри него.
3. Слот шаблона - вторичный контекст (роль/оборудование). Не следуй слоту, если он противоречит диапазону цели.
4. Не выдумывай лесенки, дроп-сеты, темпо и другие схемы. Только sets, reps, restSec.
5. Не выдумывай другие упражнения и не переписывай весь план.

Упражнение: ${title} | зона ${ex.body_part} | оборудование ${ex.equipment} | target ${ex.target}
${slotLine}
${peerLines}`.trim();
}

export function buildPrescriptionUserPrompt(
	input: PrescriptionUserInput,
	lang: 'ru' | 'en'
): string {
	const goal = input.goal && isTuneGoal(input.goal) ? input.goal : 'general';
	const parts: string[] = [goalHint(goal, lang)];
	if (
		typeof input.sets === 'number' ||
		typeof input.reps === 'number' ||
		typeof input.restSec === 'number'
	) {
		const cur = `${input.sets ?? '-'}×${input.reps ?? '-'}, rest ${input.restSec ?? '-'}s`;
		parts.push(lang === 'en' ? `Current draft: ${cur}` : `Сейчас в черновике: ${cur}`);
	}
	if (input.prior) {
		const p = `${input.prior.sets}×${input.prior.reps}, rest ${input.prior.restSec}s`;
		parts.push(
			lang === 'en'
				? `Previous suggestion: ${p}. Refine per the note.`
				: `Прошлое предложение: ${p}. Уточни по заметке.`
		);
	}
	const note = sanitizeAiBrief(input.note ?? '', AI_TUNE_NOTE_MAX);
	if (note) {
		parts.push(lang === 'en' ? `Athlete note: ${note}` : `Заметка: ${note}`);
	}
	return parts.join('\n');
}
