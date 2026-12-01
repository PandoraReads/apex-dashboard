import { App, Modal, Notice, setIcon } from 'obsidian';
import type { AgentTarget, PmConfig, PmFieldSetting, PmSkill, PmStage } from './types';
import type DashboardPlugin from './main';
import { t } from './i18n';
import { applyModalTheme } from './modal-theme';
import { attachPathPicker } from './path-picker-modal';
import { IconPickerModal } from './icon-picker-modal';
import { agentTargets, agentPickerOption, isValidSkillName } from './agent-dispatch';
import { attachSkillPicker } from './skill-registry';
import { defaultPmFields, defaultPmStages } from './parser';
import { PM_DEFAULT_FIELD_ORDER, PM_RESERVED_FIELD_KEYS, isPmBuiltInField, isValidPmCustomFieldKey, pmFieldDefaultLabel } from './pm-model';
import { FIVE_STAGE_PRESET } from './pm-stages';

let skillSeq = 0;
function newPmSkillId(): string {
	skillSeq += 1;
	return `pms_${Date.now().toString(36)}_${skillSeq}`;
}

/**
 * PM section config: source folder + exclusions, the stage list (label +
 * color), work-note template, archive folder, and skill buttons (the
 * pipeline config's skill-card editor pattern, project-scoped). Local state
 * until Save hands a fresh PmConfig to onSave.
 */
export class PmConfigModal extends Modal {
	private rootFolder: string;
	private stages: PmStage[];
	private fields: PmFieldSetting[];
	private workNoteTemplate: string;
	private archiveFolder: string;
	private showMoney: boolean;
	private skills: PmSkill[];
	private readonly initialConfig: PmConfig | undefined;
	private readonly onSave: (config: PmConfig) => void;
	/** Owning plugin; present in the app, absent in verification scripts —
	 *  without it the skill-name picker button is simply omitted. */
	private readonly plugin: DashboardPlugin | null;
	private stagesEl: HTMLElement | null = null;
	private fieldsEl: HTMLElement | null = null;
	private skillsEl: HTMLElement | null = null;

	constructor(app: App, config: PmConfig | undefined, onSave: (config: PmConfig) => void, plugin?: DashboardPlugin) {
		super(app);
		this.onSave = onSave;
		this.initialConfig = config;
		this.plugin = plugin ?? null;
		const cfg = config ?? { rootFolder: '', stages: defaultPmStages(), skills: [] };
		this.rootFolder = cfg.rootFolder ?? '';
		this.stages = (cfg.stages ?? []).map(stage => ({ ...stage }));
		if (this.stages.length === 0) this.stages = defaultPmStages();
		// Field schema: a stored list as-is; absent = the defaults (every
		// built-in enabled, no overrides). Rows render in canonical order
		// (built-ins by PM_DEFAULT_FIELD_ORDER, customs after), so the saved
		// list stays canonical without drag-reorder machinery.
		this.fields = cfg.fields ? cfg.fields.map(field => ({ ...field })) : defaultPmFields();
		this.workNoteTemplate = cfg.workNoteTemplate ?? '';
		this.archiveFolder = cfg.archiveFolder ?? '';
		this.showMoney = cfg.showMoney !== false;
		this.skills = (cfg.skills ?? []).map(skill => ({ ...skill }));
	}

	onOpen(): void {
		const { contentEl, containerEl } = this;
		contentEl.empty();
		contentEl.addClass('dashboard-library-config-modal');
		containerEl.addClass('modal--dashboard');
		containerEl.parentElement?.addClass('modal-bg--dashboard');
		applyModalTheme(containerEl);

		const container = contentEl.createDiv({ cls: 'dashboard-modal dashboard-modal--compact' });
		container.createDiv({ cls: 'dashboard-modal-header' }).createDiv({ cls: 'dashboard-modal-title', text: t('pm.cfgTitle') });
		const body = container.createDiv({ cls: 'dashboard-modal-body' });

		// Source: root folder + exclusions.
		const source = body.createDiv({ cls: 'dashboard-library-config-section' });
		source.createDiv({ cls: 'dashboard-library-config-section-title', text: t('pm.cfgSource') });
		const rootRow = source.createDiv({ cls: 'dashboard-library-config-inline-row' });
		rootRow.createDiv({ cls: 'dashboard-library-config-inline-label', text: t('pm.cfgRoot') });
		const rootInput = rootRow.createEl('input', {
			cls: 'dashboard-media-filter-folder',
			attr: { type: 'text', placeholder: t('pm.cfgRootHint') },
		});
		rootInput.value = this.rootFolder;
		attachPathPicker(rootRow, rootInput, this.app, 'folder', (path) => { this.rootFolder = path; });
		rootInput.addEventListener('change', () => { this.rootFolder = rootInput.value; });

		// Stages: label + color rows.
		const stagesSec = body.createDiv({ cls: 'dashboard-library-config-section' });
		stagesSec.createDiv({ cls: 'dashboard-library-config-section-title', text: t('pm.cfgStages') });
		stagesSec.createDiv({ cls: 'dashboard-pipeline-cfg-hint', text: t('pm.cfgStageHint') });
		this.stagesEl = stagesSec.createDiv({ cls: 'dashboard-pmsec-cfg-stages' });
		this.renderStages();
		const stageActions = stagesSec.createDiv({ cls: 'dashboard-pmsec-cfg-stage-actions' });
		const addStage = stageActions.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--confirm', text: t('pm.cfgAddStage') });
		addStage.addEventListener('click', () => {
			this.stages = [...this.stages, { label: '' }];
			this.renderStages();
		});
		// Five-stage preset (需求/方案/开发/SIT/UAT): replaces the whole list —
		// the derived gantt bands and 15/15/40/15/15 split key off exactly five.
		const preset = stageActions.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--cancel', text: t('pm.cfgFiveStagePreset'), attr: { title: t('pm.cfgFiveStagePresetHint') } });
		preset.addEventListener('click', () => {
			this.stages = FIVE_STAGE_PRESET.map(stage => ({ ...stage }));
			this.renderStages();
		});

		// Metadata fields (Rae, 2026-12-01): toggle built-ins, rename labels,
		// add custom frontmatter-key fields. Hiding a field never deletes note
		// data — it only stops rendering and editing it in this section.
		const fieldsSec = body.createDiv({ cls: 'dashboard-library-config-section' });
		fieldsSec.createDiv({ cls: 'dashboard-library-config-section-title', text: t('pm.cfgFields') });
		fieldsSec.createDiv({ cls: 'dashboard-pipeline-cfg-hint', text: t('pm.cfgFieldHint') });
		this.fieldsEl = fieldsSec.createDiv({ cls: 'dashboard-pmsec-cfg-fields' });
		this.renderFields();
		const fieldActions = fieldsSec.createDiv({ cls: 'dashboard-pmsec-cfg-stage-actions' });
		const addKeyInput = fieldActions.createEl('input', {
			cls: 'dashboard-pipeline-cfg-input',
			attr: { type: 'text', placeholder: t('pm.cfgFieldKeyPh') },
		});
		const addFieldBtn = fieldActions.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--confirm', text: t('pm.cfgAddField') });
		const commitAddField = (): void => {
			const key = addKeyInput.value.trim();
			if (!key) {
				addKeyInput.focus();
				return;
			}
			if (this.fields.some(field => field.key === key) || isPmBuiltInField(key)) {
				new Notice(t('pm.cfgFieldDupKey'));
				addKeyInput.focus();
				return;
			}
			// Reserved keys belong to the project model itself (type is the
			// board's membership filter; custom holds the per-note map…) — a
			// schema field claiming one could blank them and hide projects.
			if (PM_RESERVED_FIELD_KEYS.has(key)) {
				new Notice(t('pm.cfgFieldReservedKey'));
				addKeyInput.focus();
				return;
			}
			if (!isValidPmCustomFieldKey(key)) {
				new Notice(t('pm.cfgFieldBadKey'));
				addKeyInput.focus();
				return;
			}
			addKeyInput.value = '';
			this.fields = [...this.fields, { key }];
			this.renderFields();
		};
		addFieldBtn.addEventListener('click', commitAddField);
		addKeyInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) commitAddField(); });
		const resetFields = fieldActions.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--cancel', text: t('pm.cfgResetFields') });
		resetFields.addEventListener('click', () => {
			this.fields = defaultPmFields();
			this.renderFields();
		});

		// Work-note template + archive folder.
		const paths = body.createDiv({ cls: 'dashboard-library-config-section' });
		const tplRow = paths.createDiv({ cls: 'dashboard-library-config-inline-row' });
		tplRow.createDiv({ cls: 'dashboard-library-config-inline-label', text: t('pm.cfgWorkNoteTemplate') });
		const tplInput = tplRow.createEl('input', {
			cls: 'dashboard-media-filter-folder',
			attr: { type: 'text', placeholder: 'Templates/project notes' },
		});
		tplInput.value = this.workNoteTemplate;
		attachPathPicker(tplRow, tplInput, this.app, 'file', (path) => { this.workNoteTemplate = path; });
		tplInput.addEventListener('change', () => { this.workNoteTemplate = tplInput.value; });

		const archiveRow = paths.createDiv({ cls: 'dashboard-library-config-inline-row' });
		archiveRow.createDiv({ cls: 'dashboard-library-config-inline-label', text: t('pm.cfgArchiveFolder') });
		const archiveInput = archiveRow.createEl('input', {
			cls: 'dashboard-media-filter-folder',
			attr: { type: 'text', placeholder: 'Projects/archive' },
		});
		archiveInput.value = this.archiveFolder;
		attachPathPicker(archiveRow, archiveInput, this.app, 'folder', (path) => { this.archiveFolder = path; });
		archiveInput.addEventListener('change', () => { this.archiveFolder = archiveInput.value; });

		// Card money strip: many projects (personal, internal) carry no
		// income/final-payment at all — those sections can drop the strip.
		// NOTE the toggle class sits on the CHECKBOX itself (it sizes it 16px).
		const moneyRow = paths.createDiv({ cls: 'dashboard-library-config-inline-row' });
		moneyRow.createDiv({ cls: 'dashboard-library-config-inline-label', text: t('pm.cfgShowMoney') });
		const moneyToggle = moneyRow.createEl('input', {
			cls: 'dashboard-pipeline-cfg-toggle',
			attr: { type: 'checkbox' },
		});
		moneyToggle.checked = this.showMoney;
		moneyToggle.addEventListener('change', () => { this.showMoney = moneyToggle.checked; });

		// Skill buttons (pipeline's card editor pattern, project-scoped).
		const skillsSec = body.createDiv({ cls: 'dashboard-library-config-section' });
		skillsSec.createDiv({ cls: 'dashboard-library-config-section-title', text: t('pm.cfgSkills') });
		this.skillsEl = skillsSec.createDiv({ cls: 'dashboard-pmsec-cfg-skills' });
		this.renderSkills();
		const addSkill = skillsSec.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--confirm', text: t('pm.cfgAddSkill') });
		addSkill.addEventListener('click', () => {
			this.skills = [...this.skills, {
				id: newPmSkillId(), label: '', icon: 'sparkles', agent: 'claudian',
				skillName: '', promptTemplate: '',
			}];
			this.renderSkills();
		});

		const footer = container.createDiv({ cls: 'dashboard-modal-footer' });
		footer.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--cancel', text: t('common.cancel') })
			.addEventListener('click', () => this.close());
		footer.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--confirm', text: t('common.save') })
			.addEventListener('click', () => { void this.save(); });
	}

	private renderStages(): void {
		const host = this.stagesEl;
		if (!host) return;
		host.empty();
		this.stages.forEach((stage, index) => {
			const row = host.createDiv({ cls: 'dashboard-pipeline-cfg-stage-row' });
			const label = row.createEl('input', {
				cls: 'dashboard-pipeline-cfg-input',
				attr: { type: 'text', placeholder: t('pm.cfgStageLabel') },
			});
			label.value = stage.label;
			// Spread the LIVE entry (this.stages[index]), never the render-time
			// `stage` — the two listeners would otherwise silently revert each
			// other's edit on their next fire.
			label.addEventListener('input', () => { this.stages[index] = { ...this.stages[index]!, label: label.value }; });
			const color = row.createEl('input', {
				cls: 'dashboard-pipeline-cfg-color',
				attr: { type: 'color', title: t('pm.cfgStageLabel') },
			});
			color.value = stage.color || '#8b7cf6';
			color.addEventListener('input', () => { this.stages[index] = { ...this.stages[index]!, color: color.value }; });
			const del = row.createEl('button', {
				cls: 'dashboard-pipeline-cfg-icon-btn dashboard-pipeline-cfg-icon-btn--danger',
				attr: { type: 'button', 'aria-label': t('common.delete') },
			});
			setIcon(del, 'trash-2');
			del.addEventListener('click', () => {
				this.stages = this.stages.filter((_, i) => i !== index);
				this.renderStages();
			});
		});
	}

	private renderFields(): void {
		const host = this.fieldsEl;
		if (!host) return;
		host.empty();
		// Canonical order: built-ins by their fixed order, customs after (the
		// saved schema stays canonical without drag-reorder machinery).
		const ordered = [
			...PM_DEFAULT_FIELD_ORDER.filter(key => this.fields.some(f => f.key === key)),
			...this.fields.filter(f => !isPmBuiltInField(f.key)).map(f => f.key),
		];
		for (const key of ordered) {
			const index = this.fields.findIndex(f => f.key === key);
			const field = this.fields[index]!;
			const custom = !isPmBuiltInField(key);
			const row = host.createDiv({ cls: 'dashboard-pmsec-cfg-field-row' });
			// NOTE the toggle class sits on the CHECKBOX itself (the show-money
			// pattern — it sizes it 16px).
			const toggle = row.createEl('input', {
				cls: 'dashboard-pipeline-cfg-toggle',
				attr: { type: 'checkbox', 'aria-label': t('pm.cfgFieldEnabled') },
			});
			toggle.checked = field.enabled !== false;
			toggle.addEventListener('change', () => {
				// Spread the LIVE entry, never the render-time `field` — label
				// and toggle listeners would otherwise revert each other's edit.
				this.fields[index] = { ...this.fields[index]!, enabled: toggle.checked };
			});
			const keyLabel = row.createDiv({
				cls: 'dashboard-pmsec-cfg-field-key',
				text: custom ? key : pmFieldDefaultLabel(key),
				attr: { title: key },
			});
			const label = row.createEl('input', {
				cls: 'dashboard-pipeline-cfg-input',
				attr: { type: 'text', placeholder: custom ? key : pmFieldDefaultLabel(key) },
			});
			label.value = field.label ?? '';
			label.addEventListener('input', () => {
				this.fields[index] = { ...this.fields[index]!, label: label.value };
			});
			if (custom) {
				const del = row.createEl('button', {
					cls: 'dashboard-pipeline-cfg-icon-btn dashboard-pipeline-cfg-icon-btn--danger',
					attr: { type: 'button', 'aria-label': t('common.delete') },
				});
				setIcon(del, 'trash-2');
				del.addEventListener('click', () => {
					this.fields = this.fields.filter((_, i) => i !== index);
					this.renderFields();
				});
			} else {
				// Built-ins keep a fixed slot so a stray click can't lose them;
				// hiding is the toggle, and 重置 restores everything.
				row.createDiv({ cls: 'dashboard-pmsec-cfg-field-fixed' });
			}
		}
	}

	private renderSkills(): void {
		const host = this.skillsEl;
		if (!host) return;
		host.empty();
		if (this.skills.length === 0) {
			host.createDiv({ cls: 'dashboard-library-empty', text: t('pm.cfgAddSkill') });
			return;
		}
		this.skills.forEach((skill, index) => {
			const card = host.createDiv({ cls: 'dashboard-pipeline-cfg-skill' });
			const top = card.createDiv({ cls: 'dashboard-pipeline-cfg-skill-row' });
			const iconBtn = top.createEl('button', {
				cls: 'dashboard-pipeline-cfg-icon-btn',
				attr: { type: 'button', 'aria-label': t('pm.cfgSkillIcon'), title: skill.icon || 'sparkles' },
			});
			setIcon(iconBtn, skill.icon || 'sparkles');
			iconBtn.addEventListener('click', () => {
				new IconPickerModal(this.app, (icon) => {
					this.skills[index] = { ...skill, icon };
					setIcon(iconBtn, icon || 'sparkles');
					iconBtn.title = icon || 'sparkles';
				}).open();
			});
			const label = top.createEl('input', {
				cls: 'dashboard-pipeline-cfg-input',
				attr: { type: 'text', placeholder: t('pm.cfgSkillLabel') },
			});
			label.value = skill.label;
			label.addEventListener('input', () => { this.skills[index] = { ...skill, label: label.value }; });

			const nameRow = card.createDiv({ cls: 'dashboard-pipeline-cfg-skill-row' });
			const name = nameRow.createEl('input', {
				cls: 'dashboard-pipeline-cfg-input',
				attr: { type: 'text', placeholder: t('pm.cfgSkillName') },
			});
			name.value = skill.skillName;
			name.addEventListener('input', () => { this.skills[index] = { ...skill, skillName: name.value }; });
			if (this.plugin) {
				attachSkillPicker(nameRow, name, this.app, {
					plugin: this.plugin,
					getAgent: () => this.skills[index]?.agent ?? 'claudian',
				}, (skillName) => { this.skills[index] = { ...skill, skillName }; });
			}
			// Agent select rides the skill-name row (aligned under the label);
			// the icon row stays [icon][label][del] only.
			const agentSel = nameRow.createEl('select', {
				cls: 'dashboard-pipeline-cfg-select dashboard-pipeline-cfg-select--agent',
			});
			for (const target of agentTargets()) {
				const pick = agentPickerOption(target);
				const opt = agentSel.createEl('option', { text: pick.label, attr: { value: target } });
				opt.disabled = pick.disabled;
			}
			agentSel.value = skill.agent;
			agentSel.addEventListener('change', () => { this.skills[index] = { ...skill, agent: agentSel.value as AgentTarget }; });

			const tplRow = card.createDiv({ cls: 'dashboard-pipeline-cfg-skill-row' });
			const tpl = tplRow.createEl('input', {
				cls: 'dashboard-pipeline-cfg-input',
				attr: { type: 'text', placeholder: `${t('pm.cfgSkillTemplate')} — {path} {title} {folder} {input}` },
			});
			tpl.value = skill.promptTemplate;
			tpl.addEventListener('input', () => { this.skills[index] = { ...skill, promptTemplate: tpl.value }; });

			// Per-skill direct send. NOTE the class placement: the toggle
			// class belongs on the CHECKBOX (it sizes it 16px) — wrapping a
			// label + checkbox in a div wearing it squeezes them vertical.
			// Pipeline's inline-row structure is the pattern.
			const sendRow = card.createDiv({ cls: 'dashboard-library-config-inline-row' });
			sendRow.createDiv({ cls: 'dashboard-library-config-inline-label', text: t('agent.directSend') });
			const direct = sendRow.createEl('input', {
				cls: 'dashboard-pipeline-cfg-toggle',
				attr: { type: 'checkbox' },
			});
			direct.checked = skill.directSend === true;
			direct.addEventListener('change', () => { this.skills[index] = { ...skill, directSend: direct.checked }; });

			const del = top.createEl('button', {
				cls: 'dashboard-pipeline-cfg-icon-btn dashboard-pipeline-cfg-icon-btn--danger',
				attr: { type: 'button', 'aria-label': t('common.delete') },
			});
			setIcon(del, 'trash-2');
			del.addEventListener('click', () => {
				this.skills = this.skills.filter((_, i) => i !== index);
				this.renderSkills();
			});
		});
	}

	private async save(): Promise<void> {
		const stages = this.stages
			.map(stage => ({ label: stage.label.trim(), ...(stage.color ? { color: stage.color } : {}) }))
			.filter(stage => stage.label);
		if (stages.length === 0) {
			new Notice(t('pm.cfgNeedStage'));
			return;
		}
		for (const skill of this.skills) {
			if (skill.skillName.trim() && !isValidSkillName(skill.skillName.trim())) {
				new Notice(t('pm.cfgBadSkillName', { name: skill.skillName }));
				return;
			}
		}
		const skills = this.skills
			.filter(skill => skill.label.trim())
			.map(skill => ({
				...skill,
				id: skill.id || newPmSkillId(),
				label: skill.label.trim(),
				skillName: skill.skillName.trim(),
			}));
		// Schema: canonical order, trimmed labels (empty label = default),
		// deduped keys. A list equal to the defaults still passes through —
		// serialize omits it, so the note stays clean.
		const seenFields = new Set<string>();
		const fields = [
			...PM_DEFAULT_FIELD_ORDER.filter(key => this.fields.some(f => f.key === key))
				.map(key => this.fields.find(f => f.key === key)!),
			...this.fields.filter(f => !isPmBuiltInField(f.key)),
		].flatMap(field => {
			const key = field.key.trim();
			if (!key || seenFields.has(key)) return [];
			seenFields.add(key);
			const label = (field.label ?? '').trim();
			return [{
				key,
				...(label ? { label } : {}),
				...(field.enabled === false ? { enabled: false as const } : {}),
			}];
		});
		this.onSave({
			...(this.initialConfig ? {
				viewMode: this.initialConfig.viewMode, ganttScale: this.initialConfig.ganttScale, ganttFilter: this.initialConfig.ganttFilter, ganttProjectPath: this.initialConfig.ganttProjectPath,
				ganttCollapsed: this.initialConfig.ganttCollapsed, ganttSources: this.initialConfig.ganttSources,
				order: this.initialConfig.order, sortMode: this.initialConfig.sortMode,
				groupView: this.initialConfig.groupView, pinned: this.initialConfig.pinned, excludeFolders: this.initialConfig.excludeFolders,
			} : {}),
			rootFolder: this.rootFolder.trim(),
			stages,
			fields,
			...(this.workNoteTemplate.trim() ? { workNoteTemplate: this.workNoteTemplate.trim() } : {}),
			...(this.archiveFolder.trim() ? { archiveFolder: this.archiveFolder.trim() } : {}),
			...(this.showMoney ? {} : { showMoney: false }),
			...(skills.length > 0 ? { skills } : {}),
		});
		this.close();
	}
}
