import { loadExerciseIndex } from '../../catalog';
import { retrieve } from '../../retrieve';
import type { CoachToolResult } from '../types';

export async function runSearchExercises(query: string): Promise<CoachToolResult> {
	const index = loadExerciseIndex();
	const result = await retrieve(query, index, { topK: 12 });
	const items = result.exercises.slice(0, 12).map((ex) => ({
		exerciseId: ex.id,
		name: ex.name_ru || ex.name,
		bodyPart: ex.body_part,
		equipment: ex.equipment,
		target: ex.target
	}));
	return {
		name: 'search_exercises',
		ok: true,
		data: {
			mode: result.mode,
			count: items.length,
			items
		}
	};
}
