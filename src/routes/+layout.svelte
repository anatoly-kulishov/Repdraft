<script lang="ts">
	import './layout.css';
	import { appTheme } from '$lib/stores/theme';
	import AttributionFooter from '$lib/components/AttributionFooter.svelte';
	import CookieNotice from '$lib/components/CookieNotice.svelte';
	import LegalFooter from '$lib/components/LegalFooter.svelte';
	import DraftDock from '$lib/components/DraftDock.svelte';
	import Logo from '$lib/components/Logo.svelte';
	import SyncSnackbar from '$lib/components/SyncSnackbar.svelte';
	import LocalSaveToasts from '$lib/components/LocalSaveToasts.svelte';
	import LocalMergeConflictSheet from '$lib/components/LocalMergeConflictSheet.svelte';
	import ShellHomeGreeting from '$lib/components/ShellHomeGreeting.svelte';
	import ToastStack from '$lib/components/ToastStack.svelte';
	import ThemeToggleIcon from '$lib/components/ThemeToggleIcon.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import {
		ICON_SIDEBAR,
		ICON_TAB,
		ICON_TAB_STROKE,
		ICON_TAB_STROKE_ACTIVE
	} from '$lib/components/icons/sizes';
	import { BookOpen, Barbell as Dumbbell, House, User as UserRound } from 'phosphor-svelte';
	import { isBuilderReturnPath } from '$lib/domain/catalogLinks';
	import { showsExerciseMediaAttribution } from '$lib/domain/mediaAttribution';
	import { translate } from '$lib/i18n/messages';
	import { auth } from '$lib/stores/auth';
	import { draft } from '$lib/stores/draft';
	import { live } from '$lib/stores/live';
	import { sessionRatings } from '$lib/stores/sessionRatings';
	import { techniqueClipHints } from '$lib/stores/techniqueClipHints';
	import { applyDocumentLang, resolvedLocale } from '$lib/stores/locale';
	import { forceNormalShell } from '$lib/stores/shellChrome';
	import { toasts } from '$lib/stores/toasts';
	import { onboarding } from '$lib/stores/onboarding';
	import { flushSyncOutbox, purgeUnsyncableOutboxEntries } from '$lib/storage/flushSyncOutbox';
	import { whenIdle } from '$lib/browser/idle';
	import { readSearchParam } from '$lib/navigation/urlSearchParams';
	import { page } from '$app/stores';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { trackInAppNavigation } from '$lib/navigation/back';
	import { clearArmedExerciseMediaViewTransition } from '$lib/dom/exerciseMediaViewTransition';
	import { clearArmedHierarchyViewTransitions } from '$lib/dom/hierarchyViewTransition';
	import { shouldUseSharedViewTransition } from '$lib/dom/listDetailViewTransition';
	import { onMount, type Component } from 'svelte';
	import { get } from 'svelte/store';
	import { browser } from '$app/environment';
	import { athleteProfile } from '$lib/stores/prefs';
	import { needsIntakeStepper } from '$lib/domain/athleteProfile';
	import IntakeStepper from '$lib/components/onboarding/IntakeStepper.svelte';

	afterNavigate((nav) => {
		trackInAppNavigation({ type: nav.type, from: nav.from });
	});

	type SidebarProps = {
		path: string;
		isActive: (href: string) => boolean;
		hasActiveSession?: boolean;
	};
	type HintProps = Record<string, never>;

	/** Desktop / idle chrome: defer so mobile shell skips their Phosphor sets. */
	let AppSidebar = $state<Component<SidebarProps> | null>(null);
	let PwaInstallHint = $state<Component<HintProps> | null>(null);

	if (browser) {
		onboarding.init(new URLSearchParams(window.location.search));
	}

	let { children } = $props();

	let path = $derived($page.url.pathname);
	let fromParam = $derived(readSearchParam($page.url, 'from'));
	let lang = $derived($resolvedLocale);

	// `/en/*` mirrors switch the UI to English without touching the stored
	// preference; keep the document language in sync on client navigation.
	$effect(() => {
		applyDocumentLang($resolvedLocale);
	});
	let isLight = $derived($appTheme === 'light');
	let hasActiveSession = $derived(Boolean($live.ready && $live.session && !$live.session.finishedAt));

	/** Immersive: hide logo header + tabbar together; back is the escape. */
	function mobileFlowChrome(pathname: string, from: string | null, tab: string | null): boolean {
		if (pathname.startsWith('/live/')) return true;
		if (pathname.startsWith('/builder')) return true;
		if (pathname === '/ai' || pathname.startsWith('/ai/')) return true;
		if (pathname.startsWith('/exercise/')) return true;
		if (pathname.startsWith('/catalog')) return true;
		if (pathname.startsWith('/articles')) return true;
		/* Tools / programs: public reading pages own a ScreenHeader (back + title), no app chrome. */
		if (pathname === '/tools' || pathname.startsWith('/tools/')) return true;
		if (pathname === '/en/tools' || pathname.startsWith('/en/tools/')) return true;
		if (pathname === '/programs' || pathname.startsWith('/programs/')) return true;
		if (pathname === '/en/programs' || pathname.startsWith('/en/programs/')) return true;
		if (pathname.startsWith('/auth')) return true;
		if (pathname === '/privacy' || pathname === '/terms' || pathname === '/feedback') return true;
		if (pathname.startsWith('/legal')) return true;
		if (pathname.startsWith('/exercises/')) return true;
		/* Builder → pick exercise: ScreenHeader only (no logo chrome + phantom spacer). */
		if (pathname === '/exercises' && isBuilderReturnPath(from)) return true;
		if (pathname === '/workouts/summary') return true;
		if (pathname === '/workouts' && tab === 'history') return true;
		if (pathname.startsWith('/workouts/history/')) return true;
		if (/^\/workouts\/[^/]+$/.test(pathname)) return true;
		return false;
	}

	let workoutsTab = $derived(readSearchParam($page.url, 'tab'));
	let hideMobileHeader = $derived(
		mobileFlowChrome(path, fromParam, workoutsTab) && !$forceNormalShell
	);
	let showHomeShellHeader = $derived(path === '/' && !hideMobileHeader);
	let showMediaAttribution = $derived(showsExerciseMediaAttribution(path));

	/**
	 * The footer is a public-site element, not an app one: it stays on indexed
	 * content (tools, programs, articles, exercise pages) and on legal pages, and
	 * drops from every app screen. In-app entries live in Profile (`/auth`).
	 */
	function showsLegalFooter(pathname: string): boolean {
		const plain = pathname.replace(/^\/en(?=\/|$)/, '') || '/';
		if (plain === '/terms' || plain === '/privacy' || plain === '/feedback') return true;
		return (
			plain === '/tools' ||
			plain.startsWith('/tools/') ||
			plain === '/programs' ||
			plain.startsWith('/programs/') ||
			plain === '/articles' ||
			plain.startsWith('/articles/') ||
			/^\/exercise\/[^/]+$/.test(plain) ||
			plain.startsWith('/legal/')
		);
	}
	let showLegalFooter = $derived(showsLegalFooter(path));
	/** Attribution can outlive the legal footer; only an empty block may drop the pad. */
	let showFooterBlock = $derived(showLegalFooter || showMediaAttribution);

	onNavigate((navigation) => {
		if (typeof document === 'undefined') return;
		/* Native swipe-back / history already animates; VT double-paints and flickers chrome. */
		if (navigation.type === 'popstate') {
			/* Kill media opacity 0→1 / zone skeleton flash on remount after gesture back. */
			document.documentElement.dataset.navBack = '1';
			void navigation.complete.finally(() => {
				requestAnimationFrame(() => {
					requestAnimationFrame(() => {
						delete document.documentElement.dataset.navBack;
					});
				});
			});
			return;
		}
		if (!document.startViewTransition) return;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const fromPath = navigation.from?.url.pathname ?? '';
		const toPath = navigation.to?.url.pathname ?? '';
		/* Unrelated routes: no root crossfade (light theme especially flashes). */
		if (!shouldUseSharedViewTransition(fromPath, toPath)) {
			clearArmedExerciseMediaViewTransition();
			clearArmedHierarchyViewTransitions(toPath);
			return;
		}
		return new Promise<void>((resolve) => {
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
			void transition.finished.finally(() => {
				/* Keep armed on detail destinations so reverse morph can match the list row. */
				if (!toPath.startsWith('/exercise/')) {
					clearArmedExerciseMediaViewTransition();
				}
				clearArmedHierarchyViewTransitions(toPath);
			});
		});
	});

	onMount(() => {
		purgeUnsyncableOutboxEntries();
		onboarding.init(get(page).url.searchParams);
		draft.hydrate();
		live.hydrate();
		sessionRatings.hydrate();
		techniqueClipHints.hydrate();
		whenIdle(() => void techniqueClipHints.refresh());
		void auth.init();

		/* Signal app hydrate — splash waits max(ready, MIN) then fades (see app.html). */
		const hideBoot = (window as Window & { __repdraftHideBoot?: () => void }).__repdraftHideBoot;
		if (typeof hideBoot === 'function') {
			hideBoot();
		} else {
			document.documentElement.removeAttribute('data-boot-pending');
			const boot = document.getElementById('pwa-boot');
			if (boot) boot.remove();
		}

		const onOnline = () => {
			void flushSyncOutbox();
			void techniqueClipHints.refresh();
		};
		/* Flush soon after enqueue while online (repdraft:outbox), not only on visibility. */
		const onOutbox = () => {
			if (navigator.onLine) void flushSyncOutbox();
		};
		/* Auth sets cloud mode after first boot flush; without this, outbox stays forever. */
		const onCloudMode = () => {
			void flushSyncOutbox();
		};
		window.addEventListener('online', onOnline);
		window.addEventListener('repdraft:outbox', onOutbox);
		window.addEventListener('repdraft:cloud-mode', onCloudMode);
		if (navigator.onLine) void flushSyncOutbox();

		const syncVvChrome = (window as Window & { __repdraftSyncVvChrome?: () => void })
			.__repdraftSyncVvChrome;
		syncVvChrome?.();

		const recoverOverflow = () => {
			if (document.querySelector('[aria-modal="true"]')) return;
			if (document.body.style.overflow === 'hidden') {
				document.body.style.overflow = '';
			}
			if (document.documentElement.style.overflow === 'hidden') {
				document.documentElement.style.overflow = '';
			}
		};

		const onVisible = () => {
			if (document.visibilityState === 'visible') {
				syncVvChrome?.();
				recoverOverflow();
				void flushSyncOutbox();
				void techniqueClipHints.refresh();
			}
		};
		document.addEventListener('visibilitychange', onVisible);
		const onPageshow = () => {
			syncVvChrome?.();
			recoverOverflow();
		};
		window.addEventListener('pageshow', onPageshow);

		const desktopMq = window.matchMedia('(min-width: 1024px)');
		const loadDesktopChrome = () => {
			if (!desktopMq.matches || AppSidebar) return;
			void import('$lib/components/AppSidebar.svelte').then((mod) => {
				AppSidebar = mod.default;
			});
		};
		loadDesktopChrome();
		desktopMq.addEventListener('change', loadDesktopChrome);

		whenIdle(() => {
			void import('$lib/components/PwaInstallHint.svelte').then((mod) => {
				PwaInstallHint = mod.default;
			});
		});

		return () => {
			window.removeEventListener('online', onOnline);
			window.removeEventListener('repdraft:outbox', onOutbox);
			window.removeEventListener('repdraft:cloud-mode', onCloudMode);
			document.removeEventListener('visibilitychange', onVisible);
			window.removeEventListener('pageshow', onPageshow);
			desktopMq.removeEventListener('change', loadDesktopChrome);
		};
	});

	function isActive(href: string): boolean {
		if (href === '/') {
			return path === '/';
		}
		if (href === '/exercises') {
			return (
				path === '/exercises' ||
				path.startsWith('/exercises/') ||
				path.startsWith('/catalog/') ||
				path.startsWith('/exercise/') ||
				path.startsWith('/articles')
			);
		}
		if (href === '/progress') {
			return (
				path === '/progress' ||
				path === '/coach' ||
				path.startsWith('/progress/')
			);
		}
		if (href === '/workouts') {
			return (
				path === '/workouts' ||
				path.startsWith('/workouts/') ||
				path.startsWith('/live/')
			);
		}
		if (href === '/builder') {
			return path.startsWith('/builder');
		}
		if (href === '/auth') {
			return (
				path === '/auth' ||
				path.startsWith('/auth/') ||
				path === '/privacy' ||
				path === '/terms'
			);
		}
		return path === href || path.startsWith(`${href}/`);
	}
</script>

<a class="skip-link" href="#main-content">{translate(lang, 'a11y.skip')}</a>
<div
	class="ios-pwa-top"
	class:ios-pwa-top--bg={showHomeShellHeader || hideMobileHeader}
	aria-hidden="true"
></div>
<div class="app-shell" class:app-shell--immersive={hideMobileHeader}>
	{#if AppSidebar}
		<AppSidebar {path} {isActive} {hasActiveSession} />
	{/if}

	<div class="shell-body flex min-h-dvh min-w-0 flex-1 flex-col">
		<header
			class="shell-header-mobile z-30 border-b border-[var(--color-border)] pt-[var(--safe-top)]"
			class:shell-header-mobile-hidden={hideMobileHeader}
			class:shell-header-mobile--home={showHomeShellHeader}
		>
			<div class="shell-header-mobile__bar flex h-14 w-full items-center justify-between gap-3 shell-header-pad">
				<!-- Keep both mounted: toggling Logo↔greeting remounted avatar and jittered the bar. -->
				<div class="shell-header-mobile__lead" class:shell-header-mobile__lead--home={showHomeShellHeader}>
					<div
						class="shell-header-mobile__home-slot"
						class:is-hidden={!showHomeShellHeader}
						aria-hidden={!showHomeShellHeader ? true : undefined}
					>
						<ShellHomeGreeting />
					</div>
					<div
						class="shell-header-mobile__logo-slot"
						class:is-hidden={showHomeShellHeader}
						aria-hidden={showHomeShellHeader ? true : undefined}
					>
						<Logo compact />
					</div>
				</div>
				<div class="shell-header-actions flex items-center">
					<button
						type="button"
						class="shell-theme-toggle"
						onclick={() => appTheme.toggle()}
						aria-label={translate(
							lang,
							!$auth.ready
								? 'common.loading'
								: isLight
									? 'settings.themeDark'
									: 'settings.themeLight'
						)}
						title={translate(
							lang,
							!$auth.ready
								? 'common.loading'
								: isLight
									? 'settings.themeDark'
									: 'settings.themeLight'
						)}
					>
						{#if !$auth.ready}
							<span class="shell-theme-toggle__skeleton" aria-hidden="true"></span>
						{:else}
							<ThemeToggleIcon isLight={isLight} size={ICON_SIDEBAR} strokeWidth={1.75} />
						{/if}
					</button>
				</div>
			</div>
		</header>

		<main
			id="main-content"
			class="shell-main mx-auto w-full min-w-0 flex-1"
			class:shell-main--subroute={hideMobileHeader}
			class:shell-main--flow={hideMobileHeader}
			tabindex="-1"
		>
			{#if path === '/' && PwaInstallHint}
				<!-- Home only: one high-visibility install prompt, not on every tab. -->
				<PwaInstallHint />
			{/if}
			{@render children()}
		</main>

		<div class="shell-footer-pad" class:shell-footer-pad--bare={!showFooterBlock}>
			{#if showLegalFooter}
				<LegalFooter />
			{/if}
			{#if showMediaAttribution}
				<AttributionFooter />
			{/if}
		</div>
	</div>
</div>

<nav
	class="shell-nav-tabbar fixed inset-x-0 z-40"
	class:shell-nav-tabbar-hidden={hideMobileHeader}
	aria-label={translate(lang, 'nav.main')}
>
	<LocalSaveToasts />
	<SyncSnackbar />
	<div class="shell-nav-tabbar__inner">
		<div class="shell-nav-tabbar__grid">
		<a
			href="/"
			class="tab-link"
			data-active={isActive('/')}
			aria-current={isActive('/') ? 'page' : undefined}
			aria-label={hasActiveSession
				? `${translate(lang, 'nav.tabHome')}. ${translate(lang, 'nav.liveActive')}`
				: undefined}
		>
			<span class="tab-link__inner">
				<span class="tab-link-icon">
					<LucideIcon
						icon={House}
						size={ICON_TAB}
						strokeWidth={isActive('/') ? ICON_TAB_STROKE_ACTIVE : ICON_TAB_STROKE}
					/>
				</span>
				<span class="tab-link__label">{translate(lang, 'nav.tabHome')}</span>
			</span>
		</a>
		<a
			href="/workouts"
			class="tab-link"
			data-active={isActive('/workouts')}
			aria-current={isActive('/workouts') ? 'page' : undefined}
		>
			<span class="tab-link__inner">
				<span class="tab-link-icon">
					<LucideIcon
						icon={Dumbbell}
						size={ICON_TAB}
						strokeWidth={isActive('/workouts') ? ICON_TAB_STROKE_ACTIVE : ICON_TAB_STROKE}
					/>
				</span>
				<span class="tab-link__label">{translate(lang, 'nav.workouts')}</span>
			</span>
		</a>
		<a
			href="/exercises"
			class="tab-link"
			data-active={isActive('/exercises')}
			aria-current={isActive('/exercises') ? 'page' : undefined}
		>
			<span class="tab-link__inner">
				<span class="tab-link-icon">
					<LucideIcon
						icon={BookOpen}
						size={ICON_TAB}
						strokeWidth={isActive('/exercises') ? ICON_TAB_STROKE_ACTIVE : ICON_TAB_STROKE}
					/>
				</span>
				<span class="tab-link__label">{translate(lang, 'nav.exercises')}</span>
			</span>
		</a>
		<a
			href="/auth"
			class="tab-link"
			data-active={isActive('/auth')}
			aria-current={isActive('/auth') ? 'page' : undefined}
		>
			<span class="tab-link__inner">
				<span class="tab-link-icon">
					<LucideIcon
						icon={UserRound}
						size={ICON_TAB}
						strokeWidth={isActive('/auth') ? ICON_TAB_STROKE_ACTIVE : ICON_TAB_STROKE}
					/>
				</span>
				<span class="tab-link__label">{translate(lang, 'nav.profile')}</span>
			</span>
		</a>
		</div>
	</div>
</nav>

{#if browser}
	<CookieNotice />
{/if}
<ToastStack items={$toasts} />
<LocalMergeConflictSheet />
<DraftDock />
{#if browser && $auth.ready && $auth.sessionKnown && $auth.user && needsIntakeStepper($athleteProfile)}
	<IntakeStepper open={true} />
{/if}
