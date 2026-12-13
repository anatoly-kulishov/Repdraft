/* Truncated / hung first paint: compact reload banner (RF edge cut ~16KB). */
(function () {
	var TIMEOUT_MS = 4000;
	var COPY = {
		ru: {
			body: 'Страница обрезалась сетью. Обновите или откройте через VPN.',
			reload: 'Обновить'
		},
		en: {
			body: 'The network cut the page short. Reload or try a VPN.',
			reload: 'Reload'
		}
	};

	function locale() {
		var lang = (document.documentElement.lang || '').toLowerCase();
		if (lang.indexOf('en') === 0) return 'en';
		var stored = '';
		try {
			stored = localStorage.getItem('repdraft.locale') || '';
		} catch (e) {}
		return stored === 'en' ? 'en' : 'ru';
	}

	function uiAlive() {
		if (window.__repdraftLoadOk) return true;
		if (!document.documentElement.hasAttribute('data-boot-pending')) {
			if (
				document.querySelector(
					'[data-svelte-h], .app-shell, #app-root [data-sveltekit-hydrate], #app-root a, #app-root button'
				)
			) {
				return true;
			}
		}
		return false;
	}

	function showBanner() {
		if (document.getElementById('repdraft-load-guard')) return;
		var t = COPY[locale()];
		var wrap = document.createElement('div');
		wrap.id = 'repdraft-load-guard';
		wrap.setAttribute('role', 'alert');
		wrap.style.cssText =
			'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
			'z-index:2147483647;display:flex;align-items:center;gap:12px;padding:12px 14px;' +
			'border-radius:14px;background:#1c1c1e;color:#f2f2f7;font:14px/1.35 system-ui,sans-serif;' +
			'box-shadow:0 8px 28px rgba(0,0,0,.35)';
		var msg = document.createElement('p');
		msg.style.cssText = 'margin:0;flex:1;min-width:0';
		msg.textContent = t.body;
		var btn = document.createElement('button');
		btn.type = 'button';
		btn.textContent = t.reload;
		btn.style.cssText =
			'flex-shrink:0;min-height:48px;min-width:48px;padding:0 16px;border:0;border-radius:12px;' +
			'background:#8b5cf6;color:#fff;font:600 14px/1 system-ui,sans-serif;cursor:pointer';
		btn.addEventListener('click', function () {
			window.location.reload();
		});
		wrap.appendChild(msg);
		wrap.appendChild(btn);
		(document.body || document.documentElement).appendChild(wrap);
	}

	window.setTimeout(function () {
		if (uiAlive()) return;
		showBanner();
	}, TIMEOUT_MS);
})();
