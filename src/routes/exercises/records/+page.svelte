<script lang="ts">
	import AppButton from '$lib/components/AppButton.svelte';
	import AppSkeleton from '$lib/components/AppSkeleton.svelte';
	import CloudSyncBanner from '$lib/components/CloudSyncBanner.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import FilterBar from '$lib/components/FilterBar.svelte';
	import LucideIcon from '$lib/components/icons/LucideIcon.svelte';
	import { ICON_SMALL } from '$lib/components/icons/sizes';
	import RecordsListSkeleton from '$lib/components/RecordsListSkeleton.svelte';
	import RecordsNoteChip from '$lib/components/RecordsNoteChip.svelte';
	import Coachmark from '$lib/components/onboarding/Coachmark.svelte';
	import CatalogListStickyChrome from '$lib/components/CatalogListStickyChrome.svelte';
	import HelpButton from '$lib/components/HelpButton.svelte';
	import HelpPanel from '$lib/components/HelpPanel.svelte';
	import ScreenHeader from '$lib/components/ScreenHeader.svelte';
	import ScrollToTopFab from '$lib/components/ScrollToTopFab.svelte';
	import Spinner from '$lib/components/Spinner.svelte';
	import SwipeToDelete, { type SwipeRowAction } from '$lib/components/SwipeToDelete.svelte';
	import { hasLiftData, personalRecordChips } from '$lib/domain/records';
	import { filterCatalogWithFacets, normalizeSearchText } from '$lib/domain/filters';
	import { exerciseName } from '$lib/domain/exerciseName';
	import { translate, translateError } from '$lib/i18n/messages';
	import SeoHead from '$lib/seo/SeoHead.svelte';
	import type { ExerciseFilters, ExerciseIndexItem, PersonalRecord } from '$lib/domain/types';
	import { loadExerciseIndexWithCustoms } from '$lib/data/exerciseIndexWithCustoms';
	import { CATALOG_PAGE_SIZE, emptyCatalogFilters } from '$lib/stores/catalogUi';
	import { bookmarks } from '$lib/stores/bookmarks';
	import { resolvedLocale } from '$lib/stores/locale';
	import { records, recordsSync } from '$lib/stores/records';
	import { isCloudListUncertain } from '$lib/domain/cloudSync';
	import { linkWithFrom } from '$lib/domain/navigation';
	import {
		armExerciseMediaViewTransition,
		armedExerciseMediaVtId,
		exerciseMediaViewTransitionName
	} from '$lib/dom/exerciseMediaViewTransition';
	import { onboarding } from '$lib/stores/onboarding';
	import { shouldShowCoachmark } from '$lib/domain/onboarding';
	import { toasts } from '$lib/stores/toasts';
	import { Heart, Trophy, Trash as Trash2 } from 'phosphor-svelte';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { browser } from '$app/environment';
	import { createDelayedTrue } from '$lib/browser/delayedTrue.svelte';

	const RECORDS_PATH = '/exercises/records';

	let { data } = $props();
	let indexById = $state<Map<string, ExerciseIndexItem>>(new Map());
	let indexReady = $state(false);
	let busyId = $state<string | null>(null);
	let bookmarkBusyId = $state<string | null>(null);
	let exitingIds = $state<Set<string>>(new Set());
	let pendingDeletes = new Map<string, { snapshot: PersonalRecord; displayIndex: number }>();
	let expandedNoteId = $state<string | null>(null);
	let filters = $state<ExerciseFilters>(emptyCatalogFilters());
	let visibleLimit = $state(CATALOG_PAGE_SIZE);
	let loadMoreSentinel = $state<HTMLElement | null>(null);
	let lang = $derived($resolvedLocale);
	let helpOpen = $state(false);
	let showRecordsEmptyCoachmark = $derived(shouldShowCoachmark($onboarding, 'records.empty'));
	let title = $derived(translate(lang, 'records.title'));
	let displayRecords = $derived($records.filter(hasLiftData));
	/**
	 * Empty → EmptyState. SSR cookie peek 0 → empty; unknown/>0 → skeleton.
	 * Cloud may still fill an empty local list while stale/loading.
	 */
	let isListLoading = $derived(
		browser
			? displayRecords.length === 0 &&
					($recordsSync === 'stale' || $recordsSync === 'loading')
			: data.recordsCountPeek === null
				? true
				: data.recordsCountPeek > 0
	);
	let delayedListSkeleton = createDelayedTrue(() => isListLoading);
	// SSR: show skeleton immediately (no $effect delay). Client: delay to avoid FOLS.
	let showSkeleton = $derived((!browser && isListLoading) || delayedListSkeleton.current);
	let listUncertain = $derived(isCloudListUncertain($recordsSync));
	let recordsTrulyEmpty = $derived(!isListLoading && displayRecords.length === 0);

	let recordMetas = $derived.by(() => {
		const out: ExerciseIndexItem[] = [];
		for (const record of displayRecords) {
			const meta = indexById.get(record.exerciseId);
			if (meta) out.push(meta);
		}
		return out;
	});

	let catalogFiltered = $derived(
		filterCatalogWithFacets(recordMetas, filters, lang)
	);
	let equipmentOptions = $derived(catalogFiltered.equipment);
	let targetOptions = $derived(catalogFiltered.targets);

	let filteredRecords = $derived.by(() => {
		const allowed = new Set(catalogFiltered.items.map((item) => item.id));
		const query = normalizeSearchText(filters.query);
		const out: PersonalRecord[] = [];
		for (const record of displayRecords) {
			const meta = indexById.get(record.exerciseId);
			if (meta) {
				if (!allowed.has(record.exerciseId)) {
					// Catalog search misses notes: keep rows whose note still matches.
					if (!query) continue;
					if (filters.equipment !== 'all' && meta.equipment !== filters.equipment) continue;
					if (filters.target !== 'all' && meta.target !== filters.target) continue;
					if (filters.bodyPart !== 'all' && meta.body_part !== filters.bodyPart) continue;
					if (!normalizeSearchText(record.note).includes(query)) continue;
				}
				out.push(record);
				continue;
			}
			if (filters.equipment !== 'all' || filters.target !== 'all' || filters.bodyPart !== 'all') {
				continue;
			}
			if (!query) {
				out.push(record);
				continue;
			}
			const idHit = normalizeSearchText(record.exerciseId).includes(query);
			const noteHit = normalizeSearchText(record.note).includes(query);
			if (idHit || noteHit) out.push(record);
		}
		return out;
	});

	let shownRecords = $derived(filteredRecords.slice(0, visibleLimit));
	let hasMore = $derived(indexReady && visibleLimit < filteredRecords.length);
	let filtersActive = $derived(
		Boolean(filters.query.trim()) ||
			filters.bodyPart !== 'all' ||
			filters.equipment !== 'all' ||
			filters.target !== 'all'
	);

	function exerciseHref(exerciseId: string): string {
		return linkWithFrom(`/exercise/${exerciseId}`, RECORDS_PATH);
	}

	function armRecordMediaVt(exerciseId: string, event: PointerEvent) {
		armExerciseMediaViewTransition(exerciseId);
		const row = (event.currentTarget as HTMLElement).closest('.records-list-body');
		const thumb = row?.querySelector('.records-list-thumb') as HTMLElement | null;
		if (thumb) {
			thumb.style.viewTransitionName = exerciseMediaViewTransitionName(exerciseId);
		}
	}

	function loadMore() {
		if (!hasMore) return;
		visibleLimit = Math.min(filteredRecords.length, visibleLimit + CATALOG_PAGE_SIZE);
	}

	function resetFilters() {
		filters = emptyCatalogFilters();
	}

	onMount(() => {
		void records.refresh();
		loadExerciseIndexWithCustoms()
			.then((items) => {
				indexById = new Map(items.map((item) => [item.id, item]));
			})
			.finally(() => {
				indexReady = true;
			});
	});

	$effect(() => {
		filters.query;
		filters.bodyPart;
		filters.equipment;
		filters.target;
		visibleLimit = CATALOG_PAGE_SIZE;
	});

	$effect(() => {
		if (!browser || !hasMore || !loadMoreSentinel) return;
		const el = loadMoreSentinel;
		visibleLimit;
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) loadMore();
			},
			{ root: null, rootMargin: '320px 0px', threshold: 0 }
		);
		io.observe(el);
		const rect = el.getBoundingClientRect();
		if (rect.top <= window.innerHeight + 320) loadMore();
		return () => io.disconnect();
	});

	function formatDate(iso: string): string {
		try {
			return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', {
				day: 'numeric',
				month: 'short'
			}).format(new Date(iso));
		} catch {
			return iso;
		}
	}

	function onRemove(exerciseId: string) {
		if (busyId || exitingIds.has(exerciseId) || pendingDeletes.has(exerciseId)) return;
		const snapshot = get(records).find((r) => r.exerciseId === exerciseId);
		if (!snapshot) return;
		pendingDeletes.set(exerciseId, {
			snapshot,
			displayIndex: filteredRecords.findIndex((r) => r.exerciseId === exerciseId)
		});
		exitingIds = new Set(exitingIds).add(exerciseId);
	}

	async function onExitComplete(exerciseId: string) {
		const pending = pendingDeletes.get(exerciseId);
		if (!pending) {
			exitingIds = new Set([...exitingIds].filter((x) => x !== exerciseId));
			return;
		}
		pendingDeletes.delete(exerciseId);
		busyId = exerciseId;
		try {
			await records.remove(exerciseId);
			toasts.showUndo(
				translate(lang, 'records.deleted'),
				async () => {
					if (pending.displayIndex >= 0) {
						visibleLimit = Math.max(visibleLimit, pending.displayIndex + 1);
					}
					await records.save(pending.snapshot, { preserveUpdatedAt: true });
				},
				'info'
			);
		} catch (err) {
			toasts.show(translateError(lang, err, 'records.deleteFail'), 'error');
		} finally {
			busyId = null;
			exitingIds = new Set([...exitingIds].filter((x) => x !== exerciseId));
		}
	}

	async function onToggleBookmark(exerciseId: string) {
		if (bookmarkBusyId) return;
		bookmarkBusyId = exerciseId;
		const restoreIndex = get(bookmarks).indexOf(exerciseId);
		try {
			const saved = await bookmarks.toggle(exerciseId);
			if (saved) {
				toasts.show(translate(lang, 'bookmarks.saved'), 'info', 2600, {
					href: '/exercises/saved',
					label: translate(lang, 'bookmarks.title')
				}, 'bookmark');
			} else {
				toasts.showUndo(
					translate(lang, 'bookmarks.removed'),
					() => void bookmarks.restoreAt(exerciseId, restoreIndex),
					'info',
					undefined,
					'bookmark'
				);
			}
		} catch (err) {
			toasts.show(translateError(lang, err, 'errors.generic'), 'error');
		} finally {
			bookmarkBusyId = null;
		}
	}

	/** One swipe left: bookmark then delete (same rail as Saved). */
	function recordSwipeActions(record: PersonalRecord, saved: boolean): SwipeRowAction[] {
		return [
			{
				label: translate(lang, saved ? 'bookmarks.remove' : 'bookmarks.add'),
				icon: Heart,
				variant: 'accent',
				busy: bookmarkBusyId === record.exerciseId,
				onAction: () => void onToggleBookmark(record.exerciseId)
			},
			{
				label: translate(lang, 'records.delete'),
				icon: Trash2,
				variant: 'danger',
				busy: busyId === record.exerciseId,
				onAction: () => onRemove(record.exerciseId)
			}
		];
	}
</script>

<SeoHead title={title} noindex />

<section class="content-page content-page--catalog records-page">
	<div class="catalog-list-layout">
		<CatalogListStickyChrome>
			{#snippet header()}
				<ScreenHeader
					embedded
					{title}
					backHref="/exercises"
					backLabelVisible
					backLabel={translate(lang, 'catalog.hubTitle')}
				>
					{#snippet actions()}
						<HelpButton label={translate(lang, 'records.help')} bind:open={helpOpen} />
					{/snippet}
				</ScreenHeader>
			{/snippet}
			{#snippet tools()}
				{#if !recordsTrulyEmpty}
					{#if isListLoading}
						<div class="catalog-filters-shell">
							<div class="catalog-filters">
								<div class="list-search-bar" aria-hidden="true">
									<div class="list-search-bar__row">
										<div class="list-search-bar__search">
											<AppSkeleton class="records-skeleton__search skeleton-shimmer" />
										</div>
										<span class="list-search-bar__filter catalog-filter-skeleton__filter"></span>
									</div>
								</div>
							</div>
						</div>
					{:else}
						<FilterBar
							bind:filters
							equipment={equipmentOptions}
							targets={targetOptions}
						/>
					{/if}
				{/if}
			{/snippet}
		</CatalogListStickyChrome>

		<HelpPanel
			variant="sheet"
			bind:open={helpOpen}
			title={translate(lang, 'records.helpTitle')}
			body={translate(lang, 'records.helpBody')}
		/>

		<CloudSyncBanner
			sync={$recordsSync}
			{lang}
			suppressed={isListLoading}
			onRetry={() => void records.refresh({ force: true })}
		/>

		{#if recordsTrulyEmpty}
			<EmptyState
				centered
				icon={Trophy}
				title={translate(lang, 'records.emptyTitle')}
				description={translate(lang, 'records.emptyDesc')}
				actionHref="/exercises"
				actionLabel={translate(lang, 'bookmarks.browse')}
			>
				{#snippet actions()}
					{#if showRecordsEmptyCoachmark}
						<Coachmark
							message={translate(lang, 'onboarding.coachRecordsEmpty')}
							onDismiss={() => onboarding.dismissCoachmark('records.empty')}
						/>
					{/if}
				{/snippet}
			</EmptyState>
		{:else if isListLoading && showSkeleton}
			<div class="catalog-list-layout__main">
				<RecordsListSkeleton includeSearch={false} label={translate(lang, 'common.loading')} />
			</div>
		{:else if !isListLoading}
			<div class="catalog-list-layout__main">
				{#if filteredRecords.length === 0}
					<EmptyState
						centered
						title={translate(lang, 'catalog.emptyTitle')}
						description={translate(lang, 'catalog.emptyDesc')}
						actionLabel={translate(lang, 'catalog.reset')}
						actionOnclick={resetFilters}
					/>
				{:else}
					<p class="catalog-list-count mb-3 text-sm text-[var(--color-muted)]" aria-live="polite">
						{translate(lang, 'catalog.countShown', {
							shown: shownRecords.length,
							n: filtersActive ? filteredRecords.length : displayRecords.length
						})}
					</p>
					<ul class="records-list soft-enter" class:cloud-sync-list--uncertain={listUncertain}>
						{#each shownRecords as record (record.exerciseId)}
							{@const meta = indexById.get(record.exerciseId)}
							{@const recordTitle = meta
								? exerciseName(meta, lang)
								: translate(lang, 'records.fallback', { id: record.exerciseId })}
							{@const chips = personalRecordChips({ ...record, note: '' }, lang)}
							{@const liftChip = chips[0] ?? ''}
							{@const noteChip = record.note.trim()}
							{@const noteOpen = expandedNoteId === record.exerciseId}
							{@const saved = $bookmarks.includes(record.exerciseId)}
							<li>
								<SwipeToDelete
									disabled={busyId !== null ||
										bookmarkBusyId !== null ||
										exitingIds.has(record.exerciseId)}
									exiting={exitingIds.has(record.exerciseId)}
									actions={recordSwipeActions(record, saved)}
									onExitComplete={() => void onExitComplete(record.exerciseId)}
								>
									<div class="records-list-card">
										<div
											class="records-list-body"
											class:records-list-body--note={Boolean(noteChip)}
										>
											<a
												class="records-list-thumb"
												href={exerciseHref(record.exerciseId)}
												style:view-transition-name={$armedExerciseMediaVtId ===
												record.exerciseId
													? exerciseMediaViewTransitionName(record.exerciseId)
													: undefined}
												onpointerdown={(e) => armRecordMediaVt(record.exerciseId, e)}
												draggable="false"
												tabindex="-1"
												aria-hidden="true"
											>
												{#if meta}
													<span class="media-well records-preview__thumb">
														<img src={`/${meta.image}`} alt="" width="120" height="120" />
													</span>
												{:else}
													<span
														class="media-well records-preview__thumb records-preview__thumb--empty"
														aria-hidden="true"
													></span>
												{/if}
											</a>
											<div class="records-list-content">
												<a
													class="records-list-text"
													href={exerciseHref(record.exerciseId)}
													onpointerdown={(e) => armRecordMediaVt(record.exerciseId, e)}
													draggable="false"
												>
													<span class="records-preview__name">{recordTitle}</span>
													<span class="records-list-meta">
														{#if liftChip}
															<span class="records-preview__chips">
																<span class="records-preview__chip">{liftChip}</span>
															</span>
														{/if}
														<span class="records-list-date">{formatDate(record.updatedAt)}</span>
													</span>
												</a>
												{#if noteChip}
													<RecordsNoteChip
														text={noteChip}
														{lang}
														open={noteOpen}
														onToggle={() => {
															expandedNoteId = noteOpen ? null : record.exerciseId;
														}}
													/>
												{/if}
											</div>
										</div>
										<AppButton
											variant="danger"
											class="records-list-delete"
											aria-label={translate(lang, 'records.delete')}
											title={translate(lang, 'records.delete')}
											disabled={busyId !== null || exitingIds.has(record.exerciseId)}
											aria-busy={busyId === record.exerciseId}
											onclick={() => onRemove(record.exerciseId)}
										>
											{#if busyId === record.exerciseId}
												<Spinner size="sm" block={false} />
											{:else}
												<LucideIcon icon={Trash2} size={ICON_SMALL} />
											{/if}
										</AppButton>
									</div>
								</SwipeToDelete>
							</li>
						{/each}
					</ul>
					{#if hasMore}
						<div
							bind:this={loadMoreSentinel}
							class="catalog-list-load-more"
							aria-hidden="true"
						></div>
					{/if}
				{/if}
			</div>
		{/if}
	</div>

	<ScrollToTopFab />
</section>
