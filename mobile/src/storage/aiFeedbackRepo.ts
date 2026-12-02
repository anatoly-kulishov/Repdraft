/**
 * RN mirror of the web feedback store: same key, same event shape, so a later
 * migration can replay both clients into one table.
 */
import {
	appendFeedback,
	normalizeFeedback,
	readFeedbackList,
	type AiFeedbackEvent,
	type AiFeedbackVerdict
} from '@repdraft/domain/aiFeedback';
import { aiFeedbackEndpoint } from '../catalog/mediaUrl';
import { aiAuthHeaders } from '../auth/accountApi';
import { kvGet, kvSet } from './kv';

const KEY = 'repdraft:ai-feedback:v1';

async function readAll(): Promise<AiFeedbackEvent[]> {
	return readFeedbackList(await kvGet(KEY));
}

export const aiFeedbackRepo = {
	async all(): Promise<AiFeedbackEvent[]> {
		return readAll();
	},
	async submit(input: {
		traceId: string;
		promptId: string;
		verdict: AiFeedbackVerdict | null;
		kept?: boolean | null;
	}): Promise<void> {
		const event = normalizeFeedback({
			traceId: input.traceId,
			promptId: input.promptId,
			verdict: input.verdict,
			kept: input.kept ?? null
		});
		if (!event) return;
		await kvSet(KEY, JSON.stringify(appendFeedback(await readAll(), event)));
		try {
			await fetch(aiFeedbackEndpoint(), {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json',
					...(await aiAuthHeaders())
				},
				body: JSON.stringify(event)
			});
		} catch {
			/* offline: the local copy is enough */
		}
	}
};
