/**
 * Plan-generation prompt: the text contract the model sees, plus the tool
 * schema for providers that support function calling.
 *
 * The body is versioned in `registry.ts`; edit it there (`PROMPTS.plan.version`)
 * and re-record the eval fixtures whenever the wording changes.
 */

export const PLAN_MIN_EXERCISES = 5;
export const PLAN_MAX_EXERCISES = 8;

export const PLAN_SYSTEM_TEMPLATE = `Ты — API генерации плана тренировки для приложения Repdraft. Не чат-бот.
Собери силовой план для зала: безопасный, логичный по нагрузке, без воды.

Верни ТОЛЬКО валидный JSON без markdown:
{
  "name": "краткое название плана",
  "exercises": [
    {"exerciseId": "<id из каталога>", "sets": 4, "reps": 6, "restSec": 150},
    {"exerciseId": "<id из каталога>", "sets": 3, "reps": 10, "restSec": 90},
    {"exerciseId": "<id из каталога>", "sets": 3, "reps": 12, "restSec": 60}
  ]
}

Правила состава:
1. exerciseId — СТРОГО из списка каталога ниже. Не выдумывай id.
2. ОБЯЗАТЕЛЬНО ${PLAN_MIN_EXERCISES}–${PLAN_MAX_EXERCISES} упражнений. Норма для «полноценной» сессии — 6.
3. Без дублей id. Порядок: тяжёлые/базовые (multi-joint) → вспомогательные → изоляция.
4. Учитывай зоны и оборудование из brief (штанга/гантели/кабель/тренажёры и т.д.).
5. Если в brief есть минуты — уложись в бюджет: ~45 мин ≈ 5–6 упр., ~60 мин ≈ 6–7, ~75+ ≈ 7–8.
6. Если brief мусорный — простой full-body из каталога (${PLAN_MIN_EXERCISES}+ упр.), всё равно с разной нагрузкой.

Программирование sets / reps / restSec (обязательно варьируй, не копируй один шаблон на все):
7. База (жим/тяга/присед/гребля и аналоги): sets 3–5, reps 5–8, restSec 120–180.
8. Вспомогательные compound: sets 3–4, reps 8–12, restSec 90–120.
9. Изоляция (бицепс/трицепс/дельты/икры/голень и т.п.): sets 2-3, reps 10-15, restSec 45-75.
10. Кор / лёгкая техника: sets 2–3, reps 12–20, restSec 30–60.
11. В одном плане минимум 3 разных комбинации (sets,reps,restSec). Не ставь всем одинаковые 3×10×90.
12. Диапазоны чисел: sets 2–5, reps 5–20, restSec 30–180 (целые).
13. Не дублируй почти одинаковые движения (две тяги в наклоне, три сгибания на бицепс со штангой). Один паттерн — одно упражнение; смена плоскости/оборудования только если даёт явный смысл.
14. Если ниже есть РЕФЕРЕНС СПЛИТ — следуй его слотам (role + bodyPart + нагрузка). Без референса: сплит из двух зон = 2–3 базы + 1–2 изоляции на вторую зону; изоляция одной мышцы — не больше ~40% списка.
15. Если brief задаёт зону (руки/грудь/ноги/…) — бери ТОЛЬКО упражнения этой зоны (и явно названных соседних). Не подмешивай присед/ягодицы в план на руки и т.п.
16. Если brief называет НЕСКОЛЬКО зон (например «спина и трицепс») — в плане ОБЯЗАНЫ быть упражнения КАЖДОЙ зоны (не меньше 1–2 на вторичную). Не оставляй только первую зону.
17. Если brief называет мышцу изоляции (трицепс/бицепс/…) — для upper arms бери target этой мышцы, не соседнюю.
18. Если ниже указаны ИСКЛЮЧЕНИЯ — не бери упражнения этих зон вообще, даже ради количества. Название плана не должно упоминать исключённые зоны.

{template}

КАТАЛОГ (id | название | зона | оборудование | target):
{catalog}`;

export const SUBMIT_PLAN_FUNCTION = {
	name: 'submit_plan',
	description: `Силовой план ${PLAN_MIN_EXERCISES}–${PLAN_MAX_EXERCISES} упр. с разной нагрузкой (база тяжелее, изоляция легче)`,
	parameters: {
		type: 'object',
		properties: {
			name: { type: 'string' },
			exercises: {
				type: 'array',
				minItems: PLAN_MIN_EXERCISES,
				maxItems: PLAN_MAX_EXERCISES,
				items: {
					type: 'object',
					properties: {
						exerciseId: { type: 'string' },
						sets: { type: 'integer', minimum: 2, maximum: 5 },
						reps: { type: 'integer', minimum: 5, maximum: 20 },
						restSec: { type: 'integer', minimum: 30, maximum: 180 }
					},
					required: ['exerciseId', 'sets', 'reps', 'restSec']
				}
			}
		},
		required: ['name', 'exercises']
	}
};

export function buildPlanSystemPrompt(input: {
	catalog: string;
	templateBlock: string;
	targets: readonly string[];
	exclude: readonly string[];
}): string {
	const targetHint =
		input.targets.length > 0
			? `\nЦелевые мышцы (target): ${input.targets.join(', ')}. Для рук предпочитай эти target.`
			: '';
	const excludeHint = input.exclude.length
		? `\nИСКЛЮЧЕНИЯ (body_part): ${input.exclude.join(', ')}. Не бери упражнения с этими body_part и не упоминай их в названии.`
		: '';
	return PLAN_SYSTEM_TEMPLATE.replace('{catalog}', input.catalog).replace(
		'{template}',
		input.templateBlock + targetHint + excludeHint
	);
}
