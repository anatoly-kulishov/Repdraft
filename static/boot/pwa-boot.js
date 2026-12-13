/* PWA boot splash dismiss. Keep in sync with prior app.html. */
(function () {
	var boot = document.getElementById('pwa-boot');
	if (!boot) {
		document.documentElement.removeAttribute('data-boot-pending');
		window.__repdraftLoadOk = true;
		return;
	}
	var done = false;
	var appReady = false;
	var shownAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
	/*
	 * Hide = max(appReady, MIN). Do not dismiss on DOMContentLoaded alone —
	 * that revealed the home CTA under a fading splash before hydrate finished.
	 * MIN: short hold so beam starts, then soft handoff into shell (see shell.css).
	 * MAX escapes hung fonts / missing layout signal.
	 */
	var MIN_MS = 720;
	var MAX_MS = 2200;
	var FADE_MS = 440;
	/*
	 * Don't paint the mark until brand-mark-pulse.png is decoded — otherwise the
	 * purple plate flashes empty then RP pops in. On standalone also wait out the
	 * iOS home-icon zoom (~300ms) so size/position don't fight the system animation.
	 */
	var ICON_SETTLE_MS = document.documentElement.hasAttribute('data-pwa-standalone') ? 300 : 0;
	var iconWrap = boot.querySelector('.pwa-boot-icon-wrap');
	var pinned = false;
	var iconShown = false;
	var sizeBootToScreen = function () {
		var isStandalone = document.documentElement.hasAttribute('data-pwa-standalone');
		var sh = window.screen && window.screen.height ? window.screen.height : 0;
		var sw = window.screen && window.screen.width ? window.screen.width : 0;
		var vv = window.visualViewport;
		var iw = (vv && vv.width) || window.innerWidth || 0;
		var ih = (vv && vv.height) || window.innerHeight || 0;
		var coverH;
		var coverW;
		if (isStandalone && sh > 0 && sw > 0) {
			/* iPhone PWA: cover full screen; portrait-oriented dims. */
			coverH = Math.max(sh, sw);
			coverW = Math.min(sh, sw);
		} else {
			/* Browser / desktop: match the visible viewport. */
			coverH = ih;
			coverW = iw;
		}
		if (!(coverH > 0 && coverW > 0)) return;
		boot.style.top = '0px';
		boot.style.left = '0px';
		boot.style.width = coverW + 'px';
		boot.style.height = coverH + 'px';
		if (!iconWrap || pinned) return;
		if (isStandalone) {
			iconWrap.style.left = coverW / 2 + 'px';
			iconWrap.style.top = coverH / 2 + 'px';
		} else {
			/* CSS defaults (50%/50%) — clear any leftover pixel pin. */
			iconWrap.style.left = '';
			iconWrap.style.top = '';
			document.documentElement.style.removeProperty('--boot-icon-cx');
			document.documentElement.style.removeProperty('--boot-icon-cy');
		}
		iconWrap.style.transform = 'translate3d(-50%, -50%, 0)';
		pinned = true;
	};
	sizeBootToScreen();
	requestAnimationFrame(sizeBootToScreen);
	if (window.visualViewport) {
		window.visualViewport.addEventListener(
			'resize',
			function () {
				if (!done) sizeBootToScreen();
			},
			{ passive: true }
		);
	}
	var revealIcon = function () {
		if (iconShown || !iconWrap || done) return;
		iconShown = true;
		iconWrap.classList.add('is-in');
	};
	var revealWhenReady = function () {
		var start = typeof performance !== 'undefined' ? performance.now() : Date.now();
		var markReady = false;
		var finish = function () {
			if (!markReady) return;
			var elapsed =
				(typeof performance !== 'undefined' ? performance.now() : Date.now()) - start;
			var wait = Math.max(0, ICON_SETTLE_MS - elapsed);
			window.setTimeout(revealIcon, wait);
		};
		var mark = new Image();
		mark.decoding = 'sync';
		mark.onload = function () {
			var doneDecode = function () {
				markReady = true;
				finish();
			};
			if (typeof mark.decode === 'function') {
				mark.decode().then(doneDecode).catch(doneDecode);
			} else {
				doneDecode();
			}
		};
		mark.onerror = function () {
			markReady = true;
			finish();
		};
		mark.src = '/brand-mark-pulse.png';
		if (mark.complete) {
			mark.onload(null);
		}
	};
	try {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			ICON_SETTLE_MS = 0;
			if (iconWrap) iconWrap.classList.add('is-in');
			iconShown = true;
		} else {
			revealWhenReady();
		}
	} catch (revealErr) {
		revealWhenReady();
	}
	var applyAppThemeAfterBoot = function () {
		/* Theme already painted for boot; clear boot-only CSS var. */
		document.documentElement.style.removeProperty('--boot-bg');
	};
	var dismiss = function () {
		if (done) return;
		done = true;
		window.__repdraftLoadOk = true;
		/* Drop inline pin transform so .is-done scale can run from CSS. */
		if (iconWrap) iconWrap.style.removeProperty('transform');
		/*
		 * Clear pending + fade splash together: shell boot-enter (shell.css)
		 * crossfades under the dissolving boot layer.
		 */
		document.documentElement.removeAttribute('data-boot-pending');
		applyAppThemeAfterBoot();
		boot.classList.add('is-done');
		var removeBoot = function () {
			if (boot && boot.parentNode) boot.remove();
			if (typeof window.__repdraftSyncVvChrome === 'function') {
				requestAnimationFrame(function () {
					window.__repdraftSyncVvChrome();
					window.setTimeout(window.__repdraftSyncVvChrome, 50);
					window.setTimeout(window.__repdraftSyncVvChrome, 200);
				});
			}
		};
		var finished = false;
		var finish = function () {
			if (finished) return;
			finished = true;
			boot.removeEventListener('transitionend', onEnd);
			removeBoot();
		};
		var onEnd = function (ev) {
			if (ev.target !== boot || ev.propertyName !== 'opacity') return;
			finish();
		};
		boot.addEventListener('transitionend', onEnd);
		window.setTimeout(finish, FADE_MS + 80);
	};
	var tryHide = function () {
		if (done) return;
		var now = typeof performance !== 'undefined' ? performance.now() : Date.now();
		var elapsed = now - shownAt;
		if (!appReady && elapsed < MAX_MS) return;
		var wait = appReady ? Math.max(0, MIN_MS - elapsed) : 0;
		window.setTimeout(dismiss, wait);
	};
	window.__repdraftHideBoot = function () {
		appReady = true;
		tryHide();
	};
	try {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			var anims = boot.querySelectorAll('animate');
			for (var i = 0; i < anims.length; i++) anims[i].remove();
			MIN_MS = 160;
			MAX_MS = 700;
			FADE_MS = 120;
		}
	} catch (rmErr) {}
	window.setTimeout(function () {
		appReady = true;
		tryHide();
	}, MAX_MS);
})();
