import type { WorkoutExercise, WorkoutPlan } from './types';
import { newId } from './id';
import { REST_SEC, SETS } from './inputLimits';
import { DEFAULT_REST_SEC } from './workoutDefaults';
import { withUpdated, normalizePlanExercises, applyRoundRest } from './workoutMutate';

export function groupBounds(
	exercises: { groupId?: string | null }[],
	index: number
): { start: number; end: number; groupId: string } | null {
	const item = exercises[index];
	if (!item?.groupId) return null;
	const groupId = item.groupId;
	let start = index;
	let end = index;
	while (start > 0 && exercises[start - 1]?.groupId === groupId) start -= 1;
	while (end < exercises.length - 1 && exercises[end + 1]?.groupId === groupId) end += 1;
	return { start, end, groupId };
}

export function altGroupBounds(
	exercises: { altGroupId?: string | null }[],
	index: number
): { start: number; end: number; altGroupId: string } | null {
	const item = exercises[index];
	if (!item?.altGroupId) return null;
	const altGroupId = item.altGroupId;
	let start = index;
	let end = index;
	while (start > 0 && exercises[start - 1]?.altGroupId === altGroupId) start -= 1;
	while (end < exercises.length - 1 && exercises[end + 1]?.altGroupId === altGroupId) end += 1;
	return { start, end, altGroupId };
}

/** When grouping, include all mates of any selected “or” block. */
function expandSelectionWithAltGroups(plan: WorkoutPlan, exerciseIds: readonly string[]): Set<string> {
	const set = new Set(exerciseIds);
	let grew = true;
	while (grew) {
		grew = false;
		for (const ex of plan.exercises) {
			if (!set.has(ex.exerciseId) || !ex.altGroupId) continue;
			for (const mate of plan.exercises) {
				if (mate.altGroupId === ex.altGroupId && !set.has(mate.exerciseId)) {
					set.add(mate.exerciseId);
					grew = true;
				}
			}
		}
	}
	return set;
}

function sharedGroupIdInSelection(selected: WorkoutExercise[]): string | null {
	const ids = [...new Set(selected.map((ex) => ex.groupId).filter((g): g is string => Boolean(g)))];
	return ids.length === 1 ? ids[0]! : null;
}

/** Contiguous block for reorder: superset or “or” group (2+ members). */
export function blockBounds(
	exercises: { groupId?: string | null; altGroupId?: string | null }[],
	index: number
): { start: number; end: number } | null {
	const gb = groupBounds(exercises, index);
	if (gb && gb.start !== gb.end) return { start: gb.start, end: gb.end };
	const ab = altGroupBounds(exercises, index);
	if (ab && ab.start !== ab.end) return { start: ab.start, end: ab.end };
	return null;
}

export type GroupMemberRole = 'solo' | 'first' | 'middle' | 'last';

export function groupMemberRole(
	exercises: { groupId?: string | null }[],
	index: number
): GroupMemberRole {
	const bounds = groupBounds(exercises, index);
	if (!bounds || bounds.start === bounds.end) return 'solo';
	if (index === bounds.start) return 'first';
	if (index === bounds.end) return 'last';
	return 'middle';
}

export function altGroupMemberRole(
	exercises: { altGroupId?: string | null }[],
	index: number
): GroupMemberRole {
	const bounds = altGroupBounds(exercises, index);
	if (!bounds || bounds.start === bounds.end) return 'solo';
	if (index === bounds.start) return 'first';
	if (index === bounds.end) return 'last';
	return 'middle';
}

/**
 * Display tree for the plan preview. A superset wraps its sequential steps so the
 * screen can draw one frame around them; pick-one (“or”) members nest inside a step
 * instead of looking like separate top-level cards.
 */
export type PlanDisplayStep =
	| { kind: 'exercise'; index: number }
	| { kind: 'alternatives'; indexes: number[] };

export type PlanDisplayBlock =
	| { kind: 'solo'; index: number }
	| { kind: 'pick-one'; indexes: number[] }
	| { kind: 'superset'; indexes: number[]; steps: PlanDisplayStep[] };

function indexRange(start: number, end: number): number[] {
	return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

/** Split one superset run into steps: single exercises and nested “or” groups. */
function supersetSteps(
	exercises: { altGroupId?: string | null }[],
	start: number,
	end: number
): PlanDisplayStep[] {
	const steps: PlanDisplayStep[] = [];
	let i = start;
	while (i <= end) {
		const ab = altGroupBounds(exercises, i);
		if (ab && ab.start === i && ab.end > i && ab.end <= end) {
			steps.push({ kind: 'alternatives', indexes: indexRange(i, ab.end) });
			i = ab.end + 1;
			continue;
		}
		steps.push({ kind: 'exercise', index: i });
		i += 1;
	}
	return steps;
}

export function planDisplayBlocks(
	exercises: { groupId?: string | null; altGroupId?: string | null }[]
): PlanDisplayBlock[] {
	const blocks: PlanDisplayBlock[] = [];
	let i = 0;
	while (i < exercises.length) {
		const gb = groupBounds(exercises, i);
		if (gb && gb.start === i && gb.end > i) {
			blocks.push({
				kind: 'superset',
				indexes: indexRange(i, gb.end),
				steps: supersetSteps(exercises, i, gb.end)
			});
			i = gb.end + 1;
			continue;
		}
		const ab = altGroupBounds(exercises, i);
		if (ab && ab.start === i && ab.end > i) {
			blocks.push({ kind: 'pick-one', indexes: indexRange(i, ab.end) });
			i = ab.end + 1;
			continue;
		}
		blocks.push({ kind: 'solo', index: i });
		i += 1;
	}
	return blocks;
}

/** Snap drag destination so items do not land inside group/or interiors. */
function clampDragMoveIndex(
	exercises: { groupId?: string | null; altGroupId?: string | null }[],
	fromIndex: number,
	toIndex: number
): number {
	const n = exercises.length;
	if (fromIndex < 0 || fromIndex >= n || toIndex < 0 || toIndex >= n) return toIndex;
	if (fromIndex === toIndex) return toIndex;

	const fromBlock = blockBounds(exercises, fromIndex);
	if (fromBlock && toIndex >= fromBlock.start && toIndex <= fromBlock.end) {
		return fromIndex;
	}

	const destBlock = blockBounds(exercises, toIndex);
	if (!destBlock) return toIndex;
	if (toIndex === destBlock.start) return toIndex;

	if (toIndex > destBlock.start && toIndex <= destBlock.end) {
		return fromIndex < toIndex ? destBlock.end : destBlock.start;
	}

	return toIndex;
}

/**
 * Move a single exercise, or the whole contiguous group when the item is grouped.
 * Destination is clamped so a group stays intact.
 */
export function moveExercise(plan: WorkoutPlan, fromIndex: number, toIndex: number): WorkoutPlan {
	const exercises = [...plan.exercises];
	if (
		fromIndex < 0 ||
		toIndex < 0 ||
		fromIndex >= exercises.length ||
		toIndex >= exercises.length
	) {
		return plan;
	}

	toIndex = clampDragMoveIndex(exercises, fromIndex, toIndex);
	if (fromIndex === toIndex) return plan;

	const bounds = blockBounds(exercises, fromIndex);
	if (!bounds) {
		const [item] = exercises.splice(fromIndex, 1);
		exercises.splice(toIndex, 0, item!);
		return withUpdated(plan, normalizePlanExercises(exercises));
	}

	const block = exercises.splice(bounds.start, bounds.end - bounds.start + 1);
	const insertAt = Math.min(
		Math.max(0, toIndex > fromIndex ? toIndex - (block.length - 1) : toIndex),
		exercises.length
	);
	exercises.splice(insertAt, 0, ...block);
	return withUpdated(plan, exercises);
}

/**
 * ↑/↓ semantics:
 * - inside a superset / or-group → reorder within the group
 * - first↑ / last↓ of a group → move the whole block
 * - solo next to a group → jump over the block (do not land in the middle)
 */
export function moveByArrow(
	plan: WorkoutPlan,
	fromIndex: number,
	direction: -1 | 1
): WorkoutPlan {
	const n = plan.exercises.length;
	const toIndex = fromIndex + direction;
	if (fromIndex < 0 || fromIndex >= n || toIndex < 0 || toIndex >= n) return plan;

	const bounds = blockBounds(plan.exercises, fromIndex);
	if (bounds) {
		if (direction < 0 && fromIndex > bounds.start) {
			return moveWithinBlock(plan, fromIndex, fromIndex - 1);
		}
		if (direction > 0 && fromIndex < bounds.end) {
			return moveWithinBlock(plan, fromIndex, fromIndex + 1);
		}
		const dest = direction < 0 ? bounds.start - 1 : bounds.end + 1;
		if (dest < 0 || dest >= n) return plan;
		return moveExercise(plan, fromIndex, dest);
	}

	const neighborBounds = blockBounds(plan.exercises, toIndex);
	if (neighborBounds) {
		const dest = direction < 0 ? neighborBounds.start : neighborBounds.end;
		return moveExercise(plan, fromIndex, dest);
	}
	return moveExercise(plan, fromIndex, toIndex);
}

/** Reorder within a contiguous block (superset reapplies round rest; or-group keeps rest). */
export function moveWithinGroup(plan: WorkoutPlan, fromIndex: number, toIndex: number): WorkoutPlan {
	return moveWithinBlock(plan, fromIndex, toIndex);
}

function moveWithinBlock(plan: WorkoutPlan, fromIndex: number, toIndex: number): WorkoutPlan {
	const bounds = blockBounds(plan.exercises, fromIndex);
	if (!bounds || toIndex < bounds.start || toIndex > bounds.end) return plan;
	const exercises = [...plan.exercises];
	const [item] = exercises.splice(fromIndex, 1);
	exercises.splice(toIndex, 0, item!);
	const nextBounds = blockBounds(exercises, toIndex);
	if (!nextBounds) return withUpdated(plan, exercises);
	const slice = exercises.slice(nextBounds.start, nextBounds.end + 1);
	const members = slice[0]?.groupId ? applyRoundRest(slice) : slice;
	exercises.splice(nextBounds.start, members.length, ...members);
	return withUpdated(plan, exercises);
}

export function formSuperset(plan: WorkoutPlan, exerciseIds: string[]): WorkoutPlan {
	const selectedSet = expandSelectionWithAltGroups(plan, exerciseIds);
	if (selectedSet.size < 2) return plan;

	const selected = plan.exercises.filter((ex) => selectedSet.has(ex.exerciseId));
	if (selected.length < 2) return plan;

	const rest = plan.exercises.filter((ex) => !selectedSet.has(ex.exerciseId));
	const insertAt = Math.min(
		...selected.map((ex) => plan.exercises.findIndex((e) => e.exerciseId === ex.exerciseId))
	);

	const groupId = sharedGroupIdInSelection(selected) ?? newId();
	const sharedSets = selected[0]!.sets;
	const lastRest =
		selected[selected.length - 1]!.restSec > 0
			? selected[selected.length - 1]!.restSec
			: DEFAULT_REST_SEC;

	const grouped = applyRoundRest(
		selected.map((ex, i) => ({
			...ex,
			groupId,
			sets: sharedSets,
			restSec: i === selected.length - 1 ? lastRest : 0
		}))
	);

	const exercises = [...rest];
	exercises.splice(Math.min(insertAt, exercises.length), 0, ...grouped);
	return withUpdated(plan, normalizePlanExercises(exercises));
}

export function dissolveSuperset(plan: WorkoutPlan, groupId: string): WorkoutPlan {
	return withUpdated(
		plan,
		plan.exercises.map((ex) =>
			ex.groupId === groupId
				? {
						...ex,
						groupId: null,
						restSec: ex.restSec > 0 ? ex.restSec : DEFAULT_REST_SEC
					}
				: ex
		)
	);
}

/** Interchangeable alternatives (“or”) — each keeps own sets/rest; live picks one. */
export function formOrGroup(plan: WorkoutPlan, exerciseIds: string[]): WorkoutPlan {
	const unique = [...new Set(exerciseIds)];
	if (unique.length < 2) return plan;

	const selected = unique
		.map((id) => plan.exercises.find((ex) => ex.exerciseId === id))
		.filter((ex): ex is WorkoutExercise => Boolean(ex));
	if (selected.length < 2) return plan;

	const selectedSet = new Set(selected.map((ex) => ex.exerciseId));
	const rest = plan.exercises.filter((ex) => !selectedSet.has(ex.exerciseId));
	const insertAt = Math.min(
		...selected.map((ex) => plan.exercises.findIndex((e) => e.exerciseId === ex.exerciseId))
	);

	const altGroupId = newId();
	const groupId = sharedGroupIdInSelection(selected);
	const grouped = selected.map((ex) => ({
		...ex,
		groupId,
		altGroupId,
		restSec: ex.restSec > 0 ? ex.restSec : DEFAULT_REST_SEC
	}));

	const exercises = [...rest];
	exercises.splice(Math.min(insertAt, exercises.length), 0, ...grouped);
	return withUpdated(plan, normalizePlanExercises(exercises));
}

export function dissolveOrGroup(plan: WorkoutPlan, altGroupId: string): WorkoutPlan {
	return withUpdated(
		plan,
		plan.exercises.map((ex) =>
			ex.altGroupId === altGroupId ? { ...ex, altGroupId: null } : ex
		)
	);
}

/** Turn an “or” block into sequential superset members (do all variants, not pick-one). */
export function convertAltGroupToSuperset(plan: WorkoutPlan, altGroupId: string): WorkoutPlan {
	const ids = plan.exercises
		.filter((ex) => ex.altGroupId === altGroupId)
		.map((ex) => ex.exerciseId);
	if (ids.length < 2) return plan;
	const grouped = formSuperset(plan, ids);
	return withUpdated(
		grouped,
		grouped.exercises.map((ex) =>
			ex.altGroupId === altGroupId ? { ...ex, altGroupId: null } : ex
		)
	);
}

export function updateGroupSets(plan: WorkoutPlan, groupId: string, sets: number): WorkoutPlan {
	const next = Math.min(SETS.max, Math.max(SETS.min, sets));
	return withUpdated(
		plan,
		plan.exercises.map((ex) => {
			if (ex.groupId !== groupId) return ex;
			const { repsScheme: _drop, ...rest } = ex;
			return { ...rest, sets: next };
		})
	);
}

/**
 * Set the same set count on many exercises at once (bulk edit).
 *
 * Superset members share one count: when `groupId` is present, every member of
 * that group is updated once (the first member with the id drives the change).
 * "Or" alternatives are independent exercises, so each is updated individually.
 * Changing sets invalidates any per-set reps scheme, which is cleared — matching
 * the single-exercise behavior in `updateExercise`.
 */
export function updateManySets(
	plan: WorkoutPlan,
	exerciseIds: Iterable<string>,
	sets: number
): WorkoutPlan {
	const target = new Set(exerciseIds);
	const next = Math.min(SETS.max, Math.max(SETS.min, Math.round(sets)));
	const handledGroups = new Set<string>();

	const touched = (ex: WorkoutExercise): boolean => {
		if (!target.has(ex.exerciseId)) return false;
		if (ex.groupId) {
			if (handledGroups.has(ex.groupId)) return false;
			handledGroups.add(ex.groupId);
		}
		return true;
	};

	return withUpdated(
		plan,
		plan.exercises.map((ex) => {
			if (!touched(ex)) return ex;
			const { repsScheme: _drop, ...rest } = ex;
			return { ...rest, sets: next };
		})
	);
}

/** Guard: preview blocks keep one superset frame with nested pick-one steps. */
export function runPlanDisplayBlocksSelfCheck(): void {
	const row = (exerciseId: string, groupId?: string | null, altGroupId?: string | null) => ({
		exerciseId,
		groupId,
		altGroupId
	});

	// The screenshot case: one superset, two of its steps are pick-one pairs.
	const supersetWithAlts = [
		row('a', 'g'),
		row('b', 'g', 'o1'),
		row('c', 'g', 'o1'),
		row('d', 'g', 'o2'),
		row('e', 'g', 'o2'),
		row('f')
	];
	const blocks = planDisplayBlocks(supersetWithAlts);
	if (blocks.length !== 2) throw new Error(`plan display: want 2 blocks, got ${blocks.length}`);
	const [superBlock, soloBlock] = blocks;
	if (superBlock?.kind !== 'superset') throw new Error('plan display: first block must be a superset');
	if (superBlock.steps.length !== 3) {
		throw new Error(`plan display: want 3 superset steps, got ${superBlock.steps.length}`);
	}
	const stepKinds = superBlock.steps.map((step) =>
		step.kind === 'alternatives' ? `or:${step.indexes.join(',')}` : `ex:${step.index}`
	);
	const wantSteps = ['ex:0', 'or:1,2', 'or:3,4'];
	if (stepKinds.join('|') !== wantSteps.join('|')) {
		throw new Error(`plan display: steps ${stepKinds.join('|')}`);
	}
	if (soloBlock?.kind !== 'solo' || soloBlock.index !== 5) {
		throw new Error('plan display: last row must stay solo');
	}

	// Standalone “or” block stays pick-one, next row solo.
	const pickOne = planDisplayBlocks([row('a', null, 'o'), row('b', null, 'o'), row('c')]);
	if (pickOne[0]?.kind !== 'pick-one') throw new Error('plan display: standalone or must be pick-one');
	if (pickOne[1]?.kind !== 'solo') throw new Error('plan display: row after or must stay solo');

	// Superset built from one “or” pair: a single pick-one step, not two steps.
	const pairOnly = planDisplayBlocks([row('a', 'g', 'o'), row('b', 'g', 'o')]);
	const pairBlock = pairOnly[0];
	if (pairOnly.length !== 1 || pairBlock?.kind !== 'superset') {
		throw new Error('plan display: pair-only superset must be one block');
	}
	const pairStep = pairBlock.steps[0];
	if (pairBlock.steps.length !== 1 || pairStep?.kind !== 'alternatives') {
		throw new Error('plan display: pair-only superset must be one alternatives step');
	}
}

export function updateGroupRest(plan: WorkoutPlan, groupId: string, restSec: number): WorkoutPlan {
	const next = Math.min(REST_SEC.max, Math.max(0, restSec));
	const indices = plan.exercises
		.map((ex, i) => (ex.groupId === groupId ? i : -1))
		.filter((i) => i >= 0);
	if (indices.length === 0) return plan;
	const last = indices[indices.length - 1]!;
	return withUpdated(
		plan,
		plan.exercises.map((ex, i) => {
			if (ex.groupId !== groupId) return ex;
			return { ...ex, restSec: i === last ? next : 0 };
		})
	);
}
