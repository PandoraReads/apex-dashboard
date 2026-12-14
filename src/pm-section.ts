import { renderPmGantt } from './pm-gantt-section';
import { App, Notice, setIcon, TFile } from 'obsidian';
import type { DashboardColumn } from './types';
import { t } from './i18n';
import { captureScrollStates, restoreScrollStates } from './scroll-preserve';
import {
	collectPmProjects, orderPmProjects, pmField, pmGroupName, pmIncome, pmCycleText, pmKeyDate, isKeyDateOverdue,
	pmStageColor, sortPmProjects, pmFieldEnabled, pmFieldLabelOr, pmFaceFields, pmRawField,
	pmLinkedFiles, parseProjectBody, projectFolderFilesCached, insertProjectTask,
	type PmBuiltInField, type PmProject,
} from './pm-model';
import { createToolbarDropdown, type ToolbarDropdownItem } from './toolbar-dropdown';
import {
	PmBoardModal, createPmWorkNote, archivePmProject, deletePmProject,
	dispatchPmSkill, pmSkillVars, notifyPmChanged,
} from './pm-board-modal';
import { toggleTaskLine } from './pipeline-model';
import { locateScheduleTask } from './pm-schedule';
import { iconForExtension } from './file-types';
import { openVaultFile } from './open-file';

/**
 * PM section renderer: a flat list of project cards (one per note) with the
 * metadata chips on the card, a milestone-completion progress bar, and the
 * hover action row (work note, skills, archive, delete). Single click opens
 * the project board; double click renames the note. Header: new project,
 * total income pill, config gear (renderSection's generic gear handles it).
 */

/** Progressive rendering: projects rendered before the load-more pill (PM
 *  cards are DOM-heavy — field grid, milestone stepper, per-skill buttons). */
export const PM_PAGE_SIZE = 20;

/** Per-column progressive limits (runtime, not persisted): the map survives
 *  in-place refreshes so a vault event doesn't collapse an expanded list
 *  back to its first page (library idiom). */
const pmRenderLimits = new Map<string, number>();

export function renderPmSection(
	el: HTMLElement,
	column: DashboardColumn,
	app: App,
): void {
	const cfg = column.pmConfig;
	if (!cfg || !cfg.rootFolder.trim()) {
		const empty = el.createDiv({ cls: 'dashboard-pmsec-empty' });
		empty.createDiv({ cls: 'dashboard-pipeline-empty-title', text: t('pm.emptyTitle') });
		empty.createDiv({ cls: 'dashboard-pipeline-empty-hint', text: t('pm.emptyHint') });
		const btn = empty.createEl('button', { cls: 'dashboard-modal-btn dashboard-modal-btn--confirm', text: t('pm.configure') });
		btn.addEventListener('click', () => {
			el.dispatchEvent(new CustomEvent('dashboard-library-config', { detail: { columnName: column.name }, bubbles: true }));
		});
		return;
	}

	// Content wrapper: one scrollable flex column (the section row is
	// height-capped by drag-resize — without this the cards overflow and
	// OVERLAP the section below when a view change grows the content).
	const content = el.createDiv({ cls: 'dashboard-pmsec-content' });
	// View state: stage filter is ephemeral; sort mode + grouped view persist
	// through dashboard-pm-prefs (view.ts → sync.updatePmConfig).
	let stageFilter = '';
	let lastProjects: readonly PmProject[] = [];
	const savePrefs = (prefs: Partial<NonNullable<DashboardColumn['pmConfig']>>): void => {
		el.dispatchEvent(new CustomEvent('dashboard-pm-prefs', {
			detail: { columnName: column.name, prefs },
			bubbles: true,
		}));
	};
	const render = (): void => {
		// The load-more pill re-renders the whole content; the list's scroll
		// position must ride over that rebuild (the pill sits at the bottom —
		// resetting to top would yank the user away from the click).
		const scrollStates = captureScrollStates(content);
		content.empty();
		const collected = orderPmProjects(collectPmProjects(app, cfg), cfg.order);
		const sorted = sortPmProjects(collected, cfg.sortMode);
		// Pinned projects ride ahead of every ordering (Rae): stable split,
		// pinned keeps its saved order, the rest follows the active sort.
		const pinnedSet = new Set(cfg.pinned ?? []);
		const pinnedFirst = (list: readonly PmProject[]): PmProject[] => {
			if (pinnedSet.size === 0) return [...list];
			const top = (cfg.pinned ?? []).map(path => list.find(p => p.file.path === path)).filter((p): p is PmProject => !!p);
			const rest = list.filter(p => !pinnedSet.has(p.file.path));
			return [...top, ...rest];
		};
		const arranged = pinnedFirst(sorted);
		const stageFilterKey = stageFilter.startsWith('stage:') ? stageFilter.slice(6) : '';
		lastProjects = stageFilterKey ? arranged.filter(p => pmField(p.frontmatter, 'stage') === stageFilterKey) : arranged;

		// Toolbar row: view controls + the project count at the line's end
		// (Rae: one row, not two). Rebuilt EVERY render so the dropdown
		// pills/checkmarks track the live filter (the stale-snapshot bug:
		// picking 全部 back never fired once the captured key matched).
		const toolbar = content.createDiv({ cls: 'dashboard-pmsec-toolbar' });
		const addViewButtons = (host: HTMLElement): void => {
			const group = host.createDiv({ cls: 'dashboard-pmsec-view-modes' });
			for (const mode of ['cards', 'gantt'] as const) {
				const button = group.createEl('button', { cls: `dashboard-library-view-btn${(cfg.viewMode || 'cards') === mode ? ' active' : ''}`, text: t(mode === 'gantt' ? 'gantt.title' : 'gantt.cards'), attr: { 'aria-pressed': String((cfg.viewMode || 'cards') === mode) } });
				button.addEventListener('click', () => savePrefs({ viewMode: mode }));
			}
		};
		const stageItems: ToolbarDropdownItem[] = [
			{ key: '', label: t('pm.filterAllStages'), icon: 'filter' },
			...cfg.stages.map((stage): ToolbarDropdownItem => ({ key: `stage:${stage.label}`, label: stage.label, icon: 'circle-dot' })),
		];
		if (cfg.viewMode === 'gantt') {
			toolbar.addClass('dashboard-pmsec-toolbar--gantt');
			// Stage chips (gantt mode only — cards keep the dropdown): one chip
			// per configured stage + 全部. Counts read the UNFILTERED list so
			// they don't collapse under their own filter. A chip click filters
			// AND locates: scrolls the chart to the first project in that stage
			// with a 2s pulse (the chart builds async, so the row is polled for).
			const chips = content.createDiv({ cls: 'dashboard-pmsec-stage-chips' });
			const chip = (key: string, label: string, count: number): void => {
				const active = stageFilter === key;
				const pill = chips.createDiv({ cls: `dashboard-pmsec-stage-chip${active ? ' active' : ''}`, attr: { role: 'button', tabindex: '0', 'aria-pressed': String(active) } });
				pill.createSpan({ cls: 'dashboard-pmsec-stage-chip-label', text: label });
				pill.createSpan({ cls: 'dashboard-pmsec-stage-chip-count', text: String(count) });
				pill.addEventListener('click', () => {
					stageFilter = key;
					render();
					const stageKey = key.startsWith('stage:') ? key.slice(6) : '';
					const target = stageKey
						? (lastProjects.find(p => pmField(p.frontmatter, 'stage') === stageKey) ?? null)
						: (lastProjects[0] ?? null);
					if (!target) return;
					let tries = 0;
					const locate = (): void => {
						const rows = Array.from(content.querySelectorAll('.dashboard-gantt-project-name')) as HTMLElement[];
						const row = rows.find(el => el.textContent === target.file.basename) ?? null;
						if (!row && tries++ < 12) { window.setTimeout(locate, 150); return; }
						if (!row) return;
						const card = row.closest('.dashboard-gantt-project') as HTMLElement | null;
						card?.classList.add('is-located');
						if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center' });
						window.setTimeout(() => card?.classList.remove('is-located'), 2000);
					};
					locate();
				});
			};
			chip('', t('pm.filterAllStages'), arranged.length);
			for (const stage of cfg.stages) {
				chip(`stage:${stage.label}`, stage.label, arranged.filter(p => pmField(p.frontmatter, 'stage') === stage.label).length);
			}
			renderPmGantt(content, toolbar, app, lastProjects, cfg, savePrefs);
			toolbar.createDiv({ cls: 'dashboard-pmsec-count', text: t('pm.projectCount', { count: lastProjects.length }) });
			addViewButtons(toolbar);
			return;
		}
		addViewButtons(toolbar);
		const countPill = toolbar.createDiv({ cls: 'dashboard-pmsec-count', text: t('pm.projectCount', { count: lastProjects.length }) });
		createToolbarDropdown(toolbar, stageFilter, stageItems, key => {
			stageFilter = key;
			render();
		});
		const sortItems: ToolbarDropdownItem[] = [
			{ key: 'stage', label: t('pm.sortStage'), icon: 'arrow-down-up' },
			{ key: 'name', label: t('pm.sortName'), icon: 'arrow-down-up' },
			{ key: 'milestone', label: t('pm.sortMilestone'), icon: 'list-checks' },
			{ key: 'keyDate', label: t('pm.sortKeyDate'), icon: 'calendar' },
		];
		createToolbarDropdown(toolbar, cfg.sortMode ?? 'stage', sortItems, key => {
			savePrefs({ sortMode: key === 'stage' ? undefined : key as 'name' | 'milestone' | 'keyDate' });
		});
		// Two grouped modes (Rae): stacked blocks (vertical) vs kanban (one
		// column per group, horizontal) — independent toggles, both OFF = flat.
		const blocksToggle = toolbar.createDiv({
			cls: 'dashboard-library-view-btn dashboard-pmsec-group-toggle' + (cfg.groupView === 'blocks' ? ' active' : ''),
			attr: { role: 'button', tabindex: '0', 'aria-label': t('pm.groupView'), title: t('pm.groupView') },
		});
		setIcon(blocksToggle, 'layers');
		blocksToggle.addEventListener('click', () => {
			savePrefs({ groupView: cfg.groupView === 'blocks' ? undefined : 'blocks' });
		});
		const kanbanToggle = toolbar.createDiv({
			cls: 'dashboard-library-view-btn dashboard-pmsec-kanban-toggle' + (cfg.groupView === 'kanban' ? ' active' : ''),
			attr: { role: 'button', tabindex: '0', 'aria-label': t('pm.groupViewKanban'), title: t('pm.groupViewKanban') },
		});
		setIcon(kanbanToggle, 'columns-3');
		kanbanToggle.addEventListener('click', () => {
			savePrefs({ groupView: cfg.groupView === 'kanban' ? undefined : 'kanban' });
		});
		// Card size rides the config again (overview default, compact via the
		// parse-level setting). The WHOLE row packs RIGHT (Rae, final): count
		// first, then the controls, all flush right.
		toolbar.prepend(countPill);

		// Belt-and-braces gone: cardSize is a first-class parse-level setting
		// again (compact = the tight cards, everywhere; default = overview).
		// Progressive render (library idiom): first PM_PAGE_SIZE cards, then a
		// load-more pill — a section with 100+ projects must not build every
		// card up front.
		const limit = pmRenderLimits.get(column.name) ?? PM_PAGE_SIZE;
		const visible = lastProjects.slice(0, limit);
		renderProjectList(content, visible, app, cfg, column.name);
		if (lastProjects.length > limit) {
			const more = content.createDiv({
				cls: 'dashboard-library-load-more',
				text: t('library.showMore', { count: lastProjects.length - limit }),
			});
			more.addEventListener('click', () => {
				pmRenderLimits.set(column.name, limit + PM_PAGE_SIZE);
				render();
			});
		}
		restoreScrollStates(content, scrollStates);
	};
	render();
}

/** Kanban grouped view: one horizontal column per group (pipeline-board
 *  geometry); each column stacks its cards vertically, 未分组 parks last. */
function renderKanbanGroups(
	el: HTMLElement,
	projects: readonly PmProject[],
	app: App,
	cfg: NonNullable<DashboardColumn['pmConfig']>,
	columnName: string,
): void {
	const buckets = new Map<string, PmProject[]>();
	for (const project of projects) {
		const key = pmGroupName(project.frontmatter);
		const bucket = buckets.get(key) ?? [];
		bucket.push(project);
		buckets.set(key, bucket);
	}
	const names = [...buckets.keys()].filter(n => n).sort((a, b) => a.localeCompare(b));
	if (buckets.has('')) names.push('');
	// Runtime placeholder groups (新建分组): rendered even with no members,
	// so a card can be dragged into them; they persist only once a member
	// lands (groups are DERIVED from the cards' `group` field — nothing else
	// stores them), and disappear on reload while still empty.
	const extras = pmExtraGroupsFor(columnName);
	for (const extra of extras) {
		if (!names.includes(extra)) names.push(extra);
	}
	const board = el.createDiv({ cls: 'dashboard-pmsec-kanban' });
	for (const name of names) {
		const members = buckets.get(name) ?? [];
		const ghost = !buckets.has(name);
		const col = board.createDiv({ cls: 'dashboard-pmsec-kcol' + (ghost ? ' dashboard-pmsec-kcol--ghost' : '') });
		// K1 column head: name + count, LEFT aligned; double-click a named
		// group renames it (rewrites every member's frontmatter `group`).
		const head = col.createDiv({ cls: 'dashboard-pmsec-grouphead' });
		const headRow = head.createDiv({ cls: 'dashboard-pmsec-grouphead-row' });
		const nameEl = headRow.createSpan({
			cls: 'dashboard-pmsec-grouphead-name',
			text: name || t('pm.ungroupedGroup'),
			attr: ghost ? {} : { title: t('pm.groupRenameHint') },
		});
		headRow.createSpan({ cls: 'dashboard-pmsec-grouphead-count', text: String(members.length) });
		if (ghost) {
			const del = headRow.createEl('button', {
				cls: 'dashboard-pmsec-grouphead-add',
				attr: { type: 'button', 'aria-label': t('common.delete'), title: t('common.delete') },
			});
			setIcon(del, 'x');
			del.addEventListener('click', (e) => {
				e.stopPropagation();
				pmRemoveExtraGroup(columnName, name);
				el.dispatchEvent(new CustomEvent('dashboard-pm-prefs', { detail: { columnName, prefs: {} }, bubbles: true }));
			});
			nameEl.addEventListener('dblclick', (e) => {
				e.stopPropagation();
				void renameExtraGroup(app, el, columnName, name);
			});
		} else if (name) {
			nameEl.addEventListener('dblclick', (e) => {
				e.stopPropagation();
				void (async () => {
					const { showPromptDialog } = await import('./prompt-dialog');
					const next = (await showPromptDialog(app, { title: t('pm.groupRename'), defaultValue: name }))?.trim();
					if (!next || next === name) return;
					for (const project of members) {
						await app.fileManager.processFrontMatter(project.file, fm => {
							(fm as Record<string, unknown>)['group'] = next;
						});
					}
					notifyPmChanged();
				})();
			});
		}
		const compact = cfg.cardSize === 'compact';
		const list = col.createDiv({ cls: 'dashboard-pmsec-list dashboard-pmsec-list--col' + (compact ? ' dashboard-pmsec-list--compact' : '') });
		list.dataset.pmList = columnName;
		list.dataset.pmGroup = name;
		for (const project of members) {
			renderProjectCard(list, project, app, cfg, el, columnName);
		}
		if (ghost) wireGhostGroupDrop(list, el, columnName, name);
		else wireKanbanDrop(list, el, columnName, name, projects);
	}
	// 「+ 分组」: prompts for a name and parks an empty column at the end that
	// accepts dragged cards (the drop writes their `group` field).
	const newCol = board.createDiv({ cls: 'dashboard-pmsec-kcol dashboard-pmsec-kcol--newgroup' });
	const newBtn = newCol.createEl('button', {
		cls: 'dashboard-pmsec-newgroup-btn',
		text: `+ ${t('pm.groupNew')}`,
		attr: { type: 'button', 'aria-label': t('pm.groupNew'), title: t('pm.groupNewHint') },
	});
	newBtn.addEventListener('click', () => { void addExtraGroupFlow(app, el, columnName); });
}

// ── Group management (Rae: 双击重命名分组、新建分组) ────────────────────────
/** Runtime placeholder groups per PM column (see renderKanbanGroups). */
const pmExtraGroups = new Map<string, Set<string>>();

/** Test seam + UI: register an empty placeholder group for a column. */
export function pmAddExtraGroup(columnName: string, group: string): void {
	const trimmed = group.trim();
	if (!trimmed) return;
	const set = pmExtraGroups.get(columnName) ?? new Set<string>();
	set.add(trimmed);
	pmExtraGroups.set(columnName, set);
}

export function pmRemoveExtraGroup(columnName: string, group: string): void {
	const set = pmExtraGroups.get(columnName);
	if (!set) return;
	set.delete(group);
	if (set.size === 0) pmExtraGroups.delete(columnName);
}

export function pmExtraGroupsFor(columnName: string): string[] {
	return [...(pmExtraGroups.get(columnName) ?? [])];
}

/** Prompt → placeholder group + in-place refresh. The group only becomes
 *  permanent once a card is dropped into it (groups are derived). */
async function addExtraGroupFlow(app: App, el: HTMLElement, columnName: string): Promise<void> {
	const { showPromptDialog } = await import('./prompt-dialog');
	const name = (await showPromptDialog(app, { title: t('pm.groupNew'), defaultValue: '' }))?.trim();
	if (!name) return;
	pmAddExtraGroup(columnName, name);
	el.dispatchEvent(new CustomEvent('dashboard-pm-prefs', { detail: { columnName, prefs: {} }, bubbles: true }));
}

async function renameExtraGroup(app: App, el: HTMLElement, columnName: string, name: string): Promise<void> {
	const { showPromptDialog } = await import('./prompt-dialog');
	const next = (await showPromptDialog(app, { title: t('pm.groupRename'), defaultValue: name }))?.trim();
	if (!next || next === name) return;
	pmRemoveExtraGroup(columnName, name);
	pmAddExtraGroup(columnName, next);
	el.dispatchEvent(new CustomEvent('dashboard-pm-prefs', { detail: { columnName, prefs: {} }, bubbles: true }));
}

/** Drag a card into a placeholder column → writes the card's `group`. */
function wireGhostGroupDrop(list: HTMLElement, el: HTMLElement, columnName: string, group: string): void {
	list.addEventListener('dragover', ev => {
		const e = ev;
		if (!e.dataTransfer?.types?.includes(PM_DRAG_TYPE)) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'move';
	});
	list.addEventListener('drop', ev => {
		const e = ev;
		const dragged = e.dataTransfer?.getData(PM_DRAG_TYPE) ?? '';
		if (!dragged) return;
		e.preventDefault();
		e.stopPropagation();
		el.dispatchEvent(new CustomEvent('dashboard-pm-group', {
			detail: { columnName, path: dragged, group },
			bubbles: true,
		}));
	});
}

/** Kanban drop: into ANOTHER group → change the card's group; within the
 *  same group → the historical reorder flow. */
function wireKanbanDrop(list: HTMLElement, el: HTMLElement, columnName: string, groupName: string, projects: readonly PmProject[]): void {
	list.addEventListener('dragover', ev => {
		const e = ev;
		if (!e.dataTransfer?.types?.includes(PM_DRAG_TYPE)) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'move';
	});
	list.addEventListener('drop', ev => {
		const e = ev;
		const dragged = e.dataTransfer?.getData(PM_DRAG_TYPE) ?? '';
		if (!dragged) return;
		e.preventDefault();
		e.stopPropagation();
		const source = projects.find(p => p.file.path === dragged);
		const from = source ? pmGroupName(source.frontmatter) : groupName;
		if (from !== groupName) {
			el.dispatchEvent(new CustomEvent('dashboard-pm-group', {
				detail: { columnName, path: dragged, group: groupName },
				bubbles: true,
			}));
			return;
		}
		const paths = Array.from(list.querySelectorAll('.dashboard-pmsec-card'))
			.map(card => (card as HTMLElement).dataset.path!)
			.filter(p => p && p !== dragged);
		paths.push(dragged);
		savePmOrder(el, columnName, paths);
	});
}

/** Flat list or grouped blocks (frontmatter `group` buckets, 未分组 last). */
function renderProjectList(
	el: HTMLElement,
	projects: readonly PmProject[],
	app: App,
	cfg: NonNullable<DashboardColumn['pmConfig']>,
	columnName: string,
): void {
	if (projects.length === 0) return;
	if (cfg.groupView === 'kanban') {
		renderKanbanGroups(el, projects, app, cfg, columnName);
		return;
	}
	if (!cfg.groupView) {
		const list = el.createDiv({ cls: `dashboard-pmsec-list${cfg.cardSize === 'compact' ? ' dashboard-pmsec-list--compact' : ''}` });
		list.dataset.pmList = columnName;
		for (const project of projects) {
			renderProjectCard(list, project, app, cfg, el, columnName);
		}
		wirePmListDrop(list, el, columnName);
		return;
	}
	const buckets = new Map<string, PmProject[]>();
	for (const project of projects) {
		const key = pmGroupName(project.frontmatter);
		const bucket = buckets.get(key) ?? [];
		bucket.push(project);
		buckets.set(key, bucket);
	}
	const names = [...buckets.keys()].filter(n => n).sort((a, b) => a.localeCompare(b));
	if (buckets.has('')) names.push('');
	for (const name of names) {
		const members = buckets.get(name)!;
		const wrap = el.createDiv({ cls: 'dashboard-pmsec-groupwrap' });
		const groupHead = wrap.createDiv({ cls: 'dashboard-pmsec-grouphead' });
		groupHead.createSpan({ cls: 'dashboard-pmsec-grouphead-name', text: name || t('pm.ungroupedGroup') });
		groupHead.createSpan({ cls: 'dashboard-pmsec-grouphead-count', text: String(members.length) });
		const list = wrap.createDiv({ cls: `dashboard-pmsec-list${cfg.cardSize === 'compact' ? ' dashboard-pmsec-list--compact' : ''}` });
		list.dataset.pmList = columnName;
		for (const project of members) {
			renderProjectCard(list, project, app, cfg, el, columnName);
		}
		wirePmListDrop(list, el, columnName);
	}
}

/** HTML5 drag payload type for pm card reordering. */
const PM_DRAG_TYPE = 'application/x-apex-pmcard';

/** Commit a manual order: full path list in display order → dashboard-pm-order
 *  event (view.ts persists into pmConfig.order and refreshes in place). */
function savePmOrder(el: HTMLElement, columnName: string, paths: readonly string[]): void {
	if (paths.length === 0) return;
	el.dispatchEvent(new CustomEvent('dashboard-pm-order', {
		detail: { columnName, order: [...paths] },
		bubbles: true,
	}));
}

/** Whole-list drop zone: dragging over a card inserts before/after it (the
 *  card wires its own dragover), dropping on the grid's empty area parks the
 *  card at the end. */
function wirePmListDrop(list: HTMLElement, el: HTMLElement, columnName: string): void {
	list.addEventListener('dragover', ev => {
		const e = ev;
		if (!e.dataTransfer?.types?.includes(PM_DRAG_TYPE)) return;
		// Only the empty grid region reaches here — cards stopPropagation.
		e.preventDefault();
		e.dataTransfer.dropEffect = 'move';
	});
	list.addEventListener('drop', ev => {
		const e = ev;
		const name = e.dataTransfer?.getData(PM_DRAG_TYPE) ?? '';
		if (!name) return;
		e.preventDefault();
		e.stopPropagation();
		const paths = Array.from(list.querySelectorAll('.dashboard-pmsec-card'))
			.map(card => (card as HTMLElement).dataset.path!)
			.filter(p => p && p !== name);
		paths.push(name);
		savePmOrder(el, columnName, paths);
	});
}

function renderProjectCard(
	list: HTMLElement,
	project: PmProject,
	app: App,
	cfg: NonNullable<DashboardColumn['pmConfig']>,
	sectionEl: HTMLElement,
	columnName: string,
): void {
	const fm = project.frontmatter;
	const card = list.createDiv({ cls: 'dashboard-pmsec-card', attr: { draggable: 'true' } });
	card.setAttribute('data-path', project.file.path);

	// Gesture ownership (pipeline idiom): a press that begins on any BUTTON
	// belongs to that button — the card's native HTML5 drag must not claim the
	// move and drag the whole project card out from under the button press.
	{
		let buttonGesture = false;
		card.addEventListener('pointerdown', (e) => {
			buttonGesture = !!(e.target as HTMLElement | null)?.closest?.('button');
		}, true);
		const endButtonGesture = (): void => { buttonGesture = false; };
		card.addEventListener('pointerup', endButtonGesture, true);
		card.addEventListener('pointercancel', endButtonGesture, true);
		card.addEventListener('dragstart', (e) => {
			if (!buttonGesture) return;
			e.preventDefault();
			// IMMEDIATE, and registered before the card's own dragstart wiring:
			// at the target element capture/bubble both run in registration
			// order, so plain stopPropagation would let the card's dragstart
			// listener still run (drag state + dragging class, with no dragend
			// ever arriving to clean them up).
			e.stopImmediatePropagation();
		}, true);
	}

	// Drag to reorder: payload = note path; insertion (before/after) is
	// decided on the target card by pointer position.
	card.addEventListener('dragstart', ev => {
		const e = ev;
		if (!e.dataTransfer) return;
		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData(PM_DRAG_TYPE, project.file.path);
		card.addClass('is-dragging');
	});
	card.addEventListener('dragend', () => {
		card.removeClass('is-dragging');
		for (const el of Array.from(list.querySelectorAll('.dashboard-pmsec-card'))) {
			el.removeClass('drop-above', 'drop-below');
		}
	});
	card.addEventListener('dragover', ev => {
		const e = ev;
		if (!e.dataTransfer?.types?.includes(PM_DRAG_TYPE)) return;
		e.preventDefault();
		e.stopPropagation();
		e.dataTransfer.dropEffect = 'move';
		const rect = card.getBoundingClientRect();
		const below = (e.clientY ?? 0) > rect.top + rect.height / 2;
		card.removeClass(below ? 'drop-above' : 'drop-below');
		card.addClass(below ? 'drop-below' : 'drop-above');
	});
	card.addEventListener('dragleave', () => card.removeClass('drop-above', 'drop-below'));
	card.addEventListener('drop', ev => {
		const e = ev;
		const dragged = e.dataTransfer?.getData(PM_DRAG_TYPE) ?? '';
		card.removeClass('drop-above', 'drop-below');
		if (!dragged) return;
		e.preventDefault();
		e.stopPropagation();
		const below = card.hasClass('drop-below');
		const paths = Array.from(list.querySelectorAll('.dashboard-pmsec-card'))
			.map(el => (el as HTMLElement).dataset.path!)
			.filter(p => p && p !== dragged);
		const targetIndex = paths.indexOf(project.file.path);
		paths.splice(targetIndex < 0 ? paths.length : targetIndex + (below ? 1 : 0), 0, dragged);
		savePmOrder(sectionEl, columnName, paths);
	});

	// Stage eyebrow: the badge sits at the card's top-LEFT, above the title
	// (an editorial kicker — gives the layout breathing room). Hidden when the
	// schema disabled `stage` (the board's stage machinery keeps working).
	const eyebrow = card.createDiv({ cls: 'dashboard-pmsec-eyebrow' });
	const stage = pmField(fm, 'stage');
	if (stage && pmFieldEnabled(cfg.fields, 'stage')) {
		const badge = eyebrow.createSpan({ cls: 'dashboard-pmsec-badge' });
		badge.createSpan({ cls: 'dashboard-pmsec-badge-dot' });
		badge.createSpan({ cls: 'dashboard-pmsec-badge-text', text: stage });
		badge.style.setProperty('--pmsec-stage', pmStageColor(cfg.stages, stage));
	}
	const group = pmGroupName(fm);
	if (group) {
		eyebrow.createSpan({ cls: 'dashboard-pmsec-groupchip', text: group, attr: { title: group } });
	}

	// Title row (the click-to-open handlers live on the CARD — see below).
	const titleRow = card.createDiv({ cls: 'dashboard-pmsec-title-row' });
	titleRow.createDiv({ cls: 'dashboard-pmsec-title', text: project.file.basename });

	// Whole-card interaction (Rae: the body opens the board, not just the
	// title): single click anywhere non-interactive opens the board after a
	// beat, double click renames. Clicks that land on a button/input/select
	// (work note, skills, archive/delete) are their controls' business.
	// Timer handle works in browser AND the node test runner (window-less).
	let clickTimer: number | null = null;
	const isInteractiveTarget = (ev: Event): boolean => {
		const target = ev.target as HTMLElement | null;
		return !!target?.closest?.('button, input, select, textarea, a, label');
	};
	card.addEventListener('click', ev => {
		if (isInteractiveTarget(ev)) return;
		if (clickTimer !== null) return;
		clickTimer = window.setTimeout(() => {
			clickTimer = null;
			new PmBoardModal(app, project.file, cfg).open();
		}, 220);
	});
	card.addEventListener('dblclick', ev => {
		if (isInteractiveTarget(ev)) return;
		if (clickTimer !== null) { window.clearTimeout(clickTimer); clickTimer = null; }
		void (async () => {
			const { showPromptDialog } = await import('./prompt-dialog');
			const name = await showPromptDialog(app, { title: t('pm.board.renamed'), defaultValue: project.file.basename });
			if (!name || name.trim() === project.file.basename) return;
			try {
				const parent = project.file.parent?.path ? `${project.file.parent.path}/` : '';
				await app.fileManager.renameFile(project.file, `${parent}${name.trim()}.md`);
				new Notice(t('pm.board.renamed'));
			} catch {
				new Notice(t('pipeline.renameFailed'));
			}
		})();
	});

	// Intro: the one-line pitch — a proper lede under the title. ALWAYS
	// rendered (empty keeps the reserved 2-line box) so every card's title
	// block and fields start at the same height; a schema-disabled intro
	// keeps the box but never shows text.
	const intro = pmField(fm, 'intro');
	card.createDiv({ cls: 'dashboard-pmsec-intro', text: pmFieldEnabled(cfg.fields, 'intro') ? intro : '' });

	// Delivery progress — the number a PM reads first: big percentage
	// numeral, then a NODE PER MILESTONE (dots + hairline connectors), then
	// the counts. No stepper when there are no milestones.
	const { done, total } = project.milestones;
	if (total > 0) {
		const pct = Math.round((done / total) * 100);
		const progRow = card.createDiv({ cls: 'dashboard-pmsec-progress-row' });
		progRow.createSpan({ cls: 'dashboard-pmsec-progress-pct', text: `${pct}%` });
		const stepper = progRow.createDiv({ cls: 'dashboard-pmsec-stepper' });
		for (let i = 0; i < total; i++) {
			stepper.createSpan({ cls: `dashboard-pmsec-step ${i < done ? 'is-done' : ''}` });
		}
		progRow.createSpan({ cls: 'dashboard-pmsec-progress-label', text: `${done}/${total}` });
	}

	// Full card = 卡B「全览卡」(Rae pick): the three collapsible sections
	// (named milestones / top open todos with a quick-add / related files in
	// ANY format) replace the old invoice grid — management happens on the
	// card, the board modal stays for deep editing. Kanban keeps compact
	// cards and gets the K1 badge row instead.
	if (cfg.cardSize !== 'compact') {
		renderCardSections(card, project, app);
	} else {
		renderCompactBadges(card, project, app, cfg);
	}

	// Bottom action row (always visible): work note + skill buttons —
	// these are the project's working tools, they belong in plain sight.
	const footActions = card.createDiv({ cls: 'dashboard-pmsec-foot-actions' });
	const isPinned = (cfg.pinned ?? []).includes(project.file.path);
	if (isPinned) card.addClass('is-pinned');
	const workBtn = footActions.createEl('button', {
		cls: 'dashboard-pmsec-foot-btn',
		attr: { type: 'button' },
	});
	// pm.workNoteName (no leading "+"): the icon already carries the "add"
	// affordance — the button label with a "+ " prefix read as two icons.
	setIcon(workBtn.createSpan({ cls: 'dashboard-pmsec-foot-btn-icon' }), 'notebook-pen');
	workBtn.createSpan({ text: t('pm.workNoteName') });
	workBtn.addEventListener('click', () => { void createPmWorkNote(app, project.file, cfg); });
	for (const skill of cfg.skills ?? []) {
		const btn = footActions.createEl('button', {
			cls: 'dashboard-pmsec-foot-btn dashboard-pmsec-foot-btn--skill',
			attr: { type: 'button' },
		});
		setIcon(btn.createSpan({ cls: 'dashboard-pmsec-foot-btn-icon' }), skill.icon || 'sparkles');
		btn.createSpan({ text: skill.label });
		btn.addEventListener('click', () => dispatchPmSkill(app, skill, pmSkillVars(project.file, cfg)));
	}
	const starBtn = footActions.createEl('button', {
		cls: 'dashboard-pmsec-star' + (isPinned ? ' is-active' : ''),
		attr: { type: 'button', 'aria-label': t('pm.pin'), title: t('pm.pin'), 'aria-pressed': String(isPinned) },
	});
	// Same lucide 'star' glyph both states — CSS fills it solid when active.
	setIcon(starBtn, 'star');
	starBtn.addEventListener('click', ev => {
		ev.stopPropagation();
		const current = cfg.pinned ?? [];
		const next = current.includes(project.file.path)
			? current.filter(p => p !== project.file.path)
			: [...current, project.file.path];
		card.dispatchEvent(new CustomEvent('dashboard-pm-pin', {
			detail: { columnName, pinned: next },
			bubbles: true,
		}));
	});

	// Top-right overlay, hover-revealed: just the destructive pair (Rae: three
	// buttons crowded the corner once stage + group chips arrived).
	const actions = card.createDiv({ cls: 'dashboard-pmsec-actions' });
	const archiveBtn = actions.createEl('button', {
		cls: 'dashboard-pmsec-action',
		attr: { type: 'button', 'aria-label': t('pm.board.archive'), title: t('pm.board.archive') },
	});
	setIcon(archiveBtn, 'archive');
	archiveBtn.addEventListener('click', () => { void archivePmProject(app, project.file, cfg); });
	const deleteBtn = actions.createEl('button', {
		cls: 'dashboard-pmsec-action dashboard-pmsec-action--danger',
		attr: { type: 'button', 'aria-label': t('pm.board.delete'), title: t('pm.board.delete') },
	});
	setIcon(deleteBtn, 'trash-2');
	deleteBtn.addEventListener('click', () => { void deletePmProject(app, project.file); });
}

// ── 卡B「全览卡」: the card manages without opening the modal ────────────────

/** How many open tasks each card section previews before the「还有 n 项」line. */
const CARD_TASK_PREVIEW = 3;

/** How many file rows the card's files section lists (type chips carry the
 *  full picture; the board modal lists every file). */
const CARD_FILE_PREVIEW = 2;

interface CardFileEntry {
	path: string;
	file: TFile | null;
	linked: boolean;
}

/** Linked files (frontmatter, resolved at ANY extension) first, then the
 *  card folder's own contents — the same merge the board modal renders. */
function cardFileEntries(app: App, project: PmProject): CardFileEntry[] {
	const linked = pmLinkedFiles(project.frontmatter);
	const linkedSet = new Set(linked);
	const entries: CardFileEntry[] = linked.map(path => ({
		path,
		file: app.vault.getFileByPath(path) ?? null,
		linked: true,
	}));
	for (const file of projectFolderFilesCached(app, project.file)) {
		if (!linkedSet.has(file.path)) entries.push({ path: file.path, file, linked: false });
	}
	return entries;
}

/** Write a body edit straight from the card (toggle / quick-add), then
 *  refresh the sections in place via the pm-changed event → section rerender. */
async function cardMutateBody(app: App, file: TFile, transform: (content: string) => string): Promise<void> {
	try {
		await app.vault.process(file, transform);
	} catch (error) {
		new Notice(error instanceof Error ? error.message : String(error));
	}
}

/**
 * 卡B's three collapsible sections. Milestone/todo BODIES load async from the
 * note (cachedRead — the render itself stays cache-driven so a board rebuild
 * never blocks on disk); toggles and the quick-add write through the SAME
 * body-edit helpers the board modal uses, then the vault event re-renders
 * the section in place.
 */
function renderCardSections(card: HTMLElement, project: PmProject, app: App): void {
	const wrap = card.createDiv({ cls: 'dashboard-pmsec-cardsecs' });

	// Section scaffold: head (icon + title + count + chevron) + body. The head
	// click toggles; stopPropagation keeps the card's own click-to-open-board
	// gesture out of the way.
	const section = (
		icon: string,
		title: string,
		count: string,
		open: boolean,
	): { body: HTMLElement; setCount(n: string): void } => {
		const sec = wrap.createDiv({ cls: 'dashboard-pmsec-csec' + (open ? ' is-open' : '') });
		const head = sec.createDiv({ cls: 'dashboard-pmsec-csec-head' });
		setIcon(head.createSpan({ cls: 'dashboard-pmsec-csec-icon' }), icon);
		head.createSpan({ cls: 'dashboard-pmsec-csec-title', text: title });
		const countEl = head.createSpan({ cls: 'dashboard-pmsec-csec-count', text: count });
		const chevron = head.createSpan({ cls: 'dashboard-pmsec-csec-chevron' });
		setIcon(chevron, 'chevron-down');
		const body = sec.createDiv({ cls: 'dashboard-pmsec-csec-body' });
		head.addEventListener('click', (ev) => {
			ev.stopPropagation();
			sec.toggleClass('is-open', !sec.hasClass('is-open'));
		});
		return {
			body,
			setCount(n: string): void { countEl.setText(n); },
		};
	};

	// ── 里程碑 ──
	const ms = section('target', t('pm.board.milestones'), `${project.milestones.done}/${project.milestones.total}`, true);
	if (project.milestones.total > 0) {
		const bar = ms.body.createDiv({ cls: 'dashboard-pmsec-csec-bar' });
		bar.createDiv({ cls: 'dashboard-pmsec-csec-bar-fill' })
			.style.width = `${Math.round(project.milestones.done / project.milestones.total * 100)}%`;
	}
	const msRows = ms.body.createDiv({ cls: 'dashboard-pmsec-csec-rows' });
	const fillMilestones = async (): Promise<void> => {
		try {
			const tasks = parseProjectBody(await app.vault.cachedRead(project.file)).milestones;
			msRows.empty();
			const open = tasks.filter(task => !task.checked);
			const preview = (open.length > 0 ? open : tasks).slice(0, CARD_TASK_PREVIEW);
			for (const task of preview) {
				appendCardTaskRow(msRows, app, project.file, task, fillMilestones);
			}
			const more = open.length - preview.length;
			if (more > 0) msRows.createDiv({ cls: 'dashboard-pmsec-csec-more', text: t('pm.cardMore', { count: String(more) }) });
			if (tasks.length === 0) msRows.createDiv({ cls: 'dashboard-pmsec-csec-empty', text: '—' });
		} catch {
			msRows.empty();
		}
	};
	void fillMilestones();

	// ── 待办 ──
	const openTodos = project.todos.total - project.todos.done;
	const td = section('clipboard-list', t('pm.board.todos'), String(openTodos), true);
	const tdRows = td.body.createDiv({ cls: 'dashboard-pmsec-csec-rows' });
	const fillTodos = async (): Promise<void> => {
		try {
			const tasks = parseProjectBody(await app.vault.cachedRead(project.file)).todos;
			tdRows.empty();
			const open = tasks.filter(task => !task.checked);
			for (const task of open.slice(0, CARD_TASK_PREVIEW)) {
				appendCardTaskRow(tdRows, app, project.file, task, fillTodos);
			}
			const more = open.length - CARD_TASK_PREVIEW;
			if (more > 0) tdRows.createDiv({ cls: 'dashboard-pmsec-csec-more', text: t('pm.cardMore', { count: String(more) }) });
			if (open.length === 0) tdRows.createDiv({ cls: 'dashboard-pmsec-csec-empty', text: t('pm.cardAllDone') });
		} catch {
			tdRows.empty();
		}
	};
	void fillTodos();
	// Quick-add: writes straight into ## 待办 — the path a PM repeats most.
	const addRow = td.body.createDiv({ cls: 'dashboard-pmsec-csec-add' });
	setIcon(addRow.createSpan({ cls: 'dashboard-pmsec-csec-add-icon' }), 'plus');
	const addInput = addRow.createEl('input', {
		cls: 'dashboard-pmsec-csec-add-input',
		attr: { type: 'text', placeholder: t('pm.cardQuickAdd'), 'aria-label': t('pm.addTodo') },
	});
	addInput.addEventListener('keydown', (ev) => {
		const e = ev as KeyboardEvent;
		if (e.key !== 'Enter' || e.isComposing) return;
		e.preventDefault();
		const text = addInput.value.trim();
		if (!text) return;
		addInput.value = '';
		void cardMutateBody(app, project.file, content => insertProjectTask(content, 'todo', text));
	});

	// ── 相关文件 ──
	const entries = cardFileEntries(app, project);
	const fl = section('paperclip', t('pm.board.files'), String(entries.length), true);
	const chips = fl.body.createDiv({ cls: 'dashboard-pmsec-filechips' });
	const byExt = new Map<string, number>();
	for (const entry of entries) {
		const ext = (entry.file?.extension ?? entry.path.split('.').pop() ?? '').toLowerCase();
		byExt.set(ext, (byExt.get(ext) ?? 0) + 1);
	}
	for (const [ext, n] of [...byExt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
		const chip = chips.createSpan({ cls: 'dashboard-pmsec-filechip', attr: { title: ext.toUpperCase() } });
		setIcon(chip.createSpan({ cls: 'dashboard-pmsec-filechip-icon' }), iconForExtension(ext));
		chip.createSpan({ text: ext.toUpperCase() || '?' });
		chip.createSpan({ cls: 'dashboard-pmsec-filechip-n', text: String(n) });
	}
	const rows = fl.body.createDiv({ cls: 'dashboard-pmsec-csec-rows' });
	for (const entry of entries.slice(0, CARD_FILE_PREVIEW)) {
		const row = rows.createDiv({ cls: 'dashboard-pmsec-csec-file' });
		setIcon(row.createSpan({ cls: 'dashboard-pmsec-csec-file-icon' }),
			entry.file ? iconForExtension(entry.file.path) : 'file-question');
		row.createSpan({ cls: 'dashboard-pmsec-csec-file-name', text: entry.file?.basename ?? entry.path });
		if (entry.file) {
			row.addEventListener('click', (ev) => { ev.stopPropagation(); void openVaultFile(app, entry.file!); });
		} else {
			row.addClass('is-missing');
		}
	}
	const rest = entries.length - CARD_FILE_PREVIEW;
	if (rest > 0) {
		rows.createDiv({ cls: 'dashboard-pmsec-csec-more', text: t('pm.cardMore', { count: String(rest) }) });
	}
}

/** One checkbox row on a card section. The toggle writes through
 *  locateScheduleTask + toggleTaskLine (the board's exact write path, so
 *  [due:: …] markers and block ids survive). */
function appendCardTaskRow(
	rows: HTMLElement,
	app: App,
	file: TFile,
	task: import('./pipeline-model').PipelineTask,
	refresh: () => Promise<void> | void,
): void {
	const row = rows.createDiv({ cls: 'dashboard-pmsec-csec-task' });
	const box = row.createEl('input', { cls: 'dashboard-pmsec-csec-box', attr: { type: 'checkbox', 'aria-label': task.text } });
	box.checked = task.checked;
	box.addEventListener('change', () => {
		void cardMutateBody(app, file, content => toggleTaskLine(content, locateScheduleTask(content, task)));
		void refresh();
	});
	row.createSpan({ cls: 'dashboard-pmsec-csec-task-text' + (task.checked ? ' is-done' : ''), text: task.text });
	if (task.due) row.createSpan({ cls: 'dashboard-pmsec-csec-task-due', text: task.due });
}

/** K1 compact badges: the three numbers a kanban card should answer at a
 *  glance (open todos / remaining milestones / files) plus a hairline
 *  progress bar. Counts are cache-driven except the file scan, which rides
 *  the 1s folder memo. */
function renderCompactBadges(
	card: HTMLElement,
	project: PmProject,
	app: App,
	cfg: NonNullable<DashboardColumn['pmConfig']>,
): void {
	const fm = project.frontmatter;
	const openTodos = project.todos.total - project.todos.done;
	const msLeft = project.milestones.total - project.milestones.done;
	const fileCount = cardFileEntries(app, project).length;
	const badges = card.createDiv({ cls: 'dashboard-pmsec-kbadges' });
	const badge = (icon: string, n: string): void => {
		const cell = badges.createSpan({ cls: 'dashboard-pmsec-kbadge' });
		setIcon(cell.createSpan({ cls: 'dashboard-pmsec-kbadge-icon' }), icon);
		cell.createSpan({ cls: 'dashboard-pmsec-kbadge-n', text: n });
	};
	badge('clipboard-list', String(openTodos));
	badge('target', msLeft > 0 ? String(msLeft) : '✓');
	badge('paperclip', String(fileCount));
	void cfg;
	if (project.milestones.total > 0) {
		const bar = card.createDiv({ cls: 'dashboard-pmsec-kbar' });
		bar.createDiv({ cls: 'dashboard-pmsec-kbar-fill' })
			.style.width = `${Math.round(project.milestones.done / project.milestones.total * 100)}%`;
	}
}
