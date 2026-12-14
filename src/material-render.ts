/**
 * Material library renderer (素材库): the full-page waterfall surface shared
 * by the standalone ItemView and the render harness. Owns the toolbar
 * (search / type / sort / group / density / tag filter / collapse-all), the
 * aspect-measured masonry (tiles placed by shortest-column over probed image
 * ratios), multi-select with a right floating action rail (select toggle +
 * skill buttons + batch actions, icons only) and rubber-band drag selection
 * over the tiles, a left group-nav rail in grouped views, and per-tile file
 * management (tag, rename, move, delete, copy path).
 *
 * Pure scanning/filter/sort/group/column math lives in material-model.ts;
 * this module only wires DOM + Obsidian services.
 */

import { App, Notice, Platform, TFile, setIcon } from 'obsidian';
import type { HoverParent } from 'obsidian';
import { t } from './i18n';
import { showConfirmDialog } from './confirm-dialog';
import { MediaLightboxModal } from './media-lightbox-modal';
import { MediaTagEditModal } from './media-tag-editor-modal';
import { releaseVideoMedia, createLazyVideoMounter } from './media-section';
import { extractCoverValue, renderPagination, renderTagsSelector } from './library-section';
import { renameMediaFile, trashMediaFile } from './media-utils';
import { resolveVaultImage } from './banner';
import { createToolbarDropdown } from './toolbar-dropdown';
import { PathPickerModal } from './path-picker-modal';
import { dispatchSkill } from './pipeline-section';
import { renderSectionRail } from './section-rail';
import { momentOf } from './datetime';
import { MATERIAL_DROPZONE_CLASS, wireMaterialDrop } from './material-drop';
import { wireMaterialFolderMove } from './material-dnd';
import { DocCoverCache, defaultDocCoverResolver, type DocCover, type DocCoverResolver } from './material-covers';
import type { MaterialFolderPage, MaterialLibraryConfig, MaterialSkillButton } from './types';
import { recallUiPage, recallUiState, rememberUiPage, rememberUiState } from './ui-state';
import {
	assignWaterfall,
	buildMaterialItems,
	effectiveMaterialTemplate,
	filterMaterialItems,
	groupMaterialItems,
	isDocKind,
	materialColumnCount,
	materialSkillVars,
	MATERIAL_DOC_ASPECTS,
	MATERIAL_GROUP_PAGE_SIZE,
	MATERIAL_IMAGE_ASPECT,
	MATERIAL_TYPE_CHOICES,
	MATERIAL_VIDEO_ASPECT,
	normalizeImportFolder,
	paginateMaterial,
	sortMaterialItems,
	type MaterialDensity,
	type MaterialFileRecord,
	type MaterialGroup,
	type MaterialGroupMode,
	type MaterialItem,
	type MaterialKindFilter,
	type MaterialSortBy,
} from './material-model';

/** localStorage key for the persisted waterfall density preference. */
const DENSITY_STORAGE_KEY = 'apex-dashboard-material-density';
/** localStorage key for the card style: 'plain' (cover-only, the original
 *  look) or 'polaroid' (Pin-style paper card). Per-device preference,
 *  like density. */
const CARD_STYLE_STORAGE_KEY = 'apex-dashboard-material-card-style';
export type MaterialCardStyle = 'plain' | 'polaroid';
const PAGE_SIZE_OPTIONS = [20, 50, 100];
/** localStorage keys for the toolbar sort/group picks. Sort used to be a
 *  render-closure local, so closing and reopening the view silently reset it
 *  to modified-desc (Rae, 2026-12-01: "调整排序后，离开页面，再回来排序又被
 *  初始化"). Per-device like density — same family of view preference. */
const SORT_STORAGE_KEY = 'apex-dashboard-material-sort';
const GROUP_STORAGE_KEY = 'apex-dashboard-material-group';

/** Tag-store surface the renderer needs (satisfied by MediaTagService). */
export interface MaterialTagStore {
	getTags(path: string): string[];
	getAllTags(): string[];
	setTags(path: string, tags: readonly string[]): boolean;
}

/** Favorites (heart) hooks — the view backs them with settings so the
 *  collection syncs with the vault; the renderer only reads and toggles. */
export interface MaterialFavoritesHooks {
	has(path: string): boolean;
	/** Flip one path; returns the resulting state. */
	toggle(path: string): boolean;
}

/** Saved folder-setting pages (pin button) hooks — the view backs them with
 *  settings so the pages follow the vault across devices like favorites. */
export interface MaterialFolderPagesHooks {
	/** Sanitized saved pages, newest last. */
	list(): MaterialFolderPage[];
	/** Snapshot the given config's scan scope + excludes under a name; a
	 *  same-name save UPDATES the page in place. Returns whether an existing
	 *  page was refreshed. */
	save(name: string, cfg: MaterialLibraryConfig): boolean;
	/** Drop one saved page. */
	remove(id: string): void;
}

export interface MaterialRenderContext {
	app: App;
	/** Fresh config per render — a GETTER, not a snapshot object: settings
	 *  edits (e.g. the scan scope) must reach the very next refresh, so the
	 *  view re-reads plugin.settings through this on every render(). */
	getConfig(): MaterialLibraryConfig;
	/** Persist a config change (the view wires saveSettings + refresh). */
	onConfigChange(cfg: MaterialLibraryConfig): void;
	/** Open the settings modal (the view owns it). */
	onOpenSettings(): void;
	tagStore: MaterialTagStore | null;
	/** Open a text tile as a note. The view backs this with the workspace's
	 *  popover-or-tab setting (disableNotePopover), so the click follows the
	 *  same behavior as dashboard card clicks. Absent → plain openLinkText. */
	openNote?: (file: TFile) => void;
	favorites?: MaterialFavoritesHooks;
	/** Absent → the pin button hides (the feature needs somewhere to store). */
	folderPages?: MaterialFolderPagesHooks;
	/** Doc-kind cover resolver override (tests inject deterministic fakes);
	 *  absent → the shipped pdf/epub/html/excalidraw/canvas pipeline. */
	docCoverResolver?: DocCoverResolver;
}

/** Controller handed back to the view: external refresh + teardown. */
export interface MaterialRenderController {
	refresh(): void;
	destroy(): void;
}

/** Probe an image's natural aspect off-DOM; resolves 0 when unknown
 *  (unsupported format / load error / timeout). Never rejects. */
function probeAspect(src: string): Promise<number> {
	return new Promise(resolve => {
		const ImageCtor = typeof Image === 'undefined' ? undefined : Image;
		if (typeof ImageCtor !== 'function') { resolve(0); return; }
		const img = new ImageCtor();
		let settled = false;
		const finish = (v: number): void => {
			if (settled) return;
			settled = true;
			resolve(v);
		};
		img.onload = () => finish(img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 0);
		img.onerror = () => finish(0);
		window.setTimeout(() => finish(0), 8000);
		img.src = src;
	});
}

/** Read the stored density, defaulting to medium on absent/garbage. */
function readStoredDensity(app: App): MaterialDensity {
	const stored = app.loadLocalStorage(DENSITY_STORAGE_KEY) as string | null;
	return stored === 'small' || stored === 'large' ? stored : 'medium';
}

/** Read the stored card style, defaulting to the Pin polaroid on
 *  absent/garbage (Rae's current default look). */
function readStoredCardStyle(app: App): MaterialCardStyle {
	const stored = app.loadLocalStorage(CARD_STYLE_STORAGE_KEY) as string | null;
	return stored === 'plain' ? 'plain' : 'polaroid';
}

/** Read the persisted sort key + direction, defaulting to modified-desc. */
function readStoredSort(app: App): { by: MaterialSortBy; desc: boolean } {
	const byStored = app.loadLocalStorage(SORT_STORAGE_KEY) as string | null;
	const descStored = app.loadLocalStorage(`${SORT_STORAGE_KEY}-desc`) as string | null;
	const by: MaterialSortBy = byStored === 'created' || byStored === 'name' || byStored === 'size' ? byStored : 'modified';
	return { by, desc: descStored !== 'asc' };
}

/** Read the persisted group mode, defaulting to 'none'. */
function readStoredGroup(app: App): MaterialGroupMode {
	const stored = app.loadLocalStorage(GROUP_STORAGE_KEY) as string | null;
	return stored === 'folder' || stored === 'tag' || stored === 'type' ? stored : 'none';
}

/** Mount a themed popup at the BODY anchored under a toolbar button. Body-level
 *  chrome must not read as an OS sheet, so the active theme's --db-* tokens
 *  are copied onto it; `align: 'right'` anchors the RIGHT edges (buttons in
 *  the toolbar's right cluster would push a left-anchored popup off-screen). */
function mountThemedBodyPopup(anchor: HTMLElement, cls: string, align: 'left' | 'right'): HTMLElement {
	const popup = activeDocument.body.createDiv({ cls });
	const dashboardRoot = anchor.closest<HTMLElement>('.apex-dashboard-root');
	if (dashboardRoot) {
		const rs = getComputedStyle(dashboardRoot);
		['--db-bg', '--db-bg-card', '--db-bg-card-hover', '--db-border-card',
			'--db-text', '--db-text-muted', '--db-accent', '--db-radius-md', '--db-radius-sm', '--db-font',
			'--db-bg-input', '--db-bg-hover', '--db-bg-btn', '--db-text-normal', '--db-border-input'].forEach(v => {
			const val = rs.getPropertyValue(v).trim();
			if (val) popup.style.setProperty(v, val);
		});
	}
	const rect = anchor.getBoundingClientRect();
	const winW = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
	popup.setCssProps({
		position: 'fixed',
		top: `${rect.bottom + 4}px`,
		...(align === 'right' ? { right: `${Math.max(0, winW - rect.right)}px` } : { left: `${rect.left}px` }),
		zIndex: '10000',
	});
	return popup;
}

/** Render the whole material library into `host`. Returns a controller. */
export function renderMaterialLibrary(
	host: HTMLElement,
	ctx: MaterialRenderContext,
	_hoverParent?: HoverParent | null,
): MaterialRenderController {
	const { app, tagStore } = ctx;
	/** Live config: re-read through the getter at the top of every render so
	 *  settings-modal changes (scan scope, skill buttons) apply immediately. */
	let config = ctx.getConfig();

	const content = host.createDiv({ cls: 'dashboard-material-content' });

	// ---- toolbar state --------------------------------------------------
	const storedSort = readStoredSort(app);
	let sortBy: MaterialSortBy = storedSort.by;
	let sortDesc = storedSort.desc;
	let groupBy: MaterialGroupMode = readStoredGroup(app);
	let kindFilter: MaterialKindFilter = 'all';
	let filterTags: string[] = [];
	let selectMode = false;
	/** Favorites-only view toggle (heart button in the toolbar). */
	let favoritesOnly = false;
	let pageSize = 50;
	let currentPage = recallUiPage('material#page');
	const density: { value: MaterialDensity } = { value: readStoredDensity(app) };
	/** Card look: 'plain' = cover-only tiles (the original style), 'polaroid'
	 *  = Pin paper cards. Toolbar button flips it; persisted per device. */
	const cardStyle: { value: MaterialCardStyle } = { value: readStoredCardStyle(app) };
	const selected = new Set<string>();
	const collapsedGroups = new Set<string>();
	/** Per-group tile limits for progressive rendering (first N + load-more
	 *  pill). Absent key = MATERIAL_GROUP_PAGE_SIZE; deliberately survives
	 *  re-renders so a refresh does not fold an expanded group back. */
	const groupRenderLimits = new Map<string, number>();
	/** One-shot builders for bodies that rendered while collapsed — building
	 *  them only on expand keeps a collapsed whole-vault group off the DOM. */
	const lazyBodyBuilders = new Map<string, () => void>();
	/** Measured image aspects keyed by path — survives re-renders. */
	const aspectCache = new Map<string, number>();
	/** Waterfall blocks holding tiles whose aspects are still being probed
	 *  (see renderTilesBlock): laid out once, when the probes settle. Doc
	 *  tiles built while their cover was generating are rebuilt at flush
	 *  time, so they mount in final form. */
	const pendingBlocks = new Map<HTMLElement, { gen: number; tiles: Array<{ el: HTMLElement; item: MaterialItem }>; opener?: (item: MaterialItem) => void }>();
	/** Render generation: stale async probes/relayouts no-op. */
	let generation = 0;
	let filterPopup: HTMLElement | null = null;
	let outsideClickHandler: ((e: MouseEvent) => void) | null = null;

	// ---- toolbar --------------------------------------------------------
	const toolbar = content.createDiv({ cls: 'dashboard-library-toolbar dashboard-material-toolbar' });
	const searchInput = toolbar.createEl('input', {
		cls: 'dashboard-library-search',
		attr: { type: 'text', placeholder: t('library.searchPlaceholder') },
	});
	// Search + page survive the view's vault-event re-renders (deleting an
	// asset must not wipe the filter mid-cleanup) — module state, per view.
	const qKey = 'material#q';
	const pageKey = 'material#page';
	searchInput.value = recallUiState(qKey);

	/** Type filter as ONE dropdown button (Rae): four always-visible pills spent
	 *  a whole toolbar segment on a choice that changes rarely. The scope now
	 *  rides on a single button — icon plus the current label, because a bare
	 *  grid glyph would read as "view switch" rather than "every kind". Picking
	 *  rebuilds the button so its face follows the selection. Doc kinds
	 *  (pdf/epub/html/excalidraw/canvas) join the list from the model's shared
	 *  choices table — type-group headers label from the same source. */
	const TYPE_CHOICES: ReadonlyArray<{ key: MaterialKindFilter; labelKey: string; icon: string }> = [
		{ key: 'all', labelKey: 'material.typeAll', icon: 'layout-grid' },
		...MATERIAL_TYPE_CHOICES,
	];
	const typeToggle = toolbar.createDiv({ cls: 'dashboard-material-type-toggle' });
	const buildTypeToggle = (): void => {
		typeToggle.empty();
		createToolbarDropdown(typeToggle, kindFilter, TYPE_CHOICES.map(c => ({
			key: c.key,
			label: t(c.labelKey),
			icon: c.icon,
		})), (key) => {
			kindFilter = key as MaterialKindFilter;
			currentPage = 1;
			buildTypeToggle();
			render();
		}, { withLabel: true });
	};
	buildTypeToggle();

	const sortSelect = toolbar.createEl('select', { cls: 'dashboard-library-sort' });
	for (const opt of [
		{ value: 'modified', label: t('library.sortModified') },
		{ value: 'created', label: t('library.sortCreated') },
		{ value: 'name', label: t('library.sortName') },
		{ value: 'size', label: t('material.sortSize') },
	] as const) {
		sortSelect.createEl('option', { text: opt.label, attr: { value: opt.value } });
	}
	sortSelect.value = sortBy;
	const sortDirBtn = toolbar.createDiv({ cls: 'dashboard-library-sort-dir' });
	const updateSortIcon = (): void => setIcon(sortDirBtn, sortDesc ? 'arrow-down-wide-narrow' : 'arrow-up-wide-narrow');
	updateSortIcon();
	sortDirBtn.addEventListener('click', () => {
		sortDesc = !sortDesc;
		app.saveLocalStorage(`${SORT_STORAGE_KEY}-desc`, sortDesc ? 'desc' : 'asc');
		updateSortIcon();
		currentPage = 1;
		render();
	});

	const groupSelect = toolbar.createEl('select', {
		cls: 'dashboard-library-sort dashboard-media-group-select',
		attr: { 'aria-label': t('media.groupBy'), title: t('media.groupBy') },
	});
	for (const opt of [
		{ value: 'none', label: t('media.groupNone') },
		{ value: 'folder', label: t('media.groupByFolder') },
		{ value: 'tag', label: t('media.groupByTag') },
		{ value: 'type', label: t('material.groupByType') },
	] as const) {
		groupSelect.createEl('option', { text: opt.label, attr: { value: opt.value } });
	}
	groupSelect.value = groupBy;
	groupSelect.addEventListener('change', () => {
		groupBy = groupSelect.value as MaterialGroupMode;
		app.saveLocalStorage(GROUP_STORAGE_KEY, groupBy);
		currentPage = 1;
		render();
	});

	const densityToggle = toolbar.createDiv({ cls: 'dashboard-library-view-toggle' });
	const sizeShort: Record<MaterialDensity, string> = { small: 'S', medium: 'M', large: 'L' };
	const buildDensityToggle = (): void => {
		densityToggle.empty();
		createToolbarDropdown(densityToggle, density.value, (['small', 'medium', 'large'] as MaterialDensity[]).map(s => ({
			key: s,
			label: t('media.size' + s.charAt(0).toUpperCase() + s.slice(1)),
			short: sizeShort[s],
		})), (key) => {
			density.value = key as MaterialDensity;
			app.saveLocalStorage(DENSITY_STORAGE_KEY, density.value);
			buildDensityToggle();
			relayout();
		});
	};
	buildDensityToggle();

	// Tag filter funnel + active-filter chips row
	const filterBtn = toolbar.createDiv({ cls: 'dashboard-library-filter-btn' });
	setIcon(filterBtn, 'filter');
	filterBtn.title = t('media.quickFilter');

	// One-click collapse/expand of every group — lives beside the funnel (both
	// are grouping controls, Rae); grouped views only.
	const collapseAllBtn = toolbar.createDiv({
		cls: 'dashboard-library-view-btn dashboard-material-collapse-all is-hidden',
		attr: { 'aria-label': t('library.collapseAllGroups'), title: t('library.collapseAllGroups'), role: 'button' },
	});
	setIcon(collapseAllBtn, 'chevrons-down-up');
	collapseAllBtn.addEventListener('click', () => toggleAllGroups());

	function closeFilterPopup(): void {
		if (outsideClickHandler) {
			activeDocument.removeEventListener('click', outsideClickHandler);
			outsideClickHandler = null;
		}
		if (filterPopup) { filterPopup.remove(); filterPopup = null; }
	}

	function toggleFilterTag(tag: string): void {
		filterTags = filterTags.includes(tag)
			? filterTags.filter(tg => tg !== tag)
			: [...filterTags, tag];
		currentPage = 1;
		render();
		// Rebuild the popup in place: chips flip their active state AND the
		// clear button appears the moment the first filter gets picked (it
		// used to exist only if a filter was already set when the popup
		// opened — picking a tag inside a fresh popup offered no way back).
		renderFilterPopup();
	}

	/** (Re)build the filter popup's rows: label + tag chips + the clear
	 *  button whenever any filter is active. */
	function renderFilterPopup(): void {
		if (!filterPopup) return;
		filterPopup.empty();
		if (tagStore) {
			const tagRow = filterPopup.createDiv({ cls: 'dashboard-library-quickfilter-row' });
			tagRow.createDiv({ cls: 'dashboard-library-quickfilter-label', text: t('media.filterTags') });
			const chips = tagRow.createDiv({ cls: 'dashboard-library-filter-chips' });
			renderTagsSelector(chips, tagStore.getAllTags(), filterTags, (tag) => toggleFilterTag(tag));
		} else {
			filterPopup.createDiv({ cls: 'dashboard-library-config-hint', text: t('material.cfgBtnHint') });
		}
		if (filterTags.length > 0) {
			const clearBtn = filterPopup.createEl('button', { cls: 'dashboard-library-filter-popup-clear', text: t('library.clearFilters') });
			clearBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				filterTags = [];
				currentPage = 1;
				render();
				closeFilterPopup();
			});
		}
	}

	function openFilterPopup(): void {
		closeFilterPopup();
		closePinPopup();
		filterPopup = mountThemedBodyPopup(filterBtn, 'dashboard-library-filter-popup', 'left');

		renderFilterPopup();
		outsideClickHandler = (e: MouseEvent): void => {
			if (!filterPopup) return;
			const target = e.target as Node;
			if (filterPopup.contains(target) || filterBtn.contains(target)) return;
			if (target.instanceOf(Element) && target.closest('.modal-container')) return;
			closeFilterPopup();
		};
		window.setTimeout(() => activeDocument.addEventListener('click', outsideClickHandler!), 0);
	}

	filterBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		if (filterPopup) closeFilterPopup(); else openFilterPopup();
	});

	toolbar.createDiv({ cls: 'dashboard-library-toolbar-spacer' });
	const countEl = toolbar.createDiv({ cls: 'dashboard-library-count' });
	const pageSizeSelect = toolbar.createEl('select', { cls: 'dashboard-library-page-size' });
	for (const size of PAGE_SIZE_OPTIONS) {
		const opt = pageSizeSelect.createEl('option', { text: t('library.pageSize', { count: size }), attr: { value: String(size) } });
		if (size === pageSize) opt.selected = true;
	}
	pageSizeSelect.addEventListener('change', () => {
		pageSize = parseInt(pageSizeSelect.value) || 50;
		currentPage = 1;
		render();
	});

	// Favorites-only view (heart): one click narrows the waterfall to the
	// collected materials, the next click restores everything.
	// Bare view-btn, no .dashboard-library-view-toggle chip-well around it
	// (Rae): the wrapper painted each button a gray pill, and the hidden
	// collapse button's empty wrapper showed up as a stray dot beside settings.
	const favoritesBtn = toolbar.createDiv({
		cls: 'dashboard-library-view-btn dashboard-material-favorites-btn',
		attr: { 'aria-label': t('material.favorites'), title: t('material.favorites'), role: 'button' },
	});
	setIcon(favoritesBtn, 'heart');
	favoritesBtn.addEventListener('click', () => {
		favoritesOnly = !favoritesOnly;
		currentPage = 1;
		render();
	});

	// Folder-settings pin (Rae): named snapshots of the scan scope + excluded
	// folders, one click to swap in. Directly right of the heart: click opens
	// a popup that saves the CURRENT settings under a typed name or picks an
	// existing page — frequent scope switches stop needing the settings modal.
	let pinPopup: HTMLElement | null = null;
	let pinOutsideClick: ((e: MouseEvent) => void) | null = null;
	/** Case-insensitive set equality — the pin rows mark the page whose
	 *  folders match the live config. */
	const foldersEqual = (a: readonly string[], b: readonly string[]): boolean => {
		if (a.length !== b.length) return false;
		const lower = new Set(b.map(f => f.toLowerCase()));
		return a.every(f => lower.has(f.toLowerCase()));
	};
	const pinScopeSummary = (page: Pick<MaterialFolderPage, 'includeFolders' | 'excludeFolders'>): string => {
		const scope = page.includeFolders.length > 0 ? page.includeFolders.join(', ') : t('material.pinScopeAll');
		return page.excludeFolders.length > 0
			? `${scope} · ${t('material.pinExcludes', { count: page.excludeFolders.length })}`
			: scope;
	};
	function closePinPopup(): void {
		if (pinOutsideClick) {
			activeDocument.removeEventListener('click', pinOutsideClick);
			pinOutsideClick = null;
		}
		if (pinPopup) { pinPopup.remove(); pinPopup = null; }
	}
	/** (Re)build the pin popup in place: save-current row on top, the saved
	 *  pages below — always re-read through the hooks so saves/deletes show. */
	function renderPinPopup(): void {
		if (!pinPopup || !ctx.folderPages) return;
		const pages = ctx.folderPages.list();
		const live = ctx.getConfig();
		pinPopup.empty();
		pinPopup.createDiv({ cls: 'dashboard-library-quickfilter-label', text: t('material.pinSaveCurrent') });
		const saveRow = pinPopup.createDiv({ cls: 'dashboard-material-pin-save' });
		const nameInput = saveRow.createEl('input', {
			cls: 'dashboard-media-filter-folder dashboard-material-pin-input',
			attr: { type: 'text', placeholder: t('material.pinNamePlaceholder') },
		});
		const saveCurrent = (): void => {
			const name = nameInput.value.trim();
			if (!name) { new Notice(t('material.pinNameRequired')); return; }
			// Same-name saves refresh the existing page: a page is a living
			// snapshot of scope + excludes, so re-saving after configuring the
			// excluded folders picks them up (they used to be frozen at the
			// first save, which is how saved pages came back without them).
			const updated = ctx.folderPages!.save(name, ctx.getConfig());
			nameInput.value = '';
			new Notice(updated ? t('material.pinUpdated', { name }) : t('material.pinSaved', { name }));
			renderPinPopup();
		};
		nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveCurrent(); } });
		saveRow.createEl('button', {
			cls: 'dashboard-library-filter-popup-clear dashboard-material-pin-savebtn',
			text: t('common.save'),
			attr: { type: 'button' },
		}).addEventListener('click', (ev) => { ev.stopPropagation(); saveCurrent(); });

		pinPopup.createDiv({ cls: 'dashboard-library-quickfilter-label', text: t('material.pinSavedPages') });
		if (pages.length === 0) {
			pinPopup.createDiv({ cls: 'dashboard-library-config-hint', text: t('material.pinEmpty') });
			return;
		}
		for (const page of pages) {
			const row = pinPopup.createDiv({
				cls: 'dashboard-material-pin-row'
					+ (foldersEqual(page.includeFolders, live.includeFolders) && foldersEqual(page.excludeFolders, live.excludeFolders) ? ' active' : ''),
				attr: { role: 'button' },
			});
			const main = row.createDiv({ cls: 'dashboard-material-pin-main' });
			main.createDiv({ cls: 'dashboard-material-pin-name', text: page.name });
			main.createDiv({ cls: 'dashboard-material-pin-scope', text: pinScopeSummary(page) });
			const del = row.createSpan({
				cls: 'dashboard-material-pin-del',
				text: '×',
				attr: { title: t('material.pinDelete'), 'aria-label': t('material.pinDelete') },
			});
			del.addEventListener('click', (ev) => {
				ev.stopPropagation();
				ctx.folderPages!.remove(page.id);
				renderPinPopup();
			});
			row.addEventListener('click', () => {
				// Only the folder settings ride the page — every other config
				// field (import/archive destinations, skill buttons) stays.
				ctx.onConfigChange({
					...ctx.getConfig(),
					includeFolders: [...page.includeFolders],
					excludeFolders: [...page.excludeFolders],
				});
				currentPage = 1;
				closePinPopup();
				new Notice(t('material.pinApplied', { name: page.name }));
				render();
			});
		}
	}
	function openPinPopup(): void {
		closeFilterPopup();
		pinPopup = mountThemedBodyPopup(pinBtn, 'dashboard-library-filter-popup dashboard-material-pinpop', 'right');
		renderPinPopup();
		pinOutsideClick = (e: MouseEvent): void => {
			if (!pinPopup) return;
			const target = e.target as Node;
			if (pinPopup.contains(target) || pinBtn.contains(target)) return;
			if (target.instanceOf(Element) && target.closest('.modal-container')) return;
			closePinPopup();
		};
		window.setTimeout(() => activeDocument.addEventListener('click', pinOutsideClick!), 0);
	}
	const pinBtn = toolbar.createDiv({
		cls: 'dashboard-library-view-btn dashboard-material-pin-btn',
		attr: { 'aria-label': t('material.pin'), title: t('material.pin'), role: 'button' },
	});
	setIcon(pinBtn, 'pin');
	// No storage hooks (harness mounts without them) → the button hides.
	if (!ctx.folderPages) pinBtn.addClass('is-hidden');
	pinBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		if (pinPopup) closePinPopup(); else openPinPopup();
	});

	// Card style switch (Rae): flips between the original cover-only tiles and
	// the Pin (polaroid) cards. The button shows the CURRENT style.
	const styleBtn = toolbar.createDiv({
		cls: 'dashboard-library-view-btn dashboard-material-style-btn',
		attr: { role: 'button' },
	});
	const updateStyleBtn = (): void => {
		const polaroid = cardStyle.value === 'polaroid';
		const label = polaroid ? t('material.stylePolaroid') : t('material.stylePlain');
		setIcon(styleBtn, polaroid ? 'layout-template' : 'image');
		styleBtn.setAttribute('title', label);
		styleBtn.setAttribute('aria-label', label);
	};
	updateStyleBtn();
	styleBtn.addEventListener('click', () => {
		cardStyle.value = cardStyle.value === 'polaroid' ? 'plain' : 'polaroid';
		app.saveLocalStorage(CARD_STYLE_STORAGE_KEY, cardStyle.value);
		currentPage = 1;
		updateStyleBtn();
		render();
	});

	const settingsBtn = toolbar.createDiv({
		cls: 'dashboard-library-view-btn dashboard-material-settings-btn',
		attr: { 'aria-label': t('material.cfgTitle'), title: t('material.cfgTitle'), role: 'button' },
	});
	setIcon(settingsBtn, 'settings');
	settingsBtn.addEventListener('click', () => ctx.onOpenSettings());

	// ---- result areas ----------------------------------------------------
	const filterChipsRow = content.createDiv({ cls: 'dashboard-library-filter-tags dashboard-material-filter-row' });
	/** The bare results area doubles as the fallback drop zone (no import key
	 *  = the configured default folder); group headers/bodies are their own
	 *  zones stamped per render. */
	const resultArea = content.createDiv({ cls: `dashboard-material-area ${MATERIAL_DROPZONE_CLASS}` });
	/** Pagination keeps the shared library chrome but adds the material class:
	 *  Rae wants the page row to be pure transparent text (no chips, no bar) so
	 *  the bottom of the page reads as more material space. */
	const paginationArea = content.createDiv({ cls: 'dashboard-library-pagination dashboard-material-pagination' });
	/** Right floating action rail: select toggle + skill buttons + batch
	 *  actions, icons only (Rae) — replaces the old bottom batch bar. */
	const actionRail = content.createDiv({ cls: 'dashboard-material-actionrail' });
	/** Where an OS file drop will land, shown while dragging. Absolutely
	 *  positioned over the area and pointer-events:none so it never eats the
	 *  drop itself. */
	const dropHint = content.createDiv({ cls: 'dashboard-material-drophint is-hidden' });
	/** Rubber-band selection rectangle while dragging (select mode). */
	let marqueeEl: HTMLElement | null = null;
	/** Document-capture gesture teardown (marquee drags) — run on destroy so
	 *  an interrupted drag never leaks its move listeners. */
	const gestureDisposers: Array<() => void> = [];
	/** Left group-navigation rail (grouped views only, section-rail styling). */
	let groupRail: HTMLElement | null = null;
	const groupRailOptions = {
		rowsRoot: resultArea,
		rowsSelector: '.dashboard-media-group-header',
		side: 'left' as const,
	};

	// Resize-driven relayout: one observer on the area for the whole
	// controller lifetime (tiles move between columns when the pane resizes).
	let resizeObserver: ResizeObserver | null = null;
	if (typeof ResizeObserver !== 'undefined') {
		resizeObserver = new ResizeObserver(() => { relayout(); });
		resizeObserver.observe(resultArea);
	}

	const mounter = createLazyVideoMounter();

	function destroy(): void {
		generation++;
		warmUpStopped = true;
		cancelPendingOpen();
		for (const dispose of gestureDisposers.splice(0)) dispose();
		marqueeEl?.remove();
		marqueeEl = null;
		// A 0-row remount detaches the live rail's listeners; the element
		// itself is removed below.
		renderSectionRail(content, 0, [], groupRailOptions);
		groupRail?.remove();
		groupRail = null;
		resizeObserver?.disconnect();
		disposeDrop();
		disposeMoveDrop();
		mounter?.disconnect();
		releaseVideoMedia(resultArea);
		closeFilterPopup();
		closePinPopup();
		if (imgPoolSweepTimer !== null) {
			window.clearTimeout(imgPoolSweepTimer);
			imgPoolSweepTimer = null;
		}
		materialImgPool.clear();
	}

	// ---- tile actions ----------------------------------------------------
	const fileOf = (path: string): TFile | null => app.vault.getFileByPath(path) ?? null;

	async function deleteItems(paths: readonly string[]): Promise<void> {
		if (paths.length === 0) return;
		const confirmed = await showConfirmDialog(app, {
			title: t('common.confirmDelete'),
			message: paths.length === 1
				? t('media.confirmDelete', { name: paths[0]!.slice(paths[0]!.lastIndexOf('/') + 1) })
				: t('material.confirmDeleteBatch', { count: String(paths.length) }),
		});
		if (!confirmed) return;
		let failed = 0;
		for (const path of paths) {
			const file = fileOf(path);
			if (!file) continue;
			try { await trashMediaFile(app, file); selected.delete(path); } catch { failed++; }
		}
		if (failed > 0) new Notice(t('media.deleteFailed'));
		else new Notice(t('media.deleted'));
		render();
	}

	/** Absolute on-disk location of a vault path (Rae: copied paths must be
	 *  absolute). Falls back to the vault-relative path when the adapter
	 *  exposes no basePath (tests, unusual adapters). */
	function absolutePath(path: string): string {
		const adapter = app.vault.adapter as { basePath?: string } | null | undefined;
		const base = typeof adapter?.basePath === 'string' ? adapter.basePath.replace(/\/+$/, '') : '';
		return base ? `${base}/${path}` : path;
	}

	function copyPaths(paths: readonly string[]): void {
		if (paths.length === 0 || typeof navigator === 'undefined' || !navigator.clipboard) return;
		void navigator.clipboard.writeText(paths.map(absolutePath).join('\n'))
			.then(() => new Notice(t('material.copied', { count: String(paths.length) })))
			.catch(() => new Notice(t('material.copyFailed')));
	}

	/** Move files into a folder (shared by the rail's picker flow and the
	 *  folder-group drag-drop): rename per file, skip same-destination and
	 *  name collisions, one Notice each for moved/skipped. */
	async function movePathsTo(paths: readonly string[], rawFolder: string): Promise<void> {
		if (paths.length === 0) return;
		const folder = rawFolder.replace(/\/+$/, '');
		let moved = 0;
		let skipped = 0;
		for (const path of paths) {
			const file = fileOf(path);
			if (!file) continue;
			const name = path.slice(path.lastIndexOf('/') + 1);
			const newPath = folder ? `${folder}/${name}` : name;
			if (newPath === path) continue;
			if (app.vault.getAbstractFileByPath(newPath)) { skipped++; continue; }
			try {
				await app.fileManager.renameFile(file, newPath);
				selected.delete(path);
				moved++;
			} catch { skipped++; }
		}
		if (moved > 0) new Notice(t('material.moved', { count: String(moved) }));
		if (skipped > 0) new Notice(t('material.moveSkipped', { count: String(skipped) }));
		render();
	}

	async function moveItems(paths: readonly string[]): Promise<void> {
		if (paths.length === 0) return;
		new PathPickerModal(app, 'folder', target => {
			void movePathsTo(paths, target);
		}).open();
	}

	/** Archive the selection into the configured archive folder (Rae): one
	 *  click moves every selected file there via movePathsTo (same-target and
	 *  name-collision skips + the moved/skipped notices come with it). No
	 *  folder configured → a notice points at the setting instead of guessing
	 *  a destination. */
	function archiveItems(paths: readonly string[]): void {
		if (paths.length === 0) return;
		const folder = normalizeImportFolder(ctx.getConfig().archiveFolder ?? '');
		if (!folder) {
			new Notice(t('material.archiveUnset'));
			return;
		}
		void movePathsTo(paths, folder);
	}

	function openTagEditor(item: MaterialItem): void {
		if (!tagStore) return;
		const file = fileOf(item.path);
		if (!file) return;
		new MediaTagEditModal(
			app,
			file,
			tagStore.getTags(item.path),
			tagStore.getAllTags(),
			(tags) => {
				if (tagStore.setTags(item.path, tags)) render();
			},
		).open();
	}

	/** Batch-tag every selected file (adds the typed/picked tags; keeps
	 *  existing). Popup floats beside the right action rail; the existing
	 *  tags are one click away — chips toggle into the input, which also
	 *  accepts free-typed comma-separated tags. */
	function batchTag(): void {
		if (!tagStore || selected.size === 0) return;
		const paths = [...selected];
		const allTags = tagStore.getAllTags();
		const row = activeDocument.body.createDiv({ cls: 'dashboard-library-filter-popup dashboard-material-tagpop' });
		const railRect = actionRail.getBoundingClientRect();
		row.setCssProps({
			position: 'fixed',
			right: `${Math.max(12, window.innerWidth - railRect.left + 10)}px`,
			top: '50%',
			transform: 'translateY(-50%)',
			zIndex: '10000',
		});
		const inputRow = row.createDiv({ cls: 'dashboard-material-tagpop-row' });
		const input = inputRow.createEl('input', {
			cls: 'dashboard-media-filter-folder',
			attr: { type: 'text', placeholder: allTags.slice(0, 5).join(' / ') || t('material.batchTag') },
		});
		const apply = inputRow.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--confirm', text: t('common.save') });
		const pickedTags = (): string[] =>
			input.value.split(/[,，]/).map(s => s.trim()).filter(s => s.length > 0);
		const chipsHost = row.createDiv({ cls: 'dashboard-library-filter-chips dashboard-material-tagpop-chips' });
		const syncChips = (): void => {
			renderTagsSelector(chipsHost, allTags, pickedTags(), (tag) => {
				const picked = pickedTags();
				input.value = (picked.includes(tag)
					? picked.filter(tg => tg !== tag)
					: [...picked, tag]).join(', ');
				syncChips();
			});
		};
		syncChips();
		const close = (): void => { row.remove(); activeDocument.removeEventListener('click', outside, true); };
		const outside = (e: MouseEvent): void => {
			const target = e.target as Node;
			if (row.contains(target)) return;
			close();
		};
		apply.addEventListener('click', () => {
			for (const tag of pickedTags()) {
				for (const path of paths) {
					const next = new Set(tagStore.getTags(path));
					next.add(tag);
					tagStore.setTags(path, [...next]);
				}
			}
			close();
			render();
		});
		input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply.click(); } });
		input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
		window.setTimeout(() => {
			activeDocument.addEventListener('click', outside, true);
			input.focus();
		}, 0);
	}

	/** Dispatch the current selection through one configured skill button. */
	function dispatchMaterialSkill(button: MaterialSkillButton): void {
		const paths = [...selected];
		if (paths.length === 0) return;
		dispatchSkill(
			app,
			{
				label: button.label || button.agent,
				skillName: button.skillName,
				promptTemplate: effectiveMaterialTemplate(button),
				agent: button.agent,
				...(button.directSend === true ? { directSend: true } : {}),
			},
			materialSkillVars(paths),
			{ directSend: false },
			// Whole-selection guarantee: templates that only reference {path}
			// (singular) used to carry just the first pick — every selected
			// material must reach the agent regardless of the template.
			{ selectionPaths: paths },
		);
	}

	// ---- tiles -----------------------------------------------------------
	/** Resolved text-tile covers keyed by path — survives re-renders so
	 *  probing and layout can share the same resolution. '' = no cover. */
	const textCoverCache = new Map<string, string>();
	/** Generated doc-kind covers (pdf/epub/html/excalidraw/canvas), path +
	 *  mtime keyed with in-flight dedup; null = resolved to "no cover" (icon
	 *  tile). Survives re-renders like every other cache here. */
	const docCovers = new DocCoverCache(ctx.docCoverResolver ?? defaultDocCoverResolver);

	/** Synchronous doc-cover read for the render loop. undefined = not
	 *  resolved yet (tile falls back to the icon placeholder until the async
	 *  pipeline backfills it). */
	function docCoverOf(item: MaterialItem): DocCover | null | undefined {
		if (!isDocKind(item.kind)) return null;
		const file = fileOf(item.path);
		if (!file) return null;
		return docCovers.get(item.path, file.stat.mtime);
	}

	/** Effective tile aspect: video placeholder 16:9, doc kinds their format
	 *  default (A4 / book cover / viewport / sketchpad) until a generated
	 *  cover settles, everything else the probed ratio (4/3 until it
	 *  settles). */
	function aspectOf(item: MaterialItem): number {
		if (item.kind === 'video') return MATERIAL_VIDEO_ASPECT;
		const cached = aspectCache.get(item.path);
		if (cached) return cached;
		if (isDocKind(item.kind)) return MATERIAL_DOC_ASPECTS[item.kind] ?? MATERIAL_IMAGE_ASPECT;
		return MATERIAL_IMAGE_ASPECT;
	}

	/** Aspects that need no async probe: cached images/text-covers, plus the
	 *  kinds that render at a fixed ratio (video). Doc kinds are ready once
	 *  their cover is RESOLVED — a null resolution mounts at the format
	 *  default immediately; an unresolved one holds. */
	function isLayoutReady(item: MaterialItem): boolean {
		if (item.kind === 'image' || (item.kind === 'text' && textCoverOf(item) !== '')) {
			return aspectCache.has(item.path);
		}
		if (isDocKind(item.kind)) return docCoverOf(item) !== undefined;
		return true;
	}

	/** Image probing available wherever the Image constructor works — mobile
	 *  included: the tiles' <img> already loads these very resource URLs, so
	 *  probing them costs a cache hit, not a second download. This is what
	 *  gives phones the true Pinterest-style masonry (varying card heights)
	 *  instead of a uniform 4:3 grid. Only the node harnesses lack Image. */
	function probingSupported(): boolean {
		const ImageCtor = typeof Image === 'undefined' ? undefined : Image;
		return typeof ImageCtor === 'function';
	}

	/** Kinds whose tile ratio comes from decoding an image (needs a probe):
	 *  images and gated text covers as before; doc kinds while their cover is
	 *  still generating (or generated but unmeasured, e.g. an EPUB's cover
	 *  bytes). A doc item resolved to "no cover" needs nothing. */
	function isProbeable(item: MaterialItem): boolean {
		if (isDocKind(item.kind)) {
			const cover = docCoverOf(item);
			if (cover === undefined) return true;
			if (cover === null) return false;
			return !cover.aspect && !aspectCache.has(item.path);
		}
		return item.kind === 'image' || (item.kind === 'text' && textCoverOf(item) !== '');
	}

	/** Resolve a text file's frontmatter cover (封面/cover or any image-looking
	 *  property) into a tile src. Reuses the library gallery's extraction so
	 *  both surfaces agree on what counts as a cover. */
	function textCoverOf(item: MaterialItem): string {
		if (textCoverCache.has(item.path)) return textCoverCache.get(item.path)!;
		let src = '';
		const file = fileOf(item.path);
		const cache = file ? (app.metadataCache as unknown as {
			getFileCache?: (f: TFile) => { frontmatter?: Record<string, unknown> } | null;
			getFirstLinkpathDest?: (link: string, from: string) => { path: string } | null;
		}) : null;
		const fm = cache?.getFileCache?.(file!)?.frontmatter ?? null;
		const candidate = fm ? extractCoverValue(fm) : null;
		if (candidate) {
			const raw = candidate.value;
			if (/^(https?:|data:)/i.test(raw)) src = raw;
			else {
				const dest = cache?.getFirstLinkpathDest?.(raw, item.path);
				src = resolveVaultImage(app, dest ? dest.path : raw) ?? '';
			}
		}
		textCoverCache.set(item.path, src);
		return src;
	}

	/** Single-click open runs on a short delay so double-click can cancel it
	 *  and rename instead — a plain immediate open made the first click of a
	 *  dblclick pop the lightbox, leaving rename unreachable. */
	const OPEN_DELAY_MS = 240;
	let pendingOpenTimer: number | null = null;
	function cancelPendingOpen(): void {
		if (pendingOpenTimer !== null) {
			window.clearTimeout(pendingOpenTimer);
			pendingOpenTimer = null;
		}
	}
	function scheduleOpen(item: MaterialItem, openItem: (item: MaterialItem) => void): void {
		cancelPendingOpen();
		pendingOpenTimer = window.setTimeout(() => {
			pendingOpenTimer = null;
			openItem(item);
		}, OPEN_DELAY_MS);
	}

	/** Inline rename on the name row (double-click, both modes). */
	function startRename(item: MaterialItem, name: HTMLElement): void {
		const file = fileOf(item.path);
		if (!file || name.querySelector('input')) return;
		const original = item.basename;
		name.empty();
		const input = name.createEl('input', { cls: 'dashboard-library-table-edit-input', attr: { type: 'text', value: original } });
		input.focus();
		input.select();
		const finish = async (save: boolean): Promise<void> => {
			if (!input.isConnected) return;
			const raw = input.value.trim();
			input.remove();
			if (!save || !raw || raw === original) { name.textContent = original; return; }
			name.textContent = raw;
			try {
				await renameMediaFile(app, file, raw);
				render();
			} catch {
				new Notice(t('media.renameFailed'));
				name.textContent = original;
			}
		};
		input.addEventListener('keydown', (ke) => {
			if (ke.key === 'Enter') { ke.preventDefault(); void finish(true); }
			else if (ke.key === 'Escape') { ke.preventDefault(); void finish(false); }
		});
		input.addEventListener('blur', () => { void finish(true); });
	}

	/** Decoded-image pool, keyed by item path. Re-renders reparent the SAME
	 *  <img> node instead of minting a fresh one: a new element re-fetches
	 *  and re-decodes even from cache, and that blank-then-fill repaint wave
	 *  across every tile was the "screen keeps switching" feel on filter
	 *  clicks. A changed src (cover swap / file replaced) rebuilds. */
	const materialImgPool = new Map<string, HTMLElement>();
	function adoptMaterialImg(host: HTMLElement, key: string, src: string, alt: string): void {
		const pooled = materialImgPool.get(key);
		if (pooled && pooled.getAttribute('src') === src) {
			pooled.setAttribute('alt', alt);
			host.appendChild(pooled);
			return;
		}
		const img = host.createEl('img', {
			cls: 'dashboard-material-img',
			attr: { src, alt, loading: 'lazy' },
		});
		materialImgPool.set(key, img);
	}

	/** Prune pool entries whose element left the DOM. Delayed a second so
	 *  deferred (probe-held) tiles reconnect through their flush first. */
	let imgPoolSweepTimer: number | null = null;
	function scheduleImgPoolSweep(): void {
		if (imgPoolSweepTimer !== null) window.clearTimeout(imgPoolSweepTimer);
		imgPoolSweepTimer = window.setTimeout(() => {
			imgPoolSweepTimer = null;
			for (const [key, el] of [...materialImgPool]) {
				if (!el.isConnected) materialImgPool.delete(key);
			}
		}, 1000);
	}

	/** Icon-tile placeholder while a doc cover is still generating (or when
	 *  none could be produced): centered type glyph + extension strip, in the
	 *  same slot a cover image would occupy. */
	function buildDocPlaceholder(thumb: HTMLElement, item: MaterialItem): void {
		const ph = thumb.createDiv({ cls: 'dashboard-material-docph' });
		const iconHost = ph.createDiv({ cls: 'dashboard-material-docph-icon' });
		setIcon(iconHost, MATERIAL_TYPE_CHOICES.find(c => c.key === item.kind)?.icon ?? 'file');
		ph.createDiv({
			cls: 'dashboard-material-docph-ext',
			text: item.kind === 'excalidraw' ? 'EXCALIDRAW' : (item.ext || item.kind).toUpperCase(),
		});
	}

	/** Swap a generated cover into a live icon tile (the async resolution
	 *  finished after the tile had already mounted at its placeholder). */
	function applyDocCoverInPlace(item: MaterialItem, cover: DocCover): void {
		for (const tile of Array.from(resultArea.querySelectorAll<HTMLElement>('.dashboard-material-tile'))) {
			if (tile.dataset.materialPath !== item.path) continue;
			const thumb = tile.querySelector<HTMLElement>('.dashboard-material-thumb');
			const ph = thumb?.querySelector<HTMLElement>('.dashboard-material-docph');
			if (!thumb || !ph) continue;
			ph.remove();
			adoptMaterialImg(thumb, item.path, cover.src, item.basename);
		}
	}

	/** Kick off (or join) cover generation for one doc item and backfill the
	 *  live tile when it lands: image in place, aspect into the cache, then
	 *  one relayout pass. Covers without a known aspect are probed like any
	 *  other image (probeAspect resolves 0 where probing is unavailable,
	 *  which just pins the format default). */
	function ensureDocCoverThenApply(item: MaterialItem): void {
		const gen = generation;
		void docCovers.ensure(item, app).then(cover => {
			if (gen !== generation || !cover) return;
			const apply = (aspect: number): void => {
				if (aspect > 0) aspectCache.set(item.path, aspect);
				else if (!aspectCache.has(item.path)) aspectCache.set(item.path, aspectOf(item));
				applyDocCoverInPlace(item, cover);
				relayout();
			};
			if (cover.aspect !== undefined) apply(cover.aspect);
			else void probeAspect(cover.src).then(apply);
		});
	}

	function buildTile(item: MaterialItem, openItem: (item: MaterialItem) => void): HTMLElement {
		const polaroid = cardStyle.value === 'polaroid';
		// Detached tile (global createDiv): built outside the DOM, then placed
		// into its waterfall column by layoutTiles' appendChild.
		const tile = createDiv({ cls: 'dashboard-material-tile dashboard-material-tile--' + (polaroid ? 'polaroid' : 'plain') });
		tile.dataset.materialPath = item.path;
		tile.dataset.cardStyle = polaroid ? 'polaroid' : 'plain';
		tile.setAttribute('role', 'button');
		// Draggable only in folder-group mode: dropping a tile onto another
		// folder group moves it there (see material-dnd.ts). Other modes have
		// no folder-keyed zones, so the drag would go nowhere.
		tile.draggable = groupBy === 'folder';

		// Polaroid (Pin style): photo + caption share one white paper block and
		// a macaron strip below carries tags/date/heart. Plain: the original
		// cover-only card — full-bleed cover with the caption + heart overlaid
		// on the image bottom, no strip of any kind below it.
		const coverHost = polaroid ? tile.createDiv({ cls: 'dashboard-material-photo' }) : tile;
		const thumb = coverHost.createDiv({ cls: 'dashboard-material-thumb dashboard-material-thumb--' + item.kind });
		thumb.style.aspectRatio = String(aspectOf(item));
		if (item.kind === 'text') {
			// Text tiles are cover-gated upstream, so a cover always exists.
			adoptMaterialImg(thumb, item.path, textCoverOf(item), item.basename);
		} else if (isDocKind(item.kind)) {
			// Doc kinds always tile: generated cover when it resolves, the
			// icon placeholder while pending (or for good when there is
			// nothing to show). Building the tile also starts generation so
			// the cover arrives even in environments without image probing.
			const cover = docCoverOf(item);
			if (cover) adoptMaterialImg(thumb, item.path, cover.src, item.basename);
			else buildDocPlaceholder(thumb, item);
			if (cover === undefined) ensureDocCoverThenApply(item);
		} else {
			const src = resolveVaultImage(app, item.path);
			if (src && item.kind === 'image') {
				adoptMaterialImg(thumb, item.path, src, item.basename);
			} else if (src) {
				thumb.createDiv({ cls: 'dashboard-material-video-ph' });
				if (mounter) mounter.observe(thumb, src);
				const play = thumb.createDiv({ cls: 'dashboard-media-play' });
				setIcon(play, 'play');
			} else {
				thumb.addClass('dashboard-media-thumb--broken');
			}
		}

		// Selection checkbox (select mode only; click anywhere on the tile
		// toggles too — the checkbox is the visual affordance).
		const check = thumb.createDiv({ cls: 'dashboard-material-check' });
		setIcon(check, 'check');

		// Hover actions: tag / move / delete
		const actions = coverHost.createDiv({ cls: 'dashboard-material-actions' });
		const tagBtn = actions.createEl('button', { cls: 'dashboard-media-delete dashboard-material-actbtn', attr: { 'aria-label': t('media.editTags') } });
		setIcon(tagBtn, 'tags');
		tagBtn.addEventListener('click', (e) => { e.stopPropagation(); openTagEditor(item); });
		const moveBtn = actions.createEl('button', { cls: 'dashboard-media-delete dashboard-material-actbtn', attr: { 'aria-label': t('material.batchMove') } });
		setIcon(moveBtn, 'folder-input');
		moveBtn.addEventListener('click', (e) => { e.stopPropagation(); void moveItems([item.path]); });
		const delBtn = actions.createEl('button', { cls: 'dashboard-qa-remove dashboard-media-delete dashboard-material-actbtn', attr: { 'aria-label': t('media.delete') } });
		setIcon(delBtn, 'trash-2');
		delBtn.addEventListener('click', (e) => { e.stopPropagation(); void deleteItems([item.path]); });

		// Caption host: polaroid keeps the caption in flow on the white paper
		// block and a macaron strip below carries tags/date/heart; plain lays
		// the caption + heart in ONE bar over the image bottom — nothing is
		// appended below the cover (Rae). `.dashboard-media-name` stays
		// off-limits (absolute overlay in the media section).
		let name: HTMLElement;
		let heartRow: HTMLElement;
		if (polaroid) {
			name = coverHost.createDiv({ cls: 'dashboard-material-name', text: item.basename });
			heartRow = tile.createDiv({ cls: 'dashboard-material-meta' });
			if (item.tags.length > 0) {
				const rowTags = heartRow.createDiv({ cls: 'dashboard-material-meta-tags' });
				for (const tag of item.tags.slice(0, 2)) rowTags.createSpan({ cls: 'dashboard-media-tile-tag', text: tag });
				if (item.tags.length > 2) rowTags.createSpan({ cls: 'dashboard-media-tile-tag dashboard-media-tile-tag--more', text: `+${item.tags.length - 2}` });
			}
			heartRow.createDiv({ cls: 'dashboard-material-meta-date', text: momentOf(item.ctime).format('YYYY-MM-DD') });
		} else {
			const bar = thumb.createDiv({ cls: 'dashboard-material-coverbar' });
			name = bar.createDiv({ cls: 'dashboard-material-name dashboard-material-name--plain', text: item.basename });
			heartRow = bar;
		}
		name.title = `${item.path}\n${item.ext}`;
		// Row tail (Rae): archive + delete hug the heart's LEFT. Both are
		// zero-width and click-through at rest and slide open on tile hover —
		// the title keeps its full room until the user is actually hovering.
		const tail = heartRow.createDiv({ cls: 'dashboard-material-rowtail' });
		const archiveBtn = tail.createEl('button', {
			cls: 'dashboard-material-quickact',
			attr: { type: 'button', 'aria-label': t('material.archive'), title: t('material.archive') },
		});
		setIcon(archiveBtn, 'archive');
		archiveBtn.addEventListener('click', (e) => { e.stopPropagation(); archiveItems([item.path]); });
		const quickDelBtn = tail.createEl('button', {
			cls: 'dashboard-material-quickact',
			attr: { type: 'button', 'aria-label': t('media.delete'), title: t('media.delete') },
		});
		setIcon(quickDelBtn, 'trash-2');
		quickDelBtn.addEventListener('click', (e) => { e.stopPropagation(); void deleteItems([item.path]); });
		const heart = tail.createDiv({
			cls: 'dashboard-material-heart' + (ctx.favorites?.has(item.path) ? ' is-fav' : ''),
			attr: { role: 'button', 'aria-label': t('material.favorites'), title: t('material.favorites') },
		});
		setIcon(heart, 'heart');
		heart.addEventListener('click', (e) => {
			// Heart flips in place — no re-render (a rebuild would yank the
			// scroll position and restart any playing preview). Exception:
			// un-favoriting inside the favorites-only view drops the tile,
			// otherwise a just-removed card lingers in the collection.
			e.stopPropagation();
			const fav = ctx.favorites?.toggle(item.path) ?? false;
			heart.toggleClass('is-fav', fav);
			if (favoritesOnly && !fav) render();
		});

		// Click opens on a delay (cancelable); double-click renames. The name
		// row stops propagation so its dblclick drives the same rename once.
		tile.addEventListener('dblclick', (e) => {
			e.stopPropagation();
			cancelPendingOpen();
			startRename(item, name);
		});
		const syncSelected = (): void => tile.toggleClass('is-selected', selected.has(item.path));
		tile.addEventListener('click', () => {
			if (selectMode) {
				cancelPendingOpen();
				if (selected.has(item.path)) selected.delete(item.path);
				else selected.add(item.path);
				syncSelected();
				renderActionRail();
				return;
			}
			scheduleOpen(item, openItem);
		});
		syncSelected();
		tile.toggleClass('is-select-mode', selectMode);
		return tile;
	}

	/** Build the waterfall column hosts and append tiles by assignment. Also
	 *  syncs each thumb's aspect-ratio with the (possibly just-probed) cache —
	 *  the settled ratio used to be patched per tile mid-probe, which made the
	 *  whole waterfall jump with every probe that came in. */
	function layoutTiles(colsHost: HTMLElement, tiles: readonly { el: HTMLElement; item: MaterialItem }[]): void {
		colsHost.empty();
		const cols = materialColumnCount(colsHost.clientWidth, density.value);
		const assignment = assignWaterfall(tiles.map(({ item }) => aspectOf(item)), cols);
		const colEls: HTMLElement[] = [];
		for (let i = 0; i < cols; i++) {
			colEls.push(colsHost.createDiv({ cls: 'dashboard-material-col' }));
		}
		tiles.forEach(({ el, item }, i) => {
			const thumb = el.querySelector<HTMLElement>('.dashboard-material-thumb');
			if (thumb) thumb.style.aspectRatio = String(aspectOf(item));
			colEls[assignment[i] ?? 0]!.appendChild(el);
		});
		colsHost.style.setProperty('--db-material-cols', String(cols));
	}

	/** Re-run the column layout of the CURRENT render (density change, pane
	 *  resize, settled aspect probes). Tiles are moved, not rebuilt. Flat view
	 *  has one column host; grouped views have one per group body, so every
	 *  host is re-flowed with its own tiles (grouped columns used to be left
	 *  with their fallback ratios whenever a probe settled). */
	function relayout(): void {
		const colsHosts = Array.from(resultArea.querySelectorAll<HTMLElement>('.dashboard-material-cols'));
		for (const colsHost of colsHosts) {
			const tiles: { el: HTMLElement; item: MaterialItem }[] = [];
			for (const el of Array.from(colsHost.querySelectorAll<HTMLElement>('.dashboard-material-tile'))) {
				const path = el.dataset.materialPath ?? '';
				const item = lastItems.get(path);
				if (item) tiles.push({ el, item });
			}
			if (tiles.length > 0) layoutTiles(colsHost, tiles);
		}
	}

	/** Items of the last render, keyed by path (relayout + lightbox order). */
	const lastItems = new Map<string, MaterialItem>();

	/** Probe one item's aspect (images, gated text covers) or resolve + probe
	 *  a doc-kind cover. Returns true when work went async — `done` fires
	 *  exactly once when it settles; false when the item resolved
	 *  synchronously (already cached in that case). Aspect writes are
	 *  cache-only, safe across generations. */
	function startItemProbe(item: MaterialItem, done: () => void): boolean {
		const settle = (aspect: number): void => {
			aspectCache.set(item.path, aspect > 0 ? aspect : aspectOf(item));
			done();
		};
		if (isDocKind(item.kind)) {
			void docCovers.ensure(item, app).then(cover => {
				if (cover && cover.aspect !== undefined) { settle(cover.aspect); return; }
				if (cover) { void probeAspect(cover.src).then(settle); return; }
				settle(0);
			});
			return true;
		}
		const src = item.kind === 'text' ? textCoverOf(item) : resolveVaultImage(app, item.path);
		if (!src) { aspectCache.set(item.path, aspectOf(item)); return false; }
		void probeAspect(src).then(settle);
		return true;
	}

	/** Probe the page's unmeasured images (and text-tile covers). Settled
	 *  probes land in the cache and flush the blocks holding deferred tiles
	 *  in one pass — nothing ever lays out at the fallback ratio only to jump
	 *  when the real ratio arrives (the filter "quick reshuffle" fix). */
	function probeAspects(items: readonly MaterialItem[], gen: number): void {
		if (!probingSupported()) return;
		const pending = items.filter(it => !aspectCache.has(it.path) && isProbeable(it));
		let inflight = 0;
		let queued = [...pending];
		const pump = (): void => {
			if (gen !== generation) return;
			while (inflight < 8 && queued.length > 0) {
				const item = queued.shift()!;
				if (startItemProbe(item, () => { inflight--; pump(); })) inflight++;
			}
			if (queued.length === 0 && inflight === 0) flushPendingBlocks(gen);
		};
		pump();
	}

	/** Lay out the blocks whose tiles waited on aspect probes — one pass, all
	 *  at their final ratios. Doc tiles whose covers resolved while they
	 *  waited are rebuilt first (they were built as icon placeholders; the
	 *  deferred elements are detached, so swapping the record's entry is
	 *  enough). */
	function flushPendingBlocks(gen: number): void {
		if (gen !== generation) return;
		for (const [colsHost, record] of pendingBlocks) {
			pendingBlocks.delete(colsHost);
			if (record.gen !== gen) continue;
			const tiles = record.opener
				? record.tiles.map(t => {
					if (!isDocKind(t.item.kind)) return t;
					const cover = docCoverOf(t.item);
					if (!cover || !t.el.querySelector('.dashboard-material-docph')) return t;
					return { el: buildTile(t.item, record.opener!), item: t.item };
				})
				: record.tiles;
			layoutTiles(colsHost, tiles);
		}
	}

	/** Background aspect warm-up: fill the cache for every probeable item of
	 *  the scan scope (concurrency 4, below the visible page's 8, so the
	 *  first paint's probes always win the slots). Cache-only — it never
	 *  touches tiles, so it needs no generation guards and safely spans
	 *  renders; destroy() stops it. */
	let warmUpStopped = false;
	function warmAspectCache(): void {
		// Desktop only: this decodes EVERY image of the scan scope in the
		// background — fine on a laptop, too heavy for a phone. Phones and
		// tablets still get true ratios for what they actually view via the
		// page-level probeAspects path.
		if (!probingSupported() || Platform.isMobile) return;
		const records: MaterialFileRecord[] = app.vault.getFiles().map(f => ({
			path: f.path,
			basename: f.basename,
			extension: f.extension,
			stat: { mtime: f.stat.mtime, ctime: f.stat.ctime, size: f.stat.size },
		}));
		const all = buildMaterialItems(records, path => tagStore?.getTags(path) ?? [], config);
		// Doc kinds stay out of the background warm-up: their covers read
		// whole files (EPUB/PDF archives can be huge) — they generate on
		// first page view instead and cache from there.
		const queue = all.filter(it => !isDocKind(it.kind) && !aspectCache.has(it.path) && isProbeable(it));
		let inflight = 0;
		const pump = (): void => {
			if (warmUpStopped) return;
			while (inflight < 4 && queue.length > 0) {
				const item = queue.shift()!;
				const src = item.kind === 'text' ? textCoverOf(item) : resolveVaultImage(app, item.path);
				if (!src) { aspectCache.set(item.path, aspectOf(item)); continue; }
				inflight++;
				void probeAspect(src).then(aspect => {
					inflight--;
					// Cache the fallback too, same as the visible probes.
					aspectCache.set(item.path, aspect > 0 ? aspect : aspectOf(item));
					pump();
				});
			}
		};
		pump();
	}

	function updateFilterChips(): void {
		filterChipsRow.empty();
		filterBtn.classList.toggle('active', filterTags.length > 0);
		for (const tag of filterTags) {
			const chip = filterChipsRow.createDiv({ cls: 'dashboard-library-filter-tag dashboard-library-filter-tag--tag' });
			chip.createSpan({ cls: 'dashboard-library-filter-tag-label', text: `#${tag}` });
			chip.createSpan({ cls: 'dashboard-library-filter-tag-x', text: '×' }).addEventListener('click', () => toggleFilterTag(tag));
		}
	}

	/** Right action rail: ALWAYS mounted — the select toggle must be
	 *  reachable to enter select mode, and the skill buttons must be
	 *  discoverable right after they're configured (Rae). Empty selection
	 *  renders the batch buttons disabled, not hidden. Icon-only, with
	 *  tooltips. */
	function renderActionRail(): void {
		actionRail.empty();
		const empty = selected.size === 0;

		const selBtn = actionRail.createDiv({
			cls: 'dashboard-library-view-btn dashboard-material-railbtn dashboard-material-select-toggle' + (selectMode ? ' active' : ''),
			attr: { 'aria-label': t('material.selectMode'), title: t('material.selectMode'), role: 'button' },
		});
		setIcon(selBtn, selectMode ? 'check-square' : 'square');
		selBtn.addEventListener('click', () => {
			selectMode = !selectMode;
			if (!selectMode) selected.clear();
			render();
		});
		if (selected.size > 0) {
			actionRail.createDiv({ cls: 'dashboard-material-railcount', text: String(selected.size) });
		}

		actionRail.createDiv({ cls: 'dashboard-material-raildivider' });

		for (const button of config.skillButtons) {
			const label = button.label || button.agent;
			const btn = actionRail.createEl('button', {
				cls: 'dashboard-material-railbtn dashboard-material-railbtn--skill',
				attr: { type: 'button', 'aria-label': label, title: label, ...(empty ? { disabled: 'disabled' } : {}) },
			});
			setIcon(btn, button.icon || 'sparkles');
			btn.addEventListener('click', () => dispatchMaterialSkill(button));
		}

		const mkRailBtn = (icon: string, label: string, onClick: () => void, extraCls = '', alwaysEnabled = false): HTMLElement => {
			const btn = actionRail.createEl('button', {
				cls: `dashboard-material-railbtn ${extraCls}`.trim(),
				attr: { type: 'button', 'aria-label': label, title: label, ...(!alwaysEnabled && empty ? { disabled: 'disabled' } : {}) },
			});
			setIcon(btn, icon);
			btn.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
			return btn;
		};
		mkRailBtn('tags', t('material.batchTag'), () => batchTag());
		mkRailBtn('folder-input', t('material.batchMove'), () => { void moveItems([...selected]); });
		mkRailBtn('copy', t('material.copyPaths'), () => copyPaths([...selected]));
		mkRailBtn('archive', t('material.archive'), () => archiveItems([...selected]));
		mkRailBtn('trash-2', t('common.delete'), () => { void deleteItems([...selected]); }, 'dashboard-material-railbtn--danger');
		// Clear stays enabled even at zero — it also just re-renders the rail.
		mkRailBtn('x', t('material.clearSelection'), () => {
			selected.clear();
			render();
		}, 'dashboard-material-railbtn--always', true);
	}

	/** One-click collapse/expand of every group, in place (no re-render, so
	 *  scroll position survives). Icon/title flip to the resulting state. */
	function toggleAllGroups(): void {
		const headers = Array.from(resultArea.querySelectorAll<HTMLElement>('.dashboard-media-group-header'));
		if (headers.length === 0) return;
		const collapse = headers.some(h => !h.hasClass('is-collapsed'));
		for (const header of headers) {
			const key = header.dataset.groupKey ?? '';
			const chevron = header.querySelector<HTMLElement>('.dashboard-media-group-chevron');
			const body = header.nextElementSibling as HTMLElement | null;
			header.toggleClass('is-collapsed', collapse);
			body?.toggleClass('is-hidden', collapse);
			if (chevron) setIcon(chevron, collapse ? 'chevron-right' : 'chevron-down');
			if (collapse) collapsedGroups.add(key);
			else {
				// A group that rendered while collapsed has an unbuilt body —
				// fill it before revealing (no empty flash).
				lazyBodyBuilders.get(key)?.();
				collapsedGroups.delete(key);
			}
		}
		updateCollapseAllUi();
	}

	function updateCollapseAllUi(): void {
		const headers = Array.from(resultArea.querySelectorAll<HTMLElement>('.dashboard-media-group-header'));
		const allCollapsed = headers.length > 0 && headers.every(h => h.hasClass('is-collapsed'));
		setIcon(collapseAllBtn, allCollapsed ? 'chevrons-up-down' : 'chevrons-down-up');
		const nextTitle = allCollapsed ? t('library.expandAllGroups') : t('library.collapseAllGroups');
		collapseAllBtn.title = nextTitle;
		collapseAllBtn.setAttribute('title', nextTitle);
		collapseAllBtn.setAttribute('aria-label', nextTitle);
	}

	/** Left navigation rail over the group headers (section-rail look):
	 *  remounted per render; a 0-label remount tears the previous hooks down. */
	function mountGroupRail(labels: readonly string[]): void {
		groupRail?.remove();
		groupRail = renderSectionRail(content, labels.length, labels, groupRailOptions);
	}

	/** Display name for one group header / nav dash. Folder groups carry an
	 *  explicit label (the sub-folder's own name — the key is root-qualified so
	 *  two scan roots can't collide); type groups key on the raw kind for
	 *  stable collapse state but show the localized type name; tag groups show
	 *  the tag itself. */
	function groupDisplayName(group: MaterialGroup): string {
		if (group.label) return group.label;
		// Type groups key on the raw kind; the toolbar's choice list is the one
		// place that maps a kind to its localized label.
		const typeKey = TYPE_CHOICES.find(c => c.key === group.key)?.labelKey;
		return groupBy === 'type' && typeKey ? t(typeKey) : group.key;
	}

	/** Rubber-band selection (Rae): in select mode, dragging over the empty
	 *  area sweeps a rectangle; every tile it intersects joins the selection
	 *  on top of the selection snapshot from drag start. Move/up ride the
	 *  document capture phase so a drag that outruns the pane still tracks. */
	function wireMarquee(): void {
		resultArea.addEventListener('pointerdown', (e) => {
			if (!selectMode) return;
			const target = e.target as HTMLElement | null;
			// Tiles/headers/controls handle their own pointer gestures; only a
			// press on the empty canvas starts a sweep.
			if (target && typeof target.closest === 'function'
				&& target.closest('.dashboard-material-tile, .dashboard-media-group-header, button, input, .dashboard-library-pagination')) return;
			e.preventDefault();
			const base = [...selected];
			const areaRect = resultArea.getBoundingClientRect();
			const x0 = e.clientX;
			const y0 = e.clientY;
			marqueeEl = resultArea.createDiv({ cls: 'dashboard-material-marquee' });
			const hitTest = (l: number, t: number, r: number, b: number): void => {
				selected.clear();
				for (const p of base) selected.add(p);
				for (const tile of Array.from(resultArea.querySelectorAll<HTMLElement>('.dashboard-material-tile'))) {
					const tr = tile.getBoundingClientRect();
					const hits = tr.left < r && tr.right > l && tr.top < b && tr.bottom > t;
					const path = tile.dataset.materialPath ?? '';
					if (hits) selected.add(path);
					tile.toggleClass('is-selected', selected.has(path));
				}
			};
			const onMove = (ev: PointerEvent): void => {
				if (!marqueeEl) return;
				const l = Math.min(x0, ev.clientX);
				const r = Math.max(x0, ev.clientX);
				const t = Math.min(y0, ev.clientY);
				const b = Math.max(y0, ev.clientY);
				marqueeEl.style.left = `${l - areaRect.left + resultArea.scrollLeft}px`;
				marqueeEl.style.top = `${t - areaRect.top + resultArea.scrollTop}px`;
				marqueeEl.style.width = `${r - l}px`;
				marqueeEl.style.height = `${b - t}px`;
				hitTest(l, t, r, b);
			};
			const onUp = (): void => {
				activeDocument.removeEventListener('pointermove', onMove, true);
				activeDocument.removeEventListener('pointerup', onUp, true);
				activeDocument.removeEventListener('pointercancel', onUp, true);
				marqueeEl?.remove();
				marqueeEl = null;
				renderActionRail();
			};
			activeDocument.addEventListener('pointermove', onMove, true);
			activeDocument.addEventListener('pointerup', onUp, true);
			activeDocument.addEventListener('pointercancel', onUp, true);
			gestureDisposers.push(onUp);
		});
	}
	wireMarquee();

	// OS file drops (Rae): an image/video dragged in from anywhere else on the
	// computer is copied into the vault. Zones are stamped per render below; the
	// listeners and the destination rules live in material-drop.ts.
	const disposeDrop = wireMaterialDrop({
		app,
		content,
		hint: dropHint,
		tagStore,
		getGroupMode: () => groupBy,
		getImportFolder: () => config.importFolder ?? '',
		onImported: () => render(),
	});

	// Folder-group drag moves (Rae): dropping a tile on another folder group
	// moves the file(s) there. Zones and the destination rules are stamped per
	// render below; the drag plumbing lives in material-dnd.ts.
	const disposeMoveDrop = wireMaterialFolderMove({
		content,
		hint: dropHint,
		getGroupMode: () => groupBy,
		isSelected: (path) => selected.has(path),
		getSelected: () => [...selected],
		movePaths: (paths, folder) => { void movePathsTo(paths, folder); },
	});

	/** Build a waterfall block. Tiles with known aspects lay out at once;
	 *  unmeasured ones are held back (when probing is available) until their
	 *  probes settle, then flush in at their final ratios — laying them out
	 *  at the fallback ratio first made the whole waterfall reshuffle the
	 *  moment a filter click pulled unmeasured images onto the page. */
	function renderTilesBlock(host: HTMLElement, items: readonly MaterialItem[], opener: (item: MaterialItem) => void): void {
		const block = host.createDiv({ cls: 'dashboard-material-block' });
		const colsHost = block.createDiv({ cls: 'dashboard-material-cols' });
		const tiles = items.map(item => ({ el: buildTile(item, opener), item }));
		// No probing (mobile / node harnesses) → everything mounts immediately
		// at the fallback ratios, exactly as before.
		const ready = probingSupported() ? tiles.filter(({ item }) => isLayoutReady(item)) : tiles;
		layoutTiles(colsHost, ready);
		if (ready.length < tiles.length) {
			pendingBlocks.set(colsHost, { gen: generation, tiles, opener });
		}
	}

	/** Open a doc-kind file the way a file-tree double-click does:
	 *  leaf.openFile routes by the view registry (HTML Reader's html-view,
	 *  the PDF view, canvas boards, Excalidraw's markdown takeover) and —
	 *  verified against app.js — anything WITHOUT a registered view falls
	 *  back to the system's default app (EPUB → the reader). openLinkText
	 *  must NOT be used here: it resolves markdown link semantics and, on a
	 *  miss, CREATES an empty file under that name — html tiles opened a
	 *  blank name-only file that way (Rae). */
	function openDocFile(file: TFile): void {
		void app.workspace.getLeaf(false).openFile(file);
	}

	/** Lightbox over the same-kind files of the given display order; text
	 *  notes open through the popover-or-tab hook, doc kinds open as their
	 *  native view (see openDocFile), media opens the lightbox. */
	function makeLightboxOpener(order: readonly MaterialItem[]) {
		return (item: MaterialItem): void => {
			if (item.kind !== 'image' && item.kind !== 'video') {
				const file = fileOf(item.path);
				if (!file) return;
				if (isDocKind(item.kind)) {
					openDocFile(file);
					return;
				}
				if (ctx.openNote) ctx.openNote(file);
				else void app.workspace.openLinkText(item.path, '', false);
				return;
			}
			const sameKind = order.filter(r => r.kind === item.kind).map(r => fileOf(r.path)).filter((f): f is TFile => !!f);
			const index = Math.max(0, sameKind.findIndex(f => f.path === item.path));
			const tagHooks = tagStore ? {
				getTags: (file: TFile) => tagStore.getTags(file.path),
				getAllTags: () => tagStore.getAllTags(),
				onTagsChange: (file: TFile, tags: string[]) => { tagStore.setTags(file.path, tags); },
			} : undefined;
			new MediaLightboxModal(app, sameKind, index, item.kind, tagHooks, ctx.openNote).open();
		};
	}

	function render(): void {
		const gen = ++generation;
		scheduleImgPoolSweep();
		// Fresh settings every pass — the getter is the fix for the stale
		// scan-scope bug (a config captured at mount kept the whole vault
		// visible after the settings modal narrowed the scope).
		config = ctx.getConfig();

		const records: MaterialFileRecord[] = app.vault.getFiles().map(f => ({
			path: f.path,
			basename: f.basename,
			extension: f.extension,
			stat: { mtime: f.stat.mtime, ctime: f.stat.ctime, size: f.stat.size },
		}));
		const all = buildMaterialItems(records, path => tagStore?.getTags(path) ?? [], config);
		const filtered = filterMaterialItems(all, { query: searchInput.value, kind: kindFilter, tags: filterTags });
		// Coverless text files have nothing to show in a visual waterfall —
		// only text with a resolvable cover (vault image attachment or an
		// http(s) URL) ever becomes a tile (Rae).
		const covered = filtered.filter(it => it.kind !== 'text' || textCoverOf(it) !== '');
		const visible = favoritesOnly ? covered.filter(it => ctx.favorites?.has(it.path) === true) : covered;
		const sorted = sortMaterialItems(visible, sortBy, sortDesc);
		countEl.textContent = t('library.fileCount', { count: sorted.length });
		updateFilterChips();
		favoritesBtn.toggleClass('active', favoritesOnly);
		renderActionRail();

		// Atomic swap (Rae): when the next paint would include unmeasured
		// images, HOLD the current waterfall on screen until their aspect
		// probes settle (or a short deadline passes), then paint in ONE pass.
		// Painting the measured subset first and joining the rest later made
		// every tile change position twice on every filter click.
		if (probingSupported() && sorted.length > 0) {
			const uncached = paintSetOf(sorted).filter(it => !isLayoutReady(it) && isProbeable(it));
			if (uncached.length > 0) {
				probeThen(uncached, () => { if (gen === generation) paintResults(sorted, gen); });
				return;
			}
		}
		paintResults(sorted, gen);
	}

	/** The items the next paint will actually mount (flat: the current page;
	 *  grouped: each expanded group's current slice) — the hold only waits
	 *  for these, never the whole result set. */
	function paintSetOf(sorted: readonly MaterialItem[]): readonly MaterialItem[] {
		if (groupBy !== 'none') {
			const groups = groupMaterialItems(sorted, groupBy, t('library.notSet'));
			const out: MaterialItem[] = [];
			for (const group of groups) {
				if (collapsedGroups.has(group.key)) continue;
				const limit = groupRenderLimits.get(group.key) ?? MATERIAL_GROUP_PAGE_SIZE;
				out.push(...group.items.slice(0, limit));
			}
			return out;
		}
		return paginateMaterial(sorted, currentPage, pageSize).items;
	}

	/** Probe a batch, then run done once — at natural completion or a short
	 *  deadline, so one slow image can't hold the swap hostage. The caller
	 *  guards done() against stale generations. */
	function probeThen(items: readonly MaterialItem[], done: () => void): void {
		let finished = false;
		let inflight = 0;
		const queued = [...items];
		const finish = (): void => {
			if (finished) return;
			finished = true;
			window.clearTimeout(deadline);
			done();
		};
		const deadline = window.setTimeout(finish, 600);
		const pump = (): void => {
			if (finished) return;
			while (inflight < 8 && queued.length > 0) {
				const item = queued.shift()!;
				if (startItemProbe(item, () => { inflight--; pump(); })) inflight++;
			}
			if (queued.length === 0 && inflight === 0) finish();
		};
		pump();
	}

	/** Build the waterfall (and pagination) for an already computed result
	 *  set. Every tile either has a cached aspect or rides the pendingBlocks
	 *  deferral (deadline stragglers, pill-expanded slices). */
	function paintResults(sorted: readonly MaterialItem[], gen: number): void {
		releaseVideoMedia(resultArea);
		mounter?.disconnect();
		resultArea.empty();
		resultArea.toggleClass('is-select-mode', selectMode);
		paginationArea.empty();
		lastItems.clear();
		pendingBlocks.clear();

		if (sorted.length === 0) {
			collapseAllBtn.addClass('is-hidden');
			mountGroupRail([]);
			resultArea.createDiv({ cls: 'dashboard-library-empty', text: t('material.noFiles') });
			return;
		}

		// No total ceiling (Rae): a 500-item cap hid everything past it in the
		// flat view AND whole folders in grouped views. Both paths stay bounded
		// without it — flat is paginated (only one page's tiles mount), grouped
		// is progressive per group (first MATERIAL_GROUP_PAGE_SIZE + pill) and
		// collapsed groups never build their bodies at all.

		if (groupBy !== 'none') {
			const groups = groupMaterialItems(sorted, groupBy, t('library.notSet'));
			const displayOrder = groups.flatMap(g => g.items);
			for (const item of displayOrder) lastItems.set(item.path, item);
			const opener = makeLightboxOpener(displayOrder);
			const renderedNow: MaterialItem[] = [];
			for (const group of groups) {
				const collapsed = collapsedGroups.has(group.key);
				// Both halves of a group are drop zones carrying its key: a folder
				// group's key IS a vault path, a tag group's key IS the tag to
				// stamp on the copies (material-import resolves which).
				const header = resultArea.createDiv({ cls: `dashboard-media-group-header ${MATERIAL_DROPZONE_CLASS}` + (collapsed ? ' is-collapsed' : '') });
				header.dataset.groupKey = group.key;
				header.dataset.importKey = group.key;
				const chevron = header.createDiv({ cls: 'dashboard-media-group-chevron' });
				setIcon(chevron, collapsed ? 'chevron-right' : 'chevron-down');
				header.createDiv({ cls: 'dashboard-media-group-name', text: groupDisplayName(group) });
				header.createDiv({ cls: 'dashboard-media-group-count', text: String(group.items.length) });
				const body = resultArea.createDiv({ cls: `dashboard-media-group-body ${MATERIAL_DROPZONE_CLASS}` });
				body.dataset.importKey = group.key;
				if (collapsed) body.addClass('is-hidden');
				// Progressive body: first N tiles + load-more pill. The pill
				// rebuilds the body in place with a bigger slice (the body
				// element stays put, so the pane's scroll survives); slice()
				// shrinks harmlessly when a re-render narrows the group.
				const renderGroupBody = (probe: boolean): readonly MaterialItem[] => {
					const limit = groupRenderLimits.get(group.key) ?? MATERIAL_GROUP_PAGE_SIZE;
					body.empty();
					const slice = group.items.slice(0, limit);
					renderTilesBlock(body, slice, opener);
					// Later builds (pill click / lazy expand) probe their own
					// slice; the initial pass probes once below, batched.
					if (probe) probeAspects(slice, gen);
					if (group.items.length > limit) {
						const more = body.createDiv({
							cls: 'dashboard-library-load-more',
							text: t('library.showMore', { count: group.items.length - limit }),
						});
						more.addEventListener('click', (e) => {
							e.stopPropagation();
							groupRenderLimits.set(group.key, limit + MATERIAL_GROUP_PAGE_SIZE);
							renderGroupBody(true);
						});
					}
					return slice;
				};
				if (collapsed) {
					// Collapsed at render time: defer the body build entirely.
					// One-shot so re-collapsing keeps the built DOM.
					lazyBodyBuilders.set(group.key, () => {
						lazyBodyBuilders.delete(group.key);
						renderGroupBody(true);
					});
				} else {
					renderedNow.push(...renderGroupBody(false));
				}
				header.addEventListener('click', () => {
					if (collapsedGroups.has(group.key)) {
						lazyBodyBuilders.get(group.key)?.();
						collapsedGroups.delete(group.key);
						header.removeClass('is-collapsed');
						body.removeClass('is-hidden');
						setIcon(chevron, 'chevron-down');
					} else {
						collapsedGroups.add(group.key);
						header.addClass('is-collapsed');
						body.addClass('is-hidden');
						setIcon(chevron, 'chevron-right');
					}
				});
			}
			// Group affordances: collapse-all button + left nav rail over the
			// group headers (labels match the header text, so type groups show
			// the localized type name and folder groups their sub-folder).
			const labels = groups.map(groupDisplayName);
			collapseAllBtn.removeClass('is-hidden');
			updateCollapseAllUi();
			mountGroupRail(labels);
			probeAspects(renderedNow, gen);
			return;
		}

		collapseAllBtn.addClass('is-hidden');
		mountGroupRail([]);
		const { page, items, totalPages } = paginateMaterial(sorted, currentPage, pageSize);
		currentPage = page;
		rememberUiPage(pageKey, currentPage);
		currentPage = page;
		for (const item of items) lastItems.set(item.path, item);
		const opener = makeLightboxOpener(items);
		renderTilesBlock(resultArea, items, opener);
		probeAspects(items, gen);

		if (totalPages > 1) {
			renderPagination(paginationArea, page, totalPages, sorted.length, (p) => {
				currentPage = p;
				render();
			});
		}
	}

	searchInput.addEventListener('input', () => { rememberUiState(qKey, searchInput.value.trim()); currentPage = 1; render(); });
	sortSelect.addEventListener('change', () => {
		sortBy = sortSelect.value as MaterialSortBy;
		app.saveLocalStorage(SORT_STORAGE_KEY, sortBy);
		currentPage = 1;
		render();
	});

	render();
	// Warm the aspect cache in the background (Rae): quietly probe every
	// probeable item of the scan scope once, after the first paint, so later
	// filter/sort/page clicks find the ratios cached and mount everything in
	// one pass (no deferred two-phase join for first-seen images).
	warmAspectCache();
	return { refresh: render, destroy };
}
