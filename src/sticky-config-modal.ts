import { App, Modal, setIcon, TFolder } from 'obsidian';
import { t } from './i18n';
import { applyModalTheme } from './modal-theme';
import { normalizeStickyConfig } from './sticky-model';
import { PathPickerModal } from './path-picker-modal';
import type { StickyConfig } from './types';

/**
 * Per-便利贴分区 save/archive config (Rae, 2026-12): the four global settings
 * — memo save folder, memo template, task archive target, task archive file
 * — scoped to ONE sticky section. Every field starts from the current
 * section value; empty = follow the global setting (the placeholder shows
 * the live fallback so the chain is visible without leaving the dialog).
 */
export class StickyConfigModal extends Modal {
	private memoInput: HTMLInputElement | null = null;
	private tplInput: HTMLInputElement | null = null;
	private targetSelect: HTMLSelectElement | null = null;
	private archiveInput: HTMLInputElement | null = null;

	constructor(
		app: App,
		private readonly current: StickyConfig,
		/** Receives the sanitized config; undefined = everything cleared → the
		 *  section drops back to the global settings entirely. */
		private readonly onSave: (config: StickyConfig | undefined) => void,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, containerEl } = this;
		contentEl.empty();
		contentEl.addClass('dashboard-library-config-modal');
		containerEl.addClass('modal--dashboard');
		containerEl.parentElement?.addClass('modal-bg--dashboard');
		applyModalTheme(containerEl);

		const container = contentEl.createDiv({ cls: 'dashboard-modal dashboard-modal--compact dashboard-sticky-cfg' });
		container.createDiv({ cls: 'dashboard-modal-header' })
			.createDiv({ cls: 'dashboard-modal-title', text: t('sticky.cfg.title') });
		const body = container.createDiv({ cls: 'dashboard-modal-body' });

		// Fallback hint: the chain this dialog implements.
		body.createDiv({ cls: 'dashboard-library-config-hint', text: t('sticky.cfg.hint') });

		const row = (label: string): HTMLElement => {
			const r = body.createDiv({ cls: 'dashboard-library-config-inline-row' });
			r.createDiv({ cls: 'dashboard-library-config-inline-label', text: label });
			return r.createDiv({ cls: 'dashboard-pmsec-edit-controls' });
		};
		const textWithPick = (
			host: HTMLElement,
			placeholder: string,
			value: string,
			pick: 'folder' | 'file',
		): HTMLInputElement => {
			const wrap = host.createDiv({ cls: 'dashboard-pmsec-folderwrap' });
			const input = wrap.createEl('input', { cls: 'dashboard-modal-input', attr: { type: 'text', placeholder } });
			input.value = value;
			const btn = wrap.createEl('button', {
				cls: 'dashboard-pipeline-cfg-icon-btn',
				attr: { type: 'button' },
			});
			setIcon(btn, pick === 'folder' ? 'folder-search' : 'file-search');
			btn.addEventListener('click', () => {
				new PathPickerModal(this.app, pick, (path: string) => { input.value = path; }).open();
			});
			return input;
		};

		// 1. 备忘录保存文件夹（留空 = 跟随全局）
		this.memoInput = textWithPick(
			row(t('sticky.cfg.memoFolder')),
			t('sticky.cfg.memoFolderPh'),
			this.current.memoFolder ?? '',
			'folder',
		);
		// 2. 备忘录模板（留空 = 跟随全局）
		this.tplInput = textWithPick(
			row(t('sticky.cfg.memoTemplate')),
			t('sticky.cfg.memoTemplatePh'),
			this.current.memoTemplate ?? '',
			'file',
		);
		// 3. 待办归档目标（默认 = 跟随全局）
		const targetControls = row(t('sticky.cfg.archiveTarget'));
		this.targetSelect = targetControls.createEl('select', {
			cls: 'dashboard-pipeline-cfg-select',
		});
		this.targetSelect.createEl('option', { text: t('sticky.cfg.followGlobal'), attr: { value: '' } });
		this.targetSelect.createEl('option', { text: t('sticky.cfg.archiveTargetFile'), attr: { value: 'file' } });
		this.targetSelect.createEl('option', { text: t('sticky.cfg.archiveTargetDaily'), attr: { value: 'daily' } });
		this.targetSelect.value = this.current.taskArchiveTarget ?? '';
		// 4. 待办归档文件（目标=日记时无关，仍可预填）
		this.archiveInput = textWithPick(
			row(t('sticky.cfg.archivePath')),
			t('sticky.cfg.archivePathPh'),
			this.current.taskArchivePath ?? '',
			'file',
		);

		const footer = container.createDiv({ cls: 'dashboard-modal-footer' });
		footer.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--cancel', text: t('common.cancel') })
			.addEventListener('click', () => this.close());
		footer.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--confirm', text: t('common.save') })
			.addEventListener('click', () => {
				const config = normalizeStickyConfig({
					memoFolder: this.memoInput?.value ?? '',
					memoTemplate: this.tplInput?.value ?? '',
					taskArchiveTarget: (this.targetSelect?.value || undefined) as StickyConfig['taskArchiveTarget'],
					taskArchivePath: this.archiveInput?.value ?? '',
				});
				this.onSave(config);
				this.close();
			});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
