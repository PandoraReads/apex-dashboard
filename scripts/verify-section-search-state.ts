/**
 * Search-result persistence across section rebuilds (Rae, 2026-12: 数据库
 * 分区搜索后删除一个文件，vault 事件整段重建分区，搜索词清空只能重新搜).
 *
 * The typed query / page (library, folder) and query / sort / direction /
 * group / page (images, videos) plus the material view's query / page ride
 * module-level state keyed per column, restored on every render.
 *
 * Covers:
 * - ui-state map semantics (empty string drops, page clamps to >= 1).
 * - library section integration: a pre-seeded query restores into the search
 *   input AND filters the results; the remembered page clamps into range and
 *   a second full render (the rebuild path) restores both again.
 *
 * Run: `npm run test:section-search-state`
 */
import { strict as assert } from 'node:assert';
import { El, findByClass } from './mini-dom';
import { renderLibrarySection } from '../src/library-section';
import { recallUiPage, recallUiState, rememberUiPage, rememberUiState } from '../src/ui-state';

// renderLibrarySection touches the (stubbed) active document for hover
// previews and the table view's property scan.
(globalThis as unknown as Record<string, unknown>).activeDocument = {
	querySelector: () => null,
	querySelectorAll: () => [],
	addEventListener: () => {},
	removeEventListener: () => {},
};

// ---------- 1. ui-state map semantics ----------
rememberUiState('k#q', 'hello');
assert.equal(recallUiState('k#q'), 'hello', 'string round-trips');
rememberUiState('k#q', '');
assert.equal(recallUiState('k#q'), '', 'empty string clears the entry');
assert.equal(recallUiState('missing'), '', 'absent → empty string');

assert.equal(recallUiPage('k#page'), 1, 'absent page → 1');
rememberUiPage('k#page', 4);
assert.equal(recallUiPage('k#page'), 4, 'page round-trips');
rememberUiPage('k#page', 0);
assert.equal(recallUiPage('k#page'), 1, 'page < 1 clears');
console.log('ui-state map: PASS');

// ---------- 2. library section integration ----------
const makeApp = () => {
	const files = [
		{ path: 'notes/项目-alpha.md', basename: '项目-alpha', extension: 'md', stat: { mtime: 30, ctime: 30 } },
		{ path: 'notes/项目-beta.md', basename: '项目-beta', extension: 'md', stat: { mtime: 20, ctime: 20 } },
		{ path: 'notes/杂项.md', basename: '杂项', extension: 'md', stat: { mtime: 10, ctime: 10 } },
	];
	return {
		vault: {
			getMarkdownFiles: () => files,
			cachedRead: async (f: { path: string }) => `---\ntitle: ${f.path}\n---\n\nbody`,
			adapter: { read: async () => { throw new Error('no adapter in stub'); } },
		},
		metadataCache: {
			getFileCache: (f: { path: string }) => ({ frontmatter: { title: f.path }, tags: [] }),
			fileToLinktext: (f: { path: string }) => f.path,
		},
		workspace: { on: () => {}, off: () => {} },
		fileManager: {},
	} as unknown as Parameters<typeof renderLibrarySection>[2];
};

const column = { name: '项目数据库', color: '', sectionType: 'library', libraryConfig: { filters: [], viewMode: 'grid', sortBy: 'modified', sortDesc: true, folders: ['notes'] } };

// Seed the state a prior session would have left behind, then render fresh —
// exactly what a vault-event rebuild does after a delete.
rememberUiState('项目数据库#q', '项目');
rememberUiPage('项目数据库#page', 99); // intentionally beyond the last page

const el = new El('div');
renderLibrarySection(
	el as unknown as HTMLElement,
	column as unknown as Parameters<typeof renderLibrarySection>[1],
	makeApp(),
	() => {},
);

const searchInput = findByClass(el, 'dashboard-library-search')[0]!;
assert.equal(searchInput.getAttribute('value') ?? searchInput.textContent ?? '', '', 'sanity: attr read path');

// The restored VALUE lives on the DOM input property; mini-dom keeps it in
// `value`, serialized through getAttribute in the draft tooling. Read it via
// the property the handler reads.
const inputValue = (searchInput as unknown as { value?: string }).value ?? '';
assert.equal(inputValue, '项目', 'search input restored from module state');

// The query actually FILTERS: only the two matching notes render.
const cards = findByClass(el, 'dashboard-library-card');
const titles = cards.map(c => c.textContent).join('|');
assert.ok(!titles.includes('杂项'), 'non-matching file filtered out');
assert.ok(titles.includes('项目-alpha') || titles.includes('alpha'), 'matching file renders');

// The remembered page clamps into range (1 page of results → page 1) and the
// clamp is written back so a stale beyond-last page never sticks.
assert.equal(recallUiPage('项目数据库#page'), 1, 'beyond-last page clamps back and persists');

// Full rebuild (the exact delete→refreshSectionInPlace path): state restored again.
const el2 = new El('div');
renderLibrarySection(
	el2 as unknown as HTMLElement,
	column as unknown as unknown as Parameters<typeof renderLibrarySection>[1],
	makeApp(),
	() => {},
);
const input2 = (findByClass(el2, 'dashboard-library-search')[0] as unknown as { value?: string }).value ?? '';
assert.equal(input2, '项目', 'second rebuild restores the query again');

// Clearing the query clears the memory (next rebuild starts unfiltered).
(searchInput as unknown as { value: string }).value = '';
// Fire the debounced handler through the stub window the test installs.
const g = globalThis as Record<string, unknown>;
const timers: Array<() => void> = [];
g.window = { setTimeout: (fn: () => void) => { timers.push(fn); return 1; }, clearTimeout: () => {} };
searchInput.dispatchEvent({ type: 'input', target: searchInput });
for (const fn of timers.splice(0)) fn();
assert.equal(recallUiState('项目数据库#q'), '', 'clearing the input clears the memory');

console.log('section search state: ALL PASS');
