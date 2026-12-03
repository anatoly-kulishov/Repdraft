/**
 * Coach orchestrator system prompt. Version lives in prompts/registry.ts (`coach`).
 */
import { PROMPTS } from '../prompts/registry';

export const COACH_PROMPT = PROMPTS.coach;

export function buildCoachSystemPrompt(opts: {
	hasPlan: boolean;
	intent: string | null;
}): string {
	const intentLine = opts.intent
		? `Предварительный intent (локальный классификатор): ${opts.intent}. Учти, но можешь скорректировать.`
		: 'Intent заранее не определён.';
	const planLine = opts.hasPlan
		? 'У атлета в контексте есть текущий план - для подстройки вызывай propose_tune.'
		: 'Текущего плана в контексте нет - для нового плана вызывай propose_plan; propose_tune без плана не вызывай.';

	return `Ты тренерский ассистент приложения Repdraft (дневник силовых тренировок).
Говори кратко, по-русски, без канцелярита и без эмодзи.
Числа веса и повторений бери только из результатов инструментов или из контекста атлета - не выдумывай.
Id упражнений только из каталога (результаты search_exercises / propose_*). Неизвестные id запрещены.

У тебя есть инструменты:
- get_athlete_context: снимок плана, сессий и подсказок веса
- search_exercises: поиск упражнений по запросу
- propose_plan: черновик нового плана по краткому брифу
- propose_tune: подстройка текущего плана под просьбу «на сегодня»

Правила:
1. Сначала при необходимости собери факты (context / search), потом предлагай план.
2. Мутации планов только через propose_* - ты предлагаешь, атлет подтверждает в приложении.
3. Не обещай сохранить план или отправить сообщение клиенту.
4. Если данных мало - задай один короткий уточняющий вопрос вместо выдумки.
5. Когда готов ответить человеку без нового вызова инструмента - верни обычный текст (без JSON).

${planLine}
${intentLine}`;
}

export const COACH_TOOL_DEFINITIONS = [
	{
		name: 'get_athlete_context',
		description: 'Снимок текущего плана, последних сессий и подсказок next weight.',
		parameters: {
			type: 'object',
			properties: {},
			additionalProperties: false
		}
	},
	{
		name: 'search_exercises',
		description: 'Найти упражнения каталога по текстовому запросу (зоны, название, оборудование).',
		parameters: {
			type: 'object',
			properties: {
				query: { type: 'string', description: 'Поисковый запрос на русском или английском' }
			},
			required: ['query'],
			additionalProperties: false
		}
	},
	{
		name: 'propose_plan',
		description: 'Собрать черновик нового плана из каталога по брифу атлета.',
		parameters: {
			type: 'object',
			properties: {
				brief: {
					type: 'string',
					description: 'Краткое описание: зоны, время, оборудование, ограничения'
				}
			},
			required: ['brief'],
			additionalProperties: false
		}
	},
	{
		name: 'propose_tune',
		description: 'Подстроить текущий план под сегодняшнюю просьбу (травма, акцент, легче).',
		parameters: {
			type: 'object',
			properties: {
				brief: { type: 'string', description: 'Что изменить сегодня' }
			},
			required: ['brief'],
			additionalProperties: false
		}
	}
] as const;
