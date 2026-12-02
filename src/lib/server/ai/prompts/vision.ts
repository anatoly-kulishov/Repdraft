/**
 * Vision prompt: read a paper program off a photo, verbatim names, no invention.
 * The tool schema is part of the contract — keep it next to the text.
 */

export const VISION_SYSTEM_PROMPT = `Ты — API распознавания программы тренировки с фото бумажного листа для приложения Repdraft.
Не чат-бот. Не придумывай упражнения, которых нет на фото.

Верни только то, что видно на листе:
- name: короткое название программы или дня (или "Программа", если заголовка нет)
- exercises: список { name, sets, reps, restSec? }
  - name — дословно как написано (язык листа)
  - sets / reps — числа с листа; если диапазон (8-12) — бери верхнее
  - restSec — только если указан отдых в секундах/минутах (минуты × 60)

Если на фото нет программы упражнений — верни пустой exercises.`;

export const VISION_USER_PROMPT = 'Распознай программу на фото и вызови submit_program.';

export const SUBMIT_PROGRAM_FUNCTION = {
	name: 'submit_program',
	description: 'Распознанная силовая программа с листа: названия как написано, подходы и повторы',
	parameters: {
		type: 'object',
		properties: {
			name: { type: 'string', description: 'Краткое название программы или дня' },
			exercises: {
				type: 'array',
				minItems: 1,
				maxItems: 40,
				items: {
					type: 'object',
					properties: {
						name: { type: 'string', description: 'Название упражнения как на листе' },
						sets: { type: 'integer', minimum: 1, maximum: 99 },
						reps: { type: 'integer', minimum: 1, maximum: 999 },
						restSec: { type: 'integer', minimum: 0, maximum: 999 }
					},
					required: ['name', 'sets', 'reps']
				}
			}
		},
		required: ['name', 'exercises']
	}
};
