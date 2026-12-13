import { expect, test } from '@playwright/test';
import { gotoApp, seedLocalStorage } from '../helpers/app';

/**
 * Morning queue: signals become a draft the coach sends themselves.
 * The point of the test is the trust boundary as much as the cards — copying a
 * draft is the only "send" the app offers, and handling a card quiets it.
 */
test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const DAY = 86_400_000;

function session(
	id: string,
	daysAgo: number,
	opts: { weightKg: number; planName: string; skipped?: boolean }
) {
	const started = new Date(Date.now() - daysAgo * DAY);
	/* Midnight, not 09:00: the queue counts whole days, and a fixture that lands
	   later than "now" in the day reads as N-1 before 09:00 UTC. */
	started.setUTCHours(0, 0, 0, 0);
	return {
		id,
		planId: null,
		planName: opts.planName,
		startedAt: started.toISOString(),
		finishedAt: new Date(started.getTime() + 55 * 60_000).toISOString(),
		exercises: [
			{
				exerciseId: '0025',
				targetSets: 3,
				targetReps: 8,
				restSec: 90,
				skipped: opts.skipped,
				sets: [0, 1, 2].map(() => ({
					weightKg: opts.weightKg,
					reps: 8,
					completed: !opts.skipped,
					kind: 'work'
				}))
			}
		]
	};
}

function link(n: number) {
	const at = new Date(Date.now() - 40 * DAY).toISOString();
	return {
		id: `demo-link-${n}`,
		coachUserId: 'local-coach',
		clientUserId: `demo-client-${n}`,
		status: 'active',
		createdAt: at,
		updatedAt: at
	};
}

/** Preview coach state: churn risk, a newcomer who never trained, a stalled bench. */
const COACH_STATE = {
	version: 1,
	inviteCode: 'ABCD2345',
	clients: [
		{
			link: link(1),
			displayName: 'Анна К.',
			sessions: [12, 15, 18, 21].map((d, i) =>
				session(`a${i}`, d, { weightKg: 40 + i * 2.5, planName: 'Push' })
			)
		},
		{ link: link(2), displayName: 'Илья В.', sessions: [] },
		{
			link: link(3),
			displayName: 'Марина С.',
			sessions: [1, 3, 5, 7, 9].map((d, i) =>
				session(`m${i}`, d, { weightKg: 60, planName: 'Push' })
			)
		}
	]
};

test('coach queue: churn risk leads, draft is ready, nothing is sent automatically', async ({
	page
}) => {
	await seedLocalStorage(page, { 'repdraft:coach-preview': COACH_STATE });
	await gotoApp(page, '/clients');

	const queue = page.locator('.coach-queue-block');
	await expect(queue).toContainText('Очередь на сегодня');
	await expect(queue).toContainText('3 в очереди');
	// Trust boundary is stated on the screen, not buried in docs.
	await expect(queue).toContainText('приложение готовит текст и ничего не рассылает само');

	const items = queue.locator('.coach-queue-item');
	await expect(items).toHaveCount(3);

	// Silence is the first thing a coach acts on.
	await expect(items.nth(0)).toContainText('Анна К.');
	await expect(items.nth(0)).toContainText('Риск уйти: 12 дн. без тренировок');
	await expect(items.nth(0).locator('.coach-queue-title--risk')).toHaveCount(1);

	await expect(items.nth(1)).toContainText('Илья В.');
	await expect(items.nth(1)).toContainText('Подключение без первой тренировки');

	// A stalled lift becomes a concrete next load inside the draft.
	await expect(items.nth(2)).toContainText('Марина С.');
	await expect(items.nth(2)).toContainText('Пора добавить вес');
	await expect(items.nth(2).locator('.coach-queue-draft')).toContainText('60 кг');
	await expect(items.nth(2).locator('.coach-queue-draft')).toContainText('62.5 кг');

	// Copying a draft = handled today: the card rests instead of nagging.
	await items.nth(0).getByRole('button', { name: 'Скопировать' }).click();
	await expect(items).toHaveCount(2);
	await expect(page.locator('.coach-queue-block')).toContainText('2 в очереди');
	const stored = await page.evaluate(() => localStorage.getItem('repdraft:coach-queue'));
	expect(stored).toContain('demo-client-1:idle');

	// Parking a card until tomorrow works the same way.
	await items.nth(0).getByRole('button', { name: 'Скрыть до завтра' }).click();
	await expect(items).toHaveCount(1);
	const parked = await page.evaluate(() => localStorage.getItem('repdraft:coach-queue'));
	expect(parked).toContain('demo-client-2:newcomer');
});
