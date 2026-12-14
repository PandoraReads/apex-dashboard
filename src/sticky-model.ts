import type { DashboardColumn, DashboardSettings, StickyConfig } from './types';

/**
 * Sticky (便利贴) section path model: where a section's memos and tasks land
 * when saved or archived. Three-tier resolution — the section's own config
 * (Rae: 每个便利贴分区可各自设置) → the plugin's global settings → the
 * built-in defaults (memo folder = vault root, archive file =
 * 归档/已完成.md; the "daily" archive target reaches the daily-notes folder
 * through the core Daily notes plugin at use time).
 */

/** Fully-resolved destinations for one sticky section. */
export interface StickyPaths {
	/** Folder for 保存为笔记; '' = vault root. */
	memoFolder: string;
	/** Template note for memo→note saves; '' = the built-in default. */
	memoTemplate: string;
	/** Archive destination: fixed file or today's daily note. */
	taskArchiveTarget: 'file' | 'daily';
	/** Archive file path; '' = the built-in 归档/已完成.md. */
	taskArchivePath: string;
}

const trimOr = (value: string | undefined): string => (value ?? '').trim();

/**
 * Section config → global settings → built-in defaults. A section value set
 * to '' is treated as unset (the config modal drops empties anyway, so this
 * also covers hand-written YAML).
 */
export function resolveStickyPaths(
	column: DashboardColumn | undefined,
	settings: Pick<DashboardSettings, 'memoSavePath' | 'memoTemplatePath' | 'taskArchiveTarget' | 'taskArchivePath'>,
): StickyPaths {
	const cfg: StickyConfig | undefined = column?.stickyConfig;
	const globalTarget = settings.taskArchiveTarget === 'daily' ? 'daily' : 'file';
	return {
		memoFolder: trimOr(cfg?.memoFolder) || trimOr(settings.memoSavePath),
		memoTemplate: trimOr(cfg?.memoTemplate) || trimOr(settings.memoTemplatePath),
		taskArchiveTarget: cfg?.taskArchiveTarget ?? globalTarget,
		taskArchivePath: trimOr(cfg?.taskArchivePath) || trimOr(settings.taskArchivePath),
	};
}

/**
 * Modal/parse output sanitizer: trim every field and DROP the empty ones, so
 * "cleared in the modal" genuinely reverts to the global setting and the
 * serialized YAML stays minimal. Returns undefined when nothing is set —
 * the column then carries no stickyConfig at all.
 */
export function normalizeStickyConfig(raw: StickyConfig): StickyConfig | undefined {
	const out: StickyConfig = {};
	const memoFolder = trimOr(raw.memoFolder);
	const memoTemplate = trimOr(raw.memoTemplate);
	const taskArchivePath = trimOr(raw.taskArchivePath);
	if (memoFolder) out.memoFolder = memoFolder;
	if (memoTemplate) out.memoTemplate = memoTemplate;
	if (raw.taskArchiveTarget === 'file' || raw.taskArchiveTarget === 'daily') out.taskArchiveTarget = raw.taskArchiveTarget;
	if (taskArchivePath) out.taskArchivePath = taskArchivePath;
	return Object.keys(out).length > 0 ? out : undefined;
}
