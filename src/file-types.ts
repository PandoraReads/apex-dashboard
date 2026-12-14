/**
 * Centralised file-type knowledge for the dashboard.
 *
 * Every place that filters "supported" vault files or picks an icon for one
 * should go through these helpers so a new format (canvas, base, audio, ...)
 * only needs to be added once.
 */

/** Every file extension the dashboard recognises for browsing, linking, and
 *  attaching to cards. Kept as a lowercased set; lookups are case-insensitive.
 *  Office / data / archive / subtitle formats are first-class members since
 *  project linking accepts ANY vault file (Rae, 2026-12: 项目相关文件要能关联
 *  Word 等全部格式). */
export const SUPPORTED_FILE_EXTS: ReadonlySet<string> = new Set([
	// Notes & documents
	'md', 'pdf', 'doc', 'docx', 'pages', 'odt', 'rtf', 'txt',
	// Spreadsheets & data
	'xls', 'xlsx', 'numbers', 'ods', 'csv', 'tsv',
	// Presentations
	'ppt', 'pptx', 'key', 'odp',
	// Obsidian rich formats
	'canvas', 'base',
	// Mind maps & diagrams
	'xmind', 'freeplan', 'drawio',
	// Archives
	'zip', 'rar', '7z', 'tar', 'gz',
	// E-books
	'epub', 'mobi',
	// Images
	'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'tiff', 'heic',
	// Audio
	'mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac',
	// Video
	'mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v',
	// Subtitles
	'srt', 'vtt', 'ass',
	// Web / code attachments
	'html', 'htm', 'json', 'yaml', 'yml', 'xml',
]);

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'tiff', 'heic']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v']);
const DOCUMENT_EXTS = new Set(['doc', 'docx', 'pages', 'odt', 'rtf']);
const SHEET_EXTS = new Set(['xls', 'xlsx', 'numbers', 'ods', 'csv', 'tsv']);
const SLIDES_EXTS = new Set(['ppt', 'pptx', 'key', 'odp']);
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z', 'tar', 'gz']);
const SUBTITLE_EXTS = new Set(['srt', 'vtt', 'ass']);
const MINDMAP_EXTS = new Set(['xmind', 'freeplan', 'drawio']);
const EBOOK_EXTS = new Set(['epub', 'mobi']);
const WEB_EXTS = new Set(['html', 'htm', 'json', 'yaml', 'yml', 'xml']);

export type FileKind =
	| 'note' | 'canvas' | 'base' | 'pdf'
	| 'document' | 'sheet' | 'slides'
	| 'mindmap' | 'archive' | 'ebook' | 'subtitle' | 'web'
	| 'image' | 'audio' | 'video' | 'other';

/** Coarse classification of a file by its extension. */
export function fileKind(extension: string): FileKind {
	const ext = extension.toLowerCase();
	if (ext === 'md') return 'note';
	if (ext === 'canvas') return 'canvas';
	if (ext === 'base') return 'base';
	if (ext === 'pdf') return 'pdf';
	if (DOCUMENT_EXTS.has(ext)) return 'document';
	if (SHEET_EXTS.has(ext)) return 'sheet';
	if (SLIDES_EXTS.has(ext)) return 'slides';
	if (MINDMAP_EXTS.has(ext)) return 'mindmap';
	if (ARCHIVE_EXTS.has(ext)) return 'archive';
	if (EBOOK_EXTS.has(ext)) return 'ebook';
	if (SUBTITLE_EXTS.has(ext)) return 'subtitle';
	if (WEB_EXTS.has(ext)) return 'web';
	if (IMAGE_EXTS.has(ext)) return 'image';
	if (AUDIO_EXTS.has(ext)) return 'audio';
	if (VIDEO_EXTS.has(ext)) return 'video';
	return 'other';
}

/** True for formats that can only be viewed in a dedicated Obsidian view
 *  (canvas/base/pdf), never the in-dashboard markdown popover. */
export function isOpenableInPopover(extension: string): boolean {
	return extension.toLowerCase() === 'md';
}

/** Kinds Obsidian itself can open in a workspace tab (desktop + mobile);
 *  everything else needs the OS default app. */
export function opensInObsidian(kind: FileKind): boolean {
	return kind === 'note' || kind === 'canvas' || kind === 'base' || kind === 'pdf'
		|| kind === 'image' || kind === 'audio' || kind === 'video';
}

/**
 * Pick a Lucide icon name for a file extension. Returns a name that exists in
 * the Lucide set Obsidian ships, so it can be passed straight to `setIcon`.
 */
export function iconForExtension(extension: string): string {
	switch (fileKind(extension)) {
		case 'note':
		case 'pdf':
		case 'document':
		case 'ebook':
			return 'file-text';
		case 'sheet':
			return 'table';
		case 'slides':
			return 'presentation';
		case 'canvas':
			return 'layout-dashboard';
		case 'base':
			return 'database';
		case 'mindmap':
			return 'network';
		case 'archive':
			return 'file-archive';
		case 'subtitle':
			return 'captions';
		case 'web':
			return 'file-code';
		case 'image':
			return 'image';
		case 'audio':
			return 'music';
		case 'video':
			return 'film';
		default:
			return 'file';
	}
}

/** True if the dashboard recognises this extension at all. */
export function isSupportedExtension(extension: string): boolean {
	return SUPPORTED_FILE_EXTS.has(extension.toLowerCase());
}
