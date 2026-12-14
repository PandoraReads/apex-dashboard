import type { App, CachedMetadata, TFile } from 'obsidian';
import { parse as parseYaml } from 'yaml';
import type { PmConfig, PmFieldSetting, PmStage } from './types';
import { isPathInPipelineRoot, normalizeFolderPath, parseTasks, parseNoteDue, chipColorFor, type PipelineTask, type NoteDue } from './pipeline-model';
import { isUnderExcludedFolder, normalizeExcludeFolders } from './exclude-folders';
import { t } from './i18n';

/**
 * YAML-safe stringification (Rae): frontmatter values may arrive as arrays
 * (multi-value properties) or nested objects; naive String() would render
 * "[object Object]". Scalars pass through, arrays join, objects stringify
 * their own enumerable scalars in insertion order.
 */
export function asText(value: unknown): string {
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (Array.isArray(value)) return value.map(item => asText(item)).filter(Boolean).join(', ');
	if (value && typeof value === 'object') {
		return Object.values(value as Record<string, unknown>).map(item => asText(item)).filter(Boolean).join(', ');
	}
	return '';
}

/**
 * PM section core (DOM-free): collecting project notes, deriving card data
 * from frontmatter + the note's two standard body sections, and the body
 * edit helpers the board modal writes through.
 *
 * A project note is any note under the section root whose frontmatter carries
 * `type: project` (case-insensitive) and not `archived: true` — the pipeline
 * section's strict-matching model, so nothing else in the folder boards by
 * accident. Metadata lives in frontmatter (English keys written, Chinese
 * aliases accepted on read); the body's two `## 里程碑` / `## 待办` sections
 * hold the milestone checklist (completion = the card's delivery progress)
 * and the todo checklist ([due:: …] markers make todos calendar-visible by
 * the existing task-scan conventions, no extra wiring).
 */

/** Progress counts for a checklist section (cache-driven, no file reads). */
export interface PmProgress {
	done: number;
	total: number;
}

export interface PmProject {
	file: TFile;
	frontmatter: Record<string, unknown>;
	milestones: PmProgress;
	todos: PmProgress;
}

/** Frontmatter key aliases: English keys are written, Chinese variants are
 *  accepted on read so hand-authored notes work too. */
const PM_FIELD_ALIASES: Record<string, readonly string[]> = {
	intro: ['intro', '一句话', '一句话介绍'],
	stage: ['stage', '阶段', '当前阶段'],
	status: ['status', '状态', '当前状态'],
	client: ['client', '客户'],
	income: ['income', '收入', '金额'],
	keyDate: ['keyDate', '关键日期'],
	cycleStart: ['cycleStart', '开始日期', '周期开始'],
	cycleEnd: ['cycleEnd', '结束日期', '周期结束'],
	nextStep: ['nextStep', '下一步'],
	deliverables: ['deliverables', '交付物', '交付物摘要'],
	payment: ['payment', '尾款', '合同尾款'],
};

/** Read one project field through its alias family. '' when unset. */
export function pmField(frontmatter: Record<string, unknown>, key: keyof typeof PM_FIELD_ALIASES): string {
	for (const alias of PM_FIELD_ALIASES[key]!) {
		const raw = frontmatter[alias];
		if (raw === undefined || raw === null) continue;
		const value = asText(raw).trim();
		if (value) return value;
	}
	return '';
}

/** Read a custom (free-form key) field straight from frontmatter. '' when
 *  unset — the plain read custom schema fields resolve through. */
export function pmRawField(frontmatter: Record<string, unknown>, key: string): string {
	const raw = frontmatter[key];
	if (raw === undefined || raw === null) return '';
	return asText(raw).trim();
}

// ── Field schema (Rae, 2026-12-01) ─────────────────────────────────────────
// The metadata fields the section renders are user-editable: labels can be
// overridden, built-ins hidden, and custom frontmatter-key fields added
// (config modal → 字段). `cycle` is one schema entry covering the
// cycleStart/cycleEnd pair; `group` stays structural (it drives the grouped
// view) and is not part of the schema.

/** Canonical schema order (config-modal rows, resolvePmFields defaults).
 *  RENDERING order is per-face legacy (see pmFaceFields) — the card grid,
 *  dossier tiles and forms each kept their pre-schema orders, and the config
 *  modal has no reorder affordance, so this list is bookkeeping, not layout. */
export const PM_DEFAULT_FIELD_ORDER = [
	'intro', 'stage', 'status', 'client', 'income', 'cycle', 'keyDate', 'nextStep', 'deliverables', 'payment',
] as const;

export type PmBuiltInField = typeof PM_DEFAULT_FIELD_ORDER[number];

const PM_BUILT_IN_FIELDS = new Set<string>(PM_DEFAULT_FIELD_ORDER);

export function isPmBuiltInField(key: string): key is PmBuiltInField {
	return PM_BUILT_IN_FIELDS.has(key);
}

/** Frontmatter keys a custom schema field must never claim: they belong to
 *  the project model itself. `type` is the section's membership filter
 *  (overwriting it makes the project vanish from the board), `custom` holds
 *  the per-note custom map (a string write would flatten it), the rest are
 *  structural fields with dedicated editors. */
export const PM_RESERVED_FIELD_KEYS = new Set([
	'type', 'group', 'remind', 'custom', 'files', 'cycleStart', 'cycleEnd',
]);

/** One resolved schema entry, ready for renderers. */
export interface PmFieldView {
	key: string;
	/** Effective display label (override or localized default or the key). */
	label: string;
	/** True when `key` is not a built-in (free-form frontmatter key). */
	custom: boolean;
	enabled: boolean;
}

/** Localized default label for a built-in key ('' for unknown keys). */
export function pmFieldDefaultLabel(key: string): string {
	const known: Record<string, string> = {
		intro: t('pm.f.intro'),
		stage: t('pm.f.stage'),
		status: t('pm.f.status'),
		client: t('pm.f.client'),
		income: t('pm.f.income'),
		cycle: t('pm.f.cycle'),
		keyDate: t('pm.f.keyDate'),
		nextStep: t('pm.f.nextStep'),
		deliverables: t('pm.f.deliverables'),
		payment: t('pm.f.payment'),
	};
	return known[key] ?? '';
}

/** Resolve the section's field schema: the configured list, or the default
 *  order when absent. Garbage entries (empty/duplicate keys) drop out; the
 *  config modal is the only writer and validates harder than this. Pure. */
export function resolvePmFields(fields: readonly PmFieldSetting[] | undefined): PmFieldView[] {
	if (!fields || fields.length === 0) {
		return PM_DEFAULT_FIELD_ORDER.map(key => ({
			key,
			label: pmFieldDefaultLabel(key),
			custom: false,
			enabled: true,
		}));
	}
	const seen = new Set<string>();
	const out: PmFieldView[] = [];
	for (const entry of fields) {
		const key = entry.key.trim();
		if (!key || seen.has(key)) continue;
		seen.add(key);
		const custom = !isPmBuiltInField(key);
		out.push({
			key,
			label: (entry.label ?? '').trim() || (custom ? key : pmFieldDefaultLabel(key)),
			custom,
			enabled: entry.enabled !== false,
		});
	}
	return out;
}

/** Only the enabled schema entries (the renderers' view). */
export function enabledPmFields(fields: readonly PmFieldSetting[] | undefined): PmFieldView[] {
	return resolvePmFields(fields).filter(f => f.enabled);
}

/** Is one built-in field enabled under a schema? Default schema: true.
 *  A built-in MISSING from a configured list counts as disabled — the same
 *  rule enabledPmFields applies (the list is the schema's source of truth). */
export function pmFieldEnabled(fields: readonly PmFieldSetting[] | undefined, key: PmBuiltInField): boolean {
	return fields === undefined ? true : fields.some(f => f.key === key && f.enabled !== false);
}

/** Effective label for one built-in field under a schema (the override or
 *  the localized default). Shared by card, board dossier and forms. */
export function pmFieldLabelOr(fields: readonly PmFieldSetting[] | undefined, key: PmBuiltInField): string {
	const entry = fields?.find(f => f.key === key);
	return (entry?.label ?? '').trim() || pmFieldDefaultLabel(key);
}

/** One face's render plan: the built-ins IT renders, in ITS pre-schema
 *  legacy order (gated + relabeled by the schema), then the enabled custom
 *  fields in schema order. The schema controls ENABLEMENT and LABELS;
 *  ordering stays a per-face design constant — the config modal exposes no
 *  reorder, so a configured section renders exactly like the default one
 *  minus its hidden fields. */
export function pmFaceFields(
	fields: readonly PmFieldSetting[] | undefined,
	faceOrder: readonly PmBuiltInField[],
): PmFieldView[] {
	const builtIns = faceOrder
		.filter(key => pmFieldEnabled(fields, key))
		.map(key => ({ key, label: pmFieldLabelOr(fields, key), custom: false, enabled: true }));
	const customs = resolvePmFields(fields).filter(view => view.custom && view.enabled);
	return [...builtIns, ...customs];
}

/** Validate a custom field key: a safe single-line frontmatter key that
 *  claims nothing the project model already owns. */
export function isValidPmCustomFieldKey(key: string): boolean {
	const k = key.trim();
	return /^[A-Za-z0-9_-]{1,40}$/.test(k) && !PM_RESERVED_FIELD_KEYS.has(k);
}

/** Numeric income through the alias family (NaN-guarded). */
export function pmIncome(frontmatter: Record<string, unknown>): number {
	const raw = pmField(frontmatter, 'income');
	if (!raw) return 0;
	const value = Number(raw.replace(/[¥$,，\s]/g, ''));
	return Number.isFinite(value) ? value : 0;
}

/** The project's key date (`YYYY-MM-DD[ HH:MM]` + remind opt-in), parsed from
 *  the keyDate alias family — same value shape as the pipeline note due. */
export function pmKeyDate(frontmatter: Record<string, unknown>): (NoteDue & { remind: boolean }) | null {
	for (const alias of PM_FIELD_ALIASES.keyDate!) {
		const raw = frontmatter[alias];
		if (raw === undefined || raw === null) continue;
		const probe: Record<string, unknown> = { due: raw, remind: frontmatter['remind'] };
		const parsed = parseNoteDue(probe);
		if (parsed) return parsed;
	}
	return null;
}

export function isKeyDateOverdue(due: NoteDue, now = new Date()): boolean {
	const time = due.time ?? '09:00';
	const [h, m] = time.split(':').map(Number);
	const dueAt = new Date(`${due.date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`);
	return Number.isNaN(dueAt.getTime()) ? false : dueAt.getTime() <= now.getTime();
}

/** Days-until badge text for a key date: "3 天后" / "已逾期 2 天" (day
 *  granularity, absolute value — the countdown a PM scans for). */
export function keyDateCountdown(due: NoteDue, now = new Date()): { text: string; overdue: boolean } | null {
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const target = new Date(`${due.date}T00:00:00`);
	if (Number.isNaN(target.getTime())) return null;
	const days = Math.round((target.getTime() - today.getTime()) / 86_400_000);
	if (days === 0) return { text: t('pm.today'), overdue: false };
	if (days < 0) return { text: t('pm.daysOverdue', { n: -days }), overdue: true };
	return { text: t('pm.daysLeft', { n: days }), overdue: false };
}

/** `MM.DD – MM.DD` (+ total days) for the cycle chips; '' when unset. */
export function pmCycleText(frontmatter: Record<string, unknown>): string {
	const start = pmField(frontmatter, 'cycleStart').slice(0, 10);
	const end = pmField(frontmatter, 'cycleEnd').slice(0, 10);
	const fmt = (iso: string): string => (iso.length === 10 ? `${iso.slice(5, 7)}.${iso.slice(8, 10)}` : '');
	if (!start && !end) return '';
	const startAt = start ? new Date(`${start}T00:00:00`) : null;
	const endAt = end ? new Date(`${end}T00:00:00`) : null;
	let days = '';
	if (startAt && endAt && !Number.isNaN(startAt.getTime()) && !Number.isNaN(endAt.getTime())) {
		days = ` · ${Math.round((endAt.getTime() - startAt.getTime()) / 86_400_000) + 1}d`;
	}
	return `${fmt(start) || '—'} – ${fmt(end) || '—'}${days}`;
}

/** Badge color for a stage: its configured color, else the deterministic
 *  chip ramp. */
export function pmStageColor(stages: readonly PmStage[], label: string): string {
	return stages.find(stage => stage.label === label)?.color || chipColorFor(label || '?');
}

const MILESTONE_HEADING_RE = /^(里程碑|milestones?)$/i;
const TODO_HEADING_RE = /^(待办|todos?|任务)$/i;

/** Cache-driven section progress: checkbox items assigned to the last
 *  level-2 heading above them (## 里程碑 / ## 待办). No file reads — the
 *  metadata cache already knows item positions and checked states. */
function sectionProgress(cache: CachedMetadata, headingRe: RegExp): PmProgress {
	const headings = (cache.headings ?? []).filter(h => h.level === 2);
	if (headings.length === 0) return { done: 0, total: 0 };
	let done = 0;
	let total = 0;
	for (const item of cache.listItems ?? []) {
		if (item.task === undefined) continue;
		const line = item.position.start.line;
		let section: string | null = null;
		for (const heading of headings) {
			if (heading.position.start.line < line) section = heading.heading;
			else break;
		}
		if (!section || !headingRe.test(section.trim())) continue;
		total += 1;
		if (item.task !== ' ') done += 1;
	}
	return { done, total };
}

/** Shared scan body: type:project notes under any of `roots`, split by the
 *  archived flag. Cache-driven, no file reads. */
function scanPmProjects(app: App, roots: readonly string[], excludes: readonly string[], wantArchived: boolean): PmProject[] {
	const projects: PmProject[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		if (!roots.some(root => isPathInPipelineRoot(file.path, root))) continue;
		if (isUnderExcludedFolder(file.path, excludes)) continue;
		const cache = app.metadataCache.getFileCache(file);
		const frontmatter = cache?.frontmatter;
		if (!frontmatter) continue;
		if (String(frontmatter['type'] ?? '').trim().toLowerCase() !== 'project') continue;
		if ((frontmatter['archived'] === true) !== wantArchived) continue;
		projects.push({
			file,
			frontmatter,
			milestones: sectionProgress(cache, MILESTONE_HEADING_RE),
			todos: sectionProgress(cache, TODO_HEADING_RE),
		});
	}
	return projects;
}

/** Collect the section's live projects. Order: configured stage order first
 *  (unknown stages last), then key date ascending. */
export function collectPmProjects(app: App, config: PmConfig): PmProject[] {
	const root = normalizeFolderPath(config.rootFolder ?? '');
	if (!root) return [];
	const excludes = normalizeExcludeFolders(config.excludeFolders ?? []);
	const projects = scanPmProjects(app, [root], excludes, false);
	const stageOrder = new Map(config.stages.map((stage, index) => [stage.label, index]));
	projects.sort((a, b) => {
		const stageA = stageOrder.get(pmField(a.frontmatter, 'stage')) ?? Number.MAX_SAFE_INTEGER;
		const stageB = stageOrder.get(pmField(b.frontmatter, 'stage')) ?? Number.MAX_SAFE_INTEGER;
		if (stageA !== stageB) return stageA - stageB;
		const dateA = pmField(a.frontmatter, 'keyDate').slice(0, 10);
		const dateB = pmField(b.frontmatter, 'keyDate').slice(0, 10);
		return dateA.localeCompare(dateB);
	});
	return projects;
}


/** Section sort modes beyond the default stage order. */
export type PmSortMode = 'name' | 'milestone' | 'keyDate';

/** Re-sort a collected project list (the collect default is stage→keyDate;
 *  the drag order rides on top of THAT default only). Pure. */
export function sortPmProjects(projects: readonly PmProject[], mode: PmSortMode | undefined): PmProject[] {
	if (!mode) return [...projects];
	const out = [...projects];
	if (mode === 'name') {
		out.sort((a, b) => a.file.basename.localeCompare(b.file.basename));
	} else if (mode === 'milestone') {
		const ratio = (p: PmProject): number => p.milestones.total > 0 ? p.milestones.done / p.milestones.total : -1;
		out.sort((a, b) => ratio(b) - ratio(a) || b.milestones.total - a.milestones.total);
	} else {
		const dateOf = (p: PmProject): string => pmField(p.frontmatter, 'keyDate').slice(0, 10);
		out.sort((a, b) => {
			const da = dateOf(a), db = dateOf(b);
			if (!da && !db) return 0;
			if (!da) return 1;
			if (!db) return -1;
			return da.localeCompare(db);
		});
	}
	return out;
}

/** Group key for the grouped view: the frontmatter `group` field, '' for the
 *  ungrouped bucket. */
export function pmGroupName(frontmatter: Record<string, unknown>): string {
	return asText(frontmatter['group'] ?? frontmatter['分组']).trim();
}

/** Apply the manual drag order on top of the stage→keyDate sort: known
 *  paths take their saved slots, unknown projects keep the incoming sort
 *  and append after the ordered ones (stable). Pure — tests drive it
 *  directly; an empty/absent order is a no-op. */
export function orderPmProjects(projects: readonly PmProject[], order: readonly string[] | undefined): PmProject[] {
	if (!order || order.length === 0) return [...projects];
	const rank = new Map(order.map((path, index) => [path, index]));
	const known: PmProject[] = [];
	const unknown: PmProject[] = [];
	for (const project of projects) {
		if (rank.has(project.file.path)) known.push(project);
		else unknown.push(project);
	}
	known.sort((a, b) => (rank.get(a.file.path) ?? 0) - (rank.get(b.file.path) ?? 0));
	return [...known, ...unknown];
}

/** Archived projects: scanned across BOTH the root and the archive folder
 *  (archiving may move the note outside the root), newest-touched first.
 *  Their full panel (overview, milestones, todos) stays readable/editable
 *  through the board modal — the flag only removes them from the live
 *  board. */
export function collectArchivedPmProjects(app: App, config: PmConfig): PmProject[] {
	const roots = [config.rootFolder ?? '', config.archiveFolder ?? '']
		.map(folder => normalizeFolderPath(folder))
		.filter(Boolean);
	if (roots.length === 0) return [];
	const excludes = normalizeExcludeFolders(config.excludeFolders ?? []);
	const projects = scanPmProjects(app, roots, excludes, true);
	projects.sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);
	return projects;
}

/** Sum of non-archived project incomes (the header pill). */
export function sumIncome(projects: readonly PmProject[]): number {
	return projects.reduce((sum, project) => sum + pmIncome(project.frontmatter), 0);
}

/** The note's linked files: frontmatter `files` as a YAML list (or a
 *  legacy comma string) of vault paths. Linking never moves or copies the
 *  file — it is a reference the board resolves and opens. */
export function pmLinkedFiles(frontmatter: Record<string, unknown>): string[] {
	const raw = frontmatter['files'];
	if (Array.isArray(raw)) {
		return raw.map(v => String(v).trim()).filter(Boolean);
	}
	if (typeof raw === 'string' && raw.trim()) {
		return raw.split(/[,，]/).map(v => v.trim()).filter(Boolean);
	}
	return [];
}

/** User-added custom info entries: frontmatter `custom` as a name→value
 *  map (insertion-ordered — the file's YAML order is the display order).
 *  Values are stringified so numbers/dates typed by hand still render. */
export function pmCustomFields(frontmatter: Record<string, unknown>): Array<{ key: string; value: string }> {
	const raw = frontmatter['custom'];
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
	return Object.entries(raw as Record<string, unknown>)
		.filter(([, value]) => value !== undefined && value !== null && asText(value).trim() !== '')
		.map(([key, value]) => ({ key, value: asText(value).trim() }));
}

/** The per-project work-note folder: `<root>/<project name>/`. The main
 *  note sits BESIDE its folder (pipeline stage-folder convention) — the
 *  scan never depends on the folder, it only holds work notes. */
export function projectFolder(rootFolder: string, projectTitle: string): string {
	return `${normalizeFolderPath(rootFolder)}/${projectTitle.trim().replace(/[/\\?%*:|"<>.]/g, '-')}`;
}

/**
 * The project card's REAL folder (Rae's layout: the card lives INSIDE its
 * project folder, e.g. `10_项目/项目-204 LME/204 LME 项目卡.md`). The old
 * name-derived `<root>/<card name>/` guess never matched a folder like that,
 * which is why auto-discovery stayed empty. The card's parent folder is the
 * ground truth; the root-derived fallback only covers cards sitting directly
 * in the root.
 */
export function projectCardFolder(card: TFile, rootFolder: string): string {
	if (card.parent?.path) return card.parent.path;
	return projectFolder(rootFolder, card.basename);
}

/** Directory segments never scanned for project files (infra / junk). */
const PM_FOLDER_EXCLUDES = new Set([
	'.trash', '.git', 'node_modules', '.dashboard-backup',
	'.smart-env', '.venv', '__pycache__', 'dist', 'build',
]);

export function isExcludedPmSegment(path: string): boolean {
	return path.split('/').some(segment => PM_FOLDER_EXCLUDES.has(segment));
}

/**
 * Every vault file under a project folder — ALL formats (md, docx, pdf,
 * csv, mp4, xmind, …; Rae: 相关文件要能关联全部格式). Vault-index driven:
 * getFiles() + a path-prefix test, no TFolder recursion, so a 2k-file
 * project folder costs a few ms of string ops.
 */
export function projectFolderFiles(app: App, card: TFile): TFile[] {
	const folder = projectCardFolder(card, '');
	if (!folder) return [];
	// Obsidian's config folder is user-configurable (Vault#configDir), never
	// assume the literal '.obsidian'.
	const configDir = `${app.vault.configDir}/`;
	return app.vault.getFiles()
		.filter(f => f.path.startsWith(`${folder}/`) && f.path !== card.path
			&& !isExcludedPmSegment(f.path) && !f.path.startsWith(configDir))
		.sort((a, b) => b.stat.mtime - a.stat.mtime);
}

/**
 * Cached variant for per-card badges (kanban renders up to ~20 cards per
 * keystroke-driven re-render; a 1s TTL memo keeps that at one scan per
 * folder per render burst instead of one per card).
 */
const folderFilesMemo = new Map<string, { ts: number; files: TFile[] }>();
const FOLDER_FILES_TTL_MS = 1000;

export function projectFolderFilesCached(app: App, card: TFile, now = Date.now()): TFile[] {
	const folder = projectCardFolder(card, '');
	if (!folder) return [];
	const memo = folderFilesMemo.get(folder);
	if (memo && now - memo.ts < FOLDER_FILES_TTL_MS) return memo.files;
	const files = projectFolderFiles(app, card);
	folderFilesMemo.set(folder, { ts: now, files });
	return files;
}

// ── Body section editing (content-driven; the board modal reads once) ──────

export interface PmBodySections {
	milestones: PipelineTask[];
	todos: PipelineTask[];
}

/** Parse a note's leading `---` YAML frontmatter into a record. Returns {} for
 *  no frontmatter or a malformed block (the board's fields then read empty).
 *  The board re-reads the file after every write, so parsing straight from the
 *  fresh content avoids the metadata cache's async-update window after
 *  processFrontMatter (a stale cache rendered stale file links). */
export function parseNoteFrontmatter(content: string): Record<string, unknown> {
	const text = content.replace(/^\uFEFF/, '');
	if (!text.startsWith('---')) return {};
	const end = text.indexOf('\n---', 3);
	if (end < 0) return {};
	try {
		const doc = parseYaml(text.slice(4, end)) as Record<string, unknown> | null;
		return doc && typeof doc === 'object' ? doc : {};
	} catch {
		return {};
	}
}

/** Split a note's checkbox tasks into the two standard sections. Line-keyed
 *  (PipelineTask.line) so toggles can use pipeline-model's toggleTaskLine. */
export function parseProjectBody(content: string): PmBodySections {
	const milestones: PipelineTask[] = [];
	const todos: PipelineTask[] = [];
	const lines = content.split('\n');
	let current: 'milestone' | 'todo' | null = null;
	let fence: string | null = null;
	for (let i = 0; i < lines.length; i++) {
		const marker = lines[i]!.match(/^\s*(`{3,}|~{3,})/);
		if (marker) { if (!fence) fence = marker[1]![0]!; else if (fence === marker[1]![0]) fence = null; continue; }
		if (fence) continue;
		const headingMatch = lines[i]!.match(/^##\s+(.*)$/);
		if (headingMatch) {
			const title = headingMatch[1]!.trim();
			if (MILESTONE_HEADING_RE.test(title)) current = 'milestone';
			else if (TODO_HEADING_RE.test(title)) current = 'todo';
			else current = null;
			continue;
		}
		if (!current) continue;
		const parsed = parseTasks(lines[i]!);
		if (parsed[0]) {
			const task = { ...parsed[0], line: i };
			(current === 'milestone' ? milestones : todos).push(task);
		}
	}
	return { milestones, todos };
}

/** Insert `- [ ] text` at the end of a section (creating the section at the
 *  document end when missing). Text goes in verbatim — todos may carry
 *  [due:: …] markers for calendar visibility. Returns the new content. */
export function insertProjectTask(content: string, section: 'milestone' | 'todo', text: string): string {
	const headingTitle = section === 'milestone' ? '## 里程碑' : '## 待办';
	const headingRe = section === 'milestone' ? MILESTONE_HEADING_RE : TODO_HEADING_RE;
	const clean = text.trim();
	if (!clean) return content;
	const lines = content.split('\n');
	let insertAt = -1;
	let inSection = false;
	let fence: string | null = null;
	for (let i = 0; i < lines.length; i++) {
		const marker = lines[i]!.match(/^\s*(`{3,}|~{3,})/);
		if (marker) { if (!fence) fence = marker[1]![0]!; else if (fence === marker[1]![0]) fence = null; continue; }
		if (fence) continue;
		const headingMatch = lines[i]!.match(/^##\s+(.*)$/);
		if (headingMatch) {
			if (inSection) {
				insertAt = i;
				break;
			}
			inSection = headingRe.test(headingMatch[1]!.trim());
		} else if (inSection && /^(\s*)- \[( |x|X)\] /.test(lines[i]!)) {
			insertAt = i + 1;
		}
	}
	if (!inSection && insertAt === -1) {
		const next = [...lines];
		while (next.length > 0 && next[next.length - 1]!.trim() === '') next.pop();
		if (next.length > 0) next.push('');
		next.push(headingTitle, `- [ ] ${clean} ^apex-${crypto.randomUUID()}`);
		return next.join('\n');
	}
	if (insertAt === -1) insertAt = lines.length;
	const next = [...lines.slice(0, insertAt), `- [ ] ${clean} ^apex-${crypto.randomUUID()}`, ...lines.slice(insertAt)];
	return next.join('\n');
}

/** Remove one task line (0-based). Returns the content unchanged when the
 *  line is no longer a task. */
export function removeProjectTask(content: string, line: number): string {
	const lines = content.split('\n');
	const target = lines[line];
	if (!target || !/^(\s*)- \[( |x|X)\] /.test(target)) return content;
	const next = lines.filter((_, index) => index !== line);
	return next.join('\n');
}

/** Rewrite one task line's visible text, keeping its checkbox state and any
 *  [due:: …]/[scheduled:: …]/[start:: …] marker verbatim (the marker rides
 *  the line, not the text — the board edits what it displays). Returns the
 *  content unchanged when the line is no longer a task or the text is
 *  blank. */
export function renameProjectTask(content: string, line: number, text: string): string {
	const clean = text.trim();
	const lines = content.split('\n');
	const match = lines[line]?.match(/^(\s*)- \[( |x|X)\] (.*)$/);
	if (!match || !clean) return content;
	const markers = [...match[3]!.matchAll(/\[(?:due|scheduled|start|end|group)::\s*[^\]]*\]/gi)].map(m => m[0]);
	const id = match[3]!.match(/\s+\^[A-Za-z0-9-]+\s*$/)?.[0].trim();
	const suffix = [...markers, ...(id ? [id] : [])].join(' ');
	lines[line] = `${match[1]!}- [${match[2]!}] ${clean}${suffix ? ` ${suffix}` : ''}`;
	return lines.join('\n');
}

/** Rewrite a section's task lines into a new order. `orderedLines` lists the
 *  ORIGINAL line numbers in the desired order (drag release reads the DOM).
 *  Task contents land in the section's line slots in document order, so
 *  interleaved non-task lines (blank lines, notes) stay anchored. Pure;
 *  invalid or duplicate line numbers return the content unchanged. */
export function reorderProjectTasks(content: string, orderedLines: readonly number[]): string {
	const lines = content.split('\n');
	const isTask = (index: number): boolean => /^(\s*)- \[( |x|X)\] /.test(lines[index] ?? '');
	const unique = new Set(orderedLines);
	if (orderedLines.length === 0 || unique.size !== orderedLines.length) return content;
	if (!orderedLines.every(line => isTask(line))) return content;
	const slots = [...orderedLines].sort((a, b) => a - b);
	const original = [...lines];
	for (let i = 0; i < slots.length; i++) {
		lines[slots[i]!] = original[orderedLines[i]!]!;
	}
	return lines.join('\n');
}

/** The standard two-section body written on project creation. */
export function projectBodyTemplate(milestones: readonly string[]): string {
	const parts = ['## 里程碑'];
	for (const name of milestones) {
		const clean = name.trim();
		if (clean) parts.push(`- [ ] ${clean}`);
	}
	parts.push('', '## 待办');
	return parts.join('\n');
}
