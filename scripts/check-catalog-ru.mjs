/**
 * Cheap RU catalog quality gate: name heuristics + instruction calques.
 * Runs on `static/data/exercises.index.json` + `data/exercises.full.json`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(import.meta.url);
const root = join(dirname(here), '..');

/* JS `\b` is ASCII-only - use space/end guards for Cyrillic titles. */
const GEN_START =
	/^(Шеи|Ног|Рук|Спины|Плеч|Груди|Бедер|Бёдер|Икр|Предплечий|Ягодиц|Трицепса|Бицепса|Квадрицепса|Дельт|Запястий|Голени|Пресса|Позвоночника|Аддуктора|Грушевидной|Широчайших)(?=\s|$)/;
const GENDER =
	/(?:^|[\s(])(боковой|задний|передний|верхний|нижний|узкий|обратный|наклонный|поочерёдный|молотковый)\s+(растяжка|тяга|сгибание|разгибание|разведение|скручивание|подтягивания)(?=\s|$|[),.;])/i;
const POS_FIRST = /^(На полу|На наклонной|На фитболе|В наклоне)\s+/i;
const ODD_ONE = /(Горизонтальный|Наклонный|Вертикальный) одной(?=\s|$)/;
const STRETCH_OK =
	/^(Растяжка|Динамическая растяжка|Лучшая растяжка|Боковая растяжка|Круговая растяжка)(?=\s|$|[«"])/;
const INSTR_CALQUE =
	/кабельн|шкив|D-рукоят|кросс-тренн|проповедник|стабильность мяч|тросов\w* машин|правильную форму|глядя на машин/i;

function loadJson(rel) {
	return JSON.parse(readFileSync(join(root, rel), 'utf8'));
}

export function checkCatalogRu() {
	const index = loadJson('static/data/exercises.index.json');
	const full = loadJson('data/exercises.full.json');
	const problems = [];

	for (const ex of index) {
		const ru = ex.name_ru || '';
		const id = ex.id;
		if (!ru) {
			problems.push(`${id}: missing name_ru`);
			continue;
		}
		if (GEN_START.test(ru)) problems.push(`${id}: gen-start «${ru}»`);
		if (GENDER.test(ru)) problems.push(`${id}: gender «${ru}»`);
		if (POS_FIRST.test(ru)) problems.push(`${id}: pos-first «${ru}»`);
		if (ODD_ONE.test(ru)) problems.push(`${id}: odd-one «${ru}»`);
		if (/растяж/i.test(ru) && !STRETCH_OK.test(ru)) {
			problems.push(`${id}: stretch-buried «${ru}»`);
		}
	}

	for (const ex of full) {
		const steps = ex.instruction_steps?.ru;
		if (!Array.isArray(steps) || steps.length === 0) {
			problems.push(`${ex.id}: missing instruction_steps.ru`);
			continue;
		}
		const text = steps.join('\n');
		const hit = text.match(INSTR_CALQUE);
		if (hit) problems.push(`${ex.id}: instr calque «${hit[0]}»`);
	}

	return problems;
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
	const problems = checkCatalogRu();
	if (problems.length) {
		console.error(`catalog RU check failed (${problems.length}):`);
		for (const p of problems.slice(0, 40)) console.error(`  ${p}`);
		if (problems.length > 40) console.error(`  … +${problems.length - 40} more`);
		process.exit(1);
	}
	console.log('✓ catalog RU self-check');
}
