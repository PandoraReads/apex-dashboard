import { App, Menu, Notice, Platform, TFile, setIcon } from 'obsidian';
import type { HoverParent } from 'obsidian';
import type { LibraryConfig, PropertyFilter, LibraryViewMode } from './types';
import { t, getLocale } from './i18n';
import { weekdayLabels } from './locale-format';
import { attachNoteHover } from './hover-preview';
import { showConfirmDialog } from './confirm-dialog';
import { normalizeExcludeFolders, isUnderExcludedFolder } from './exclude-folders';
import { createToolbarDropdown } from './toolbar-dropdown';
import { TableColumnsModal } from './table-columns-modal';
import { recallUiPage, recallUiState, rememberUiPage, rememberUiState } from './ui-state';
import { KANBAN_FILE_DRAG_TYPE } from './dnd';
import { resolveCoverAsObjectUrl } from './book-service';
import { applyModalTheme } from './modal-theme';
import { GALLERY_COVER_PLACEHOLDER_DATA_URL } from './assets/gallery-cover-placeholder';

// Set once per render by renderLibrarySection so the grid/list/table/kanban
// renderers can route opens through the note popover and attach hover previews
// without threading these through every function signature. Mirrors the
// renderer.ts module-level idiom.
let libHoverParent: HoverParent | null = null;
let libOpener: ((file: TFile) => void) | null = null;

export interface LibraryFileResult {
	file: TFile;
	basename: string;
	mtime: number;
	ctime: number;
	frontmatter: Record<string, unknown>;
	preview: string;
	tags: string[];
}

const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
/** Progressive rendering: cards rendered per group / kanban column up front. */
export const GROUP_PAGE_SIZE = 50;
/** Hard cap on items for the pagination-skipping paths (grouped + kanban).
 * Beyond this the result set is truncated with a notice instead of rendered:
 * thousands of synchronous card builds freeze the workspace outright.
 * Rae, 2026-10-02: lowered 2000 → 500 — the freeze guard only needs headroom
 * past a realistic screenful, and 2000 kept more dead weight in the DOM. */
export const RENDER_CEILING = 500;

export function extractFrontmatterProperties(app: App): Map<string, Set<string>> {
	const props = new Map<string, Set<string>>();
	props.set('tags', new Set());
	props.set('modified', new Set());
	props.set('created', new Set());
	props.set('path', new Set());

	for (const file of app.vault.getMarkdownFiles()) {
		if (file.path.startsWith('.')) continue;
		const cache = app.metadataCache.getFileCache(file);
		if (!cache?.frontmatter) continue;

		const fm = cache.frontmatter;
		for (const [key, value] of Object.entries(fm)) {
			if (key === 'position') continue;
			if (!props.has(key)) props.set(key, new Set());
			const set = props.get(key)!;
			if (Array.isArray(value)) {
				for (const item of value) {
					if (item != null) set.add(String(item));
				}
			} else if (value != null) {
				set.add(String(value));
			}
		}

		// Tags from frontmatter and inline
		const tagsSet = props.get('tags')!;
		if (fm.tags) {
			if (Array.isArray(fm.tags)) {
				for (const tag of fm.tags) tagsSet.add(String(tag));
			} else {
				tagsSet.add(String(fm.tags));
			}
		}
		if (cache.tags) {
			for (const tag of cache.tags) tagsSet.add(tag.tag);
		}
	}

	return props;
}

export function getAllTags(app: App): string[] {
	return [...(extractFrontmatterProperties(app).get('tags') ?? [])].sort();
}

/** Render clickable tag chips; toggling a tag calls onToggle(tag). Caller owns selection state. */
export function renderTagsSelector(
	container: HTMLElement,
	allTags: string[],
	selectedTags: string[],
	onToggle: (tag: string) => void,
): void {
	container.empty();
	if (allTags.length === 0) {
		container.createDiv({ cls: 'dashboard-library-filter-empty', text: t('library.noTags') });
		return;
	}
	for (const tag of allTags) {
		const chip = container.createDiv({
			cls: 'dashboard-library-filter-chip' + (selectedTags.includes(tag) ? ' active' : ''),
			text: tag,
		});
		chip.addEventListener('click', () => onToggle(tag));
	}
}

export function queryVaultFiles(app: App, config: LibraryConfig): LibraryFileResult[] {
	const files = app.vault.getMarkdownFiles();
	const results: LibraryFileResult[] = [];

	// Folder section: restrict to files under any configured folder (recursive, OR).
	const scanFolders = (config.folders ?? [])
		.map(f => f.trim().replace(/^\/+|\/+$/g, ''))
		.filter(f => f.length > 0);

	// Excluded folders: files inside them never reach the section (library scans
	// and folder sections alike).
	const excluded = normalizeExcludeFolders(config.excludeFolders ?? []);

	for (const file of files) {
		if (file.path.startsWith('.')) continue;
		if (isUnderExcludedFolder(file.path, excluded)) continue;

		if (scanFolders.length > 0) {
			const lp = file.path.toLowerCase();
			if (!scanFolders.some(f => lp.startsWith(f.toLowerCase() + '/'))) continue;
		}

		const cache = app.metadataCache.getFileCache(file);
		const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;

		// Apply filters (AND logic)
		let matches = true;
		for (const filter of config.filters) {
			if (!evaluateFilter(file, fm, filter, cache)) {
				matches = false;
				break;
			}
		}
		if (!matches) continue;

		const tags: string[] = [];
		if (cache?.tags) {
			for (const tag of cache.tags) tags.push(tag.tag);
		}

		results.push({
			file,
			basename: file.basename,
			mtime: file.stat.mtime,
			ctime: file.stat.ctime,
			frontmatter: fm,
			preview: '',
			tags,
		});
	}

	// Sort
	sortResults(results, config.sortBy, config.sortDesc);

	return results;
}

function evaluateFilter(
	file: TFile,
	fm: Record<string, unknown>,
	filter: PropertyFilter,
	cache: ReturnType<typeof import('obsidian').App.prototype.metadataCache.getFileCache>,
): boolean {
		if (filter.values.length === 0 && !filter.dateRange) return true;

	const prop = filter.property;
	const operator = filter.operator ?? 'equals';

	if (prop === 'tags') {
		const fileTags: string[] = [];
		if (fm.tags) {
			if (Array.isArray(fm.tags)) {
				fileTags.push(...fm.tags.map(String));
			} else {
				fileTags.push(str(fm.tags));
			}
		}
		if (cache?.tags) {
			for (const tag of cache.tags) fileTags.push(tag.tag);
		}
		if (operator === 'notEquals') return !fileTags.some(tag => filter.values.includes(tag));
		if (operator === 'contains') return matchContains(fileTags, filter.values);
		return fileTags.some(tag => filter.values.includes(tag));
	}

	if (prop === 'modified' || prop === 'created') {
		const ts = prop === 'modified' ? file.stat.mtime : file.stat.ctime;
		const dateStr = new Date(ts).toISOString().slice(0, 10);
		if (filter.dateRange) {
			if (filter.dateRange.start && dateStr < filter.dateRange.start) return false;
			if (filter.dateRange.end && dateStr > filter.dateRange.end) return false;
			return true;
		}
		return filter.values.includes(dateStr);
	}

	if (prop === 'path') {
		return filter.values.some(v => file.path.toLowerCase().includes(v.toLowerCase()));
	}

	// Frontmatter property. A file without the property never matches, under
	// every operator — same convention as Dataview, where a missing field
	// satisfies no comparison.
	const value = fm[prop];
	if (value == null) return false;

	if (operator === 'notEquals') {
		if (Array.isArray(value)) return !value.some(item => filter.values.includes(String(item)));
		return !filter.values.includes(str(value));
	}
	if (operator === 'contains') {
		const items = Array.isArray(value) ? value.map(item => str(item)) : [str(value)];
		return matchContains(items, filter.values);
	}
	if (Array.isArray(value)) {
		return value.some(item => filter.values.includes(String(item)));
	}

	return filter.values.includes(str(value));
}

/** Substring match for the contains operator: any item containing any
    non-empty pattern (case-insensitive). Empty patterns never match — an
    accidental empty custom value must not turn the filter into "match all". */
function matchContains(items: string[], patterns: string[]): boolean {
	const lower = patterns.filter(p => p.length > 0).map(p => p.toLowerCase());
	if (lower.length === 0) return false;
	return items.some(s => s.length > 0 && lower.some(p => s.toLowerCase().includes(p)));
}

function str(v: unknown): string {
	if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
	return '';
}

/** Local-time YYYY-MM-DD for a timestamp. Local dates keep "last N days"
    windows and calendar-picked ranges consistent for timezone offsets where
    UTC would shift the day (e.g. late-evening edits in UTC+8). */
function localDateKey(ts: number): string {
	const d = new Date(ts);
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${d.getFullYear()}-${m}-${day}`;
}

async function loadPreview(app: App, file: TFile): Promise<string> {
	const cache = app.metadataCache.getFileCache(file);
	const position = cache?.frontmatter?.position as { end: { line: number } } | undefined;
	if (!position) return '';
	const startLine = position.end.line + 1;
	const raw = await app.vault.cachedRead(file);
	const lines = raw.split('\n');
	const previewLines: string[] = [];
	for (let i = startLine; i < lines.length && previewLines.length < 3; i++) {
		const line = lines[i]!.replace(/^#+\s*/, '').trim();
		if (line && !line.startsWith('---') && !line.startsWith('```')) previewLines.push(line);
	}
	return previewLines.join(' ').slice(0, 120);
}

function sortResults(results: LibraryFileResult[], sortBy: string, desc: boolean): void {
	results.sort((a, b) => {
		let cmp = 0;
		if (sortBy === 'name') {
			cmp = a.basename.localeCompare(b.basename);
		} else if (sortBy === 'modified') {
			cmp = a.mtime - b.mtime;
		} else if (sortBy === 'created') {
			cmp = a.ctime - b.ctime;
		} else {
			const aVal = a.frontmatter[sortBy];
			const bVal = b.frontmatter[sortBy];
			cmp = comparePropertyValues(aVal, bVal);
		}
		return desc ? -cmp : cmp;
	});
}

function comparePropertyValues(a: unknown, b: unknown): number {
	if (a == null && b == null) return 0;
	if (a == null) return 1;
	if (b == null) return -1;
	const sa = str(a);
	const sb = str(b);
	const na = Number(sa);
	const nb = Number(sb);
	if (!isNaN(na) && !isNaN(nb)) return na - nb;
	return sa.localeCompare(sb);
}

function formatDate(ts: number): string {
	const d = new Date(ts);
	const now = new Date();
	const diffMs = now.getTime() - d.getTime();
	const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

	if (diffDays === 0) {
		const diffH = Math.floor(diffMs / (1000 * 60 * 60));
		if (diffH === 0) {
			const diffM = Math.floor(diffMs / (1000 * 60));
			return diffM <= 1 ? t('recent.justNow') : t('recent.minutesAgo', { count: diffM });
		}
		return t('recent.hoursAgo', { count: diffH });
	}
	if (diffDays < 30) return t('recent.daysAgo', { count: diffDays });
	const lang = getLocale();
	return d.toLocaleDateString(lang, { month: 'short', day: 'numeric' });
}

// ===== Calendar Popup =====

let activeCalendarPopup: HTMLElement | null = null;

function closeCalendarPopup(): void {
	if (activeCalendarPopup) {
		activeCalendarPopup.remove();
		activeCalendarPopup = null;
	}
}

/**
 * Quick-filter date range picker: one calendar where the first click picks the
 * start date and the second the end date (earlier/later order auto-swapped;
 * completing the pair commits immediately). The bottom buttons let a lone
 * first click be saved as an open-ended range, or bail out.
 */
function showCalendarPopup(
	anchor: HTMLElement,
	initialStart: string,
	initialEnd: string,
	onSelect: (start: string, end: string) => void,
): void {
	closeCalendarPopup();

	const popup = activeDocument.body.createDiv({ cls: 'dashboard-task-reminder-popup dashboard-library-calendar-popup' });

	// Mirror the active dashboard's full --db-* token set (theme + light/dark
	// + user overrides) onto the popup — it lives on <body>, outside the root.
	applyModalTheme(popup);

	// Opaque surface: the old glass card token let the page bleed through and
	// made the dates unreadable. Prefer the dedicated modal surfaces (dark
	// themes define them); fall back to the always-opaque --db-bg and finally
	// Obsidian's own background — never a hardcoded color.
	popup.setCssProps({
		background: 'var(--db-bg-modal, var(--db-bg, var(--background-primary)))',
		color: 'var(--db-text, var(--text-normal))',
		borderColor: 'var(--db-border-card, var(--background-modifier-border))',
	});

	const rect = anchor.getBoundingClientRect();
	popup.setCssProps({
		position: 'fixed',
		top: `${rect.bottom + 4}px`,
	});
	const popupWidth = 240;
	if (rect.left + popupWidth > window.innerWidth) {
		popup.style.right = `${window.innerWidth - rect.right}px`;
	} else {
		popup.style.left = `${rect.left}px`;
	}

	let rangeStart = initialStart;
	let rangeEnd = initialEnd;
	// First click of an in-progress pair, waiting for the end-date click.
	let pendingStart: string | null = null;

	const now = new Date();
	const anchorDate = initialStart || initialEnd;
	const dp = anchorDate.split('-').map(Number);
	const viewYear = { value: dp[0] && Number.isFinite(dp[0]) ? dp[0] : now.getFullYear() };
	const viewMonth = { value: dp[1] && Number.isFinite(dp[1]) ? (dp[1] - 1) : now.getMonth() };
	const dayNames = weekdayLabels();

	const calNav = popup.createDiv({ cls: 'dashboard-task-reminder-calendar-nav' });
	const prevBtn = calNav.createEl('button', { text: '<' });
	const monthLabel = calNav.createSpan();
	const nextBtn = calNav.createEl('button', { text: '>' });

	const calGrid = popup.createDiv({ cls: 'dashboard-task-reminder-calendar' });
	const statusLine = popup.createDiv({ cls: 'dashboard-library-calendar-status' });

	const btnRow = popup.createDiv({ cls: 'dashboard-task-reminder-popup-btns' });
	btnRow.createEl('button', { cls: 'mod-cta', text: t('common.save') });
	btnRow.createEl('button', { text: t('common.cancel') });

	const fmt = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

	const renderStatus = () => {
		if (pendingStart) statusLine.setText(`${pendingStart} ~ …`);
		else if (rangeStart || rangeEnd) statusLine.setText(`${rangeStart || '…'} ~ ${rangeEnd || '…'}`);
		else statusLine.setText(t('library.pickRangeHint'));
	};

	const renderCalendar = () => {
		calGrid.empty();
		renderStatus();
		const y = viewYear.value;
		const m = viewMonth.value;
		monthLabel.setText(`${y}-${String(m + 1).padStart(2, '0')}`);

		for (const d of dayNames) {
			calGrid.createDiv({ cls: 'dashboard-task-reminder-calendar-header', text: d });
		}

		const firstDay = new Date(y, m, 1).getDay();
		const daysInMonth = new Date(y, m + 1, 0).getDate();
		const daysInPrev = new Date(y, m, 0).getDate();
		const today = new Date();
		const isCurrentMonth = today.getFullYear() === y && today.getMonth() === m;

		for (let i = firstDay - 1; i >= 0; i--) {
			const d = daysInPrev - i;
			calGrid.createEl('button', { cls: 'dashboard-task-reminder-calendar-day dashboard-task-reminder-calendar-day--other-month', text: String(d) });
		}

		const hasRange = !!(rangeStart && rangeEnd);
		for (let d = 1; d <= daysInMonth; d++) {
			const ds = fmt(y, m, d);
			const cls = ['dashboard-task-reminder-calendar-day'];
			if (isCurrentMonth && d === today.getDate()) cls.push('dashboard-task-reminder-calendar-day--today');
			if (ds === rangeStart || ds === rangeEnd || ds === pendingStart) cls.push('dashboard-task-reminder-calendar-day--selected');
			else if (hasRange && ds > rangeStart && ds < rangeEnd) cls.push('dashboard-task-reminder-calendar-day--in-range');
			const dayBtn = calGrid.createEl('button', { cls: cls.join(' '), text: String(d) });
			dayBtn.addEventListener('click', (e) => {
				e.stopPropagation();
				if (pendingStart === null) {
					pendingStart = ds;
					renderCalendar();
					return;
				}
				// Second click completes the pair; earlier/later auto-swaps and a
				// same-day double click is a single-day range.
				const s = pendingStart < ds ? pendingStart : ds;
				const en = pendingStart < ds ? ds : pendingStart;
				pendingStart = null;
				rangeStart = s;
				rangeEnd = en;
				onSelect(s, en);
				closeCalendarPopup();
			});
		}

		const totalCells = firstDay + daysInMonth;
		const remaining = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
		for (let d = 1; d <= remaining; d++) {
			calGrid.createEl('button', { cls: 'dashboard-task-reminder-calendar-day dashboard-task-reminder-calendar-day--other-month', text: String(d) });
		}
	};

	prevBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		viewMonth.value--;
		if (viewMonth.value < 0) { viewMonth.value = 11; viewYear.value--; }
		renderCalendar();
	});

	nextBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		viewMonth.value++;
		if (viewMonth.value > 11) { viewMonth.value = 0; viewYear.value++; }
		renderCalendar();
	});

	btnRow.querySelector('.mod-cta')!.addEventListener('click', (e) => {
		e.stopPropagation();
		// A lone first click commits as an open-ended range.
		onSelect(pendingStart ?? rangeStart, rangeEnd);
		closeCalendarPopup();
	});

	btnRow.querySelectorAll('button')[1]!.addEventListener('click', (e) => {
		e.stopPropagation();
		closeCalendarPopup();
	});

	const outsideClick = (ev: MouseEvent) => {
		if (!popup.contains(ev.target as Node) && !anchor.contains(ev.target as Node)) {
			closeCalendarPopup();
			activeDocument.removeEventListener('mousedown', outsideClick);
		}
	};
	window.setTimeout(() => activeDocument.addEventListener('mousedown', outsideClick), 0);

	activeCalendarPopup = popup;
	renderCalendar();
}

// ===== Rendering =====

export function renderLibrarySection(
	el: HTMLElement,
	column: { name: string; color: string; sectionType?: string; libraryConfig?: LibraryConfig },
	app: App,
	onConfigChange: (config: LibraryConfig) => void,
	hoverParent: HoverParent | null = null,
	onOpenNote: ((file: TFile) => void) | null = null,
): void {
	libHoverParent = hoverParent;
	libOpener = onOpenNote;
	const config = column.libraryConfig ?? {
		filters: [] as PropertyFilter[],
		viewMode: 'grid' as LibraryViewMode,
		sortBy: 'modified',
		sortDesc: true,
	};
	const isFolder = column.sectionType === 'folder';

	const sectionContent = el.createDiv({ cls: 'dashboard-library-content' });

	// Toolbar
	const toolbar = sectionContent.createDiv({ cls: 'dashboard-library-toolbar' });

	// Search. The typed query survives section rebuilds (Rae: 搜索后删除文件
	// 会触发整段重建，此前每次都要重新输入) — module-level state keyed by the
	// column name, restored here and updated by the debounced handler below.
	const searchKey = `${column.name}#q`;
	const pageKey = `${column.name}#page`;
	const searchInput = toolbar.createEl('input', {
		cls: 'dashboard-library-search',
		attr: { type: 'text', placeholder: t('library.searchPlaceholder') },
	});
	searchInput.value = recallUiState(searchKey);

	// Sort
	const sortSelect = toolbar.createEl('select', { cls: 'dashboard-library-sort' });
	const sortOptions = [
		{ value: 'modified', label: t('library.sortModified') },
		{ value: 'created', label: t('library.sortCreated') },
		{ value: 'name', label: t('library.sortName') },
	];
	for (const opt of sortOptions) {
		const option = sortSelect.createEl('option', { text: opt.label, attr: { value: opt.value } });
		if (opt.value === config.sortBy) option.selected = true;
	}

	// Sort direction toggle
	const sortDirBtn = toolbar.createDiv({ cls: 'dashboard-library-sort-dir' });
	setIcon(sortDirBtn, config.sortDesc ? 'arrow-down-wide-narrow' : 'arrow-up-wide-narrow');

	// Table columns picker (eye): which properties the table view shows, in
	// which order, and which are hidden. Only meaningful in table view, so it
	// hides otherwise (same gating as the card size toggle); it shows as
	// active while a custom column layout is stored.
	const colsBtn = toolbar.createDiv({
		cls: 'dashboard-library-view-btn dashboard-library-cols-btn',
		attr: { 'aria-label': t('library.tableProperties') },
	});
	setIcon(colsBtn, 'eye');
	colsBtn.title = t('library.tableProperties');
	// Latest unfiltered scan of the section (updated by renderContent) — the
	// picker seeds its rows from the properties these notes actually carry.
	let latestSamples: Array<Record<string, unknown>> = [];
	const colsCustomized = (cfg: LibraryConfig): boolean =>
		Boolean((cfg.tableOrder?.length ?? 0) > 0 || (cfg.tableHidden?.length ?? 0) > 0 || (cfg.tableProperties?.length ?? 0) > 0);
	const applyColsBtnState = (mode: LibraryViewMode): void => {
		colsBtn.toggleClass('is-hidden', mode !== 'table');
		colsBtn.toggleClass('active', colsCustomized(config));
	};
	colsBtn.addEventListener('click', () => {
		const seed = tablePickerRows(config, latestSamples);
		new TableColumnsModal(app, seed, (rows) => {
			const tableOrder = rows.map(r => r.key).filter(k => k.length > 0);
			const tableHidden = rows.filter(r => r.hidden).map(r => r.key);
			// The new model replaces the legacy chip form on save.
			const patch = {
				tableOrder: tableOrder.length > 0 ? tableOrder : undefined,
				tableHidden: tableHidden.length > 0 ? tableHidden : undefined,
				tableProperties: undefined,
			};
			onConfigChange({ ...config, ...patch });
			Object.assign(config, patch);
			applyColsBtnState(config.viewMode);
			renderContent(config);
		}).open();
	});
	applyColsBtnState(config.viewMode);

	// View mode toggle: single dropdown button (current view's icon); the
	// native menu lists every view with a check on the active one.
	const viewToggle = toolbar.createDiv({ cls: 'dashboard-library-view-toggle' });
	const viewModes: LibraryViewMode[] = ['grid', 'gallery', 'list', 'table', 'kanban'];
	const viewIcons: Record<string, string> = { grid: 'layout-grid', gallery: 'image', list: 'list', table: 'table', kanban: 'columns' };
	const viewItems = viewModes.map(mode => ({
		key: mode,
		label: t('library.view' + mode.charAt(0).toUpperCase() + mode.slice(1)),
		icon: viewIcons[mode] ?? 'file',
	}));
	const buildViewToggle = (): void => {
		viewToggle.empty();
		createToolbarDropdown(viewToggle, config.viewMode, viewItems, (key) => {
			const mode = key as LibraryViewMode;
			const newConfig = { ...config, viewMode: mode };
			onConfigChange(newConfig);
			Object.assign(config, { viewMode: mode });
			applySizeToggleVisibility(mode);
			applyGroupToggleVisibility(mode);
			applyColsBtnState(mode);
			currentPage = 1;
			buildViewToggle();
			renderContent(config);
		});
	};

	// Card size toggle (small / medium / large) — meaningful only for the two
	// card views, so it hides while list/table/kanban is active. Same single
	// dropdown pattern; the collapsed button shows the current letter.
	const cardViews: LibraryViewMode[] = ['grid', 'gallery'];
	const sizeToggle = toolbar.createDiv({ cls: 'dashboard-library-view-toggle dashboard-library-size-toggle' });
	const sizeLabels: Record<NonNullable<LibraryConfig['cardSize']>, string> = { small: 'S', medium: 'M', large: 'L' };
	const sizeItems = (['small', 'medium', 'large'] as const).map(s => ({
		key: s,
		label: t(`library.size${s.charAt(0).toUpperCase()}${s.slice(1)}`),
		short: sizeLabels[s],
	}));
	const buildSizeToggle = (): void => {
		sizeToggle.empty();
		const current = config.cardSize ?? 'medium';
		createToolbarDropdown(sizeToggle, current, sizeItems, (key) => {
			const s = key as NonNullable<LibraryConfig['cardSize']>;
			const newConfig = { ...config, cardSize: s };
			onConfigChange(newConfig);
			Object.assign(config, { cardSize: s });
			buildSizeToggle();
			renderContent(config);
		});
	};
	const applySizeToggleVisibility = (mode: LibraryViewMode): void => {
		sizeToggle.toggleClass('is-hidden', !cardViews.includes(mode));
	};
	buildViewToggle();
	buildSizeToggle();
	applySizeToggleVisibility(config.viewMode);

	// View grouping toggle (grid/gallery/list/table): none / by folder / by a
	// frontmatter property. Kanban keeps its own config-modal grouping, so the
	// pill hides there. The menu is built natively (not via
	// createToolbarDropdown) because property items must be read from the vault
	// at MENU-OPEN time — new properties appear without a section rebuild — and
	// because the item list needs separators.
	const groupableViews: LibraryViewMode[] = ['grid', 'gallery', 'list', 'table'];
	const groupToggle = toolbar.createDiv({ cls: 'dashboard-library-view-toggle dashboard-library-group-toggle' });
	const currentGroupKey = (): string =>
		config.viewGroupMode === 'folder' ? 'folder'
		: config.viewGroupMode === 'property' && config.viewGroupBy ? `prop:${config.viewGroupBy}`
		: 'none';
	const groupTitle = (): string => {
		const k = currentGroupKey();
		return k === 'folder' ? `${t('library.viewGroup')}: ${t('library.groupByFolder')}`
			: k.startsWith('prop:') ? `${t('library.viewGroup')}: ${k.slice(5)}`
			: t('library.viewGroup');
	};
	const applyGroupToggleVisibility = (mode: LibraryViewMode): void => {
		groupToggle.toggleClass('is-hidden', !groupableViews.includes(mode));
	};
	const pickGroup = (key: string): void => {
		// Re-picking the already-active option: no dashboard write, no re-render
		// (same guard as createToolbarDropdown's onPick).
		if (key === currentGroupKey()) return;
		const viewGroupMode = key === 'folder' ? 'folder' as const : key.startsWith('prop:') ? 'property' as const : undefined;
		const viewGroupBy = key.startsWith('prop:') ? key.slice(5) : undefined;
		// Collapse keys are raw folder/property values — meaningless once the
		// grouping dimension changes, so start fresh.
		collapsedGroups.clear();
		// Same for the progressive-render limits: their keys are the same raw
		// values and could collide across dimensions (folder "status" vs a
		// property value "status").
		renderedLimits.clear();
		onConfigChange({ ...config, viewGroupMode, viewGroupBy });
		Object.assign(config, { viewGroupMode, viewGroupBy });
		currentPage = 1;
		buildGroupToggle();
		renderContent(config);
	};
	const buildGroupToggle = (): void => {
		groupToggle.empty();
		const btn = groupToggle.createDiv({
			cls: 'dashboard-library-view-btn',
			attr: { 'aria-haspopup': 'menu' },
		});
		btn.title = groupTitle();
		btn.setAttribute('aria-label', groupTitle());
		setIcon(btn, 'rows-3');
		btn.addEventListener('click', (e) => {
			e.stopPropagation();
			const current = currentGroupKey();
			const menu = new Menu();
			menu.addItem(mi => mi
				.setTitle(t('library.viewGroupNone'))
				.setChecked(current === 'none')
				.onClick(() => pickGroup('none')));
			menu.addSeparator();
			menu.addItem(mi => mi
				.setTitle(t('library.groupByFolder'))
				.setIcon('folder')
				.setChecked(current === 'folder')
				.onClick(() => pickGroup('folder')));
			menu.addSeparator();
			// Property keys from the live vault: pseudo filter-properties
			// (modified/created/path) are not groupable; 'tags' leads the list.
			const keys = [...extractFrontmatterProperties(app).keys()]
				.filter(k => k !== 'modified' && k !== 'created' && k !== 'path' && k !== 'tags')
				.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
			for (const key of ['tags', ...keys]) {
				menu.addItem(mi => mi
					.setTitle(key)
					.setChecked(current === `prop:${key}`)
					.onClick(() => pickGroup(`prop:${key}`)));
			}
			btn.setAttribute('aria-expanded', 'true');
			menu.onHide(() => btn.setAttribute('aria-expanded', 'false'));
			menu.showAtMouseEvent(e);
		});
	};
	buildGroupToggle();
	applyGroupToggleVisibility(config.viewMode);

	// One-click collapse/expand for EVERY group at once (grouped views only;
	// the visibility flip lives in renderContent where isGrouped is known).
	// Follows the per-group header toggle's in-place discipline: flip
	// collapsedGroups and the DOM classes/chevrons directly, never re-query
	// the vault. The button reflects the CURRENT state — chevrons-down-up
	// ("collapse all") while any group is open, chevrons-up-down ("expand
	// all") once everything is folded.
	const collapseToggle = toolbar.createDiv({ cls: 'dashboard-library-view-toggle dashboard-library-collapse-toggle' });
	const collapseBtn = collapseToggle.createDiv({
		cls: 'dashboard-library-view-btn',
		attr: { 'aria-label': t('library.collapseAllGroups'), title: t('library.collapseAllGroups') },
	});
	setIcon(collapseBtn, 'chevrons-down-up');
	const updateCollapseToggle = (): void => {
		const headers = Array.from(contentArea.querySelectorAll<HTMLElement>('.dashboard-library-group-header'));
		const collapse = headers.some(h => !h.hasClass('is-collapsed'));
		collapseBtn.empty();
		setIcon(collapseBtn, collapse ? 'chevrons-down-up' : 'chevrons-up-down');
		const label = collapse ? t('library.collapseAllGroups') : t('library.expandAllGroups');
		collapseBtn.title = label;
		collapseBtn.setAttribute('aria-label', label);
	};
	collapseBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		const headers = Array.from(contentArea.querySelectorAll<HTMLElement>('.dashboard-library-group-header'));
		if (headers.length === 0) return;
		const collapse = headers.some(h => !h.hasClass('is-collapsed'));
		for (const header of headers) {
			const key = header.dataset.groupKey ?? '';
			const body = header.nextElementSibling;
			const chevron = header.querySelector<HTMLElement>('.dashboard-library-group-chevron');
			if (collapse) {
				collapsedGroups.add(key);
				header.addClass('is-collapsed');
				body?.addClass('is-hidden');
				if (chevron) setIcon(chevron, 'chevron-right');
			} else {
				// Fill a never-rendered body before revealing it — same
				// no-empty-flash ordering as the per-header expand above.
				lazyRenderers.get(key)?.();
				collapsedGroups.delete(key);
				header.removeClass('is-collapsed');
				body?.removeClass('is-hidden');
				if (chevron) setIcon(chevron, 'chevron-down');
			}
		}
		updateCollapseToggle();
	});

		// Quick date filter button
		const filterBtn = toolbar.createDiv({ cls: 'dashboard-library-filter-btn' });
		setIcon(filterBtn, 'filter');
		filterBtn.title = t('library.quickFilter');

		// Quick date filter state (separate from config.filters)
		let quickProp: 'created' | 'modified' = config.quickDateFilter?.property ?? 'created';
		let quickStart = config.quickDateFilter?.start ?? '';
		let quickEnd = config.quickDateFilter?.end ?? '';
		// Rolling "last N days" window (0 = off). Takes precedence over fixed dates.
		let quickDays = config.quickDateFilter?.days ?? 0;

		// Popup
		let filterPopup: HTMLElement | null = null;
	// Legacy funnel folders (folderFilter): the quick-filter popup no longer
	// edits them, but they still filter and the popup's clear button drops them.
	let funnelFolders: string[] = [...(config.folderFilter ?? [])];


		function applyQuickFilter(): void {
			config.quickDateFilter = (quickStart || quickEnd || quickDays > 0)
				? {
					property: quickProp,
					// A rolling window owns the range; fixed dates only apply when it is off.
					start: quickDays > 0 ? '' : quickStart,
					end: quickDays > 0 ? '' : quickEnd,
					...(quickDays > 0 ? { days: quickDays } : {}),
				}
				: undefined;
			onConfigChange({ ...config });
			currentPage = 1;
			renderContent(config);
			updateFilterBtnState();
		}

		function applyFunnelFolders(): void {
			config.folderFilter = funnelFolders.length > 0 ? [...funnelFolders] : undefined;
			onConfigChange({ ...config });
			currentPage = 1;
			renderContent(config);
			updateFilterBtnState();
		}

		function openPopup(): void {
			closePopup();
			filterPopup = activeDocument.body.createDiv({ cls: 'dashboard-library-filter-popup' });

			// Mirror the active dashboard's --db-* tokens onto the popup — it
			// lives on <body>, outside the themed root.
			applyModalTheme(filterPopup);

			// Position below the filter button
			const rect = filterBtn.getBoundingClientRect();
			filterPopup.setCssProps({
				position: 'fixed',
				top: `${rect.bottom + 4}px`,
				left: `${rect.left}px`,
				zIndex: '10000',
			});

			// Popup title
			filterPopup.createDiv({ cls: 'dashboard-library-quickfilter-title', text: t('library.quickFilterTitle') });

			// Property selector + single date-range button in one row
			const propRow = filterPopup.createDiv({ cls: 'dashboard-library-quickfilter-row dashboard-library-quickfilter-row--main' });
			const propSelect = propRow.createEl('select', { cls: 'dashboard-library-filter-popup-prop' });
			propSelect.createEl('option', { text: t('library.created'), attr: { value: 'created' } });
			propSelect.createEl('option', { text: t('library.modified'), attr: { value: 'modified' } });
			propSelect.value = quickProp;
			propSelect.addEventListener('change', () => {
				quickProp = propSelect.value as 'created' | 'modified';
			});
			const rangeBtn = propRow.createEl('button', {
				cls: 'dashboard-library-filter-date-btn dashboard-library-filter-range-btn' + (quickStart || quickEnd ? ' has-value' : ''),
				text: (quickStart || quickEnd) ? `${quickStart || '…'} ~ ${quickEnd || '…'}` : t('library.filterDateRange'),
			});
			rangeBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				showCalendarPopup(rangeBtn, quickStart, quickEnd, (start, end) => {
					quickStart = start;
					quickEnd = end;
					quickDays = 0; // an explicit range replaces the rolling window
					applyQuickFilter();
					if (activeDocument.body.contains(filterBtn)) openPopup();
				});
			});

			// Quick rolling-window presets: "last N days". Evaluated relative to
			// today on every render, so a preset chosen last week still means
			// "recently" instead of pointing at a stale fixed range. Clicking an
			// active preset again turns it off.
			const rangeRow = filterPopup.createDiv({ cls: 'dashboard-library-quickfilter-row' });
			rangeRow.createDiv({ cls: 'dashboard-library-quickfilter-label', text: t('library.quickRange') });
			const rangeChips = rangeRow.createDiv({ cls: 'dashboard-library-filter-popup-dates' });
			for (const days of [3, 7, 30]) {
				const chip = rangeChips.createEl('button', {
					cls: 'dashboard-library-filter-date-btn' + (quickDays === days ? ' has-value' : ''),
					text: t('library.lastNDays', { n: days }),
				});
				chip.addEventListener('click', (ev) => {
					ev.stopPropagation();
					quickDays = quickDays === days ? 0 : days;
					if (quickDays > 0) {
						quickStart = '';
						quickEnd = '';
					}
					applyQuickFilter();
					if (activeDocument.body.contains(filterBtn)) openPopup();
				});
			}

			// Clear button. Also drops legacy funnel folders configured by older
			// versions (the popup no longer edits them).
			if (quickStart || quickEnd || quickDays > 0 || funnelFolders.length > 0) {
				const clearBtn = filterPopup.createEl('button', {
					cls: 'dashboard-library-filter-popup-clear',
					text: t('library.clearFilters'),
				});
				clearBtn.addEventListener('click', (ev) => {
					ev.stopPropagation();
					quickStart = '';
					quickEnd = '';
					quickDays = 0;
					funnelFolders = [];
					applyQuickFilter();
					applyFunnelFolders();
					closePopup();
				});
			}
		}

		function closePopup(): void {
			if (filterPopup) {
				filterPopup.remove();
				filterPopup = null;
			}
		}

		function updateFilterBtnState(): void {
			// An active filter highlights the funnel button only; the specifics
			// live inside the popup. Surfacing filter details as chips in the
			// toolbar was tried and reverted at the user's request — sections
			// must stay visually quiet, matching the folder sections.
			filterBtn.classList.toggle('active', !!(quickStart || quickEnd || quickDays > 0 || (config.folderFilter?.length ?? 0) > 0));
		}

		filterBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			if (filterPopup) {
				closePopup();
			} else {
				openPopup();
			}
		});

		activeDocument.addEventListener('click', (e) => {
			if (!filterPopup) return;
			const target = e.target as Node;
			if (filterPopup.contains(target) || filterBtn.contains(target)) return;
			if (target.instanceOf(Element) && target.closest('.modal-container')) return;
			closePopup();
		});

		// An active filter highlights the button (accent color); the details
		// live only inside the popup, so the toolbar stays uncluttered.
		updateFilterBtnState();


	// Spacer
	toolbar.createDiv({ cls: 'dashboard-library-toolbar-spacer' });

	// File count
	const countEl = toolbar.createDiv({ cls: 'dashboard-library-count' });

	// Page size selector
	const pageSize = config.pageSize ?? DEFAULT_PAGE_SIZE;
	const pageSizeSelect = toolbar.createEl('select', { cls: 'dashboard-library-page-size' });
	for (const size of PAGE_SIZE_OPTIONS) {
		const opt = pageSizeSelect.createEl('option', { text: t('library.pageSize', { count: size }), attr: { value: String(size) } });
		if (size === pageSize) opt.selected = true;
	}
	pageSizeSelect.addEventListener('change', () => {
		const newSize = parseInt(pageSizeSelect.value) || DEFAULT_PAGE_SIZE;
		Object.assign(config, { pageSize: newSize });
		onConfigChange({ ...config });
		currentPage = 1;
		renderContent(config);
	});

	// New note button — creates a note inside this section's folder(s), or at the
	// global library path with the section's filters pre-filled (handled in view.ts).
	const newNoteBtn = toolbar.createDiv({ cls: 'dashboard-library-newnote-btn' });
	setIcon(newNoteBtn, 'file-plus');
	newNoteBtn.title = t('library.newNote');
	newNoteBtn.setAttribute('aria-label', t('library.newNote'));

	// Configure button
	const configBtn = toolbar.createDiv({ cls: 'dashboard-library-config-btn' });
	setIcon(configBtn, 'settings');
	configBtn.title = t('library.configure');

	// Content area
	const contentArea = sectionContent.createDiv({ cls: 'dashboard-library-files' });

	// Pagination area
	const paginationArea = sectionContent.createDiv({ cls: 'dashboard-library-pagination' });

	let currentPage = recallUiPage(pageKey);
	// Collapsed group headers (runtime state, not persisted) — keys from
	// groupLibraryResults; toggled in place without re-querying the vault.
	const collapsedGroups = new Set<string>();
	// Per-group progressive-render limits (runtime state, not persisted).
	// Absent key = GROUP_PAGE_SIZE. Deliberately survives search/sort/page
	// re-renders within the same grouping dimension (a group the user already
	// expanded should not snap back to the first page); cleared together with
	// collapsedGroups when the dimension itself changes (pickGroup).
	const renderedLimits = new Map<string, number>();
	// One-shot lazy renderers for groups that were collapsed AT render time —
	// their bodies stay empty placeholders until first expand. Recreated every
	// renderContent, so a stale closure can never render into detached DOM.
	const lazyRenderers = new Map<string, () => void>();

	async function deleteLibraryFileWithConfirm(file: TFile): Promise<void> {
		const confirmed = await showConfirmDialog(app, {
			title: t('common.confirmDelete'),
			message: t('library.confirmDelete', { name: file.basename }),
		});
		if (!confirmed) return;
		try {
			await trashLibraryFile(app, file);
			new Notice(t('library.deleted'));
			renderContent(config);
		} catch (err) {
			console.error('[Dashboard] library delete failed:', err);
			new Notice(t('library.deleteFailed'));
		}
	}

	function renderContent(currentConfig: LibraryConfig): void {
		contentArea.empty();
		paginationArea.empty();
		// Previous render's lazy renderers point at now-detached bodies; the
		// fresh render below re-registers the ones it still needs.
		lazyRenderers.clear();
		// Reset the render-cap marker; re-added below if this render overflows.
		contentArea.removeClass('is-capped');
		// Tag the current view so CSS can give the kanban its own (Trello-style)
		// scrolling layout without affecting grid/list/table.
		contentArea.dataset.viewMode = currentConfig.viewMode;

		let results = queryVaultFiles(app, currentConfig);
		// Snapshot the section's full scope (pre-search/-filter) for the table
		// columns picker's candidate seeding.
		latestSamples = results.map(r => r.frontmatter);

		// Apply search
		const search = searchInput.value.trim().toLowerCase();
		if (search) {
			results = results.filter(r => r.basename.toLowerCase().includes(search));
		}

			// Apply quick date filter
			if (currentConfig.quickDateFilter) {
				const qdf = currentConfig.quickDateFilter;
				// A rolling "last N days" window is computed against today at
				// render time, so the preset never goes stale; otherwise the
				// fixed calendar range applies. Both compare in local dates.
				const days = typeof qdf.days === 'number' && qdf.days > 0 ? qdf.days : 0;
				const startStr = days > 0 ? localDateKey(Date.now() - (days - 1) * 86400000) : qdf.start;
				const endStr = days > 0 ? localDateKey(Date.now()) : qdf.end;
				if (startStr || endStr) {
					results = results.filter(r => {
						const ts = qdf.property === 'modified' ? r.mtime : r.ctime;
						const dateStr = localDateKey(ts);
						if (startStr && dateStr < startStr) return false;
						if (endStr && dateStr > endStr) return false;
						return true;
					});
				}
			}

			// Apply folder funnel filter (OR across selected folders)
			if (currentConfig.folderFilter && currentConfig.folderFilter.length > 0) {
				const ff = currentConfig.folderFilter
					.map(f => f.trim().replace(/^\/+|\/+$/g, ''))
					.filter(f => f.length > 0);
				if (ff.length > 0) {
					results = results.filter(r => {
						const lp = r.file.path.toLowerCase();
						return ff.some(f => lp.startsWith(f.toLowerCase() + '/'));
					});
				}
			}

		const totalResults = results.length;
		countEl.textContent = t('library.fileCount', { count: totalResults });

		// Grouped mode (grid/gallery/list/table): paging chrome is meaningless.
		// A hand-edited 'property' mode without a key degrades to the flat view
		// so the menu checkmark and the rendered state stay in sync.
		const isGrouped = currentConfig.viewMode !== 'kanban'
			&& (currentConfig.viewGroupMode === 'folder'
				|| (currentConfig.viewGroupMode === 'property' && !!currentConfig.viewGroupBy));
		pageSizeSelect.toggleClass('is-hidden', isGrouped);
		collapseToggle.toggleClass('is-hidden', !isGrouped);

		if (totalResults === 0 && currentConfig.filters.length === 0 && !(currentConfig.folders && currentConfig.folders.length)) {
			contentArea.createDiv({ cls: 'dashboard-library-empty', text: t('library.noConfig') });
			return;
		}

		if (totalResults === 0) {
			contentArea.createDiv({ cls: 'dashboard-library-empty', text: t('library.noFiles') });
			return;
		}

		// Paginate (kanban scrolls horizontally; grouped mode shows every group
		// intact — slicing pages would tear the groups apart, mirroring the
		// media section's grouped mode).
		const isKanban = currentConfig.viewMode === 'kanban';
		const skipPagination = isKanban || isGrouped;
		const effectivePageSize = skipPagination ? totalResults : (currentConfig.pageSize ?? DEFAULT_PAGE_SIZE);
		const totalPages = skipPagination ? 1 : Math.ceil(totalResults / effectivePageSize);
		if (currentPage > totalPages) currentPage = totalPages;
		if (currentPage < 1) currentPage = 1;
		rememberUiPage(pageKey, currentPage);

		const startIdx = skipPagination ? 0 : (currentPage - 1) * effectivePageSize;
		const endIdx = skipPagination ? totalResults : Math.min(startIdx + effectivePageSize, totalResults);
		const pageResults = results.slice(startIdx, endIdx);

		// DOM ceiling for the pagination-skipping paths (grouped + kanban would
		// otherwise render everything at once; past a few thousand cards the
		// synchronous build freezes the workspace outright). The flat paginated
		// view is naturally bounded by pageSize and stays untouched. The count
		// in the toolbar keeps showing the real total; the notice explains the
		// gap and how to narrow it.
		const overCeiling = skipPagination && totalResults > RENDER_CEILING;
		if (overCeiling) {
			contentArea.addClass('is-capped');
			contentArea.createDiv({
				cls: 'dashboard-library-render-cap',
				text: t('library.renderCapped', { shown: RENDER_CEILING, total: totalResults }),
			});
		}
		const cappedResults = overCeiling ? pageResults.slice(0, RENDER_CEILING) : pageResults;

		const handleDelete = (file: TFile): void => { void deleteLibraryFileWithConfirm(file); };
		const renderView = (host: HTMLElement, items: LibraryFileResult[]): void => {
			switch (currentConfig.viewMode) {
				case 'grid':
					renderGridView(host, items, app, isFolder, currentConfig, handleDelete);
					break;
				case 'gallery':
					renderGalleryView(host, items, app, isFolder, currentConfig, handleDelete);
					break;
				case 'list':
					renderListView(host, items, app, handleDelete);
					break;
				case 'table':
					renderTableView(host, items, app, currentConfig, handleDelete);
					break;
			}
		};

		if (isGrouped) {
			const groups = groupLibraryResults(
				cappedResults,
				currentConfig.viewGroupMode === 'folder' ? 'folder' : 'property',
				currentConfig.viewGroupBy,
				currentConfig.folders ?? [],
			);
			for (const group of groups) {
				const collapsed = collapsedGroups.has(group.key);
				const header = contentArea.createDiv({
					cls: 'dashboard-library-group-header'
						+ (collapsed ? ' is-collapsed' : '')
						+ (group.isNoGroup ? ' is-nogroup' : ''),
				});
				// Key for the collapse-all sweep (it syncs collapsedGroups from
				// the rendered headers instead of re-querying the vault).
				header.dataset.groupKey = group.key;
				const chevron = header.createDiv({ cls: 'dashboard-library-group-chevron' });
				setIcon(chevron, collapsed ? 'chevron-right' : 'chevron-down');
				const wikiLink = currentConfig.viewGroupMode === 'property' ? parseGroupWikiLink(group.key) : null;
				const linkFromPath = group.items[0]?.file.path ?? '';
				const linkTarget = wikiLink ? resolveGroupLinkTarget(app, wikiLink.path, linkFromPath) : null;
				const groupName = header.createDiv({
					cls: 'dashboard-library-group-name' + (wikiLink ? ' dashboard-library-group-name--link' : ''),
					text: wikiLink?.label ?? group.label,
				});
				if (wikiLink) {
					groupName.setAttribute('role', 'link');
					groupName.setAttribute('tabindex', '0');
					groupName.setAttribute('title', wikiLink.path);
					groupName.addEventListener('keydown', event => {
						if (event.key === 'Enter' || event.key === ' ') {
							event.preventDefault();
							const target = linkTarget ?? resolveGroupLinkTarget(app, wikiLink.path, linkFromPath);
							if (target) openFile(app, target);
						}
					});
				}
				// Data total, not rendered count — the load-more pill carries
				// the "how much is hidden" part of the story.
				header.createDiv({ cls: 'dashboard-library-group-count', text: String(group.items.length) });
				// The body element ALWAYS exists: the collapse-all sweep walks
				// headers and flips their nextElementSibling, so a collapsed
				// group gets an empty placeholder instead of no element.
				const body = contentArea.createDiv({ cls: 'dashboard-library-group-body' });
				if (collapsed) body.addClass('is-hidden');

				// In-group progressive rendering: first GROUP_PAGE_SIZE cards,
				// then a load-more pill. The pill rebuilds the body contents in
				// place with a bigger slice (the body element itself stays put,
				// so the section's scroll position survives). slice() shrinks
				// harmlessly when a later re-render narrows the group below the
				// remembered limit.
				const renderGroupBody = (): void => {
					const limit = renderedLimits.get(group.key) ?? GROUP_PAGE_SIZE;
					body.empty();
					renderView(body, group.items.slice(0, limit));
					if (group.items.length > limit) {
						const more = body.createDiv({
							cls: 'dashboard-library-load-more',
							text: t('library.showMore', { count: group.items.length - limit }),
						});
						more.addEventListener('click', (e) => {
							e.stopPropagation();
							renderedLimits.set(group.key, limit + GROUP_PAGE_SIZE);
							renderGroupBody();
						});
					}
				};

				if (collapsed) {
					// Collapsed at render time: defer the body build entirely.
					// One-shot so re-collapsing keeps the already-built DOM
					// instead of rebuilding on every expand.
					lazyRenderers.set(group.key, () => {
						lazyRenderers.delete(group.key);
						renderGroupBody();
					});
				} else {
					renderGroupBody();
				}

				// Collapse in place (no vault re-query): flip the set and the
				// two elements' classes/chevron directly. Expanding fills a
				// never-rendered body BEFORE revealing it (no empty flash).
				header.addEventListener('click', (event) => {
					if (wikiLink && groupName.contains(event.target as Node)) {
						event.stopPropagation();
						const target = linkTarget ?? resolveGroupLinkTarget(app, wikiLink.path, linkFromPath);
						if (target) openFile(app, target);
						return;
					}
					if (collapsedGroups.has(group.key)) {
						lazyRenderers.get(group.key)?.();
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
					updateCollapseToggle();
				});
			}
			// No groups rendered (filters emptied everything): the sweep has
			// nothing to act on, so hide the button entirely.
			if (groups.length === 0) collapseToggle.addClass('is-hidden');
			else updateCollapseToggle();
		} else if (isKanban) {
			renderKanbanView(contentArea, cappedResults, app, currentConfig, handleDelete);
		} else {
			renderView(contentArea, pageResults);
		}

		// Render pagination controls (kanban scrolls horizontally, no pagination)
		if (!skipPagination && totalPages > 1) {
			renderPagination(paginationArea, currentPage, totalPages, totalResults, (page) => {
				currentPage = page;
				renderContent(currentConfig);
				// Scroll to top of section content
				sectionContent.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
			});
		}
	}

	// Search handler
	let searchTimer: number | null = null;
	searchInput.addEventListener('input', () => {
		if (searchTimer) window.clearTimeout(searchTimer);
		searchTimer = window.setTimeout(() => {
			rememberUiState(searchKey, searchInput.value.trim());
			currentPage = 1;
			renderContent(config);
		}, 200);
	});

	// Sort handlers
	sortSelect.addEventListener('change', () => {
		config.sortBy = sortSelect.value;
		onConfigChange(config);
		currentPage = 1;
		renderContent(config);
	});

	sortDirBtn.addEventListener('click', () => {
		config.sortDesc = !config.sortDesc;
		setIcon(sortDirBtn, config.sortDesc ? 'arrow-down-wide-narrow' : 'arrow-up-wide-narrow');
		onConfigChange(config);
		currentPage = 1;
		renderContent(config);
	});

	// Config button handler - will be wired in view.ts via custom event
	configBtn.addEventListener('click', () => {
		const event = new CustomEvent('dashboard-library-config', { detail: { columnName: column.name }, bubbles: true });
		el.dispatchEvent(event);
	});

	// New note button handler - will be wired in view.ts via custom event
	// (x/y anchor the folder-picker menu for sections with several folders)
	newNoteBtn.addEventListener('click', (ev) => {
		const event = new CustomEvent('dashboard-library-new-note', {
			detail: { columnName: column.name, x: ev.clientX, y: ev.clientY },
			bubbles: true,
		});
		el.dispatchEvent(event);
	});

	// Initial render
	renderContent(config);
}

export function renderPagination(
	container: HTMLElement,
	currentPage: number,
	totalPages: number,
	totalResults: number,
	onPageChange: (page: number) => void,
): void {
	const nav = container.createDiv({ cls: 'dashboard-library-pagination-nav' });

	// Previous button
	const prevBtn = nav.createDiv({
		cls: 'dashboard-library-pagination-btn' + (currentPage <= 1 ? ' disabled' : ''),
		text: '<',
	});
	if (currentPage > 1) {
		prevBtn.addEventListener('click', () => onPageChange(currentPage - 1));
	}

	// Page buttons
	const maxVisible = 5;
	let startPage = Math.max(1, currentPage - Math.floor(maxVisible / 2));
	const endPage = Math.min(totalPages, startPage + maxVisible - 1);
	startPage = Math.max(1, endPage - maxVisible + 1);

	if (startPage > 1) {
		const firstBtn = nav.createDiv({ cls: 'dashboard-library-pagination-page', text: '1' });
		firstBtn.addEventListener('click', () => onPageChange(1));
		if (startPage > 2) {
			nav.createDiv({ cls: 'dashboard-library-pagination-ellipsis', text: '...' });
		}
	}

	for (let i = startPage; i <= endPage; i++) {
		const pageBtn = nav.createDiv({
			cls: 'dashboard-library-pagination-page' + (i === currentPage ? ' active' : ''),
			text: String(i),
		});
		if (i !== currentPage) {
			pageBtn.addEventListener('click', () => onPageChange(i));
		}
	}

	if (endPage < totalPages) {
		if (endPage < totalPages - 1) {
			nav.createDiv({ cls: 'dashboard-library-pagination-ellipsis', text: '...' });
		}
		const lastBtn = nav.createDiv({ cls: 'dashboard-library-pagination-page', text: String(totalPages) });
		lastBtn.addEventListener('click', () => onPageChange(totalPages));
	}

	// Next button
	const nextBtn = nav.createDiv({
		cls: 'dashboard-library-pagination-btn' + (currentPage >= totalPages ? ' disabled' : ''),
		text: '>',
	});
	if (currentPage < totalPages) {
		nextBtn.addEventListener('click', () => onPageChange(currentPage + 1));
	}
}

function openFile(app: App, file: TFile): void {
	if (!Platform.isMobile && libOpener) {
		libOpener(file);
	} else {
		void app.workspace.getLeaf(false).openFile(file);
	}
}

/** Attach the native hover preview to a library item (desktop only). */
function attachItemHover(app: App, el: HTMLElement, file: TFile): void {
	if (!Platform.isMobile && libHoverParent) {
		attachNoteHover(app, el, file, libHoverParent);
	}
}

/** Move a note to the trash (recoverable) via the file manager so the user's
 *  "delete to trash vs permanent" preference is respected. */
async function trashLibraryFile(app: App, file: TFile): Promise<void> {
	await app.fileManager.trashFile(file);
}

function renderGridView(container: HTMLElement, results: LibraryFileResult[], app: App, showTags: boolean, config: LibraryConfig, onDelete: (file: TFile) => void): void {
	renderFileCards(container, results, app, showTags, config, { covers: false, onDelete });
}

/** Gallery view: the familiar card grid with a frontmatter-driven cover
 *  image on top of each card (see {@link extractCoverValue}). */
function renderGalleryView(container: HTMLElement, results: LibraryFileResult[], app: App, showTags: boolean, config: LibraryConfig, onDelete: (file: TFile) => void): void {
	renderFileCards(container, results, app, showTags, config, { covers: true, onDelete });
}

interface FileCardRenderOptions {
	/** Gallery mode: render cover slots and drop the cover field from badges. */
	covers: boolean;
	/** Hover-reveal delete affordance on each card (see attachCardDeleteButton). */
	onDelete: (file: TFile) => void;
}

/** Turn a cover slot into a themed placeholder: the bundled default image when
 *  available, otherwise a faint image icon over a soft accent wash. Used when
 *  a note carries no cover info at all, or when its cover fails to resolve. */
function renderPlaceholderCover(coverEl: HTMLElement): void {
	coverEl.addClass('dashboard-library-card-cover--placeholder');
	if (GALLERY_COVER_PLACEHOLDER_DATA_URL) {
		coverEl.style.backgroundImage = `url(${GALLERY_COVER_PLACEHOLDER_DATA_URL})`;
	} else {
		setIcon(coverEl, 'image');
	}
}

/** Hover-reveal delete affordance shared by the card views (grid/gallery) and
 *  the kanban cards: a trash button pinned to the card's top-right corner.
 *  Visibility is pure CSS (opacity 0 — and click-through — until the card is
 *  hovered); the click stops propagation so neither the card's open-file
 *  handler nor the kanban drag wiring sees it. */
function attachCardDeleteButton(card: HTMLElement, file: TFile, onDelete: (file: TFile) => void): void {
	const btn = card.createEl('button', {
		cls: 'dashboard-library-card-delete',
		attr: { 'aria-label': t('library.delete') },
	});
	btn.title = t('library.delete');
	setIcon(btn, 'trash-2');
	btn.addEventListener('click', (e) => {
		e.stopPropagation();
		e.preventDefault();
		onDelete(file);
	});
}

function renderFileCards(container: HTMLElement, results: LibraryFileResult[], app: App, showTags: boolean, config: LibraryConfig, opts: FileCardRenderOptions): void {
	// Card size narrows/widens the auto-fill column track (covers follow via
	// aspect-ratio). 'medium' is the un-suffixed default, so legacy sections
	// keep the exact old layout.
	const sizeClass = config.cardSize && config.cardSize !== 'medium' ? ` dashboard-library-cards--${config.cardSize}` : '';
	const grid = container.createDiv({ cls: (opts.covers ? 'dashboard-library-gallery' : 'dashboard-library-grid') + sizeClass });

	for (const result of results) {
		const card = grid.createDiv({ cls: 'dashboard-library-card' });
		attachItemHover(app, card, result.file);
		card.addEventListener('click', () => openFile(app, result.file));
		attachCardDeleteButton(card, result.file, opts.onDelete);

		// Cover slot (gallery only). Created up-front so the async fill has a
		// stable target; removed again when nothing resolves. The winning field
		// is dropped from the property badges below so a rendered cover never
		// also shows up as a "封面: x.png" text badge.
		let badgeFrontmatter = result.frontmatter;
		if (opts.covers) {
			const cover = extractCoverValue(result.frontmatter);
			if (cover) {
				badgeFrontmatter = omitFrontmatterKey(result.frontmatter, cover.key);
				const coverEl = card.createDiv({ cls: 'dashboard-library-card-cover' });
				void resolveLibraryCover(cover.value, result.file, app).then(url => {
					if (!coverEl.isConnected) return;
					if (url) coverEl.style.backgroundImage = `url(${url})`;
					// Resolution failed (bad path, offline remote): the note
					// effectively has no cover — fall through to the placeholder.
					else renderPlaceholderCover(coverEl);
				});
			} else {
				// No cover info at all: a themed placeholder keeps gallery
				// cards a uniform height instead of a bare title card.
				renderPlaceholderCover(card.createDiv({ cls: 'dashboard-library-card-cover' }));
			}
		}

		card.createDiv({ cls: 'dashboard-library-card-title', text: result.basename });

		// Tags (folder section) or path + creation time on the meta row
		const metaRow = card.createDiv({ cls: 'dashboard-library-card-meta' });
		if (showTags) {
			if (result.tags.length > 0) {
				const tagsRow = metaRow.createDiv({ cls: 'dashboard-library-card-tags' });
				const maxTags = 2;
				for (const tag of result.tags.slice(0, maxTags)) {
					tagsRow.createDiv({ cls: 'dashboard-library-card-tag', text: tag });
				}
				if (result.tags.length > maxTags) {
					tagsRow.createDiv({
						cls: 'dashboard-library-card-tag dashboard-library-card-tag--more',
						text: `+${result.tags.length - maxTags}`,
					});
				}
			}
		} else {
			const parts = result.file.path.split('/');
			if (parts.length > 1) {
				metaRow.createDiv({ cls: 'dashboard-library-card-path', text: parts.slice(0, -1).join('/') + '/' });
			}
		}
		metaRow.createDiv({ cls: 'dashboard-library-card-date', text: formatDate(result.ctime) });

		// Async body preview
		const previewEl = card.createDiv({ cls: 'dashboard-library-card-preview dashboard-library-card-preview--loading' });
		loadPreview(app, result.file).then(text => {
			if (!previewEl.isConnected) return;
			previewEl.removeClass('dashboard-library-card-preview--loading');
			if (text) {
				previewEl.textContent = text;
			} else {
				previewEl.remove();
			}
		}).catch(() => {
			if (previewEl.isConnected) previewEl.remove();
		});

		// Frontmatter property badges — same shared settings the kanban cards
		// use (see renderPropertyBadges).
		renderPropertyBadges(card, badgeFrontmatter, config);
	}
}

/** Immutable single-key omission; returns the original object when the key is
 *  absent so the no-cover path allocates nothing. */
function omitFrontmatterKey(frontmatter: Record<string, unknown>, key: string): Record<string, unknown> {
	if (!(key in frontmatter)) return frontmatter;
	const next: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(frontmatter)) {
		if (k !== key) next[k] = v;
	}
	return next;
}

/** Property badges shared by the card views (grid/gallery) and the kanban
 *  cards — one settings surface (visibleProperties / propertyLimit /
 *  showProperties) governs both. visibleProperties is the primary mode: a card
 *  matching at least one picked property shows exactly those (uncapped); only
 *  cards matching none fall back to the automatic first-`propertyLimit` slice.
 *  Tags never badge (folder-section cards render tag chips instead; kanban
 *  groups by them). Emits no node when nothing shows. */
function renderPropertyBadges(card: HTMLElement, frontmatter: Record<string, unknown>, config: LibraryConfig): void {
	if (config.showProperties === false) return;
	const propertyLimit = Math.max(0, config.propertyLimit ?? 6);
	if (propertyLimit <= 0 && (config.visibleProperties?.length ?? 0) === 0) return;
	const keys = selectBadgeKeys(frontmatter, config.visibleProperties, propertyLimit);
	if (keys.length === 0) return;
	const badges = card.createDiv({ cls: 'dashboard-library-badges' });
	for (const key of keys) {
		const val = formatBadgeValue(frontmatter[key]);
		if (val === null) continue;
		const badge = badges.createDiv({ cls: 'dashboard-library-badge' });
		badge.createDiv({ cls: 'dashboard-library-badge-key', text: key });
		badge.createDiv({ cls: 'dashboard-library-badge-val', text: val });
	}
	if (!badges.children.length) badges.remove();
}

export interface CoverCandidate {
	/** The frontmatter key the reference came from (to drop it from badges). */
	key: string;
	/** Normalized reference string ready for {@link resolveLibraryCover}. */
	value: string;
}

const IMAGE_REF_RE = /\.(png|jpe?g|webp|gif|avif|bmp|svg)(?:[?#]|$)/i;

/** Does this string reference an image file (by extension or data: URI)? */
function isImageRef(value: string): boolean {
	return value.startsWith('data:image/') || IMAGE_REF_RE.test(value);
}

/** Coerce a frontmatter value into a cover reference string, unwrapping the
 *  shapes note properties commonly hold: quoted strings, wikilink/embed
 *  syntax (`![[cover.png]]`, alias split), markdown images, `<img>` tags and
 *  lists (first image-shaped entry wins). Null when nothing usable is in
 *  there. */
function normalizeCoverValue(value: unknown): string | null {
	if (value == null || value instanceof Date) return null;
	if (Array.isArray(value)) {
		for (const item of value) {
			const normalized = normalizeCoverValue(item);
			if (normalized && isImageRef(normalized)) return normalized;
		}
		return null;
	}
	if (typeof value === 'object') return null;
	let s = str(value).trim();
	if (!s) return null;
	s = s.replace(/^["']+|["']+$/g, '').trim();
	const wikilink = /^!?\[\[([^[\]]+)\]\]$/.exec(s);
	if (wikilink) {
		s = wikilink[1]!.split('|')[0]!.trim();
	} else {
		const mdImage = /^!\[[^\]]*\]\(([^()]+)\)$/.exec(s);
		if (mdImage) {
			s = mdImage[1]!.trim();
		} else {
			const imgTag = /^<img\b[^>]*\bsrc=["']([^"']+)["']/i.exec(s);
			if (imgTag) s = imgTag[1]!.trim();
		}
	}
	return s.length > 0 ? s : null;
}

/**
 * Pick the cover reference for a note, if any. Explicit keys win (`封面` /
 * `cover`, case-insensitive — any non-empty value counts); otherwise the
 * first remaining field whose value looks like an image file (extension or
 * data: URI; `tags`/`position` skipped). The winning key is returned too so
 * the gallery view can drop it from the property badges.
 */
export function extractCoverValue(frontmatter: Record<string, unknown>): CoverCandidate | null {
	for (const [key, value] of Object.entries(frontmatter)) {
		if (key !== '封面' && key.toLowerCase() !== 'cover') continue;
		const normalized = normalizeCoverValue(value);
		if (normalized) return { key, value: normalized };
	}
	for (const [key, value] of Object.entries(frontmatter)) {
		if (key === 'tags' || key === 'position') continue;
		const normalized = normalizeCoverValue(value);
		if (normalized && isImageRef(normalized)) return { key, value: normalized };
	}
	return null;
}

/**
 * Resolve a cover reference (see {@link extractCoverValue}) into a URL usable
 * in CSS url(). Absolute-ish references (http/data/file/drive-letter) go
 * straight to the shared resolver; vault-shaped ones resolve Obsidian-style
 * first (bare filename / wikilink target, relative to the note) and fall back
 * to the resolver's vault-root / disk handling. '' when nothing loads, so the
 * caller drops the cover slot and the card stays in its no-cover layout.
 * Exported for the pipeline cards view (2026-11-16), which paints the same
 * covers on its Xiaohongshu-style note cards.
 */
export async function resolveLibraryCover(raw: string, file: TFile, app: App): Promise<string> {
	if (/^(https?:|data:|file:)/i.test(raw) || /^[a-zA-Z]:[\\/]/.test(raw)) {
		return resolveCoverAsObjectUrl(raw, app);
	}
	const dest = app.metadataCache.getFirstLinkpathDest(raw, file.path);
	if (dest) return resolveCoverAsObjectUrl(dest.path, app);
	return resolveCoverAsObjectUrl(raw, app);
}

/**
 * Which frontmatter keys a card should show as badges, and in what order.
 *
 * Primary mode (`visibleProperties` non-empty): the picked keys the note
 * actually has, in pick order — all of them, uncapped; keys missing from the
 * note (or with empty/unformattable values) are skipped.
 *
 * Fallback mode (note hits no pick, or no picks at all): the note's own key
 * order, capped at `autoLimit` formattable keys — identical to the historical
 * behavior, so existing sections render unchanged.
 */
export function selectBadgeKeys(
	frontmatter: Record<string, unknown>,
	visibleProperties: readonly string[] | undefined,
	autoLimit: number,
): string[] {
	const showable = (key: string, value: unknown): boolean =>
		key !== 'tags' && key !== 'position' && formatBadgeValue(value) !== null;

	const picks = visibleProperties ?? [];
	const hits = picks.filter(key => key in frontmatter && showable(key, frontmatter[key]));
	if (hits.length > 0) return hits;

	const auto: string[] = [];
	for (const [key, value] of Object.entries(frontmatter)) {
		if (auto.length >= autoLimit) break;
		if (showable(key, value)) auto.push(key);
	}
	return auto;
}

/** Coerce a frontmatter value into a compact badge string, or null to hide it. */
function formatBadgeValue(value: unknown): string | null {
	if (value == null) return null;
	if (value instanceof Date) {
		return value.toISOString().slice(0, 10);
	}
	if (Array.isArray(value)) {
		const items = value.map(v => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v))).filter(v => v.length > 0);
		return items.length > 0 ? items.join(', ') : null;
	}
	if (typeof value === 'object') {
		try {
			const s = JSON.stringify(value).replace(/"/g, '').trim();
			return s.length > 0 && s.length <= 60 ? s : null;
		} catch {
			return null;
		}
	}
	const s = str(value).trim();
	return s.length > 0 ? s : null;
}

function renderListView(container: HTMLElement, results: LibraryFileResult[], app: App, onDelete: (file: TFile) => void): void {
	const list = container.createDiv({ cls: 'dashboard-library-list' });

	for (const result of results) {
		const item = list.createDiv({ cls: 'dashboard-library-list-item' });
		attachItemHover(app, item, result.file);
		item.addEventListener('click', () => openFile(app, result.file));

		item.createDiv({ cls: 'dashboard-library-list-name', text: result.basename });
		// Floating delete (Rae): anchored at the title's end, between the
		// (usually ellipsized) name and the date. A zero-width host keeps it
		// out of the flex flow, so neither the title nor the date loses room.
		const delHost = item.createDiv({ cls: 'dashboard-library-list-del' });
		const delBtn = delHost.createEl('button', {
			cls: 'dashboard-library-list-del-btn',
			attr: { type: 'button', 'aria-label': t('library.delete') },
		});
		delBtn.title = t('library.delete');
		setIcon(delBtn, 'trash-2');
		delBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			onDelete(result.file);
		});
		item.createDiv({ cls: 'dashboard-library-list-spacer' });
		item.createDiv({ cls: 'dashboard-library-list-date', text: formatDate(result.ctime) });
	}
}

function startCellEdit(
	td: HTMLElement,
	file: TFile,
	prop: string,
	originalValue: unknown,
	app: App,
): void {
	if (td.querySelector('input, select')) return;

	const isArr = Array.isArray(originalValue);
	const displayValue = originalValue == null ? '' : isArr
		? (originalValue as unknown[]).map(String).join(', ')
		: str(originalValue);

	td.empty();
	td.removeClass('dashboard-library-table-empty');

	const input = td.createEl('input', {
		cls: 'dashboard-library-table-edit-input',
		attr: { type: 'text', value: displayValue },
	});
	input.focus();
	input.select();

	const finish = (save: boolean) => {
		if (!input.isConnected) return;
		const raw = input.value.trim();
		input.remove();

		if (!save) {
			td.textContent = displayValue || '—';
			if (!displayValue) td.addClass('dashboard-library-table-empty');
			return;
		}

		// Parse value
		let newValue: unknown;
		if (raw === '') {
			newValue = null;
		} else if (isArr) {
			newValue = raw.split(',').map(s => s.trim()).filter(Boolean);
		} else {
			const num = Number(raw);
			newValue = !isNaN(num) && raw !== '' ? num : raw;
		}

		// Write via processFrontMatter
		void app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			if (newValue === null) {
				delete fm[prop];
			} else {
				fm[prop] = newValue;
			}
		});

		// Update display
		if (newValue === null) {
			td.textContent = '—';
			td.addClass('dashboard-library-table-empty');
		} else if (Array.isArray(newValue)) {
			td.textContent = newValue.join(', ');
		} else {
			td.textContent = str(newValue);
		}
	};

	input.addEventListener('keydown', (e: KeyboardEvent) => {
		if (e.key === 'Enter') { e.preventDefault(); finish(true); }
		else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
	});
	input.addEventListener('blur', () => finish(true));
}

/** 'name'/'modified' are the table's fixed columns — never property columns. */
const FIXED_COLUMN_KEYS: readonly string[] = ['name', 'modified'];

/** Candidate property keys for a section's table: its filter properties
 *  (minus the tags/modified/created/path pseudo filter keys) followed by every
 *  frontmatter key of `samples` in first-seen order (position skipped),
 *  deduped, uncapped. Shared by the column rendering and the picker seeding. */
function tableCandidateKeys(
	filters: readonly PropertyFilter[] | undefined,
	samples: Array<Record<string, unknown>>,
): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const filter of filters ?? []) {
		const key = filter.property.trim();
		if (!key || seen.has(key) || key === 'tags' || key === 'modified' || key === 'created' || key === 'path') continue;
		seen.add(key);
		out.push(key);
	}
	for (const frontmatter of samples) {
		for (const key of Object.keys(frontmatter)) {
			if (key === 'position' || seen.has(key)) continue;
			seen.add(key);
			out.push(key);
		}
	}
	return out;
}

/**
 * Which property columns the table view shows.
 *
 *  1. Picker model (`tableOrder` set): the ordered keys, then candidate keys
 *     the order doesn't know yet (properties that appeared later default to
 *     visible), minus `tableHidden` — both name/modified guards dropped.
 *  2. Legacy chip model (`tableProperties` non-empty): exactly the picked
 *     keys, in pick order (pre-picker plugin versions).
 *  3. Automatic: filter properties plus candidate keys, capped at `autoLimit`
 *     total — the historical behavior.
 */
export function selectTableColumns(
	config: { filters?: readonly PropertyFilter[]; tableProperties?: readonly string[]; tableOrder?: readonly string[]; tableHidden?: readonly string[] },
	samples: Array<Record<string, unknown>>,
	autoLimit = 6,
): string[] {
	if (config.tableOrder && config.tableOrder.length > 0) {
		const hidden = new Set(config.tableHidden ?? []);
		const order = config.tableOrder.map(k => k.trim()).filter(k => k.length > 0);
		const inOrder = new Set(order);
		const tail = tableCandidateKeys(config.filters, samples).filter(k => !inOrder.has(k));
		return [...order, ...tail]
			.filter(k => !FIXED_COLUMN_KEYS.includes(k) && !hidden.has(k));
	}

	const picks = (config.tableProperties ?? [])
		.map(k => k.trim())
		.filter(k => k.length > 0 && !FIXED_COLUMN_KEYS.includes(k));
	if (picks.length > 0) return picks;

	const auto = new Set<string>();
	for (const filter of config.filters ?? []) {
		if (filter.property !== 'tags' && filter.property !== 'modified' && filter.property !== 'created' && filter.property !== 'path') {
			auto.add(filter.property);
		}
	}
	for (const frontmatter of samples) {
		for (const key of Object.keys(frontmatter)) {
			if (key === 'position') continue;
			// Cap BEFORE adding so the limit can't be overshot one key per
			// later sample (the historical break only exited the inner loop).
			if (auto.size >= autoLimit) return [...auto];
			auto.add(key);
		}
	}
	return [...auto];
}

/** One row of the table-columns picker: a property key and its visibility. */
export interface TableColumnRow {
	key: string;
	hidden: boolean;
}

/**
 * Seed rows for the table-columns picker. Everything defaults VISIBLE (the
 * inverse-chosen UX: hide the few you don't want): the automatic candidate
 * order for fresh sections, the stored order + hidden set for picker-managed
 * ones, and (legacy chip configs) the old picks shown first with the rest
 * hidden — preserving what those configs meant.
 */
export function tablePickerRows(
	config: { filters?: readonly PropertyFilter[]; tableProperties?: readonly string[]; tableOrder?: readonly string[]; tableHidden?: readonly string[] },
	samples: Array<Record<string, unknown>>,
): TableColumnRow[] {
	const candidates = tableCandidateKeys(config.filters, samples);

	if (config.tableOrder && config.tableOrder.length > 0) {
		const hidden = new Set(config.tableHidden ?? []);
		const order = config.tableOrder.map(k => k.trim()).filter(k => k.length > 0 && !FIXED_COLUMN_KEYS.includes(k));
		const inOrder = new Set(order);
		return [
			...order.map(key => ({ key, hidden: hidden.has(key) })),
			...candidates.filter(k => !inOrder.has(k)).map(key => ({ key, hidden: false })),
		];
	}

	const picks = (config.tableProperties ?? [])
		.map(k => k.trim())
		.filter(k => k.length > 0 && !FIXED_COLUMN_KEYS.includes(k));
	if (picks.length > 0) {
		const picked = new Set(picks);
		return [
			...picks.map(key => ({ key, hidden: false })),
			...candidates.filter(k => !picked.has(k)).map(key => ({ key, hidden: true })),
		];
	}

	return candidates.map(key => ({ key, hidden: false }));
}

function renderTableView(container: HTMLElement, results: LibraryFileResult[], app: App, config: LibraryConfig, onDelete: (file: TFile) => void): void {
	const propKeys = selectTableColumns(
		config,
		results.slice(0, 20).map(result => result.frontmatter),
	);

	const columns = ['name', 'modified', ...propKeys];

	const table = container.createEl('table', { cls: 'dashboard-library-table' });
	const thead = table.createEl('thead');
	const headerRow = thead.createEl('tr');
	for (const col of columns) {
		const th = headerRow.createEl('th', {
			text: col === 'name' ? t('library.sortName') : col === 'modified' ? t('library.sortModified') : col,
		});
		th.dataset.sortKey = col;
	}

	const tbody = table.createEl('tbody');
	for (const result of results) {
		const tr = tbody.createEl('tr');

		for (const col of columns) {
			const td = tr.createEl('td');
			if (col === 'name') {
				td.textContent = result.basename;
				td.addClass('dashboard-library-table-name');
				attachItemHover(app, td, result.file);
				td.addEventListener('click', (e) => {
					e.stopPropagation();
					openFile(app, result.file);
				});
				// Floating delete at the tail of the TITLE cell (Rae): the old
				// rightmost action column was a long mouse trip on wide tables.
				// Absolutely positioned inside the cell so it never widens the
				// column, hidden and click-through until the row hovers.
				const delBtn = td.createEl('button', {
					cls: 'dashboard-library-table-delete',
					attr: { type: 'button', 'aria-label': t('library.delete') },
				});
				delBtn.title = t('library.delete');
				setIcon(delBtn, 'trash-2');
				delBtn.addEventListener('click', (e) => {
					e.stopPropagation();
					onDelete(result.file);
				});
			} else if (col === 'modified') {
				td.textContent = formatDate(result.mtime);
			} else {
				const value = result.frontmatter[col];
				if (value == null) {
					td.addClass('dashboard-library-table-empty');
					td.textContent = '—';
				} else if (Array.isArray(value)) {
					td.textContent = value.map(String).join(', ');
				} else {
					td.textContent = str(value);
				}
				td.addClass('dashboard-library-table-editable');
				td.addEventListener('dblclick', (e) => {
					e.stopPropagation();
					startCellEdit(td, result.file, col, value, app);
				});
			}
		}
	}
}

/** Normalized parent path of a (possibly backslash-separated) vault path;
 *  '' at vault root. */
function parentOf(filePath: string): string {
	const normalized = filePath.replace(/\\/g, '/');
	return normalized.includes('/') ? normalized.slice(0, normalized.lastIndexOf('/')) : '';
}

/** Shared core of folderGroupKey/folderGroupPath: normalize a file path and
 * locate the first configured scan folder containing its parent. Returns the
 * matched root (normalized) and the parent relative to it ('' when the file
 * sits directly inside the root). */
function scanRootMatch(filePath: string, scanFolders: string[]): { root: string; rel: string } | null {
	const parent = parentOf(filePath);
	for (const root of scanFolders) {
		const r = root.trim().replace(/\\/g, '/').replace(/\/+$/, '');
		if (!r) continue;
		// Case-insensitive prefix match, same rule the scanner uses.
		const rel = parent.toLowerCase().startsWith(r.toLowerCase() + '/')
			? parent.slice(r.length + 1)
			: (parent.toLowerCase() === r.toLowerCase() ? '' : null);
		if (rel !== null) return { root: r, rel };
	}
	return null;
}

/** Kanban folder-mode grouping key for one file: the top-level subfolder under
 * the first configured scan folder that contains it. Files directly inside a
 * scan folder group under that folder's own name; files matching no scan
 * folder (defensive — a library section hand-set to folder mode) fall back to
 * the first segment of their parent path, or undefined at vault root. */
export function folderGroupKey(filePath: string, scanFolders: string[]): string | undefined {
	const m = scanRootMatch(filePath, scanFolders);
	if (m) {
		if (m.rel === '') {
			// Directly inside the scan folder: the folder itself is the group.
			return m.root.split('/').filter(Boolean).pop() ?? m.root;
		}
		return m.rel.split('/')[0] ?? '';
	}
	const parent = parentOf(filePath);
	if (parent === '') return undefined;
	return parent.split('/')[0] ?? undefined;
}

/** Reverse of folderGroupKey: the real folder path a group key maps to for one
 * file — the matched scan root itself when the file sits directly inside it,
 * otherwise root + '/' + the file's group segment. Mirrors folderGroupKey's
 * fallback (first parent segment) so a folder-mode library section without
 * scan folders still drops into real folders; undefined only where
 * folderGroupKey is (vault root). The root is sliced back out of the file's
 * real parent (not the config entry), so the vault API sees true casing even
 * when a scan folder was renamed after configuration. */
function folderGroupPath(filePath: string, scanFolders: string[]): string | undefined {
	const m = scanRootMatch(filePath, scanFolders);
	if (m) {
		const parent = parentOf(filePath);
		if (m.rel === '') return parent;
		const trueRoot = parent.slice(0, parent.length - m.rel.length - 1);
		return `${trueRoot}/${m.rel.split('/')[0]}`;
	}
	const parent = parentOf(filePath);
	if (parent === '') return undefined;
	return parent.split('/')[0] ?? undefined;
}

/** One drag in flight within a single kanban render. Scoped per render call so
 *  two library sections on one board never see each other's drags (a card
 *  dragged over the OTHER section's kanban finds no state and is declined). */
interface KanbanDragState {
	file: TFile | null;
	cardEl: HTMLElement | null;
	/** Group key of the column the drag started in (null = the not-set column).
	 *  Property-mode drops use it to swap only the dragged-from value when the
	 *  group property is multi-valued. */
	fromKey: string | null;
}

/** Group key → drop-target folder path, derived from the group members' real
 *  parents via folderGroupPath (reverse of folderGroupKey). First member wins:
 *  when two scan roots have same-named subfolders they merge into one group,
 *  and the target is whichever member sorts first — deterministic per render.
 *  The not-set column never gets an entry, so it rejects drops. */
function buildKanbanGroupFolders(results: LibraryFileResult[], scanFolders: string[]): Map<string, string> {
	const map = new Map<string, string>();
	for (const result of results) {
		const key = folderGroupKey(result.file.path, scanFolders);
		if (key === undefined || map.has(key)) continue;
		const folder = folderGroupPath(result.file.path, scanFolders);
		if (folder !== undefined) map.set(key, folder);
	}
	return map;
}

/** Folder-kanban grouping: keys whose folder is a proper ancestor of another
 *  group's folder. Those groups are suppressed (their files fall to the
 *  not-set column) so a parent folder never shows as a group alongside its
 *  own children — e.g. files directly in a scan root stop forming a
 *  root-named column next to the root's subfolders. */
function ancestorGroupKeys(groupFolders: Map<string, string>): Set<string> {
	const paths = [...groupFolders.values()].map(p => p.toLowerCase().replace(/\/+$/, ''));
	const suppressed = new Set<string>();
	for (const [key, path] of groupFolders) {
		const lp = path.toLowerCase().replace(/\/+$/, '');
		if (paths.some(other => other !== lp && other.startsWith(lp + '/'))) suppressed.add(key);
	}
	return suppressed;
}

/** One toolbar-grouping bucket for the grid/gallery/list/table views. */
export interface LibraryResultGroup {
	/** Collapse-set identity. The not-set bucket uses a control-character
	 * sentinel so it can never collide with a real folder/property value. */
	key: string;
	/** Header text. */
	label: string;
	/** The missing-value bucket — rendered last with muted styling. */
	isNoGroup: boolean;
	items: LibraryFileResult[];
}

/** Parse an Obsidian wikilink scalar into its resolvable note path and its
 *  friendly display label. Group links are resolved only when the note exists. */
export function parseGroupWikiLink(value: unknown): { path: string; label: string } | null {
	if (value && typeof value === 'object') {
		const link = value as unknown as { path?: unknown; display?: unknown; alias?: unknown };
		if (typeof link.path === 'string' && link.path.trim()) {
			const path = link.path.trim().split('#', 1)[0]!.trim();
			const display = typeof link.display === 'string' ? link.display : typeof link.alias === 'string' ? link.alias : '';
			return { path, label: display.trim() || path.split('/').pop() || path };
		}
		return null;
	}
	if (typeof value !== 'string') return null;
	const match = /^!?\[\[([^\]]+)\]\]$/.exec(value.trim());
	if (!match) return null;
	const [rawPath = '', rawAlias = ''] = match[1]!.split('|', 2);
	const path = rawPath.split('#', 1)[0]!.trim();
	if (!path) return null;
	const label = rawAlias.trim() || path.split('/').pop() || path;
	return { path, label };
}

function propertyGroupKey(value: unknown): string {
	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
	const link = parseGroupWikiLink(value);
	if (link) return `[[${link.path}${link.label !== link.path.split('/').pop() ? `|${link.label}` : ''}]]`;
	return '';
}

function resolveGroupLinkTarget(app: App, path: string, fromPath = ''): TFile | null {
	const normalized = path.trim();
	const target = app.metadataCache.getFirstLinkpathDest(normalized, fromPath)
		?? app.metadataCache.getFirstLinkpathDest(normalized.replace(/\.md$/i, ''), fromPath)
		?? app.metadataCache.getFirstLinkpathDest(normalized, '');
	if (isTFileLike(target)) return target;
	const byPath = app.vault.getAbstractFileByPath(normalized)
		?? app.vault.getAbstractFileByPath(normalized.endsWith('.md') ? normalized : `${normalized}.md`);
	return isTFileLike(byPath) ? byPath : null;
}

function isTFileLike(file: unknown): file is TFile {
	if (!file || typeof file !== 'object') return false;
	const candidate = file as { path?: unknown; basename?: unknown; extension?: unknown };
	return typeof candidate.path === 'string' && typeof candidate.basename === 'string'
		&& typeof candidate.extension === 'string';
}

/** Toolbar grouping for grid/gallery/list/table. Folder mode keys by
 *  folderGroupKey (top-level subfolder under the scan folders — a scan root's
 *  direct files group under the root's own name) and sorts alphabetically
 *  (numeric-aware); ancestor-group suppression is deliberately NOT applied —
 *  it exists for kanban drop semantics, and a passive view should not dump a
 *  scan root's direct files into the not-set bucket. Property mode copies the
 *  kanban loop: scalars form one bucket via str(), arrays fan a file into
 *  every value, missing values fall to a trailing not-set bucket, and groups
 *  keep first-occurrence order so the section's current sort governs. */
export function groupLibraryResults(
	results: LibraryFileResult[],
	mode: 'folder' | 'property',
	propKey: string | undefined,
	scanFolders: string[],
): LibraryResultGroup[] {
	const groups = new Map<string, LibraryFileResult[]>();
	const noGroup: LibraryFileResult[] = [];
	for (const result of results) {
		if (mode === 'folder') {
			const key = folderGroupKey(result.file.path, scanFolders);
			if (key === undefined) {
				noGroup.push(result);
				continue;
			}
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push(result);
			continue;
		}
		const value = result.frontmatter[propKey ?? ''];
		if (value == null) {
			noGroup.push(result);
			continue;
		}
		if (Array.isArray(value)) {
			for (const v of value) {
				const key = propertyGroupKey(v);
				if (!key) continue;
				if (!groups.has(key)) groups.set(key, []);
				groups.get(key)!.push(result);
			}
		} else {
			const key = propertyGroupKey(value);
			if (!key) {
				noGroup.push(result);
				continue;
			}
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push(result);
		}
	}
	if (mode === 'folder') {
		const sorted = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
		groups.clear();
		for (const entry of sorted) groups.set(entry[0], entry[1]);
	}
	const out: LibraryResultGroup[] = [...groups.entries()].map(([key, items]) => ({ key, label: key, isNoGroup: false, items }));
	if (noGroup.length > 0) out.push({ key: '\u0000__nogroup__', label: t('library.notSet'), isNoGroup: true, items: noGroup });
	return out;
}

/** Make one kanban card draggable (desktop). `fromKey` records the column the
 *  card sits in for property-mode drops (multi-value swap). Tags the drag with
 *  the shared custom MIME type so foreign drop targets (dnd.ts) can recognize
 *  and decline it at dragover time. */
function attachKanbanCardDrag(card: HTMLElement, file: TFile, fromKey: string | null, state: KanbanDragState, hint: string): void {
	card.setAttribute('draggable', 'true');
	card.title = hint;
	card.addEventListener('dragstart', (e) => {
		state.file = file;
		state.cardEl = card;
		state.fromKey = fromKey;
		card.addClass('dashboard-library-kanban-card--dragging');
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move';
			// Custom type only: a bare text/plain payload would insert literal
			// text wherever else the card gets dropped (editor, search, ...).
			e.dataTransfer.setData(KANBAN_FILE_DRAG_TYPE, file.path);
		}
	});
	card.addEventListener('dragend', () => {
		state.file = null;
		state.cardEl = null;
		state.fromKey = null;
		card.removeClass('dashboard-library-kanban-card--dragging');
		activeDocument.querySelectorAll('.dashboard-library-kanban-col--drag-over')
			.forEach(el => (el as HTMLElement).removeClass('dashboard-library-kanban-col--drag-over'));
	});
}

/** Wire one kanban column as a drop target (desktop). `accepts` false marks a
 *  column that declines drops (dropEffect none) — folder mode: the not-set
 *  column, whose files have no target folder; property mode: the not-set
 *  column, whose semantic would be "delete the property", declined on purpose.
 *  Drags lacking the kanban marker pass through untouched so memo cards,
 *  section grips and OS file drops keep their dnd.ts behavior. */
function attachKanbanColumnDrop(
	col: HTMLElement,
	accepts: boolean,
	onDrop: (file: TFile, cardEl: HTMLElement) => void,
	state: KanbanDragState,
): void {
	const onDragOver = (e: DragEvent) => {
		if (!e.dataTransfer || !e.dataTransfer.types.includes(KANBAN_FILE_DRAG_TYPE)) return;
		// Claim the event so the enclosing .dashboard-section-row dragover in
		// dnd.ts doesn't highlight the whole section row behind the kanban.
		e.preventDefault();
		e.stopPropagation();
		e.dataTransfer.dropEffect = accepts ? 'move' : 'none';
		col.toggleClass('dashboard-library-kanban-col--drag-over', accepts);
	};
	const onDragLeave = (e: DragEvent) => {
		const rect = col.getBoundingClientRect();
		if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
			col.removeClass('dashboard-library-kanban-col--drag-over');
		}
	};
	const onDropEvent = (e: DragEvent) => {
		if (!state.file || !state.cardEl) return;
		e.preventDefault();
		e.stopPropagation();
		col.removeClass('dashboard-library-kanban-col--drag-over');
		if (accepts) onDrop(state.file, state.cardEl);
	};
	col.addEventListener('dragover', onDragOver);
	col.addEventListener('dragleave', onDragLeave);
	col.addEventListener('drop', onDropEvent);
}

/** Files with a kanban move still awaiting its write (folder rename or
 *  property frontmatter update). A second drop of the same file inside that
 *  window would read pre-write vault state and could double-move — consult
 *  this and bail. */
const kanbanMovesInFlight = new Set<TFile>();

/** Move a kanban card's file into the target group folder's root (flatten).
 *  Optimistically reparents the card so it doesn't sit in the old column for
 *  the ~500ms vault-event debounce before refreshScanningSections re-renders;
 *  rolls the DOM back if the rename fails. */
async function moveKanbanCard(
	app: App,
	file: TFile,
	targetFolder: string,
	cardEl: HTMLElement,
	targetCol: HTMLElement,
): Promise<void> {
	const newPath = `${targetFolder}/${file.name}`;
	// Already at the group root (dropped on its own column): silent no-op.
	if (file.path === newPath) return;
	// A previous drop of this file is still renaming — let it finish.
	if (kanbanMovesInFlight.has(file)) return;
	// The group map can hold a folder deleted since the section rendered.
	if (!app.vault.getAbstractFileByPath(targetFolder)) {
		new Notice(t('library.moveFailed'));
		return;
	}
	if (app.vault.getAbstractFileByPath(newPath)) {
		new Notice(t('library.moveNameConflict', { name: file.basename, folder: targetFolder }));
		return;
	}
	const originParent = cardEl.parentNode;
	const originNext = cardEl.nextSibling;
	kanbanMovesInFlight.add(file);
	targetCol.appendChild(cardEl);
	refreshKanbanColumnCount(targetCol);
	if (originParent instanceof HTMLElement) refreshKanbanColumnCount(originParent);
	try {
		// renameFile respects the user's "auto-update internal links" setting.
		await app.fileManager.renameFile(file, newPath);
		new Notice(t('library.moved', { name: file.basename, folder: targetFolder }));
	} catch (err) {
		if (originParent) originParent.insertBefore(cardEl, originNext);
		if (originParent instanceof HTMLElement) refreshKanbanColumnCount(originParent);
		refreshKanbanColumnCount(targetCol);
		console.error('[Dashboard] library kanban move failed:', err);
		new Notice(t('library.moveFailed'));
	} finally {
		kanbanMovesInFlight.delete(file);
	}
}

/** Pure core of a property-grouped kanban move: the next value for the group
 *  property, or undefined when the move changes nothing (same-value drop).
 *  Scalars replace; arrays swap the dragged-from value for the target and keep
 *  the rest — a multi-valued card legitimately sits in several columns, so a
 *  move from one of them must not drop the others. fromKey null (dragged out
 *  of the not-set column) just gains the target. Values keep their original
 *  YAML types; only the comparison is string-based, mirroring the grouping. */
export function nextGroupPropertyValue(current: unknown, targetValue: string, fromKey: string | null): unknown {
	if (Array.isArray(current)) {
		const kept = current.filter(v => fromKey === null || String(v) !== fromKey);
		if (!kept.some(v => String(v) === targetValue)) kept.push(targetValue);
		// Member-wise (not positional) no-op check: dropping a multi-value card
		// back on its own column must not reorder-and-rewrite the array.
		const unchanged = kept.length === current.length
			&& current.every(v => kept.some(k => String(k) === String(v)));
		return unchanged ? undefined : kept;
	}
	if (current == null) return targetValue;
	// Only scalar YAML values can match a group name; a nested map/list in
	// the slot falls through to the overwrite (String() on it would be
	// "[object Object]" garbage anyway).
	if (typeof current === 'string' || typeof current === 'number' || typeof current === 'boolean') {
		if (String(current) === targetValue) return undefined;
	}
	return targetValue;
}

/** Write a property-grouped kanban move into the note's frontmatter: the group
 *  property becomes the target column's value. Optimistically reparents the
 *  card like the folder move; rolls the DOM back if the write fails. */
async function setKanbanGroupProperty(
	app: App,
	file: TFile,
	propKey: string,
	targetValue: string,
	fromKey: string | null,
	cardEl: HTMLElement,
	targetCol: HTMLElement,
): Promise<void> {
	// Same-value drop (including a drop back on the card's own column): no-op.
	const cached: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.[propKey];
	if (nextGroupPropertyValue(cached, targetValue, fromKey) === undefined) return;
	// A previous drop of this file is still writing — let it finish.
	if (kanbanMovesInFlight.has(file)) return;
	const originParent = cardEl.parentNode;
	const originNext = cardEl.nextSibling;
	kanbanMovesInFlight.add(file);
	targetCol.appendChild(cardEl);
	refreshKanbanColumnCount(targetCol);
	if (originParent instanceof HTMLElement) refreshKanbanColumnCount(originParent);
	try {
		// processFrontMatter re-reads the live frontmatter, so the swap derives
		// from the file's actual state even if the cache read above was stale.
		await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			const next = nextGroupPropertyValue(fm[propKey], targetValue, fromKey);
			if (next !== undefined) fm[propKey] = next;
		});
		new Notice(t('library.propertyMoved', { name: file.basename, prop: propKey, value: targetValue }));
	} catch (err) {
		if (originParent) originParent.insertBefore(cardEl, originNext);
		if (originParent instanceof HTMLElement) refreshKanbanColumnCount(originParent);
		refreshKanbanColumnCount(targetCol);
		console.error('[Dashboard] library kanban property move failed:', err);
		new Notice(t('library.propertyMoveFailed'));
	} finally {
		kanbanMovesInFlight.delete(file);
	}
}

/** Rewrite a column title so its count matches the cards now in the DOM
 *  (covers the optimistic-move window before the debounced re-render).
 *  With in-column progressive rendering the DOM only holds the rendered
 *  slice, so the load-more pill's data-hidden-count tops the count back up
 *  to the data total. */
function refreshKanbanColumnCount(col: HTMLElement): void {
	const title = col.querySelector(':scope > .dashboard-library-kanban-col-title');
	const label = col.dataset.groupLabel;
	if (!title || !label) return;
	const rendered = col.querySelectorAll(':scope > .dashboard-library-kanban-card').length;
	const hiddenRaw = col.querySelector(':scope > .dashboard-library-load-more')?.getAttribute('data-hidden-count');
	const hidden = hiddenRaw != null && hiddenRaw !== '' && Number.isFinite(parseInt(hiddenRaw, 10)) ? parseInt(hiddenRaw, 10) : 0;
	title.setText(`${label} (${rendered + hidden})`);
}

/** Cover slot on a kanban card — the gallery view's classes and extraction
 *  (封面/cover first, any image-shaped value fallback), with the kanban class
 *  only adding the inset/spacing (see styles.css). Returns the winning cover
 *  candidate so the caller can drop that field from the property badges. */
function renderKanbanCardCover(card: HTMLElement, result: LibraryFileResult, app: App): CoverCandidate | null {
	const coverEl = card.createDiv({ cls: 'dashboard-library-card-cover dashboard-library-kanban-card-cover' });
	const cover = extractCoverValue(result.frontmatter);
	if (!cover) {
		renderPlaceholderCover(coverEl);
		return null;
	}
	void resolveLibraryCover(cover.value, result.file, app).then(url => {
		if (!coverEl.isConnected) return;
		if (url) coverEl.style.backgroundImage = `url(${url})`;
		// Resolution failed (bad path, offline remote): themed placeholder.
		else renderPlaceholderCover(coverEl);
	});
	return cover;
}

function renderKanbanView(container: HTMLElement, results: LibraryFileResult[], app: App, config: LibraryConfig, onDelete: (file: TFile) => void): void {
	const groupBy = config.kanbanGroupBy ?? 'tags';
	const byFolder = config.groupMode === 'folder';
	const showCovers = config.kanbanShowCovers === true;
	// Both grouping modes support drag-to-move on desktop: folder moves
	// rewrite the file's path, property moves rewrite the group property.
	// The not-set column still allows dragging OUT (filing loose files) but
	// rejects drops.
	const dragEnabled = !Platform.isMobile;
	const dragHint = byFolder ? t('library.kanbanDragHint') : t('library.kanbanDragHintProperty');
	const groupFolders = dragEnabled && byFolder
		? buildKanbanGroupFolders(results, config.folders ?? [])
		: new Map<string, string>();
	const dragState: KanbanDragState = { file: null, cardEl: null, fromKey: null };
	const kanban = container.createDiv({ cls: 'dashboard-library-kanban' });

	/** One card in any column. fromKey feeds property-mode drops (which column
	 *  the drag started from); cover/badges/date render identically everywhere.
	 *  Property badges share the card views' exact settings; in property mode
	 *  the grouping field itself is dropped — it is the column header already. */
	const makeCard = (col: HTMLElement, result: LibraryFileResult, fromKey: string | null): void => {
		const card = col.createDiv({ cls: 'dashboard-library-kanban-card' });
		attachItemHover(app, card, result.file);
		card.addEventListener('click', () => openFile(app, result.file));
		attachCardDeleteButton(card, result.file, onDelete);
		if (dragEnabled) attachKanbanCardDrag(card, result.file, fromKey, dragState, dragHint);
		let badgeFrontmatter = result.frontmatter;
		if (showCovers) {
			const cover = renderKanbanCardCover(card, result, app);
			if (cover) badgeFrontmatter = omitFrontmatterKey(badgeFrontmatter, cover.key);
		}
		if (!byFolder) badgeFrontmatter = omitFrontmatterKey(badgeFrontmatter, groupBy);
		card.createDiv({ cls: 'dashboard-library-kanban-card-title', text: result.basename });
		card.createDiv({ cls: 'dashboard-library-kanban-card-date', text: formatDate(result.mtime) });
		renderPropertyBadges(card, badgeFrontmatter, config);
	};

	/** Column drop wiring per grouping mode: folder mode drops into the group's
	 *  real folder, property mode rewrites the group property to the column's
	 *  value. accepts=false (the not-set column) declines drops while its cards
	 *  stay draggable out into real groups. */
	const wireColumnDrop = (col: HTMLElement, groupKey: string | undefined): void => {
		col.dataset.groupLabel = groupKey ?? t('library.notSet');
		// Optimistic card moves append past the load-more pill; put it back at
		// the column bottom so it stays the visual "end of rendered cards".
		const keepLoadMoreLast = (): void => {
			const more = col.querySelector(':scope > .dashboard-library-load-more');
			if (more) col.appendChild(more);
		};
		if (!dragEnabled) return;
		if (byFolder) {
			const targetFolder = groupFolders.get(groupKey ?? '');
			attachKanbanColumnDrop(col, targetFolder !== undefined,
				(file, cardEl) => { if (targetFolder) void moveKanbanCard(app, file, targetFolder, cardEl, col); keepLoadMoreLast(); },
				dragState);
			return;
		}
		if (groupKey === undefined) {
			// Property mode deliberately declines the not-set column too: its
			// drop semantics would be "delete the property", too destructive to
			// hang on an accidental drop — edit the note to clear it instead.
			attachKanbanColumnDrop(col, false, () => {}, dragState);
			return;
		}
		attachKanbanColumnDrop(col, true,
			(file, cardEl) => { void setKanbanGroupProperty(app, file, groupBy, groupKey, dragState.fromKey, cardEl, col); keepLoadMoreLast(); },
			dragState);
	};

	// Group results
	const groups = new Map<string, LibraryFileResult[]>();
	const noGroup: LibraryFileResult[] = [];
	// Key → real folder per folder-group (collected during grouping so ancestor
	// groups can be suppressed once every group is known).
	const groupFolderPaths = new Map<string, string>();

	for (const result of results) {
		if (byFolder) {
			const key = folderGroupKey(result.file.path, config.folders ?? []);
			if (key === undefined) {
				noGroup.push(result);
				continue;
			}
			if (!groupFolderPaths.has(key)) {
				const path = folderGroupPath(result.file.path, config.folders ?? []);
				if (path !== undefined) groupFolderPaths.set(key, path);
			}
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push(result);
			continue;
		}
		const value = result.frontmatter[groupBy];
		if (value == null) {
			noGroup.push(result);
			continue;
		}
		if (Array.isArray(value)) {
			for (const v of value) {
				const key = String(v);
				if (!groups.has(key)) groups.set(key, []);
				groups.get(key)!.push(result);
			}
		} else {
			const key = str(value);
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push(result);
		}
	}

	// Folder groups read best alphabetically (they mirror the folder tree);
	// property groups keep their first-occurrence order. First suppress
	// ancestor groups (a folder that is another group's parent) — their files
	// fall to the not-set column, so parents never appear alongside children.
	if (byFolder) {
		for (const key of ancestorGroupKeys(groupFolderPaths)) {
			const direct = groups.get(key);
			if (direct) noGroup.push(...direct);
			groups.delete(key);
		}
		const sorted = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
		groups.clear();
		for (const entry of sorted) groups.set(entry[0], entry[1]);
	}

	/** One column with in-column progressive rendering: the first
	 *  GROUP_PAGE_SIZE cards up front, then a load-more pill that truly
	 *  appends the next batch via makeCard (no rebuild, existing cards keep
	 *  their DOM and drag wiring). data-hidden-count on the pill lets
	 *  refreshKanbanColumnCount keep the title at the data total across the
	 *  optimistic-move window. */
	const renderColumn = (name: string, items: LibraryFileResult[], groupKey: string | undefined): void => {
		const col = kanban.createDiv({ cls: 'dashboard-library-kanban-col' });
		col.createDiv({ cls: 'dashboard-library-kanban-col-title', text: `${name} (${items.length})` });
		wireColumnDrop(col, groupKey);
		const syncHiddenCount = (): void => {
			const more = col.querySelector(':scope > .dashboard-library-load-more');
			if (more) more.setAttribute('data-hidden-count', String(Math.max(0, items.length - rendered)));
		};
		let rendered = Math.min(items.length, GROUP_PAGE_SIZE);
		for (let i = 0; i < rendered; i++) makeCard(col, items[i]!, groupKey ?? null);
		if (items.length > GROUP_PAGE_SIZE) {
			const more = col.createDiv({
				cls: 'dashboard-library-load-more',
				text: t('library.showMore', { count: items.length - rendered }),
			});
			more.addEventListener('click', (e) => {
				e.stopPropagation();
				const end = Math.min(items.length, rendered + GROUP_PAGE_SIZE);
				for (let i = rendered; i < end; i++) makeCard(col, items[i]!, groupKey ?? null);
				rendered = end;
				if (rendered >= items.length) {
					more.remove();
				} else {
					more.setText(t('library.showMore', { count: items.length - rendered }));
					col.appendChild(more); // appended cards land after it; move it back to the bottom
				}
				syncHiddenCount();
			});
			syncHiddenCount();
		}
	};

	// Render columns
	for (const [groupName, groupResults] of groups) {
		renderColumn(groupName, groupResults, groupName);
	}

	if (noGroup.length > 0) {
		// groupKey undefined → declines drops, while its cards stay draggable.
		renderColumn(t('library.notSet'), noGroup, undefined);
	}
}
