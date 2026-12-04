/**
 * Keep `--sticky-actions-h` in sync with the real Live sticky bar height.
 * CSS `:has()` tokens stay as fallback before the first measure / after unmount.
 *
 * Keyboard open without Finish: leave the 0px override from `app.html`.
 * Keyboard + Finish (`--end`): write the measured height so weight/reps clear the bar.
 */
export function attachLiveStickyHeight(stickyEl: HTMLElement): () => void {
	if (typeof document === 'undefined' || typeof ResizeObserver === 'undefined') {
		return () => {};
	}

	const body = document.body;
	const root = document.documentElement;
	let frame = 0;

	const sync = () => {
		if (frame) cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			frame = 0;
			if (!stickyEl.isConnected) return;
			const keyboard = root.hasAttribute('data-keyboard-open');
			const end = stickyEl.classList.contains('live-sticky-actions--end');
			if (keyboard && !end) {
				/* app.html owns --sticky-actions-h: 0px while logging mid-session. */
				return;
			}
			const h = Math.ceil(stickyEl.getBoundingClientRect().height);
			if (h < 1) return;
			body.style.setProperty('--sticky-actions-h', `${h}px`);
		});
	};

	sync();
	const ro = new ResizeObserver(sync);
	ro.observe(stickyEl);
	const mo = new MutationObserver(sync);
	mo.observe(root, { attributes: true, attributeFilter: ['data-keyboard-open'] });
	mo.observe(stickyEl, { attributes: true, attributeFilter: ['class'] });
	window.addEventListener('resize', sync);
	window.visualViewport?.addEventListener('resize', sync);

	return () => {
		if (frame) cancelAnimationFrame(frame);
		ro.disconnect();
		mo.disconnect();
		window.removeEventListener('resize', sync);
		window.visualViewport?.removeEventListener('resize', sync);
		queueMicrotask(() => {
			if (!document.querySelector('.live-sticky-actions')) {
				body.style.removeProperty('--sticky-actions-h');
			}
		});
	};
}
