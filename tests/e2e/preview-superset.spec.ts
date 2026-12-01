import { expect, test } from '@playwright/test';
import { gotoApp, seedLocalStorage } from '../helpers/app';

const at = new Date(Date.now() - 3_600_000).toISOString();

/** One superset: a single exercise, then two pick-one pairs, then a solo row. */
const plan = {
	id: 'plan-superset',
	name: 'E2E суперсет',
	createdAt: at,
	updatedAt: at,
	exercises: [
		{ exerciseId: '0585', sets: 4, reps: 12, restSec: 0, groupId: 'g1' },
		{ exerciseId: '0586', sets: 4, reps: 12, restSec: 0, groupId: 'g1', altGroupId: 'o1' },
		{ exerciseId: '0599', sets: 4, reps: 12, restSec: 90, groupId: 'g1', altGroupId: 'o1' },
		{ exerciseId: '0002', sets: 3, reps: 10, restSec: 90 }
	]
};

test('superset with alternatives reads as one block with pick-one steps', async ({ page }) => {
	await seedLocalStorage(page, { 'repdraft:plans': [plan] });
	await gotoApp(page, '/workouts/plan-superset');

	const block = page.locator('.workout-preview-block.is-superset');
	await expect(block).toHaveCount(1);
	await expect(block.locator('.workout-preview-block-badge')).toHaveText('Суперсет');
	// Rounds live in the header, not repeated on every row.
	await expect(block.locator('.workout-preview-block-meta')).toHaveText('4 круга');

	// Two sequential steps: the single exercise and the pick-one pair.
	await expect(block.locator('.workout-preview-step')).toHaveCount(2);
	await expect(block.locator('.workout-preview-step-num')).toHaveText(['1', '2']);

	const alternatives = block.locator('.workout-preview-alts');
	await expect(alternatives).toHaveCount(1);
	await expect(alternatives.locator('.workout-preview-alts-head')).toContainText('Альтернативы');
	await expect(alternatives.locator('.workout-preview-alts-head')).toContainText('1 из 2');
	await expect(alternatives.locator('.workout-preview-or-divider')).toHaveText('или');
	await expect(alternatives.locator('.workout-preview-row')).toHaveCount(2);

	// The row after the superset is still its own card.
	await expect(page.locator('.workout-preview-block')).toHaveCount(1);
	await expect(page.locator('.workout-preview-item')).toHaveCount(1);
});
