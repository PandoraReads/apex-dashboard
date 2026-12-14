/**
 * Per-sticky-section save/archive paths (Rae, 2026-12): the four global
 * settings (memoSavePath / memoTemplatePath / taskArchiveTarget /
 * taskArchivePath) become section-configurable.
 *
 * Covers:
 * - resolveStickyPaths: section overrides global overrides built-in defaults;
 *   partial configs mix per field; empty strings count as unset.
 * - normalizeStickyConfig: trims, drops empties, undefined when nothing set.
 * - Parser round-trip: a configured sticky block serializes under `sticky:`,
 *   parses back identical, and an unconfigured column writes nothing.
 *
 * Run: `npm run test:sticky-paths`
 */
import { strict as assert } from 'node:assert';
import { parse, serialize } from '../src/parser';
import { normalizeStickyConfig, resolveStickyPaths } from '../src/sticky-model';
import type { DashboardColumn, DashboardSettings, StickyConfig } from '../src/types';

const GLOBALS: Pick<DashboardSettings, 'memoSavePath' | 'memoTemplatePath' | 'taskArchiveTarget' | 'taskArchivePath'> = {
	memoSavePath: 'Memos',
	memoTemplatePath: 'Templates/memo.md',
	taskArchiveTarget: 'file',
	taskArchivePath: '归档/已完成.md',
};

const col = (cfg?: StickyConfig): DashboardColumn =>
	({ name: '便利贴', color: '#f59e0b', cards: [], ...(cfg ? { stickyConfig: cfg } : {}) }) as unknown as DashboardColumn;

// ---------- 1. resolution chain ----------
// Nothing set on the column → the global settings win.
assert.deepEqual(resolveStickyPaths(col(), GLOBALS), {
	memoFolder: 'Memos',
	memoTemplate: 'Templates/memo.md',
	taskArchiveTarget: 'file',
	taskArchivePath: '归档/已完成.md',
}, 'globals pass through when the section is unconfigured');

// Section values win per field; unset fields keep falling back to globals.
assert.deepEqual(resolveStickyPaths(col({ memoFolder: '便利贴/备忘录' }), GLOBALS), {
	memoFolder: '便利贴/备忘录',
	memoTemplate: 'Templates/memo.md',
	taskArchiveTarget: 'file',
	taskArchivePath: '归档/已完成.md',
}, 'section memo folder overrides; the rest follows the globals');
assert.deepEqual(resolveStickyPaths(
	col({ taskArchiveTarget: 'daily', taskArchivePath: '归档/便利贴.md' }),
	GLOBALS,
), {
	memoFolder: 'Memos',
	memoTemplate: 'Templates/memo.md',
	taskArchiveTarget: 'daily',
	taskArchivePath: '归档/便利贴.md',
}, 'archive overrides apply together; memo side untouched');

// Global also unset → built-in defaults: root folder, no template, file mode,
// empty path (the use site appends 归档/已完成.md).
const EMPTY: Pick<DashboardSettings, 'memoSavePath' | 'memoTemplatePath' | 'taskArchiveTarget' | 'taskArchivePath'> = {
	memoSavePath: '',
	memoTemplatePath: '',
	taskArchiveTarget: 'file',
	taskArchivePath: '',
};
assert.deepEqual(resolveStickyPaths(col(), EMPTY), {
	memoFolder: '',
	memoTemplate: '',
	taskArchiveTarget: 'file',
	taskArchivePath: '',
}, 'nothing configured anywhere → built-in defaults (root / built-in archive)');
assert.deepEqual(resolveStickyPaths(undefined, GLOBALS), {
	memoFolder: 'Memos',
	memoTemplate: 'Templates/memo.md',
	taskArchiveTarget: 'file',
	taskArchivePath: '归档/已完成.md',
}, 'a missing column resolves like an unconfigured one');

// ---------- 2. normalizeStickyConfig ----------
assert.equal(normalizeStickyConfig({ memoFolder: '  Memos  ' })?.memoFolder, 'Memos', 'values trim');
assert.deepEqual(normalizeStickyConfig({ memoFolder: '', memoTemplate: '  ', taskArchivePath: '' }), undefined, 'all-empty → undefined (revert to globals)');
assert.deepEqual(normalizeStickyConfig({ memoTemplate: 'T/m.md' }), { memoTemplate: 'T/m.md' }, 'empties drop, meaningful fields stay');
assert.equal(normalizeStickyConfig({ taskArchiveTarget: 'weird' as StickyConfig['taskArchiveTarget'] }), undefined, 'a bogus target drops');
assert.deepEqual(normalizeStickyConfig({ taskArchiveTarget: 'daily' }), { taskArchiveTarget: 'daily' }, 'a valid target survives');

// ---------- 3. parser round-trip ----------
const board = [
	'---',
	'dashboard: true',
	'columns:',
	'  - name: 便利贴',
	'    color: "#f59e0b"',
	'    type: sticky',
	'    sticky:',
	'      memoFolder: "便利贴/备忘录"',
	'      memoTemplate: "Templates/便利贴.md"',
	'      taskArchiveTarget: daily',
	'      taskArchivePath: "归档/便利贴.md"',
	'  - name: 普通便利贴',
	'    color: "#0ea5e9"',
	'    type: sticky',
	'---',
	'',
	'## 便利贴',
	'',
	'## 普通便利贴',
	'',
].join('\n');
const roundTrip = parse(serialize(parse(board)));
const configured = roundTrip.columns.find(c => c.name === '便利贴');
assert.deepEqual(configured?.stickyConfig, {
	memoFolder: '便利贴/备忘录',
	memoTemplate: 'Templates/便利贴.md',
	taskArchiveTarget: 'daily',
	taskArchivePath: '归档/便利贴.md',
}, 'all four fields survive save/reload');
const plain = roundTrip.columns.find(c => c.name === '普通便利贴');
assert.equal(plain?.stickyConfig, undefined, 'an unconfigured sticky writes no sticky block');
assert.ok(!serialize(parse(board)).match(/name: 普通便利贴[\s\S]*sticky:/), 'no empty sticky block is emitted');

// Malformed blocks degrade: bogus target drops, junk values drop, empty → undefined.
const junk = parse([
	'---',
	'dashboard: true',
	'columns:',
	'  - name: 便利贴',
	'    color: "#f59e0b"',
	'    type: sticky',
	'    sticky:',
	'      memoFolder: "  "',
	'      taskArchiveTarget: weekly',
	'---',
	'',
	'## 便利贴',
	'',
].join('\n'));
assert.equal(junk.columns[0]?.stickyConfig, undefined, 'an all-junk sticky block parses to nothing');

console.log('sticky paths: ALL PASS');
