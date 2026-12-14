import { App, Notice, setIcon, TFile } from 'obsidian';
import type { DashboardColumn, WereadConfig, WereadWidget } from './types';
import { t } from './i18n';
import { WereadClient, sharedWereadClient, wereadErrorMessage, fetchShareInfoMemo } from './weread-service';
import type { WereadBooklist } from './weread-service';
import { renderWereadStats } from './weread-stats';
import {
	applyWereadProgressEntry,
	applyWereadShareInfo,
	filterWereadBooks,
	groupWereadBooks,
	mergeNotebookStats,
	needsProgressFetch,
} from './weread-shelf-model';
import { getWereadProgressStore, type WereadProgressEntry, type WereadProgressStore } from './weread-progress-store';
import type { WereadGroupBy } from './weread-shelf-model';

/** Min book card width + grid gap, used to estimate how many columns fit. */
const SHELF_CARD_MIN = 110;
const SHELF_GAP = 8;
/** Reasonable row height for a book card (cover + title + author + progress). */
const SHELF_ROW_HEIGHT = 200;

/**
 * Weread section renderer. A section stacks one or more {@link WereadWidget}s
 * (e.g. stats on top, shelf below). Data is fetched via {@link WereadClient}
 * (official Agent Skill API); the account-wide key is plugin settings.wereadApiKey.
 *
 * The section exposes a `reload` callback (used by the header refresh button) via
 * {@link onReloadReady}. Shelf widgets paginate client-side.
 */
export function renderWereadSection(
	el: HTMLElement,
	column: DashboardColumn,
	app: App,
	apiKey: string,
	importPath: string,
	onReloadReady?: (reload: () => void) => void,
): void {
	const widgets = normalizedWidgets(column.wereadConfig);
	// Shared app-session client: keeps the response cache (and rate-limit
	// cooldowns) alive across the frequent dashboard re-renders.
	const client = sharedWereadClient(apiKey);
	// Cross-session progress cache (weread-progress.json): after a restart,
	// fresh persisted entries stand in for the getprogress burst entirely.
	const store = getWereadProgressStore(app);
	deskClient = client;
	const host = el.createDiv({ cls: 'dashboard-weread-widgets' });
	const pageState: Record<string, number> = {};

	const loadAll = async (force: boolean): Promise<void> => {
		if (force) client.clearCache();
		host.empty();

		if (!client.isConfigured()) {
			renderHint(host, t('weread.noKey'), t('weread.noKeyHint'));
			return;
		}

		for (const w of widgets) {
			const block = host.createDiv({ cls: 'dashboard-weread-widget' });
			if (w.title) block.createDiv({ cls: 'dashboard-weread-widget-title', text: w.title });
			const content = block.createDiv({ cls: 'dashboard-weread-content' });
			renderHint(content, t('weread.loading'), '');

			try {
				if (w.view === 'stats') {
					// The stats widget owns its lifecycle (period toggle
					// re-fetches internally); it renders its own loading and
					// error states inside the body.
					renderWereadStats(content, client, w, store);
				} else if (w.view === 'notes') {
					const notebooks = await client.fetchNotebooks();
					content.empty();
					renderNotebooks(content, client, notebooks, app, importPath, pageState, w.id);
				} else {
					let allBooks: WereadBookLike[] = await client.fetchShelf();
					if (w.noteFilters?.length || w.groupBy === 'notes') {
						const notebooks = await client.fetchNotebooks();
						allBooks = mergeNotebookStats(allBooks, notebooks);
					}
					// Always enrich: shelf data carries no per-book progress, so
					// every book needs its /book/getprogress call for a real bar —
					// not just when a progress filter would silently drop books.
					// Fresh persisted entries stand in for the call (see the
					// store); force (header refresh) bypasses freshness.
					renderHint(content, t('weread.loadingProgress'), '');
					allBooks = await enrichProgress(client, store, allBooks, force);
					content.empty();
					const books = filterWereadBooks(allBooks, {
						progress: w.progressFilters,
						contentTypes: w.contentTypeFilters,
						recency: w.recencyFilters,
						notes: w.noteFilters,
					});
					drawShelf(content, w, books, pageState);
				}
			} catch (err) {
				content.empty();
				renderHint(content, t('weread.loadFailed'), wereadErrorMessage(err));
			}
		}
	};

	if (onReloadReady) onReloadReady(() => { void loadAll(true); });
	void loadAll(false);
}

function normalizedWidgets(cfg?: WereadConfig): WereadWidget[] {
	if (cfg?.widgets?.length) return cfg.widgets;
	return [{ id: 'w1', view: 'shelf', groupBy: 'readingState' }];
}

function drawShelf(content: HTMLElement, w: WereadWidget, books: WereadBookLike[], pageState: Record<string, number>): void {
	content.empty();
	if (books.length === 0) {
		renderHint(content, t('weread.empty'), t('weread.emptyHint'));
		return;
	}

	const groupBy = w.groupBy ?? 'readingState';
	// The default grouping IS the new desk: state lanes mirror the shelf's
	// physical layout (在读 → 未读 → 读完) and every other grouping keeps the
	// legacy grouped-grid path for the users who picked it.
	if (groupBy === 'readingState') {
		void renderShelfDesk(content, w, books);
		return;
	}

	const orderedBooks = groupWereadBooks(books, groupBy).flatMap(group => group.books);
	const pageSize = computeShelfCapacity(content);
	// If the page size changed (window/section resized), start from page 1 so
	// the user doesn't land past the new last page or see a half-empty page.
	pageState[w.id] = pageState[w.id] ?? 1;
	const totalPages = Math.max(1, Math.ceil(orderedBooks.length / pageSize));
	const page = Math.min(pageState[w.id] ?? 1, totalPages);
	// Write the clamped page back: a shrunk capacity must not leave a stale
	// beyond-last page in state that the pager then re-applies on the next draw.
	pageState[w.id] = page;

	renderShelfGroups(content, orderedBooks.slice((page - 1) * pageSize, page * pageSize), groupBy);

	if (totalPages > 1) {
		const pager = content.createDiv({ cls: 'dashboard-weread-pager' });
		const prev = pager.createEl('button', { cls: 'dashboard-weread-pager-btn', attr: { type: 'button', 'aria-label': 'Previous' } });
		prev.createSpan({ text: '‹' });
		pager.createSpan({ cls: 'dashboard-weread-pager-info', text: `${page} / ${totalPages}` });
		const next = pager.createEl('button', { cls: 'dashboard-weread-pager-btn', attr: { type: 'button', 'aria-label': 'Next' } });
		next.createSpan({ text: '›' });
		prev.disabled = page <= 1;
		next.disabled = page >= totalPages;
		prev.addEventListener('click', () => { pageState[w.id] = Math.max(1, page - 1); drawShelf(content, w, books, pageState); });
		next.addEventListener('click', () => { pageState[w.id] = Math.min(totalPages, page + 1); drawShelf(content, w, books, pageState); });
	}
}

// ── The desk (书架): state lanes over the physical shelf metaphor ────────────

/** UI state of one desk render (chips / search / category / expansion). */
interface DeskState {
	filter: 'all' | 'reading' | 'notStarted' | 'finished' | 'audio';
	query: string;
	category: string;
	expanded: boolean;
}
const deskStates = new Map<string, DeskState>();

/** The section's client, injected by renderWereadSection for the desk's async
 *  needs (account-lifetime line, 书单). WereadClients are shared per key, so a
 *  single slot covers every weread section in the app. */
let deskClient: WereadClient;
/** Memoized account-lifetime caption so re-renders don't flash empty. */
let deskAccText = '';
/** 书单 cache for the desk lane (same /shelf/sync payload → client-cached). */
let booklistsCache: WereadBooklist[] = [];

const byRecency = (a: WereadBookLike, b: WereadBookLike): number => (b.lastReadTime ?? 0) - (a.lastReadTime ?? 0);

/**
 * The desk layout (design sample C「书架」): a state-chip toolbar with search
 * and the account-lifetime line, then one lane per state — the books stand on
 * a shelf and the reading lane's WATER LEVEL is the progress. 53 unread books
 * become one horizontally scrollable lane with category chips instead of a
 * wall of 0% cards; 听书 and 书单 get their own lanes at the bottom.
 */
async function renderShelfDesk(content: HTMLElement, w: WereadWidget, books: WereadBookLike[]): Promise<void> {
	const client = deskClient;
	// 书单 rides the same /shelf/sync payload (client-cached) — free on re-renders.
	if (client) {
		try { booklistsCache = await client.fetchBooklists(); } catch { /* keep the previous lists */ }
	}
	const state = deskStates.get(w.id) ?? { filter: 'all', query: '', category: '', expanded: false };

	const audio = books.filter(b => b.contentType === 'audio').sort(byRecency);
	const bks = books.filter(b => b.contentType === 'book');
	const reading = bks.filter(b => b.readingState === 'reading').sort(byRecency);
	const finished = bks.filter(b => b.readingState === 'finished').sort(byRecency);
	const unread = bks.filter(b => b.readingState === 'notStarted').sort(byRecency);
	const match = (b: WereadBookLike): boolean =>
		!state.query
		|| b.title.toLowerCase().includes(state.query)
		|| b.author.toLowerCase().includes(state.query);

	const draw = (): void => {
		content.empty();
		const desk = content.createDiv({ cls: 'dashboard-weread-desk' });

		// Toolbar: state chips (with counts), search, account-lifetime line.
		const bar = desk.createDiv({ cls: 'dashboard-weread-desk-bar' });
		const chips = bar.createDiv({ cls: 'dashboard-weread-desk-chips' });
		const chip = (key: DeskState['filter'], label: string, count: number): void => {
			const btn = chips.createEl('button', {
				cls: 'dashboard-weread-desk-chip' + (state.filter === key ? ' is-on' : ''),
				attr: { type: 'button', 'aria-pressed': String(state.filter === key) },
			});
			btn.createSpan({ text: label });
			btn.createSpan({ cls: 'dashboard-weread-desk-chip-n', text: String(count) });
			btn.addEventListener('click', () => { state.filter = state.filter === key ? 'all' : key; draw(); });
		};
		chip('all', t('weread.allBooks'), books.length);
		chip('reading', t('weread.progressReading'), reading.length);
		chip('finished', t('weread.progressFinished'), finished.length);
		chip('notStarted', t('weread.progressNotStarted'), unread.length);
		if (audio.length > 0) chip('audio', t('weread.contentAudio'), audio.length);

		const search = bar.createDiv({ cls: 'dashboard-weread-desk-search' });
		setIcon(search.createSpan({ cls: 'dashboard-weread-desk-search-icon' }), 'search');
		const input = search.createEl('input', {
			cls: 'dashboard-weread-desk-search-input',
			attr: { type: 'text', placeholder: t('weread.searchShelf'), 'aria-label': t('weread.searchShelf') },
		});
		input.value = state.query;
		input.addEventListener('input', () => {
			state.query = input.value.trim().toLowerCase();
			draw();
			// draw() rebuilt the DOM — put the caret back into the fresh input.
			content.querySelector<HTMLInputElement>('.dashboard-weread-desk-search-input')?.focus();
		});

		// Account-lifetime counters — a DIFFERENT scope from the shelf (27 of
		// the 32 read books have left the shelf), so it must be labelled apart.
		const acc = bar.createDiv({ cls: 'dashboard-weread-desk-acc', attr: { 'data-acc': w.id } });
		if (deskAccText) acc.setText(deskAccText);
		else void fetchShareInfoMemo(client).then(share => {
			if (!share) return;
			deskAccText = t('weread.accLine', { had: String(share.hadReadingCount), done: String(share.finishReadingCount) });
			const el = content.querySelector<HTMLElement>(`[data-acc="${w.id}"]`);
			if (el) el.setText(deskAccText);
		});

		// Lane visibility follows the chip filter (a second click clears it).
		const lanes: Array<() => void> = [];
		if (state.filter === 'all' || state.filter === 'reading') lanes.push(() => renderReadingLane(desk, reading.filter(match)));
		if (state.filter === 'all' || state.filter === 'notStarted') lanes.push(() => renderUnreadLane(desk, w, unread.filter(match), state, draw));
		if (state.filter === 'all' || state.filter === 'finished') lanes.push(() => renderFinishedLane(desk, finished.filter(match)));
		if (state.filter === 'all' || state.filter === 'audio') lanes.push(() => renderAudioLane(desk, audio.filter(match)));
		for (const lane of lanes) lane();
		if (state.filter === 'all' && booklistsCache.length > 0) void renderBooklistsLane(desk, w, booklistsCache, books);

		if (lanes.length === 0) renderHint(desk, t('weread.empty'), '');
	};
	draw();
}

/** Book cover. Progress is NOT painted on the cover (Rae: 水位盖住封面不好
 *  看) — {@link deskProgress} renders bar + percent under the book instead.
 *  Click opens the book in WeRead (readerLink). */
function deskCover(parent: HTMLElement, book: WereadBookLike, size: 'md' | 'sm'): HTMLElement {
	const cover = parent.createDiv({ cls: `dashboard-weread-desk-cover dashboard-weread-desk-cover--${size}` });
	if (book.cover) cover.style.backgroundImage = `url("${book.cover}")`;
	else cover.addClass('dashboard-weread-desk-cover--placeholder');
	cover.createDiv({ cls: 'dashboard-weread-desk-cover-title', text: book.title });
	if (book.readingState === 'finished') {
		cover.createDiv({ cls: 'dashboard-weread-desk-flag dashboard-weread-desk-flag--done', text: t('weread.progressFinished') });
	}
	if (book.secret) cover.createDiv({ cls: 'dashboard-weread-desk-flag dashboard-weread-desk-flag--secret', text: '私' });
	return cover;
}

/** Progress bar + percent UNDER every book (Rae: 所有书籍都显示进度条，未开
 *  始的就是 0%) — replaces the cover water level. */
function deskProgress(parent: HTMLElement, book: WereadBookLike): void {
	if (book.contentType !== 'book') return;
	const pct = Math.round(Math.max(0, Math.min(100, book.progress)));
	const row = parent.createDiv({ cls: 'dashboard-weread-desk-progress' });
	row.createDiv({ cls: 'dashboard-weread-desk-progress-bar' })
		.createDiv({ cls: 'dashboard-weread-desk-progress-fill' })
		.style.width = `${pct}%`;
	row.createSpan({ cls: 'dashboard-weread-desk-progress-pct', text: `${pct}%` });
}

function openInWeread(book: WereadBookLike): void {
	if (!book.readerLink) return;
	window.open(book.readerLink, '_blank');
}

function wireBookClick(card: HTMLElement, book: WereadBookLike): void {
	if (!book.readerLink) return;
	card.addClass('is-linkable');
	card.setAttribute('title', t('weread.openInWeread'));
	card.addEventListener('click', () => openInWeread(book));
}

/** 正在阅读 lane — md covers, water level = progress, most recent first. */
function renderReadingLane(desk: HTMLElement, books: WereadBookLike[]): void {
	if (books.length === 0) return;
	const lane = desk.createDiv({ cls: 'dashboard-weread-desk-lane' });
	const head = lane.createDiv({ cls: 'dashboard-weread-desk-lane-head' });
	const pill = head.createDiv({ cls: 'dashboard-weread-desk-pill dashboard-weread-desk-pill--reading' });
	pill.createSpan({ cls: 'dashboard-weread-desk-pill-dot' });
	pill.createSpan({ text: t('weread.progressReading') });
	head.createSpan({ cls: 'dashboard-weread-desk-lane-n', text: String(books.length) });
	head.createSpan({ cls: 'dashboard-weread-desk-lane-hint', text: t('weread.deskWaterHint') });
	const shelf = lane.createDiv({ cls: 'dashboard-weread-desk-shelf' });
	for (const book of books) {
		const cell = shelf.createDiv({ cls: 'dashboard-weread-desk-cell' });
		deskCover(cell, book, 'md');
		cell.createDiv({ cls: 'dashboard-weread-desk-cell-name', text: book.title });
		deskProgress(cell, book);
		wireBookClick(cell, book);
	}
}

/** 尚未阅读 lane — small spines behind category chips; the long tail stays one
 *  scrollable shelf with a「其余 n 本」expander instead of flooding the board. */
function renderUnreadLane(desk: HTMLElement, w: WereadWidget, books: WereadBookLike[], state: DeskState, redraw: () => void): void {
	if (books.length === 0) return;
	const lane = desk.createDiv({ cls: 'dashboard-weread-desk-lane' });
	const head = lane.createDiv({ cls: 'dashboard-weread-desk-lane-head' });
	const pill = head.createDiv({ cls: 'dashboard-weread-desk-pill' });
	pill.createSpan({ text: t('weread.progressNotStarted') });
	head.createSpan({ cls: 'dashboard-weread-desk-lane-n', text: String(books.length) });

	// Category chips (counts over the whole unread set; one active at a time).
	const cats = new Map<string, number>();
	for (const b of books) cats.set(b.category ?? '', (cats.get(b.category ?? '') ?? 0) + 1);
	const catList = [...cats.entries()].filter(([name]) => name).sort((a, b) => b[1] - a[1]);
	if (catList.length > 1) {
		const catChips = head.createDiv({ cls: 'dashboard-weread-desk-cats' });
		const catChip = (key: string, label: string, count?: number): void => {
			const btn = catChips.createEl('button', {
				cls: 'dashboard-weread-desk-cat' + (state.category === key ? ' is-on' : ''),
				attr: { type: 'button' },
			});
			btn.createSpan({ text: label });
			if (count !== undefined) btn.createSpan({ cls: 'dashboard-weread-desk-chip-n', text: String(count) });
			btn.addEventListener('click', () => { state.category = state.category === key ? '' : key; redraw(); });
		};
		catChip('', t('weread.allBooks'));
		for (const [name, count] of catList.slice(0, 8)) catChip(name, name, count);
	}

	const filtered = state.category ? books.filter(b => (b.category ?? '') === state.category) : books;
	const SHELF_LIMIT = 40;
	const shown = state.expanded ? filtered : filtered.slice(0, SHELF_LIMIT);
	const shelf = lane.createDiv({ cls: 'dashboard-weread-desk-shelf dashboard-weread-desk-shelf--dim' });
	for (const book of shown) {
		const cell = shelf.createDiv({ cls: 'dashboard-weread-desk-cell' });
		deskCover(cell, book, 'md');
		cell.createDiv({ cls: 'dashboard-weread-desk-cell-name', text: book.title });
		wireBookClick(cell, book);
	}
	if (filtered.length > SHELF_LIMIT && !state.expanded) {
		const more = lane.createEl('button', {
			cls: 'dashboard-weread-desk-more',
			attr: { type: 'button' },
		});
		more.createSpan({ text: t('weread.restBooks', { count: String(filtered.length - SHELF_LIMIT) }) });
		more.createSpan({ cls: 'dashboard-weread-desk-more-hint', text: catList.slice(0, 6).map(([n, c]) => `${n} ${c}`).join(' · ') });
		more.addEventListener('click', () => { state.expanded = true; redraw(); });
	}
}

/** 已读完 lane — shelf members only; the account's other finishes are noted
 *  so the two scopes (书架内 vs 账号累计) never read as contradictory. */
function renderFinishedLane(desk: HTMLElement, books: WereadBookLike[]): void {
	if (books.length === 0) return;
	const lane = desk.createDiv({ cls: 'dashboard-weread-desk-lane' });
	const head = lane.createDiv({ cls: 'dashboard-weread-desk-lane-head' });
	const pill = head.createDiv({ cls: 'dashboard-weread-desk-pill dashboard-weread-desk-pill--done' });
	pill.createSpan({ text: t('weread.progressFinished') });
	head.createSpan({ cls: 'dashboard-weread-desk-lane-n', text: String(books.length) });
	head.createSpan({ cls: 'dashboard-weread-desk-lane-hint', text: t('weread.shelfOnlyHint') });
	const shelf = lane.createDiv({ cls: 'dashboard-weread-desk-shelf' });
	for (const book of books) {
		const cell = shelf.createDiv({ cls: 'dashboard-weread-desk-cell' });
		deskCover(cell, book, 'md');
		cell.createDiv({ cls: 'dashboard-weread-desk-cell-name', text: book.title });
		wireBookClick(cell, book);
	}
}

/** 听书 lane — albums carry a listen timestamp, not a page percent, so the
 *  caption is "最近收听 <relative time>" instead of a fake bar. */
function renderAudioLane(desk: HTMLElement, albums: WereadBookLike[]): void {
	if (albums.length === 0) return;
	const lane = desk.createDiv({ cls: 'dashboard-weread-desk-lane' });
	const head = lane.createDiv({ cls: 'dashboard-weread-desk-lane-head' });
	const pill = head.createDiv({ cls: 'dashboard-weread-desk-pill dashboard-weread-desk-pill--audio' });
	setIcon(pill.createSpan({ cls: 'dashboard-weread-desk-pill-icon' }), 'headphones');
	pill.createSpan({ text: t('weread.contentAudio') });
	head.createSpan({ cls: 'dashboard-weread-desk-lane-n', text: String(albums.length) });
	const shelf = lane.createDiv({ cls: 'dashboard-weread-desk-shelf' });
	for (const album of albums) {
		const cell = shelf.createDiv({ cls: 'dashboard-weread-desk-cell' });
		deskCover(cell, album, 'md');
		cell.createDiv({ cls: 'dashboard-weread-desk-cell-name', text: album.title });
		const meta = cell.createDiv({ cls: 'dashboard-weread-desk-cell-meta' });
		meta.setText(album.lastReadTime ? t('weread.listened', { when: relativeDay(album.lastReadTime) }) : '—');
	}
}

/** 书单 lane — the shelf payload's archive[]; stacks show the member covers
 *  that are actually on the shelf, click expands the member grid inline. */
async function renderBooklistsLane(desk: HTMLElement, w: WereadWidget, lists: WereadBooklist[], books: WereadBookLike[]): Promise<void> {
	if (lists.length === 0) return;
	const byId = new Map(books.map(b => [b.bookId, b]));
	const lane = desk.createDiv({ cls: 'dashboard-weread-desk-lane' });
	const head = lane.createDiv({ cls: 'dashboard-weread-desk-lane-head' });
	const pill = head.createDiv({ cls: 'dashboard-weread-desk-pill dashboard-weread-desk-pill--list' });
	setIcon(pill.createSpan({ cls: 'dashboard-weread-desk-pill-icon' }), 'list');
	pill.createSpan({ text: t('weread.booklists') });
	head.createSpan({ cls: 'dashboard-weread-desk-lane-n', text: String(lists.length) });
	const shelf = lane.createDiv({ cls: 'dashboard-weread-desk-shelf' });
	for (const list of lists) {
		const members = [...list.bookIds, ...list.albumIds].map(id => byId.get(id)).filter((b): b is WereadBookLike => !!b);
		const readCount = members.filter(b => b.readingState !== 'notStarted').length;
		const cell = shelf.createDiv({ cls: 'dashboard-weread-desk-booklist' });
		const stack = cell.createDiv({ cls: 'dashboard-weread-desk-stack' });
		for (const member of members.slice(0, 4)) {
			const mini = stack.createDiv({ cls: `dashboard-weread-desk-cover dashboard-weread-desk-cover--${members.length > 2 ? 'xs' : 'sm'}` });
			if (member.cover) mini.style.backgroundImage = `url("${member.cover}")`;
			else mini.addClass('dashboard-weread-desk-cover--placeholder');
		}
		if (members.length === 0) setIcon(stack, 'layers');
		cell.createDiv({ cls: 'dashboard-weread-desk-cell-name', text: list.name });
		cell.createDiv({
			cls: 'dashboard-weread-desk-cell-meta',
			text: t('weread.booklistMeta', { books: String(list.bookIds.length + list.albumIds.length), read: String(readCount) }),
		});
		if (members.length > 0) {
			let expanded = false;
			const grid = lane.createDiv({ cls: 'dashboard-weread-desk-listgrid is-hidden' });
			cell.addEventListener('click', () => {
				expanded = !expanded;
				if (expanded && grid.dataset.loaded !== 'true') {
					grid.dataset.loaded = 'true';
					for (const member of members) {
						const item = grid.createDiv({ cls: 'dashboard-weread-desk-cell' });
						deskCover(item, member, 'sm');
						item.createDiv({ cls: 'dashboard-weread-desk-cell-name', text: member.title });
						deskProgress(item, member);
						wireBookClick(item, member);
					}
				}
				grid.toggleClass('is-hidden', !expanded);
			});
		}
	}
}

/** 「n 天前」-style relative day label for listen/list timestamps. */
function relativeDay(ts: number): string {
	const now = new Date();
	const d = new Date(ts);
	const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const startThat = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const days = Math.round((startToday - startThat) / 86_400_000);
	if (days <= 0) return t('weread.dayToday');
	if (days === 1) return t('weread.dayYesterday');
	if (days < 30) return t('weread.dayAgo', { n: String(days) });
	return `${d.getMonth() + 1}-${d.getDate()}`;
}

/**
 * Estimate how many book cards fit the section right now: columns from the
 * section's actual width, rows from its max-height (the drag-resized value or
 * the type default). Wide/tall sections show more books per page; resizing the
 * window or the section recomputes. Falls back to 12 if unknown.
 */
function computeShelfCapacity(content: HTMLElement): number {
	const section = content.closest('.dashboard-section-row');
	if (!section) return 12;
	const width = section.clientWidth;
	const maxH = parseInt(getComputedStyle(section).maxHeight, 10) || 800;
	const cols = Math.max(1, Math.floor((width + SHELF_GAP) / (SHELF_CARD_MIN + SHELF_GAP)));
	// Subtract header + section padding + pager overhead.
	const availH = Math.max(SHELF_ROW_HEIGHT, maxH - 130);
	const rows = Math.max(1, Math.floor(availH / SHELF_ROW_HEIGHT));
	return Math.max(6, Math.min(cols * rows, 60));
}

function renderHint(content: HTMLElement, title: string, hint: string): void {
	const wrap = content.createDiv({ cls: 'dashboard-weread-hint' });
	wrap.createDiv({ cls: 'dashboard-weread-hint-title', text: title });
	if (hint) wrap.createDiv({ cls: 'dashboard-weread-hint-desc', text: hint });
}

/**
 * Make every shelf book's state + progress trustworthy.
 *
 * 1) ACCOUNT-LEVEL TRUTH FIRST — one memoized /readdata/detail (mode=overall)
 *    call returns which books the account has ever read / finished. The shelf
 *    payload itself carries NO progress fields, so without this pass every
 *    unfinished book rendered as 未读 0% (including books read to 95%).
 * 2) PAGE-LEVEL PRECISION — only the (small) reading subset identified by
 *    that pass gets a /book/getprogress call, so the request budget stays
 *    orders of magnitude below the old whole-shelf burst.
 * 3) NOTHING GETS DROPPED — a rate-limited batch leaves its books on their
 *    shareInfo/shelf state, and fetched entries persist PER BATCH, so a ban
 *    mid-run keeps everything collected so far.
 */
async function enrichProgress(
	client: WereadClient,
	store: WereadProgressStore,
	books: WereadBookLike[],
	force = false,
): Promise<WereadBookLike[]> {
	await store.load();
	let current = books;
	try {
		const share = await fetchShareInfoMemo(client, force);
		if (share) current = applyWereadShareInfo(books, share);
	} catch {
		// shareInfo unavailable — shelf flags + persisted entries still work
	}

	const targets = current.filter(needsProgressFetch);
	const fetched: Record<string, WereadProgressEntry> = {};
	const limit = 8;
	let rateLimited = false;
	for (let i = 0; i < targets.length && !rateLimited; i += limit) {
		await Promise.all(targets.slice(i, i + limit).map(async book => {
			if (!force) {
				const cached = store.freshEntry(book.bookId);
				if (cached) {
					fetched[book.bookId] = cached;
					return;
				}
			}
			try {
				const details = await client.fetchProgressDetails(book.bookId);
				fetched[book.bookId] = {
					progress: details.progress,
					readingState: details.progress >= 100 || book.readingState === 'finished'
						? 'finished'
						: 'reading',
					readingTime: details.readingTime,
					lastReadTime: details.lastReadTime,
					ts: Date.now(),
				};
			} catch (err) {
				if (err instanceof Error && err.message === 'RATE_LIMITED') rateLimited = true;
				// A stale persisted entry still beats a blank shelf bar.
				const stale = store.entry(book.bookId);
				if (stale) fetched[book.bookId] = stale;
			}
		}));
		store.put(fetched);
		if (!rateLimited && i + limit < targets.length) await sleepMs(200);
	}
	return current.map(book => {
		const entry = fetched[book.bookId];
		return entry ? applyWereadProgressEntry(book, entry) : book;
	});
}

function sleepMs(ms: number): Promise<void> {
	return new Promise(r => window.setTimeout(r, ms));
}

function renderShelfGroups(content: HTMLElement, books: WereadBookLike[], groupBy: WereadGroupBy): void {
	if (groupBy === 'none') {
		renderShelf(content, books);
		return;
	}
	const groups = content.createDiv({ cls: 'dashboard-weread-groups' });
	for (const group of groupWereadBooks(books, groupBy)) {
		const section = groups.createDiv({ cls: `dashboard-weread-group dashboard-weread-group--${group.key}` });
		const head = section.createDiv({ cls: 'dashboard-weread-group-head' });
		const icon = head.createDiv({ cls: 'dashboard-weread-group-icon' });
		setIcon(icon, groupIcon(group.key));
		head.createDiv({ cls: 'dashboard-weread-group-name', text: groupLabel(group.key) });
		head.createDiv({ cls: 'dashboard-weread-group-count', text: String(group.books.length) });
		renderShelf(section, group.books);
	}
}

function renderShelf(content: HTMLElement, books: WereadBookLike[]): void {
	const grid = content.createDiv({ cls: 'dashboard-weread-grid' });
	for (const book of books) {
		const card = grid.createDiv({ cls: 'dashboard-weread-book' });
		if (book.cover) {
			card.createDiv({ cls: 'dashboard-weread-book-cover' }).style.backgroundImage = `url("${book.cover}")`;
		} else {
			card.createDiv({ cls: 'dashboard-weread-book-cover dashboard-weread-book-cover--placeholder' });
		}
		const info = card.createDiv({ cls: 'dashboard-weread-book-info' });
		info.createDiv({ cls: 'dashboard-weread-book-title', text: book.title });
		info.createDiv({ cls: 'dashboard-weread-book-author', text: book.author });
		const meta = info.createDiv({ cls: 'dashboard-weread-book-meta' });
		meta.createDiv({ cls: 'dashboard-weread-book-kind', text: contentTypeLabel(book.contentType) });
		const noteTotal = (book.noteCount ?? 0) + (book.reviewCount ?? 0);
		if (noteTotal > 0) meta.createDiv({ cls: 'dashboard-weread-book-notes', text: t('weread.noteBadge', { count: String(noteTotal) }) });
		const bar = info.createDiv({ cls: 'dashboard-weread-progress' });
		bar.createDiv({ cls: 'dashboard-weread-progress-fill' }).style.width = `${book.progress}%`;
		const progressMeta = info.createDiv({ cls: 'dashboard-weread-progress-meta' });
		progressMeta.createDiv({ cls: 'dashboard-weread-book-state', text: readingStateLabel(book.readingState) });
		progressMeta.createDiv({ cls: 'dashboard-weread-book-pct', text: `${book.progress}%` });
	}
}

function groupLabel(key: string): string {
	const labels: Record<string, string> = {
		reading: 'weread.progressReading',
		finished: 'weread.progressFinished',
		notStarted: 'weread.progressNotStarted',
		book: 'weread.contentBook',
		audio: 'weread.contentAudio',
		article: 'weread.contentArticle',
		recent7: 'weread.recent7',
		recent30: 'weread.recent30',
		older: 'weread.recentOlder',
		never: 'weread.recentNever',
		highlights: 'weread.notesHighlights',
		ideas: 'weread.notesIdeas',
		none: 'weread.notesNone',
	};
	return t(labels[key] ?? 'weread.groupNone');
}

function groupIcon(key: string): string {
	if (key === 'reading') return 'book-open';
	if (key === 'finished') return 'check-circle';
	if (key === 'audio') return 'headphones';
	if (key === 'article') return 'file-text';
	if (key === 'recent7' || key === 'recent30') return 'history';
	if (key === 'ideas') return 'message-square';
	if (key === 'highlights') return 'highlighter';
	return 'book';
}

function contentTypeLabel(contentType?: WereadBookLike['contentType']): string {
	if (contentType === 'audio') return t('weread.contentAudio');
	if (contentType === 'article') return t('weread.contentArticle');
	return t('weread.contentBook');
}

function readingStateLabel(state?: WereadBookLike['readingState']): string {
	if (state === 'finished') return t('weread.progressFinished');
	if (state === 'reading') return t('weread.progressReading');
	return t('weread.progressNotStarted');
}

function renderNotebooks(content: HTMLElement, client: WereadClient, notebooks: WereadNotebookLike[], app: App, importPath: string, pageState: Record<string, number>, widgetId: string): void {
	content.empty();
	if (notebooks.length === 0) {
		renderHint(content, t('weread.noNotes'), '');
		return;
	}
	const PAGE = 10;
	const totalPages = Math.max(1, Math.ceil(notebooks.length / PAGE));
	let page = pageState[widgetId] ?? 1;
	if (page > totalPages) page = totalPages;
	pageState[widgetId] = page;

	const list = content.createDiv({ cls: 'dashboard-weread-notebooks' });
	for (const nb of notebooks.slice((page - 1) * PAGE, page * PAGE)) {
		const row = list.createDiv({ cls: 'dashboard-weread-notebook' });
		const head = row.createDiv({ cls: 'dashboard-weread-notebook-head' });
		const meta = head.createDiv({ cls: 'dashboard-weread-notebook-meta' });
		meta.createDiv({ cls: 'dashboard-weread-book-title', text: nb.title });
		meta.createDiv({ cls: 'dashboard-weread-notebook-count', text: t('weread.noteCount', { n: String(nb.noteCount) }) });

		const importBtn = head.createEl('button', {
			cls: 'dashboard-weread-notebook-import',
			attr: { type: 'button', 'aria-label': t('weread.importHighlights'), title: t('weread.importHighlights') },
		});
		setIcon(importBtn, 'file-down');
		importBtn.addEventListener('click', (e) => { e.stopPropagation(); void doImportHighlights(client, app, importPath, nb, importBtn); });

		const chevron = head.createDiv({ cls: 'dashboard-weread-notebook-chevron' });
		setIcon(chevron, 'chevron-right');
		const detailEl = row.createDiv({ cls: 'dashboard-weread-notebook-detail' });
		const toggleDetail = async (): Promise<void> => {
			if (detailEl.dataset.loaded === 'true') {
				const willOpen = !detailEl.hasClass('dashboard-weread-notebook-detail--open');
				detailEl.toggleClass('dashboard-weread-notebook-detail--open', willOpen);
				setIcon(chevron, willOpen ? 'chevron-down' : 'chevron-right');
				return;
			}
			if (detailEl.dataset.loading === 'true') return;
			detailEl.dataset.loading = 'true';
			setIcon(chevron, 'loader');
			try {
				const marks = await client.fetchBookmarks(nb.bookId);
				renderHighlightDetail(detailEl, chevron, marks);
			} catch {
				setIcon(chevron, 'chevron-right');
				new Notice(t('weread.loadFailed'));
			} finally {
				detailEl.dataset.loading = '';
			}
		};
		head.addEventListener('click', () => { void toggleDetail(); });
	}

	if (totalPages > 1) {
		const pager = content.createDiv({ cls: 'dashboard-weread-pager' });
		const prev = pager.createEl('button', { cls: 'dashboard-weread-pager-btn', attr: { type: 'button', 'aria-label': 'Previous' } });
		prev.createSpan({ text: '‹' });
		pager.createSpan({ cls: 'dashboard-weread-pager-info', text: `${page} / ${totalPages}` });
		const next = pager.createEl('button', { cls: 'dashboard-weread-pager-btn', attr: { type: 'button', 'aria-label': 'Next' } });
		next.createSpan({ text: '›' });
		prev.disabled = page <= 1;
		next.disabled = page >= totalPages;
		prev.addEventListener('click', () => { pageState[widgetId] = Math.max(1, page - 1); renderNotebooks(content, client, notebooks, app, importPath, pageState, widgetId); });
		next.addEventListener('click', () => { pageState[widgetId] = Math.min(totalPages, page + 1); renderNotebooks(content, client, notebooks, app, importPath, pageState, widgetId); });
	}
}

function renderHighlightDetail(detailEl: HTMLElement, chevron: HTMLElement, marks: WereadBookmarkLike[]): void {
	detailEl.empty();
	if (marks.length === 0) {
		detailEl.createDiv({ cls: 'dashboard-weread-hint-desc', text: t('weread.noHighlights') });
	} else {
		for (const m of marks) {
			detailEl.createDiv({ cls: 'dashboard-weread-highlight', text: m.markText });
		}
	}
	detailEl.dataset.loaded = 'true';
	detailEl.addClass('dashboard-weread-notebook-detail--open');
	setIcon(chevron, 'chevron-down');
}

async function doImportHighlights(client: WereadClient, app: App, importPath: string, nb: WereadNotebookLike, btn: HTMLElement): Promise<void> {
	btn.setAttribute('disabled', '');
	try {
		const marks = await client.fetchBookmarks(nb.bookId);
		if (marks.length === 0) {
			new Notice(t('weread.noHighlights'));
			return;
		}
		const path = await importHighlightsToObsidian(app, importPath, nb, marks);
		new Notice(t('weread.importDone', { n: String(marks.length), name: nb.title, path }));
	} catch {
		new Notice(t('weread.importFailed'));
	} finally {
		btn.removeAttribute('disabled');
	}
}

/** Write a book's highlights to a markdown note. Returns the vault path. */
async function importHighlightsToObsidian(app: App, importPath: string, nb: WereadNotebookLike, marks: WereadBookmarkLike[]): Promise<string> {
	const folder = importPath.trim().replace(/^\/+|\/+$/g, '');
	const safeTitle = sanitizeFileName(nb.title);
	const path = folder ? `${folder}/${safeTitle}.md` : `${safeTitle}.md`;

	if (folder) {
		await ensureFolder(app, folder);
	}

	const lines: string[] = [];
	lines.push('---');
	lines.push('source: weread');
	lines.push(`bookId: ${yamlScalar(nb.bookId)}`);
	lines.push(`title: ${yamlScalar(nb.title)}`);
	if (nb.author) lines.push(`author: ${yamlScalar(nb.author)}`);
	lines.push(`highlightCount: ${marks.length}`);
	lines.push('---');
	lines.push('');
	lines.push(`# ${nb.title}`);
	if (nb.author) { lines.push(''); lines.push(`*${nb.author}*`); }
	lines.push('');
	marks.forEach((m, i) => { lines.push(`${i + 1}. ${m.markText}`); lines.push(''); });
	const content = lines.join('\n');

	const existing = app.vault.getAbstractFileByPath(path);
	if (existing && existing instanceof TFile) {
		await app.vault.modify(existing, content);
	} else {
		await app.vault.create(path, content);
	}
	return path;
}

function sanitizeFileName(name: string): string {
	return (name || 'untitled').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 80) || 'untitled';
}

/**
 * Recursively ensure a folder exists. Obsidian's `vault.createFolder` only
 * creates a single level, so a nested default like "Weread/划线" must be built
 * one segment at a time — otherwise highlight import fails on fresh vaults.
 */
async function ensureFolder(app: App, folder: string): Promise<void> {
	const trimmed = folder.replace(/^\/+|\/+$/g, '');
	if (!trimmed) return;
	let current = '';
	for (const part of trimmed.split('/').filter(Boolean)) {
		current = current ? `${current}/${part}` : part;
		if (!app.vault.getAbstractFileByPath(current)) {
			try { await app.vault.createFolder(current); } catch { /* race or already exists */ }
		}
	}
}

function yamlScalar(v: string): string {
	return `"${String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// Local structural aliases to keep the render functions decoupled from the
// service's exported interfaces (which carry optional fields).
type WereadBookLike = {
	bookId: string;
	title: string;
	author: string;
	cover?: string;
	progress: number;
	finished?: boolean;
	readingTime?: number;
	category?: string;
	readingState: 'notStarted' | 'reading' | 'finished';
	contentType: 'book' | 'audio' | 'article';
	lastReadTime?: number;
	noteCount?: number;
	bookmarkCount?: number;
	reviewCount?: number;
	/** Web-reader link ("在微信读书打开") + private-shelf flag. */
	readerLink?: string;
	secret?: boolean;
};
type WereadNotebookLike = { bookId: string; title: string; author: string; noteCount: number; bookmarkCount: number; reviewCount: number };
type WereadBookmarkLike = { bookId: string; chapterUid?: number; markText: string };
