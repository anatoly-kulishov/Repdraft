/* VisualViewport keyboard lift for sticky chrome. Keep in sync with prior app.html. */
(function () {
	var KEYBOARD_LIFT_PX = 100;
	var focusoutSyncTimers = [];
	/* Grow-only until orientation/pageshow — URL-bar show/hide must not shrink min-height. */
	var appVhFloor = 0;
	function isEditableTarget(el) {
		if (!el || el === document.body || el === document.documentElement) return false;
		var tag = el.tagName;
		if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
		if (el.isContentEditable) return true;
		return false;
	}
	function clearFocusoutSyncTimers() {
		for (var i = 0; i < focusoutSyncTimers.length; i++) {
			window.clearTimeout(focusoutSyncTimers[i]);
		}
		focusoutSyncTimers = [];
	}
	function setKeyboardOpen(open) {
		var root = document.documentElement;
		var body = document.body;
		if (open) {
			root.setAttribute('data-keyboard-open', '');
			/*
			 * Zero sticky clearance so lists reclaim the CTA strip.
			 * Exception: Live Finish bar stays visible (CSS) - keep end
			 * height so weight/reps inputs are not covered by Finish.
			 */
			if (body) {
				if (body.querySelector('.live-sticky-actions--end')) {
					body.style.removeProperty('--sticky-actions-h');
				} else {
					body.style.setProperty('--sticky-actions-h', '0px');
				}
			}
		} else {
			root.removeAttribute('data-keyboard-open');
			if (body) body.style.removeProperty('--sticky-actions-h');
		}
	}
	function syncVvChrome() {
		var vv = window.visualViewport;
		var root = document.documentElement;
		var layoutH = window.innerHeight;
		var editing = isEditableTarget(document.activeElement);
		if (!vv) {
			root.style.setProperty('--vv-fixed-bottom', '0px');
			root.style.setProperty('--vv-keyboard-lift', '0px');
			root.style.setProperty('--vv-keyboard-inset', '0px');
			if (layoutH > appVhFloor) appVhFloor = layoutH;
			root.style.setProperty('--app-vh', (appVhFloor || layoutH) + 'px');
			root.style.removeProperty('--vv-bottom-pad');
			setKeyboardOpen(false);
			return;
		}
		/* Stable document floor: never shrink while Safari chrome animates. */
		if (layoutH > appVhFloor) appVhFloor = layoutH;
		root.style.setProperty('--app-vh', appVhFloor + 'px');
		var visualBottom = Math.round(vv.height + vv.offsetTop);
		var bottomInset = Math.max(0, Math.round(layoutH - visualBottom));
		/*
		 * Lift fixed chrome only for the keyboard. Safari URL-bar / rubber-band
		 * insets used to thrash --vv-fixed-bottom and make the tabbar jump.
		 */
		if (!editing || bottomInset <= KEYBOARD_LIFT_PX) {
			bottomInset = 0;
		}
		root.style.setProperty('--vv-fixed-bottom', bottomInset + 'px');
		var keyboardInset = bottomInset > KEYBOARD_LIFT_PX ? bottomInset : 0;
		root.style.setProperty('--vv-keyboard-inset', keyboardInset + 'px');
		root.style.setProperty('--vv-keyboard-lift', keyboardInset + 'px');
		if (keyboardInset > 0) root.style.setProperty('--vv-bottom-pad', '0px');
		else root.style.removeProperty('--vv-bottom-pad');
		/* Hide sticky CTAs while typing — Save/Next return after dismiss. */
		setKeyboardOpen(keyboardInset > 0);
	}
	function onVvScroll() {
		/* Ignore vv scroll while browsing — it fires on URL-bar / overscroll. */
		if (isEditableTarget(document.activeElement)) syncVvChrome();
	}
	function resetAppVhFloor() {
		appVhFloor = 0;
		syncVvChrome();
	}
	function scheduleFocusoutSync() {
		clearFocusoutSyncTimers();
		syncVvChrome();
		focusoutSyncTimers.push(window.setTimeout(syncVvChrome, 50));
		focusoutSyncTimers.push(window.setTimeout(syncVvChrome, 200));
		focusoutSyncTimers.push(window.setTimeout(syncVvChrome, 400));
	}
	syncVvChrome();
	if (window.visualViewport) {
		window.visualViewport.addEventListener('resize', syncVvChrome);
		window.visualViewport.addEventListener('scroll', onVvScroll);
	}
	window.addEventListener('orientationchange', resetAppVhFloor);
	window.addEventListener('pageshow', resetAppVhFloor);
	document.addEventListener(
		'focusin',
		function () {
			clearFocusoutSyncTimers();
			syncVvChrome();
		},
		true
	);
	document.addEventListener(
		'focusout',
		function () {
			scheduleFocusoutSync();
		},
		true
	);
	window.__repdraftSyncVvChrome = syncVvChrome;
})();
