import { Notice, Platform, TFile, type App } from 'obsidian';
import { fileKind, opensInObsidian } from './file-types';
import { t } from './i18n';

/**
 * Open a vault file the way its format deserves:
 *
 * - md            → the dashboard's floating note popover (caller decides)
 * - pdf/image/av  → an Obsidian workspace tab (both desktop and mobile)
 * - docx/xlsx/pptx/zip/xmind/… → the OS default app via Electron shell
 *   (desktop only; mobile shows a notice instead — those formats have no
 *   in-app viewer and the sandbox cannot hand off to other apps).
 *
 * Returns how the file was opened, so callers can decide whether to attach
 * hover previews (only the popover path supports them).
 */
export type OpenedVia = 'popover' | 'workspace' | 'system' | 'unsupported';

/** Electron shell bridge, resolved lazily so the node stub in tests stays inert. */
interface ElectronShellModule {
	shell?: { openPath(path: string): Promise<string> };
}
type ElectronRequire = (id: string) => ElectronShellModule;

function electronShell(): { openPath(path: string): Promise<string> } | null {
	try {
		const req = (window as { require?: ElectronRequire }).require;
		if (!req) return null;
		return req('electron').shell ?? null;
	} catch {
		return null;
	}
}

/** Absolute OS path for a vault file (desktop FileSystemAdapter only). */
function absoluteVaultPath(app: { vault: { adapter: unknown } }, file: TFile): string | null {
	try {
		const adapter = app.vault.adapter as { getFullPath?: (path: string) => string };
		return typeof adapter?.getFullPath === 'function' ? adapter.getFullPath(file.path) : null;
	} catch {
		return null;
	}
}

export async function openVaultFile(app: App, file: TFile): Promise<OpenedVia> {
	const kind = fileKind(file.extension);
	if (kind === 'note') {
		const { NotePopoverModal } = await import('./note-popover-modal');
		new NotePopoverModal(app, file).open();
		return 'popover';
	}
	if (opensInObsidian(kind)) {
		await app.workspace.openLinkText(file.path, '', true);
		return 'workspace';
	}
	if (Platform.isDesktopApp) {
		const shell = electronShell();
		const abs = absoluteVaultPath(app, file);
		if (shell && abs) {
			const error = await shell.openPath(abs);
			if (error) new Notice(t('pm.systemOpenFailed', { name: file.basename }));
			return 'system';
		}
	}
	new Notice(t('pm.systemOpenUnsupported', { name: file.basename }));
	return 'unsupported';
}
