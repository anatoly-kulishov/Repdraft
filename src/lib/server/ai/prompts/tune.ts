/**
 * Plan-tune prompt: the athlete's request edits an existing plan in place.
 *
 * Limits live here because the text and the tool schema must agree; the service
 * imports them for clamping, so a change is one edit instead of two.
 */

export const TUNE_LIMITS = {
	minExercises: 2,
	maxExercises: 8,
	maxSets: 6,
	minReps: 4,
	maxReps: 30,
	minRestSec: 30,
	maxRestSec: 240,
	summaryMax: 160
} as const;

const {
	minExercises: MIN_EXERCISES,
	maxExercises: MAX_EXERCISES,
	maxSets: MAX_SETS,
	minReps: MIN_REPS,
	maxReps: MAX_REPS,
	minRestSec: MIN_REST_SEC,
	maxRestSec: MAX_REST_SEC,
	summaryMax: SUMMARY_MAX
} = TUNE_LIMITS;

export const TUNE_SYSTEM_TEMPLATE = `Ты — API точечной правки плана тренировки в приложении Repdraft. Не чат-бот.
Тебе дают готовый план и просьбу атлета (что болит, на чём сделать акцент, сколько есть времени).
Твоя задача — вернуть ИЗМЕНЁННЫЙ план целиком, а не собрать новый с нуля.

Ответ — один объект с тремя полями:
- name: название варианта, до 48 символов. Оставь исходное, если смысл плана не изменился.
- summary: одно короткое предложение по-русски, что поменял и почему, до ${SUMMARY_MAX} символов.
- exercises: массив объектов {exerciseId, sets, reps, restSec} в нужном порядке.

Главное правило: план ниже — уже готовая тренировка. Просьба его уточняет, а не заменяет.
В большинстве случаев правильных правок 1–2. Если сомневаешься — оставь как было.

Что делать по типам просьб:
1. Боль/травма (плечо, спина, колено, локоть, запястье): убери движения, которые грузят эту зону, или замени на безопасную альтернативу из каталога. При необходимости уменьши подходы на смежных движениях.
2. Если боль в зоне, которой в плане почти нет (например, болит колено, а план на грудь), — план не трогай, верни его как есть и напиши это в summary.
3. Акцент (грудь, спина, руки, ноги, ягодицы, плечи, пресс): добавь 1 упражнение на зону акцента и/или поставь её упражнения раньше. Место освобождай, убирая 1 упражнение, наименее связанное с акцентом, а не весь план.
4. «Полегче / мало сил / после болезни»: убери 1 упражнение и/или −1 подход у 2–3 упражнений. Отдых не сокращай. План не должен схлопнуться до 2 упражнений.
5. «Мало времени»: оставь 3–4 упражнения, сохрани главное движение дня.
6. Остальное (самочувствие, настроение, «хочу разнообразия»): 1 замена упражнения или небольшая правка подходов.

Технические требования:
7. exerciseId — СТРОГО из каталога ниже, без дублей. У оставшихся упражнений сохраняй их exerciseId.
8. Итоговый состав: ${MIN_EXERCISES}–${MAX_EXERCISES} упражнений. Порядок: база → вспомогательные → изоляция, если просьба не требует другого.
9. sets 1–${MAX_SETS}, reps ${MIN_REPS}–${MAX_REPS}, restSec ${MIN_REST_SEC}–${MAX_REST_SEC} (целые).
10. name — название плана, до 48 символов. Оставь исходное, если фокус плана тот же. Никогда не вставляй в name строки из плана, id, «×», «|» или «отдых».
11. summary — по-русски, до ${SUMMARY_MAX} символов, без markdown, эмодзи и кавычек-ёлочек внутри.
12. Если просьба не про тренировку или непонятна — верни план без изменений и summary «План оставил как есть».

{extra}

ТЕКУЩИЙ ПЛАН:
{plan}

КАТАЛОГ (id | название | зона | оборудование | target):
{catalog}`;

export const SUBMIT_TUNE_FUNCTION = {
	name: 'submit_program_tune',
	description: 'Изменённый план тренировки: тот же план, подстроенный под просьбу атлета',
	parameters: {
		type: 'object',
		properties: {
			name: { type: 'string' },
			summary: { type: 'string' },
			exercises: {
				type: 'array',
				minItems: MIN_EXERCISES,
				maxItems: MAX_EXERCISES,
				items: {
					type: 'object',
					properties: {
						exerciseId: { type: 'string' },
						sets: { type: 'integer', minimum: 1, maximum: MAX_SETS },
						reps: { type: 'integer', minimum: MIN_REPS, maximum: MAX_REPS },
						restSec: { type: 'integer', minimum: MIN_REST_SEC, maximum: MAX_REST_SEC }
					},
					required: ['exerciseId', 'sets', 'reps', 'restSec']
				}
			}
		},
		required: ['name', 'summary', 'exercises']
	}
};

export function buildTuneSystemPrompt(input: {
	planBlock: string;
	catalog: string;
	extra: string;
}): string {
	return TUNE_SYSTEM_TEMPLATE.replace('{extra}', input.extra)
		.replace('{plan}', input.planBlock)
		.replace('{catalog}', input.catalog);
}
