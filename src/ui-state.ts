/**
 * Ephemeral UI state that must survive section rebuilds (Rae, 2026-12: 数据库
 * 分区搜索后删除一个文件，vault 事件触发 refreshSectionInPlace 整段重建，搜索
 * 词清空只能重新搜). Everything here is RUNTIME state — deliberately not
 * persisted to the dashboard file, the same contract as the PM page limits
 * and the group page sizes.
 *
 * Keys are arbitrary strings; sections namespace theirs with the column name
 * (`${column.name}#q`, `#page`, `#sort`, `#dir`) — the established convention
 * (pmRenderLimits keys on the bare column name). Values are strings; numbers
 * get dedicated helpers so pages stay numeric.
 */

const strings = new Map<string, string>();
const pages = new Map<string, number>();

/** Recall a saved string (search query, sort key, …); '' when absent. */
export function recallUiState(key: string): string {
	return strings.get(key) ?? '';
}

export function rememberUiState(key: string, value: string): void {
	if (value) strings.set(key, value);
	else strings.delete(key);
}

/** Recall a saved page number; 1 when absent (the render-side clamp guards
 *  against a stale beyond-last page after the result set shrank). */
export function recallUiPage(key: string): number {
	const n = pages.get(key);
	return Number.isFinite(n) && n! >= 1 ? Math.floor(n!) : 1;
}

export function rememberUiPage(key: string, page: number): void {
	if (Number.isFinite(page) && page >= 1) pages.set(key, Math.floor(page));
	else pages.delete(key);
}
