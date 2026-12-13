import { get } from 'svelte/store';
import { playRestDoneChime, unlockAudioFromGesture } from '$lib/domain/prefs';
import { hapticRestDone } from '$lib/media/haptics';
import { live } from '$lib/stores/live';
import { restHapticEnabled, restSoundEnabled } from '$lib/stores/prefs';

export type LiveRestTicker = {
	stop: () => void;
};

/**
 * Rest expiry + chime only. Display clocks live in LiveElapsedClock / LiveSessionActions
 * so the page tree is not re-rendered every 250ms.
 */
export function startLiveRestTicker(handlers: {
	getRestChimeArmed: () => boolean;
	setRestChimeArmed: (armed: boolean) => void;
	intervalMs?: number;
}): LiveRestTicker {
	const unlockOnce = () => unlockAudioFromGesture();
	window.addEventListener('pointerdown', unlockOnce, { once: true, capture: true });

	const intervalMs = handlers.intervalMs ?? 250;
	const tick = setInterval(() => {
		const now = Date.now();
		const until = get(live).restUntil;
		if (until != null && until <= now) {
			if (handlers.getRestChimeArmed()) {
				if (get(restHapticEnabled)) void hapticRestDone();
				if (get(restSoundEnabled)) playRestDoneChime();
			}
			handlers.setRestChimeArmed(false);
			live.skipRest();
		}
	}, intervalMs);

	return {
		stop: () => {
			clearInterval(tick);
			window.removeEventListener('pointerdown', unlockOnce, { capture: true });
		}
	};
}
