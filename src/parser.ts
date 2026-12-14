import { appendChild, getTaskByPath } from './task-tree';
import type {
	BannerData,
	BannerLeftStat,
	BannerCenterStat,
	BannerRightStat,
	BannerStatsConfig,
	CardType,
	CardSize,
	DashboardCard,
	DashboardColumn,
	DashboardData,
	DashboardLayoutMode,
	QuickAction,
	TaskItem,
	DocNode,
	WeatherConfig,
	TrackerConfig,
	LibraryConfig,
	WereadConfig,
	TickTickConfig,
	DataviewConfig,
	WebEmbedConfig,
	RssConfig,
	RssFeedSource,
	PipelineConfig,
	PipelineStage,
	PipelineSkill,
	PipelineAction,
	SkillsSectionConfig,
	PmConfig,
	StickyConfig,
	PmStage,
	PmFieldSetting,
	PmSkill,
	SkillCreateConfig,
	SkillSectionGroup,
	SkillCardButton,
	AgentTarget,
	CountdownConfig,
	ImmersiveItem,
} from './types';
import { parse as parseYaml } from 'yaml';
import { t } from './i18n';
import { PM_DEFAULT_FIELD_ORDER, isPmBuiltInField, isValidPmCustomFieldKey } from './pm-model';
import { parseFocalPoint, formatFocalPoint, isCenterFocal } from './focal-point-picker';
import { normalizeColumnPairs } from './column-pairs';
import { clampSpanW, clampSpanH, migrateLegacyHeight } from './immersive-grid';

const KNOWN_METADATA_KEYS = new Set(['id', 'link', 'progress', 'due', 'streak', 'type', 'color', 'cover', 'coverPos', 'width', 'size', 'lat', 'lon', 'city', 'track', 'days', 'cols', 'rows', 'gcol', 'grow', 'noteStyle']);
// 'notes', 'memo' and 'todo' are retired standalone section types: they parse
// (old dashboard files still carry `type: notes|memo|todo`) but immediately
// migrate in parseColumns (notes -> projects + showCover:false, memo/todo ->
// sticky), so they never survive a load.
const SECTION_TYPES = new Set(['memo', 'todo', 'projects', 'notes', 'dashboard', 'library', 'folder', 'images', 'videos', 'alltasks', 'calendar', 'dataview', 'weread', 'ticktick', 'sticky', 'web', 'rss', 'pipeline', 'skills', 'pm']);

// Card colors are persisted without the leading '#' (see serialize) so Obsidian
// does not register them as tags. Restore the '#' here; legacy '#xxxxxx' values
// are still accepted.
function normalizeHexColor(value?: string): string {
	if (!value) return '';
	const trimmed = value.trim();
	return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

// The plugin's own reminder marker, appended at line end. Time part optional
// (mirrors alltasks-scan's REMINDER_REGEX) so a date-only ⏰ written elsewhere
// still parses here instead of leaking raw into the card text.
const REMINDER_REGEX = /\s*⏰\s*(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?\s*$/;
// Tasks-plugin emoji dates, anywhere in the text (same shape as the calendar
// scanner's CALENDAR_REGEX / SCHEDULED_EMOJI_REGEX) — card and calendar must
// agree on what a marker is, wherever in the line it was written.
const DUE_EMOJI_REGEX = /\s*📅\s*(\d{4}-\d{2}-\d{2})/;
const SCHEDULED_EMOJI_REGEX = /\s*⏳\s*(\d{4}-\d{2}-\d{2})/;
const COLLAPSED_REGEX = /\s*<!--collapsed-->\s*$/;
// Task text is a single markdown list item (`- [ ] …`), so a literal newline
// would break the line and its remainder would re-parse as card body. Encode
// an in-text line break as the return-symbol glyph (the ⏰ reminder marker is
// the same "meaningful glyph" convention) so multi-line task text survives the
// markdown round-trip.
const TASK_NEWLINE_ESCAPE = '⏎';
// Doc lines are `- [[path]]` / `[[path]]` (optionally indented for nesting).
// The path may itself contain single brackets (z-library books carry `[美]`
// etc.), so a lone `]` is allowed — the link only terminates on `]]`. Paths
// ending IN a bracket (`book].pdf`) still can't round-trip, matching the
// Obsidian core wikilink parser, which also stops at the first `]]`.
const DOC_LINE_REGEX = /^(\s*)(?:- )?\[\[((?:[^\]\n]|\](?!\]))+?)]](\s*<!--collapsed-->\s*)?$/;

const DEFAULT_BANNER: BannerData = {
	quote: 'The mind is everything. What you think you become.',
	author: 'Buddha',
	// Didot (cross-platform stack, same value the font dropdown stores) as the
	// out-of-box quote face — matches the author's own vault.
	quoteFont: 'Didot,"Bodoni MT",Georgia,serif',
	image: 'https://images.pexels.com/photos/2307638/pexels-photo-2307638.jpeg',
	images: [
		'https://images.pexels.com/photos/2307638/pexels-photo-2307638.jpeg',
		'https://images.pexels.com/photos/10664504/pexels-photo-10664504.jpeg',
	],
};

const DEFAULT_COLUMNS = [
	{ name: '便利贴', color: '#f59e0b', sectionType: 'sticky' },
	{ name: 'Projects', color: '#10b981', sectionType: 'projects' },
	{ name: 'Library', color: '#8b5cf6', sectionType: 'projects' },
];

export function parse(markdown: string): DashboardData {
	const { frontmatter, body } = splitFrontmatter(markdown);
	const banner = parseBanner(frontmatter);
	const quickActions = parseQuickActions(frontmatter);
	const quickActionOrder = parseQuickActionOrder(frontmatter);
	const columnDefs = parseColumnDefs(frontmatter);
	const columns = parseColumns(body, columnDefs);

	const legacyImmersiveBackground = banner.images?.[0] ?? banner.image ?? '';
	const immersiveBackground = typeof frontmatter.immersiveBackground === 'string'
		? frontmatter.immersiveBackground
		: legacyImmersiveBackground;
	const data: DashboardData = { banner, quickActions, columns, immersiveBackground };
	if (typeof frontmatter.immersiveClockColor === 'string') data.immersiveClockColor = frontmatter.immersiveClockColor;
	if (typeof frontmatter.immersiveClockFont === 'string') data.immersiveClockFont = frontmatter.immersiveClockFont;
	const layout = parseLayoutField(frontmatter);
	if (layout) data.layout = layout;
	if (quickActionOrder) data.quickActionOrder = quickActionOrder;
	const hiddenPresets = parseHiddenPresets(frontmatter);
	if (hiddenPresets) data.hiddenPresets = hiddenPresets;
	const immersive = parseImmersiveItems(frontmatter);
	if (immersive) data.immersive = immersive;
	if (frontmatter.immersiveEditable === false) data.immersiveEditable = false;
	return data;
}

const KNOWN_LAYOUTS = new Set<string>(['side', 'stacked', 'immersive']);

/** This workspace's layout override; absent/unknown → undefined (the global
 *  settings default rules — the upgrade path for pre-per-workspace boards). */
function parseLayoutField(fm: Record<string, unknown>): DashboardLayoutMode | undefined {
	const raw = fm.layout;
	if (typeof raw === 'string' && KNOWN_LAYOUTS.has(raw)) return raw as DashboardLayoutMode;
	return undefined;
}

export function serialize(data: DashboardData): string {
	const lines: string[] = [];

	lines.push('---');
	lines.push('dashboard: true');

	// This workspace's layout override — only written when set (absent means
	// the global default, which keeps legacy files byte-stable).
	if (data.layout) {
		lines.push(`layout: ${data.layout}`);
	}

	lines.push('banner:');
	lines.push(`  quote: "${escapeYamlString(data.banner.quote)}"`);
	lines.push(`  author: "${escapeYamlString(data.banner.author)}"`);
	if (data.banner.image) {
		lines.push(`  image: "${data.banner.image}"`);
	}
	if (data.banner.quoteColor) {
		lines.push(`  quoteColor: "${data.banner.quoteColor}"`);
	}
	if (data.banner.quoteFont) {
		lines.push(`  quoteFont: "${escapeYamlString(data.banner.quoteFont)}"`);
	}
	if (data.banner.quotes && data.banner.quotes.length > 0) {
		lines.push('  quotes:');
		for (const q of data.banner.quotes) {
			lines.push(`    - quote: "${escapeYamlString(q.quote)}"`);
			lines.push(`      author: "${escapeYamlString(q.author)}"`);
		}
	}
	if (data.banner.images && data.banner.images.length > 0) {
		lines.push('  images:');
		for (const img of data.banner.images) {
			lines.push(`    - "${escapeYamlString(img)}"`);
		}
	}
	// Per-image focal points, keyed by image path (see BannerData.imagePos).
	// Center entries are pruned like the card coverPos line — the whole map
	// drops when nothing non-center remains.
	if (data.banner.imagePos) {
		const entries = Object.entries(data.banner.imagePos).filter(([, pos]) => !isCenterFocal(pos));
		if (entries.length > 0) {
			lines.push('  imagePos:');
			for (const [path, pos] of entries) {
				lines.push(`    "${escapeYamlString(path)}": "${formatFocalPoint(pos)}"`);
			}
		}
	}
	if (data.banner.mode === 'stats') {
		lines.push('  mode: stats');
	}
	if (data.banner.statsConfig) {
		lines.push('  statsConfig:');
		const sc = data.banner.statsConfig;
		if (sc.dailyFolder) lines.push(`    dailyFolder: "${escapeYamlString(sc.dailyFolder)}"`);
		if (sc.dailyFormat) lines.push(`    dailyFormat: "${escapeYamlString(sc.dailyFormat)}"`);
		if (typeof sc.streakFromDaily === 'boolean') lines.push(`    streakFromDaily: ${sc.streakFromDaily}`);
		if (sc.excludeFolders && sc.excludeFolders.length > 0) {
			lines.push('    excludeFolders:');
			for (const folder of sc.excludeFolders) lines.push(`      - "${escapeYamlString(folder)}"`);
		}
		if (sc.accent) lines.push(`    accent: "${sc.accent}"`); // quoted: '#' starts a YAML comment
		if (sc.blur !== undefined) lines.push(`    blur: ${sc.blur}`);
		if (sc.darkness !== undefined) lines.push(`    darkness: ${sc.darkness}`);
		if (sc.showDetails !== undefined) lines.push(`    showDetails: ${sc.showDetails}`);
		if (sc.showLeft !== undefined) lines.push(`    showLeft: ${sc.showLeft}`);
		if (sc.showCenter !== undefined) lines.push(`    showCenter: ${sc.showCenter}`);
		if (sc.showRight !== undefined) lines.push(`    showRight: ${sc.showRight}`);
		if (sc.leftStat) lines.push(`    leftStat: ${sc.leftStat}`);
		if (sc.centerStat) lines.push(`    centerStat: ${sc.centerStat}`);
		if (sc.heatmapSource) lines.push(`    heatmapSource: ${sc.heatmapSource}`);
		if (sc.heatmapHabitId) lines.push(`    heatmapHabitId: "${escapeYamlString(sc.heatmapHabitId)}"`);
		if (sc.rightStats && sc.rightStats.length > 0) {
			lines.push('    rightStats:');
			for (const rs of sc.rightStats) lines.push(`      - ${rs}`);
		}
	}

	if (data.quickActions.length > 0) {
		lines.push('quickActions:');
		for (const action of data.quickActions) {
			lines.push(`  - name: "${escapeYamlString(action.name)}"`);
			lines.push(`    icon: "${escapeYamlString(action.icon)}"`);
			lines.push(`    type: ${action.type}`);
			lines.push(`    target: "${escapeYamlString(action.target)}"`);
		}
	}

	if (data.quickActionOrder && data.quickActionOrder.length > 0) {
		lines.push('quickActionOrder:');
		for (const key of data.quickActionOrder) {
			lines.push(`  - "${escapeYamlString(key)}"`);
		}
	}

	if (data.hiddenPresets && data.hiddenPresets.length > 0) {
		lines.push('hiddenPresets:');
		for (const key of data.hiddenPresets) {
			lines.push(`  - "${escapeYamlString(key)}"`);
		}
	}

	// Immersive-layout arrangement: ordered tiles, coordinates derived by the
	// packer at render time. ids are quoted — section names may contain ':'.
	// The height field is `cap` (fine 10px rows, content-fit build): the name
	// IS the version marker — legacy `h` entries (coarse 92px rows from the
	// first private build) migrate once at parse and never come back, so a
	// small cap can never be re-inflated by a later load.
	if (data.immersiveEditable === false) lines.push('immersiveEditable: false');
	if (data.immersiveBackground !== undefined) lines.push(`immersiveBackground: "${escapeYamlString(data.immersiveBackground)}"`);
	if (data.immersiveClockColor) lines.push(`immersiveClockColor: "${escapeYamlString(data.immersiveClockColor)}"`);
	if (data.immersiveClockFont) lines.push(`immersiveClockFont: "${escapeYamlString(data.immersiveClockFont)}"`);
	if (data.immersive && data.immersive.length > 0) {
		lines.push('immersive:');
		for (const tile of data.immersive) {
			lines.push(`  - id: "${escapeYamlString(tile.id)}"`);
			lines.push(`    w: ${clampSpanW(tile.w)}`);
			lines.push(`    cap: ${clampSpanH(tile.h)}`);
			if (tile.fixed) lines.push('    fixed: true');
			if (typeof tile.x === 'number' && typeof tile.y === 'number') {
				lines.push(`    x: ${Math.max(0, Math.round(tile.x))}`);
				lines.push(`    y: ${Math.max(0, Math.round(tile.y))}`);
			}
		}
	}

	lines.push('columns:');
	for (const col of data.columns) {
		lines.push(`  - name: ${col.name}`);
		lines.push(`    color: "${col.color}"`);
		if (col.sectionType) {
			lines.push(`    type: ${col.sectionType}`);
		}
		// Only the cover opt-out is persisted (true is the default).
		if (col.showCover === false) {
			lines.push(`    showCover: false`);
		}
		if (col.libraryConfig) {
			lines.push('    library:');
			const lc = col.libraryConfig;
			lines.push(`      viewMode: ${lc.viewMode}`);
			lines.push(`      sortBy: "${lc.sortBy}"`);
			lines.push(`      sortDesc: ${lc.sortDesc}`);
			if (lc.folders && lc.folders.length > 0) {
				lines.push('      folders:');
				for (const f of lc.folders) {
					lines.push(`        - "${escapeYamlString(f)}"`);
				}
			}
			if (lc.folderFilter && lc.folderFilter.length > 0) {
				lines.push('      folderFilter:');
				for (const f of lc.folderFilter) {
					lines.push(`        - "${escapeYamlString(f)}"`);
				}
			}
			if (lc.excludeFolders && lc.excludeFolders.length > 0) {
				lines.push('      excludeFolders:');
				for (const f of lc.excludeFolders) {
					lines.push(`        - "${escapeYamlString(f)}"`);
				}
			}
			if (lc.includeFolders && lc.includeFolders.length > 0) {
				lines.push('      includeFolders:');
				for (const f of lc.includeFolders) {
					lines.push(`        - "${escapeYamlString(f)}"`);
				}
			}
			// Multi-template list (the authoritative form). The first entry also
			// lands in the legacy single `templatePath` key so pre-multi-template
			// plugin versions reading this file keep a working template.
			if (lc.templatePaths && lc.templatePaths.length > 0) {
				lines.push('      templatePaths:');
				for (const tpl of lc.templatePaths) {
					lines.push(`        - "${escapeYamlString(tpl)}"`);
				}
				lines.push(`      templatePath: "${escapeYamlString(lc.templatePaths[0]!)}"`);
			} else if (lc.templatePath) {
				lines.push(`      templatePath: "${escapeYamlString(lc.templatePath)}"`);
			}
			if (lc.taskGroupBy) {
				lines.push(`      taskGroupBy: ${lc.taskGroupBy}`);
			}
			if (lc.kanbanGroupBy) {
				lines.push(`      kanbanGroupBy: "${escapeYamlString(lc.kanbanGroupBy)}"`);
			}
			// 'property' is the default group mode — only persist the opt-in.
			if (lc.groupMode === 'folder') {
				lines.push(`      groupMode: folder`);
			}
			// 'none'/undefined is the default view grouping — only persist the opt-ins.
			if (lc.viewGroupMode === 'folder' || lc.viewGroupMode === 'property') {
				lines.push(`      viewGroupMode: ${lc.viewGroupMode}`);
				if (lc.viewGroupMode === 'property' && lc.viewGroupBy) {
					lines.push(`      viewGroupBy: "${escapeYamlString(lc.viewGroupBy)}"`);
				}
			}
			if (lc.kanbanShowCovers) {
				lines.push(`      kanbanShowCovers: true`);
			}
			if (lc.pageSize) {
				lines.push(`      pageSize: ${lc.pageSize}`);
			}
			if (lc.showProperties === false) {
				lines.push(`      showProperties: false`);
			}
			if (lc.propertyLimit != null) {
				lines.push(`      propertyLimit: ${lc.propertyLimit}`);
			}
			if (lc.visibleProperties && lc.visibleProperties.length > 0) {
				lines.push(`      visibleProperties:`);
				for (const p of lc.visibleProperties) {
					lines.push(`        - "${escapeYamlString(p)}"`);
				}
			}
			if (lc.tableProperties && lc.tableProperties.length > 0) {
				lines.push(`      tableProperties:`);
				for (const p of lc.tableProperties) {
					lines.push(`        - "${escapeYamlString(p)}"`);
				}
			}
			// Picker model: full row order + hidden keys (the authoritative
			// form; tableProperties above is the legacy chip mirror).
			if (lc.tableOrder && lc.tableOrder.length > 0) {
				lines.push(`      tableOrder:`);
				for (const p of lc.tableOrder) {
					lines.push(`        - "${escapeYamlString(p)}"`);
				}
			}
			if (lc.tableHidden && lc.tableHidden.length > 0) {
				lines.push(`      tableHidden:`);
				for (const p of lc.tableHidden) {
					lines.push(`        - "${escapeYamlString(p)}"`);
				}
			}
			// 'medium' is the default card size — only persist the opt-outs.
			if (lc.cardSize === 'small' || lc.cardSize === 'large') {
				lines.push(`      cardSize: ${lc.cardSize}`);
			}
				if (lc.quickDateFilter) {
					lines.push(`      quickDateFilter:`);
					lines.push(`        property: "${lc.quickDateFilter.property}"`);
					lines.push(`        start: "${lc.quickDateFilter.start}"`);
					lines.push(`        end: "${lc.quickDateFilter.end}"`);
					if (lc.quickDateFilter.days != null) {
						lines.push(`        days: ${lc.quickDateFilter.days}`);
					}
				}
			if (lc.filters.length > 0) {
				lines.push('      filters:');
				for (const filter of lc.filters) {
					lines.push(`        - property: "${escapeYamlString(filter.property)}"`);
					if (filter.operator && filter.operator !== 'equals') {
						lines.push(`          operator: "${filter.operator}"`);
					}
					if (filter.values.length > 0) {
						lines.push(`          values: [${filter.values.map(v => `"${escapeYamlString(v)}"`).join(', ')}]`);
					} else {
						lines.push('          values: []');
					}
					if (filter.dateRange) {
						if (filter.dateRange.start) lines.push(`          dateStart: "${filter.dateRange.start}"`);
						if (filter.dateRange.end) lines.push(`          dateEnd: "${filter.dateRange.end}"`);
					}
				}
			}
		}
		if (col.height != null) {
			lines.push(`    height: ${col.height}`);
		}
		// Pair split (left member's share %): only meaningful beside `half`.
		if (col.half && col.width != null) {
			lines.push(`    width: ${col.width}`);
		}
		if (col.half) {
			lines.push('    half: true');
		}
		if (col.stickyConfig) {
			const sc = col.stickyConfig;
			lines.push('    sticky:');
			if (sc.memoFolder) lines.push(`      memoFolder: "${escapeYamlString(sc.memoFolder)}"`);
			if (sc.memoTemplate) lines.push(`      memoTemplate: "${escapeYamlString(sc.memoTemplate)}"`);
			if (sc.taskArchiveTarget) lines.push(`      taskArchiveTarget: ${sc.taskArchiveTarget}`);
			if (sc.taskArchivePath) lines.push(`      taskArchivePath: "${escapeYamlString(sc.taskArchivePath)}"`);
		}
		if (col.wereadConfig) {
			const wc = col.wereadConfig;
			lines.push('    weread:');
			lines.push('      widgets:');
			for (const w of wc.widgets) {
				lines.push(`        - id: "${escapeYamlString(w.id)}"`);
				lines.push(`          view: ${w.view}`);
				if (w.progressFilters?.length) {
					lines.push('          progressFilters:');
					for (const p of w.progressFilters) lines.push(`            - ${p}`);
				}
				if (w.contentTypeFilters?.length) {
					lines.push('          contentTypeFilters:');
					for (const type of w.contentTypeFilters) lines.push(`            - ${type}`);
				}
				if (w.recencyFilters?.length) {
					lines.push('          recencyFilters:');
					for (const recency of w.recencyFilters) lines.push(`            - ${recency}`);
				}
				if (w.noteFilters?.length) {
					lines.push('          noteFilters:');
					for (const note of w.noteFilters) lines.push(`            - ${note}`);
				}
				if (w.statsItems?.length) {
					lines.push('          statsItems:');
					for (const item of w.statsItems) lines.push(`            - ${item}`);
				}
				if (w.groupBy && w.groupBy !== 'readingState') lines.push(`          groupBy: ${w.groupBy}`);
				if (w.categoryFilters?.length) {
					lines.push('          categoryFilters:');
					for (const c of w.categoryFilters) lines.push(`            - "${escapeYamlString(c)}"`);
				}
				if (w.title) lines.push(`          title: "${escapeYamlString(w.title)}"`);
			}
		}
		if (col.ticktickConfig) {
			const tc = col.ticktickConfig;
			lines.push('    ticktick:');
			lines.push(`      view: ${tc.view === 'lists' ? 'lists' : 'today'}`);
			if (tc.hiddenProjects?.length) {
				lines.push('      hiddenProjects:');
				for (const pid of tc.hiddenProjects) lines.push(`        - "${escapeYamlString(pid)}"`);
			}
		}
		if (col.dataviewConfig) {
			const dc = col.dataviewConfig;
			lines.push('    dataview:');
			// JSON.stringify yields a valid double-quoted YAML scalar and safely
			// escapes embedded newlines/quotes in the multi-line query.
			lines.push(`      query: ${JSON.stringify(dc.query)}`);
			if (dc.title) lines.push(`      title: ${JSON.stringify(dc.title)}`);
			if (dc.excludeFolders && dc.excludeFolders.length > 0) {
				lines.push('      excludeFolders:');
				for (const f of dc.excludeFolders) {
					lines.push(`        - "${escapeYamlString(f)}"`);
				}
			}
		}
		if (col.webConfig) {
			const wc = col.webConfig;
			lines.push('    web:');
			// JSON.stringify yields a valid double-quoted YAML scalar and safely
			// escapes embedded quotes/backslashes (same trick as the dataview
			// query; a URL's :, #, ? and & need no escaping inside quotes).
			lines.push(`      url: ${JSON.stringify(wc.url)}`);
			if (typeof wc.zoom === 'number' && wc.zoom !== 1) {
				lines.push(`      zoom: ${wc.zoom}`);
			}
		}
		if (col.rssConfig) {
			const rc = col.rssConfig;
			lines.push('    rss:');
			if (rc.feeds.length > 0) {
				lines.push('      feeds:');
				for (const feed of rc.feeds) {
					if (feed.name) lines.push(`        - name: ${JSON.stringify(feed.name)}`);
					// First list line needs the dash; a nameless feed puts it on the url.
					if (!feed.name) lines.push(`        - url: ${JSON.stringify(feed.url)}`);
					else lines.push(`          url: ${JSON.stringify(feed.url)}`);
					if (feed.group) lines.push(`          group: ${JSON.stringify(feed.group)}`);
				}
			}
			if (rc.groups && rc.groups.length > 0) {
				lines.push('      groups:');
				for (const group of rc.groups) lines.push(`        - ${JSON.stringify(group)}`);
			}
			// 'group' is the default bucket dimension — omit it so old files
			// stay clean and round-trips stay idempotent.
			if (rc.groupBy && rc.groupBy !== 'group') {
				lines.push(`      groupBy: ${rc.groupBy}`);
			}
			if (typeof rc.pageSize === 'number' && rc.pageSize !== 20) {
				lines.push(`      pageSize: ${rc.pageSize}`);
			}
			if (rc.downloadFolder) {
				lines.push(`      downloadFolder: ${JSON.stringify(rc.downloadFolder)}`);
			}
		}
		if (col.pipelineConfig) {
			const pc = col.pipelineConfig;
			lines.push('    pipeline:');
			lines.push(`      rootFolder: ${JSON.stringify(pc.rootFolder ?? '')}`);
			// 'status' is the default status field (Rae's vault) — omit it so files stay clean.
			if (pc.statusField && pc.statusField !== 'status') {
				lines.push(`      statusField: ${JSON.stringify(pc.statusField)}`);
			}
			if (pc.stages.length > 0) {
				lines.push('      stages:');
				for (const stage of pc.stages) {
					lines.push(`        - label: ${JSON.stringify(stage.label)}`);
					lines.push(`          value: ${JSON.stringify(stage.value)}`);
					lines.push(`          color: ${JSON.stringify(stage.color)}`);
					if (stage.folder) lines.push(`          folder: ${JSON.stringify(stage.folder)}`);
					if (typeof stage.width === 'number') lines.push(`          width: ${Math.round(stage.width)}`);
				}
			}
			if (pc.skills.length > 0) {
				lines.push('      skills:');
				for (const skill of pc.skills) {
					lines.push(`        - label: ${JSON.stringify(skill.label)}`);
					lines.push(`          icon: ${JSON.stringify(skill.icon)}`);
					lines.push(`          agent: ${skill.agent}`);
					lines.push(`          stage: ${JSON.stringify(skill.stage)}`);
					lines.push(`          scope: ${skill.scope}`);
					lines.push(`          skillName: ${JSON.stringify(skill.skillName)}`);
					lines.push(`          promptTemplate: ${JSON.stringify(skill.promptTemplate)}`);
				}
			}
			if (pc.actions && pc.actions.length > 0) {
				lines.push('      actions:');
				for (const action of pc.actions) {
					lines.push(`        - label: ${JSON.stringify(action.label)}`);
					lines.push(`          icon: ${JSON.stringify(action.icon)}`);
					lines.push(`          field: ${JSON.stringify(action.field)}`);
					// Flow sequence on one line (the stageOrder JSON idiom —
					// valid YAML, keeps the block compact).
					lines.push(`          options: ${JSON.stringify(action.options)}`);
				}
			}
			if (pc.templatePath) {
				lines.push(`      templatePath: ${JSON.stringify(pc.templatePath)}`);
			}
			if (pc.archiveFolder) {
				lines.push(`      archiveFolder: ${JSON.stringify(pc.archiveFolder)}`);
			}
			if (pc.boardStyle && pc.boardStyle !== 'theme') {
				lines.push(`      boardStyle: ${pc.boardStyle}`);
			}
			if (pc.sortBy) {
				lines.push(`      sortBy: ${pc.sortBy}`);
			}
			if (pc.sortDir === 'asc' || pc.sortDir === 'desc') {
				lines.push(`      sortDir: ${pc.sortDir}`);
			}
			if (pc.stageOrder && Object.keys(pc.stageOrder).length) lines.push(`      stageOrder: ${JSON.stringify(pc.stageOrder)}`);
			if (pc.filterFields && pc.filterFields.length > 0) {
				lines.push('      filterFields:');
				for (const f of pc.filterFields) lines.push(`        - ${JSON.stringify(f)}`);
			}
			if (pc.filter) {
				lines.push(`      filter:`);
				lines.push(`        dim: ${JSON.stringify(pc.filter.dim)}`);
				if (pc.filter.value) lines.push(`        value: ${JSON.stringify(pc.filter.value)}`);
			}
			if (pc.excludeFolders && pc.excludeFolders.length > 0) {
				lines.push('      excludeFolders:');
				for (const folder of pc.excludeFolders) {
					lines.push(`        - ${JSON.stringify(folder)}`);
				}
			}
			if (pc.cardProperties && pc.cardProperties.length > 0) {
				lines.push('      cardProperties:');
				for (const prop of pc.cardProperties) {
					lines.push(`        - ${JSON.stringify(prop)}`);
				}
			}
			if (pc.directSend) {
				lines.push('      directSend: true');
			}
			// Board/list/cards view: the default (board) is omitted so files
			// stay clean.
			if (pc.view === 'list' || pc.view === 'cards') {
				lines.push(`      view: ${pc.view}`);
			}
			if (pc.stageFilter && pc.stageFilter.trim()) {
				lines.push(`      stageFilter: ${JSON.stringify(pc.stageFilter.trim())}`);
			}
		}
		if (col.skillsConfig) {
			const sc = col.skillsConfig;
			// All three home stores visible is the default — omit it so files
			// stay clean and round-trips stay idempotent.
			const defaultStores = ['claude', 'codex', 'workbuddy'];
			const stores = [...new Set(sc.stores ?? [])].filter(id => defaultStores.includes(id));
			// A defined stores list — even an emptied one — differs from the
			// all-three default, so `stores: []` must survive the round-trip
			// (the `groups: []` idiom). Undefined = never configured = all three.
			const hasSubstores = sc.stores !== undefined && stores.length !== defaultStores.length;
			const pinned = (sc.pinned ?? []).filter(name => name.trim().length > 0);
			// Skip the block entirely when every field is at its default (the
			// config modal's save can produce such an object).
			if (!hasSubstores && (sc.sortMode ?? 'name') === 'name' && !sc.sortDir && pinned.length === 0
				&& (typeof sc.pageSize !== 'number' || sc.pageSize === 50)
				&& !(sc.importTargets && sc.importTargets.length > 0)
				&& sc.groups === undefined
				&& !(sc.assignments && Object.keys(sc.assignments).length > 0)
				&& !sc.groupView
				&& !sc.createSkill
				&& !(sc.cardButtons && Object.keys(sc.cardButtons).length > 0)) continue;
			lines.push('    skills:');
			if (hasSubstores) {
				lines.push(`      stores: [${stores.map(id => JSON.stringify(id)).join(', ')}]`);
			}
			if (sc.sortMode && sc.sortMode !== 'name') {
				lines.push(`      sortMode: ${sc.sortMode}`);
			}
			// Direction rides along only when it flips the mode's default
			// (name asc / recent desc) so files stay minimal.
			const sortDirDefault = (sc.sortMode ?? 'name') === 'recent' ? 'desc' : 'asc';
			if (sc.sortDir && sc.sortDir !== sortDirDefault) {
				lines.push(`      sortDir: ${sc.sortDir}`);
			}
			if (pinned.length > 0) {
				lines.push('      pinned:');
				for (const pinnedName of pinned) lines.push(`        - ${JSON.stringify(pinnedName)}`);
			}
			if (typeof sc.pageSize === 'number' && sc.pageSize !== 50) {
				lines.push(`      pageSize: ${sc.pageSize}`);
			}
			if (sc.importTargets && sc.importTargets.length > 0) {
				lines.push(`      importTargets: [${sc.importTargets.map(id => JSON.stringify(id)).join(', ')}]`);
			}
			// groups: persisted whenever the config modal saved them — an
			// explicitly emptied list is meaningful (kills the preset
			// fallback), so `groups: []` still serializes.
			if (sc.groups) {
				if (sc.groups.length === 0) {
					lines.push('      groups: []');
				} else {
					lines.push('      groups:');
					for (const group of sc.groups) {
						lines.push(`        - id: ${JSON.stringify(group.id)}`);
						lines.push(`          name: ${JSON.stringify(group.name)}`);
						if (group.keywords) lines.push(`          keywords: ${JSON.stringify(group.keywords)}`);
					}
				}
			}
			if (sc.assignments && Object.keys(sc.assignments).length > 0) {
				lines.push('      assignments:');
				for (const [skill, groupId] of Object.entries(sc.assignments)) {
					lines.push(`        ${JSON.stringify(skill)}: ${JSON.stringify(groupId)}`);
				}
			}
			if (sc.groupView) {
				lines.push(`      groupView: ${sc.groupView}`);
			}
			if (sc.createSkill) {
				const cs = sc.createSkill;
				lines.push('      createSkill:');
				lines.push(`        agent: ${cs.agent}`);
				lines.push(`        skillName: ${JSON.stringify(cs.skillName)}`);
				if (cs.promptTemplate) {
					lines.push(`        promptTemplate: ${JSON.stringify(cs.promptTemplate)}`);
				}
				if (cs.directSend) {
					lines.push('        directSend: true');
				}
			}
			// cardButtons: per-skill custom launch buttons; skills whose list
			// went back to empty drop out of the map entirely.
			const cardButtons = Object.entries(sc.cardButtons ?? {})
				.filter(([, list]) => list.length > 0);
			if (cardButtons.length > 0) {
				lines.push('      cardButtons:');
				for (const [skill, list] of cardButtons) {
					lines.push(`        ${JSON.stringify(skill)}:`);
					for (const button of list) {
						lines.push(`          - id: ${JSON.stringify(button.id)}`);
						lines.push(`            label: ${JSON.stringify(button.label)}`);
						if (button.icon) lines.push(`            icon: ${JSON.stringify(button.icon)}`);
						lines.push(`            agent: ${button.agent}`);
						if (button.promptTemplate) lines.push(`            promptTemplate: ${JSON.stringify(button.promptTemplate)}`);
						if (button.directSend) lines.push('            directSend: true');
					}
				}
			}
		}
		if (col.pmConfig) {
			const mc = col.pmConfig;
			lines.push('    pm:');
			if (mc.viewMode === 'gantt') lines.push('      viewMode: gantt');
			if (mc.ganttScale) lines.push(`      ganttScale: ${mc.ganttScale}`);
			if (mc.ganttFilter && mc.ganttFilter !== 'all') lines.push(`      ganttFilter: ${mc.ganttFilter}`);
			if (mc.ganttProjectPath) lines.push(`      ganttProjectPath: ${JSON.stringify(mc.ganttProjectPath)}`);
			if (mc.ganttCollapsed?.length) lines.push(`      ganttCollapsed: ${JSON.stringify(mc.ganttCollapsed)}`);
			if (mc.ganttSources?.length) lines.push(`      ganttSources: ${JSON.stringify(mc.ganttSources)}`);
			if (mc.cardSize === 'compact') lines.push('      cardSize: compact');
			lines.push(`      rootFolder: ${JSON.stringify(mc.rootFolder ?? '')}`);
			// Stages equal to the localized defaults are omitted so files
			// stay clean and round-trips stay idempotent.
			const defaults = defaultPmStages();
			const isDefaultStages = mc.stages.length === defaults.length
				&& mc.stages.every((stage, index) => stage.label === defaults[index]!.label);
			if (mc.stages.length > 0 && !isDefaultStages) {
				lines.push('      stages:');
				for (const stage of mc.stages) {
					lines.push(`        - label: ${JSON.stringify(stage.label)}`);
					if (stage.color) lines.push(`          color: ${JSON.stringify(stage.color)}`);
				}
			}
			// Field schema: omit while it equals the default (all built-ins
			// enabled, no label overrides, no custom fields) so round-trips
			// stay idempotent.
			if (mc.fields && !isDefaultPmFields(mc.fields)) {
				lines.push('      fields:');
				for (const field of mc.fields) {
					lines.push(`        - key: ${JSON.stringify(field.key)}`);
					if (field.label) lines.push(`          label: ${JSON.stringify(field.label)}`);
					if (field.enabled === false) lines.push('          enabled: false');
				}
			}
			if (mc.workNoteTemplate) {
				lines.push(`      workNoteTemplate: ${JSON.stringify(mc.workNoteTemplate)}`);
			}
			if (mc.order && mc.order.length > 0) {
				lines.push(`      order: [${mc.order.map(p => JSON.stringify(p)).join(', ')}]`);
			}
			if (mc.sortMode) {
				lines.push(`      sortMode: ${mc.sortMode}`);
			}
			if (mc.groupView) {
				lines.push(`      groupView: ${mc.groupView}`);
			}

			if (mc.pinned && mc.pinned.length > 0) {
				lines.push(`      pinned: [${mc.pinned.map(x => JSON.stringify(x)).join(', ')}]`);
			}
			if (mc.showMoney === false) {
				lines.push('      showMoney: false');
			}
			if (mc.archiveFolder) {
				lines.push(`      archiveFolder: ${JSON.stringify(mc.archiveFolder)}`);
			}
			if (mc.skills && mc.skills.length > 0) {
				lines.push('      skills:');
				for (const skill of mc.skills) {
					lines.push(`        - label: ${JSON.stringify(skill.label)}`);
					lines.push(`          icon: ${JSON.stringify(skill.icon)}`);
					lines.push(`          agent: ${skill.agent}`);
					lines.push(`          skillName: ${JSON.stringify(skill.skillName)}`);
					lines.push(`          promptTemplate: ${JSON.stringify(skill.promptTemplate)}`);
					if (skill.directSend) lines.push('          directSend: true');
				}
			}
			if (mc.excludeFolders && mc.excludeFolders.length > 0) {
				lines.push('      excludeFolders:');
				for (const folder of mc.excludeFolders) {
					lines.push(`        - ${JSON.stringify(folder)}`);
				}
			}
		}
	}

	lines.push('---');
	lines.push('');

	for (const column of data.columns) {
		lines.push(`## ${column.name}`);
		lines.push('');

		if (column.sectionType === 'library' || column.sectionType === 'folder' || column.sectionType === 'images' || column.sectionType === 'videos' || column.sectionType === 'alltasks' || column.sectionType === 'calendar' || column.sectionType === 'dataview' || column.sectionType === 'web' || column.sectionType === 'rss' || column.sectionType === 'pipeline' || column.sectionType === 'skills' || column.sectionType === 'pm') continue;

		for (const card of column.cards) {
			lines.push(`### ${card.title}`);

			if (card.id) {
				lines.push(`id: ${card.id}`);
			}

			if (card.noteStyle) lines.push(`noteStyle: ${card.noteStyle}`);

			if (card.type === 'generic') lines.push('type: generic');

			if (card.type === 'task') {
				lines.push(`type: task`);
			}

			if (card.type === 'project') {
				lines.push(`type: project`);
			}

			if (card.wikiLink) {
				lines.push(`link: [[${card.wikiLink}]]`);
			} else if (card.url) {
				lines.push(`link: ${card.url}`);
			}

			if (card.progress >= 0) {
				lines.push(`progress: ${card.progress}%`);
			}

			if (card.dueDate) {
				lines.push(`due: ${card.dueDate}`);
			}

			if (card.streak > 0) {
				lines.push(`streak: ${card.streak}`);
			}

			if (card.color) {
				// Store without the leading '#': a bare '#f59e0b' in the card body
				// would be picked up by Obsidian as a tag. Normalize back on read.
				lines.push(`color: ${card.color.replace(/^#/, '')}`);
			}

			if (card.coverImage) {
				lines.push(`cover: ${card.coverImage}`);
			}

			// Cover focal point ("35,80"); center is the default and stays unpersisted.
			if (card.coverPos && !isCenterFocal(card.coverPos)) {
				lines.push(`coverPos: ${formatFocalPoint(card.coverPos)}`);
			}

			if (card.width > 0) {
				lines.push(`width: ${card.width}`);
			}
			if (card.size && card.size !== 'M') {
				lines.push(`size: ${card.size}`);
			}
			if (card.gridCols > 0) {
				lines.push(`cols: ${card.gridCols}`);
			}
			if (card.gridRows > 0) {
				lines.push(`rows: ${card.gridRows}`);
			}
			if (card.gridCol > 0) {
				lines.push(`gcol: ${card.gridCol}`);
			}
			if (card.gridRow > 0) {
				lines.push(`grow: ${card.gridRow}`);
			}
		if (card.weatherConfig) {
			const wc = card.weatherConfig;
			lines.push(`lat: ${wc.latitude}`);
			lines.push(`lon: ${wc.longitude}`);
			lines.push(`city: "${escapeYamlString(wc.cityName)}"`);
		}

		if (card.trackerConfig) {
			const tc = card.trackerConfig;
			lines.push(`track: ${tc.key}`);
			lines.push(`days: ${tc.days}`);
		}

			if (card.blockquote) {
				lines.push(`> ${card.blockquote}`);
			}

			if (card.tasks.length > 0) {
				const writeTask = (task: TaskItem, indent: number) => {
					const prefix = indent > 0 ? '    '.repeat(indent) : '';
					let taskLine = `${prefix}- [${task.checked ? 'x' : ' '}] ${task.text.replace(/\n/g, TASK_NEWLINE_ESCAPE)}`;
					// Marker order is the reverse of parse order (each regex is
					// end-anchored or stripped in sequence): due, scheduled,
					// reminder, collapsed.
					if (task.dueDate) taskLine += ` 📅 ${task.dueDate}`;
					if (task.scheduledDate) taskLine += ` ⏳ ${task.scheduledDate}`;
					if (task.reminder) taskLine += ` ⏰ ${task.reminder}`;
					if (task.collapsed) taskLine += ` <!--collapsed-->`;
					lines.push(taskLine);
					for (const child of task.children ?? []) writeTask(child, indent + 1);
				};
				for (const task of card.tasks) writeTask(task, 0);
			}

			if (card.docs.length > 0) {
				for (const docLine of serializeDocTree(card.docs)) lines.push(docLine);
			}

			const bodyLines = card.body.trim();
			if (bodyLines) {
				if (card.tasks.length > 0 || card.docs.length > 0 || card.blockquote || card.url || card.wikiLink) {
					lines.push('');
				}
				lines.push(bodyLines);
			}

			lines.push('');
		}
	}

	return lines.join('\n');
}

/**
 * The immersive default board's countdown tile counts down to the NEXT New
 * Year, computed at creation time — a hardcoded year ships expired boards the
 * moment it passes (the cd-2026-end lesson). This single factory is shared by
 * the tile id in generateDefaultMarkdown and both seeding sites in main.ts
 * (first install + new immersive workspace), so the id and the settings entry
 * can never drift apart.
 */
export function newYearCountdown(now: Date = new Date()): CountdownConfig {
	const year = now.getFullYear();
	return {
		id: `cd-${year}-end`,
		label: t('defaults.newYearEndLabel', { year }),
		targetDate: `${year + 1}-01-01T00:00:00`,
		displayMode: 'days',
		reminderDays: 0,
		background: {
			image: 'https://images.pexels.com/photos/31409439/pexels-photo-31409439.jpeg',
			opacity: 100, dim: 45, blur: 0, foreground: 'light',
		},
	};
}

export function generateDefaultMarkdown(layout?: DashboardLayoutMode): string {
	const today = new Date();
	const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
	const stickyName = t('default.stickyName');

	// The immersive default poster: the full-bleed backdrop new immersive
	// boards open on (side/stacked boards keep the classic banner default).
	const IMMERSIVE_POSTER = 'https://images.unsplash.com/photo-1788651946293-893d6b217f34?q=80&w=1374&auto=format&fit=crop&ixlib=rb-4.1.0';
	const IMMERSIVE_DEFAULT_BANNER: BannerData = {
		...DEFAULT_BANNER,
		image: IMMERSIVE_POSTER,
		images: [IMMERSIVE_POSTER],
	};
	// Rae's arranged immersive board (assets/60 工作台/5-3.md, 2026-10-05) as
	// the literal new-board template: free-placed tiles (explicit x/y, fixed
	// sizes), the sticky demo cards + the Library section, the Unsplash
	// poster. Quick COMMAND chips live in global settings (quickCommands)
	// and appear on the quick-actions tile of every board automatically.
	const IM = (id: string, w: number, h: number, x: number, y: number): ImmersiveItem =>
		({ id, w, h, fixed: true, x, y });
	const IMMERSIVE_DEFAULT_TILES: ImmersiveItem[] = [
		IM('widget:quickActions', 3, 18, 9, 10),
		IM('widget:weather', 3, 19, 0, 17),
		IM('widget:calendar', 3, 33, 0, 36),
		IM('widget:habit', 2, 19, 10, 58),
		IM('widget:pomodoro', 2, 14, 10, 28),
		IM('widget:expense', 2, 16, 10, 42),
		IM(`widget:countdown-${newYearCountdown().id}`, 3, 10, 9, 0),
		IM('widget:music', 3, 17, 0, 0),
		IM('card:demo-memo-1', 3, 21, 3, 0),
		IM('card:demo-memo-path', 4, 21, 6, 32),
		IM('card:demo-todo-1', 3, 32, 6, 0),
		IM('card:demo-todo-2', 3, 32, 3, 21),
		IM('section:Library', 7, 28, 3, 53),
	];
	const card = (over: Partial<DashboardCard> & { id: string; title: string; type: CardType; column: string }): DashboardCard => ({
		body: '', tasks: [], docs: [], url: '', wikiLink: '', progress: -1,
		streak: 0, dueDate: '', blockquote: '', color: '', coverImage: '',
		width: 0, size: 'M' as const, gridCols: 0, gridRows: 0, gridCol: 0, gridRow: 0,
		...over,
	});
	const immersiveBoard: DashboardData = {
		banner: IMMERSIVE_DEFAULT_BANNER,
		layout: 'immersive',
		quickActions: [],
		// Written explicitly so the seeded file is canonical: parse() derives
		// immersiveBackground from banner.images[0] anyway, and without this
		// the first save would rewrite the seeded file.
		immersiveBackground: IMMERSIVE_POSTER,
		immersive: IMMERSIVE_DEFAULT_TILES,
		columns: [
			{
				name: stickyName,
				color: '#f59e0b',
				sectionType: 'sticky',
				cards: [
					card({ id: 'demo-memo-1', title: t('default.memoTitle', { date: dateStr }), type: 'generic', column: stickyName, body: t('default.memoBody') }),
					card({ id: 'demo-memo-path', title: t('default.tipsTitle'), type: 'generic', column: stickyName, body: t('default.tipsBody') }),
					card({
						id: 'demo-todo-1', title: t('default.todoTitle1'), type: 'task', column: stickyName,
						tasks: [
							{ text: t('default.itodo1'), checked: false },
							{ text: t('default.itodo2'), checked: false },
							{ text: t('default.itodo3'), checked: false },
							{ text: t('default.itodo4'), checked: false },
						],
					}),
					card({
						id: 'demo-todo-2', title: t('default.todoTitle2'), type: 'task', column: stickyName,
						tasks: [
							{ text: t('default.iguide1'), checked: false },
							{ text: t('default.iguide2'), checked: false },
							{ text: t('default.iguide3'), checked: false },
							{ text: t('default.iguide4'), checked: false },
						],
					}),
				],
			},
			{
				name: 'Library',
				color: '#8b5cf6',
				sectionType: 'projects',
				showCover: false,
				libraryConfig: { viewMode: 'grid', sortBy: 'modified', sortDesc: true, filters: [] },
				cards: [
					card({ id: 'demo-lib-reading', title: 'Reading', type: 'project', column: 'Library' }),
					card({ id: 'demo-lib-toread', title: 'To Read', type: 'project', column: 'Library' }),
					card({ id: 'demo-lib-done', title: 'Done', type: 'project', column: 'Library' }),
				],
			},
		],
	};
	if (layout === 'immersive') return serialize(immersiveBoard);
	return serialize({
		banner: DEFAULT_BANNER,
		layout,
		quickActions: [],
		// Canonical seed (parse() derives this from banner.images[0]; writing
		// it keeps the first save byte-stable).
		immersiveBackground: DEFAULT_BANNER.images?.[0] ?? '',
		columns: [
			{
				name: stickyName,
				color: '#f59e0b',
				sectionType: 'sticky',
				cards: [
					{
						id: 'demo-memo-1',
						title: t('default.memoTitle', { date: dateStr }),
						type: 'generic',
						column: stickyName,
						// The three former demo memos (welcome / path tip / rename
						// tip) merged into ONE markdown-flavored memo — bold +
						// bullet list, showcasing the memo's markdown rendering
						// instead of three thin cards.
						body: t('default.memoBodyFull'),
						tasks: [],
						docs: [],
						url: '',
						wikiLink: '',
						progress: -1,
						streak: 0,
						dueDate: '',
						blockquote: '',
						color: '',
						coverImage: '',
						width: 0,
					size: 'M',
					gridCols: 0,
					gridRows: 0,
					gridCol: 0,
					gridRow: 0,
					},
					{
						id: 'demo-todo-1',
						title: t('default.todoTitle1'),
						type: 'task',
						column: stickyName,
						body: '',
						tasks: [
							{ text: t('default.todo1'), checked: false },
							{ text: t('default.todo2'), checked: false },
							{ text: t('default.todo3'), checked: false },
							{ text: t('default.todo4'), checked: false },
						],
						docs: [],
						url: '',
						wikiLink: '',
						progress: -1,
						streak: 0,
						dueDate: '',
						blockquote: '',
						color: '',
						coverImage: '',
						width: 0,
					size: 'M',
					gridCols: 0,
					gridRows: 0,
					gridCol: 0,
					gridRow: 0,
					},
					{
						id: 'demo-todo-2',
						title: t('default.todoTitle2'),
						type: 'task',
						column: stickyName,
						body: '',
						tasks: [
							{ text: t('default.cguide1'), checked: false },
							{ text: t('default.cguide2'), checked: false },
							{ text: t('default.cguide3'), checked: false },
							{ text: t('default.cguide4'), checked: false },
						],
						docs: [],
						url: '',
						wikiLink: '',
						progress: -1,
						streak: 0,
						dueDate: '',
						blockquote: '',
						color: '',
						coverImage: '',
						width: 0,
					size: 'M',
					gridCols: 0,
					gridRows: 0,
					gridCol: 0,
					gridRow: 0,
					},
				],
			},
			{
				name: 'Projects',
				color: '#10b981',
				sectionType: 'projects',
				cards: [
					{
						id: 'demo-project-1',
						title: t('default.projectTitle'),
						type: 'project',
						column: 'Projects',
						body: '',
						tasks: [],
						docs: [],
						url: '',
						wikiLink: '',
						progress: -1,
						streak: 0,
						dueDate: '',
						blockquote: '',
						color: '',
						coverImage: '',
						width: 0,
					size: 'M',
					gridCols: 0,
					gridRows: 0,
					gridCol: 0,
					gridRow: 0,
					},
				],
			},
			{
				name: 'Library',
				color: '#8b5cf6',
				sectionType: 'projects',
				cards: [
					{
						id: 'demo-lib-reading',
						title: 'Reading',
						type: 'project',
						column: 'Library',
						body: '',
						tasks: [],
						docs: [],
						url: '',
						wikiLink: '',
						progress: -1,
						streak: 0,
						dueDate: '',
						blockquote: '',
						color: '',
						coverImage: '',
						width: 0,
					size: 'M',
					gridCols: 0,
					gridRows: 0,
					gridCol: 0,
					gridRow: 0,
					},
					{
						id: 'demo-lib-toread',
						title: 'To Read',
						type: 'project',
						column: 'Library',
						body: '',
						tasks: [],
						docs: [],
						url: '',
						wikiLink: '',
						progress: -1,
						streak: 0,
						dueDate: '',
						blockquote: '',
						color: '',
						coverImage: '',
						width: 0,
					size: 'M',
					gridCols: 0,
					gridRows: 0,
					gridCol: 0,
					gridRow: 0,
					},
					{
						id: 'demo-lib-done',
						title: 'Done',
						type: 'project',
						column: 'Library',
						body: '',
						tasks: [],
						docs: [],
						url: '',
						wikiLink: '',
						progress: -1,
						streak: 0,
						dueDate: '',
						blockquote: '',
						color: '',
						coverImage: '',
						width: 0,
					size: 'M',
					gridCols: 0,
					gridRows: 0,
					gridCol: 0,
					gridRow: 0,
					},
				],
			},
		],
	});
}

function splitFrontmatter(markdown: string): { frontmatter: Record<string, unknown>; body: string } {
	const trimmed = markdown.trimStart();
	if (!trimmed.startsWith('---')) {
		return { frontmatter: {}, body: trimmed };
	}

	const end = trimmed.indexOf('---', 3);
	if (end === -1) {
		return { frontmatter: {}, body: trimmed };
	}

	const yaml = trimmed.slice(3, end).trim();
	const body = trimmed.slice(end + 3).trim();

	return { frontmatter: (parseYaml(yaml) ?? {}) as Record<string, unknown>, body };
}

function parseBanner(fm: Record<string, unknown>): BannerData {
	const raw = fm.banner as Record<string, unknown> | undefined;
	if (!raw) return { ...DEFAULT_BANNER, images: DEFAULT_BANNER.images ? [...DEFAULT_BANNER.images] : undefined };

	const quotesRaw = raw.quotes;
	let quotes: Array<{ quote: string; author: string }> | undefined;
	if (Array.isArray(quotesRaw)) {
		quotes = quotesRaw.map((item: Record<string, string>) => ({
			quote: item.quote ?? '',
			author: item.author ?? '',
		}));
	}

	const imagesRaw = raw.images;
	let images: string[] | undefined;
	if (Array.isArray(imagesRaw)) {
		images = (imagesRaw as unknown[]).map((item: unknown) => String(item)).filter((s: string) => s.trim());
	}

	// Per-image focal points: map of path → "x,y". Entries for images no
	// longer in the list are kept (harmless, and survive undos); invalid
	// values drop silently.
	const imagePosRaw = raw.imagePos;
	let imagePos: Record<string, { x: number; y: number }> | undefined;
	if (imagePosRaw && typeof imagePosRaw === 'object' && !Array.isArray(imagePosRaw)) {
		const entries = Object.entries(imagePosRaw as Record<string, unknown>)
			.map(([path, value]) => [path, parseFocalPoint(typeof value === 'string' ? value : undefined)] as const)
			.filter((entry): entry is readonly [string, { x: number; y: number }] => entry[1] !== undefined);
		if (entries.length > 0) {
			imagePos = Object.fromEntries(entries);
		}
	}

	return {
		quote: (raw.quote as string) ?? DEFAULT_BANNER.quote,
		author: (raw.author as string) ?? DEFAULT_BANNER.author,
		image: (raw.image as string) ?? '',
		quoteColor: (raw.quoteColor as string) || undefined,
		quoteFont: (raw.quoteFont as string) || undefined,
		quotes,
		images,
		imagePos,
		mode: raw.mode === 'stats' ? 'stats' : 'quote',
		statsConfig: parseStatsConfig(raw.statsConfig),
	};
}

/** Reconstruct the stats-banner config from frontmatter; undefined when absent
 *  (so resolveStatsConfig supplies defaults at render time). */
function parseStatsConfig(raw: unknown): BannerStatsConfig | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const r = raw as Record<string, unknown>;
	const cfg: BannerStatsConfig = {};
	if (typeof r.dailyFolder === 'string' && r.dailyFolder) cfg.dailyFolder = r.dailyFolder;
	if (typeof r.dailyFormat === 'string' && r.dailyFormat) cfg.dailyFormat = r.dailyFormat;
	if (typeof r.streakFromDaily === 'boolean') cfg.streakFromDaily = r.streakFromDaily;
	if (Array.isArray(r.excludeFolders)) {
		const folders = r.excludeFolders.filter((f): f is string => typeof f === 'string' && f.trim() !== '');
		if (folders.length > 0) cfg.excludeFolders = folders;
	}
	if (typeof r.accent === 'string' && r.accent) cfg.accent = r.accent;
	if (typeof r.blur === 'number') cfg.blur = r.blur;
	if (typeof r.darkness === 'number') cfg.darkness = r.darkness;
	if (typeof r.showDetails === 'boolean') cfg.showDetails = r.showDetails;
	if (typeof r.showLeft === 'boolean') cfg.showLeft = r.showLeft;
	if (typeof r.showCenter === 'boolean') cfg.showCenter = r.showCenter;
	if (typeof r.showRight === 'boolean') cfg.showRight = r.showRight;
	if (typeof r.leftStat === 'string') cfg.leftStat = r.leftStat as BannerLeftStat;
	if (typeof r.centerStat === 'string') cfg.centerStat = r.centerStat as BannerCenterStat;
	if (r.heatmapSource === 'notes' || r.heatmapSource === 'habit') cfg.heatmapSource = r.heatmapSource;
	if (typeof r.heatmapHabitId === 'string' && r.heatmapHabitId) cfg.heatmapHabitId = r.heatmapHabitId;
	if (Array.isArray(r.rightStats)) {
		const stats = r.rightStats.filter((s): s is BannerRightStat => typeof s === 'string');
		if (stats.length > 0) cfg.rightStats = stats;
	}
	return Object.keys(cfg).length > 0 ? cfg : undefined;
}

function parseQuickActions(fm: Record<string, unknown>): QuickAction[] {
	const rawActions = fm.quickActions;
	if (Array.isArray(rawActions)) {
		return rawActions.map((item: Record<string, string>) => ({
			name: item.name ?? '',
			icon: item.icon ?? (item.type === 'command' ? 'terminal' : 'file-text'),
			type: item.type === 'command' ? 'command' as const : 'file' as const,
			target: item.target ?? '',
		})).filter(a => a.name && a.target);
	}

	// Backward compat: migrate old quickLinks
	const rawLinks = fm.quickLinks;
	if (Array.isArray(rawLinks)) {
		return rawLinks.map((item: Record<string, string>) => ({
			name: item.name ?? '',
			icon: 'file-text',
			type: 'file' as const,
			target: item.path ?? '',
		})).filter(a => a.name && a.target);
	}

	return [];
}

function parseQuickActionOrder(fm: Record<string, unknown>): string[] | undefined {
	const raw = fm.quickActionOrder;
	if (Array.isArray(raw) && raw.length > 0) {
		return raw.map((v: unknown) => String(v));
	}
	return undefined;
}

function parseHiddenPresets(fm: Record<string, unknown>): string[] | undefined {
	const raw = fm.hiddenPresets;
	if (Array.isArray(raw) && raw.length > 0) {
		return raw.map((v: unknown) => String(v));
	}
	return undefined;
}

/** Immersive arrangement tiles from frontmatter. Entries without a usable id
 *  are dropped; spans are clamped (hand-edited guard). Orphan ids (deleted
 *  sections / disabled widgets) parse through untouched — position memory is
 *  reconciled against the live tile set at render time (normalizeImmersive). */
function parseImmersiveItems(fm: Record<string, unknown>): ImmersiveItem[] | undefined {
	const raw = fm.immersive;
	if (!Array.isArray(raw) || raw.length === 0) return undefined;
	const items: ImmersiveItem[] = [];
	for (const entry of raw) {
		if (!entry || typeof entry !== 'object') continue;
		const record = entry as Record<string, unknown>;
		const id = typeof record.id === 'string' ? record.id.trim() : '';
		if (!id) continue;
		// `cap` = fine 10px rows (current). Absent `cap` falls back to the
		// legacy coarse `h`, migrated ONCE here — the field rename means a
		// later load reads `cap` and can never re-inflate a small value.
		const legacyH = typeof record.h === 'number' && Number.isFinite(record.h)
			? migrateLegacyHeight(record.h)
			: record.h;
		const h = typeof record.cap === 'number' && Number.isFinite(record.cap)
			? clampSpanH(record.cap)
			: clampSpanH(legacyH);
		const xy = (typeof record.x === 'number' && typeof record.y === 'number')
			? { x: Math.max(0, Math.round(record.x)), y: Math.max(0, Math.round(record.y)) }
			: {};
		items.push({ id, w: clampSpanW(record.w), h, ...(record.fixed === true ? { fixed: true } : {}), ...xy });
	}
	return items.length > 0 ? items : undefined;
}

function parseColumnDefs(fm: Record<string, unknown>): Array<{ name: string; color: string; sectionType?: string; libraryConfig?: LibraryConfig; wereadConfig?: WereadConfig; stickyConfig?: StickyConfig; ticktickConfig?: TickTickConfig; dataviewConfig?: DataviewConfig; webConfig?: WebEmbedConfig; rssConfig?: RssConfig; pipelineConfig?: PipelineConfig; skillsConfig?: SkillsSectionConfig; pmConfig?: PmConfig; showCover?: boolean; height?: number; half?: boolean; width?: number }> {
	const raw = fm.columns;
	if (!Array.isArray(raw)) return DEFAULT_COLUMNS;

	return (raw as Array<Record<string, unknown>>).map(item => ({
			name: String((item.name ?? 'Unnamed') as string | number | boolean),
			color: String((item.color ?? '#6366f1') as string | number | boolean),
			sectionType: item.type ? String(item.type as string | number | boolean) : undefined,
			libraryConfig: item.library ? parseLibraryConfig(item.library as Record<string, unknown>) : undefined,
			wereadConfig: item.weread ? parseWereadConfig(item.weread as Record<string, unknown>) : undefined,
			ticktickConfig: item.ticktick ? parseTickTickConfig(item.ticktick as Record<string, unknown>) : undefined,
			dataviewConfig: item.dataview ? parseDataviewConfig(item.dataview as Record<string, unknown>) : undefined,
			webConfig: item.web ? parseWebConfig(item.web as Record<string, unknown>) : undefined,
			rssConfig: item.rss ? parseRssConfig(item.rss as Record<string, unknown>) : undefined,
			pipelineConfig: item.pipeline ? parsePipelineConfig(item.pipeline as Record<string, unknown>) : undefined,
			skillsConfig: item.skills ? parseSkillsConfig(item.skills as Record<string, unknown>) : undefined,
			pmConfig: item.pm ? parsePmConfig(item.pm as Record<string, unknown>) : undefined,
			stickyConfig: item.sticky ? parseStickyConfig(item.sticky as Record<string, unknown>) : undefined,
			showCover: item.showCover === false ? false : undefined,
			height: typeof item.height === 'number' ? item.height : undefined,
			half: item.half === true ? true : undefined,
			width: typeof item.width === 'number' && item.width >= 20 && item.width <= 80 ? Math.round(item.width) : undefined,
		}));
}

function parseColumns(body: string, defs: Array<{ name: string; color: string; sectionType?: string; libraryConfig?: LibraryConfig; wereadConfig?: WereadConfig; stickyConfig?: StickyConfig; ticktickConfig?: TickTickConfig; dataviewConfig?: DataviewConfig; webConfig?: WebEmbedConfig; rssConfig?: RssConfig; pipelineConfig?: PipelineConfig; skillsConfig?: SkillsSectionConfig; pmConfig?: PmConfig; showCover?: boolean; height?: number; half?: boolean; width?: number }>): DashboardColumn[] {
	const sections = splitByH2(body);
	const defMap = new Map(defs.map(d => [d.name, d]));
	const usedDefIndices = new Set<number>();

	const mapped = sections.map((section, sectionIdx) => {
		let def = defMap.get(section.heading);
		if (!def && sectionIdx < defs.length && !usedDefIndices.has(sectionIdx)) {
			def = defs[sectionIdx];
		}
		if (def) {
			const defIdx = defs.indexOf(def);
			usedDefIndices.add(defIdx);
		}
		const cards = parseCards(section.content, section.heading);
		const resolvedType = resolveSectionType(section.heading, cards, def?.sectionType);
		// Legacy 'notes' (无封面) sections render as the projects type with the
		// cover toggle off, so old dashboards look identical after the type was
		// folded into projects; the next write persists the migrated form.
		// Likewise 'memo'/'todo' sections fold into sticky ("便利贴"), which
		// renders both card flavors natively — the cards themselves are untouched.
		const isLegacyNotes = resolvedType === 'notes';
		const isLegacyMemoTodo = resolvedType === 'memo' || resolvedType === 'todo';
		return {
			name: section.heading,
			color: def?.color ?? '#6366f1',
			sectionType: isLegacyMemoTodo ? 'sticky' : isLegacyNotes ? 'projects' : resolvedType,
			showCover: isLegacyNotes ? false : def?.showCover,
			// Memo rendering includes task/doc trees; retain their structure on reload.
			cards,
			libraryConfig: def?.libraryConfig,
			wereadConfig: def?.wereadConfig,
			stickyConfig: def?.stickyConfig,
			ticktickConfig: def?.ticktickConfig,
			dataviewConfig: def?.dataviewConfig,
			webConfig: def?.webConfig,
			rssConfig: def?.rssConfig,
			pipelineConfig: def?.pipelineConfig,
			skillsConfig: def?.skillsConfig,
			pmConfig: def?.pmConfig,
			height: def?.height,
			half: def?.half,
			width: def?.half ? def?.width : undefined,
		};
	});
	// Self-heal hand-edited frontmatter: a lone `half: true` (or an odd run)
	// pairs with no one and would render as an orphan half-width row.
	return normalizeColumnPairs(mapped);
}

function resolveSectionType(
	name: string,
	cards: DashboardCard[],
	fallback?: string,
): string {
	if (fallback && SECTION_TYPES.has(fallback)) return fallback;

	const lower = name.toLowerCase();
	if (SECTION_TYPES.has(lower)) return lower;

	if (cards.length > 0) {
		const types = new Set(cards.map(c => c.type));
		const dashboardTypes = new Set(['weather', 'tracker']);
		if ([...types].every(t => dashboardTypes.has(t)) && types.size > 0) return 'dashboard';
		if (types.has('task') && types.size === 1) return 'todo';
		if (types.has('task') && !types.has('project')) return 'todo';
		if (types.has('project') && types.size === 1) return 'projects';
		if (types.has('generic') && !types.has('project') && !types.has('task')) return 'memo';
	}

	return 'projects';
}

function str(v: unknown): string {
	if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
	return '';
}

function parseLibraryConfig(raw: Record<string, unknown>): LibraryConfig {
	const filters: import('./types').PropertyFilter[] = [];
	const rawFilters = raw.filters;
	if (Array.isArray(rawFilters)) {
		for (const item of rawFilters) {
			const rec = item as Record<string, unknown>;
			const property = str(rec.property ?? '');
			const rawValues = rec.values;
			const values = Array.isArray(rawValues) ? rawValues.map((v: unknown) => String(v)) : [];
			const dateStart = rec.dateStart ? str(rec.dateStart) : '';
			const dateEnd = rec.dateEnd ? str(rec.dateEnd) : '';
			const dateRange = (dateStart || dateEnd) ? { start: dateStart, end: dateEnd } : undefined;
			const rawOperator = str(rec.operator ?? '');
			const operator = rawOperator === 'contains' || rawOperator === 'notEquals' ? rawOperator : undefined;
			filters.push({ property, values, dateRange, operator });
		}
	}

	return {
		filters,
		viewMode: (['grid', 'gallery', 'list', 'table', 'kanban'].includes(str(raw.viewMode ?? '')) ? raw.viewMode : 'grid') as import('./types').LibraryViewMode,
		sortBy: str(raw.sortBy ?? 'modified'),
		sortDesc: raw.sortDesc !== false,
		kanbanGroupBy: raw.kanbanGroupBy ? str(raw.kanbanGroupBy) : undefined,
		groupMode: ['property', 'folder'].includes(str(raw.groupMode ?? '')) ? (raw.groupMode as import('./types').LibraryConfig['groupMode']) : undefined,
		viewGroupMode: ['none', 'folder', 'property'].includes(str(raw.viewGroupMode ?? ''))
			? (raw.viewGroupMode as import('./types').LibraryConfig['viewGroupMode']) : undefined,
		viewGroupBy: raw.viewGroupBy && str(raw.viewGroupMode ?? '') === 'property' ? str(raw.viewGroupBy) : undefined,
		kanbanShowCovers: raw.kanbanShowCovers === true ? true : undefined,
		pageSize: typeof raw.pageSize === 'number' ? raw.pageSize : undefined,
		showProperties: raw.showProperties === false ? false : undefined,
		propertyLimit: typeof raw.propertyLimit === 'number' ? raw.propertyLimit : undefined,
		visibleProperties: (() => {
			const list = Array.isArray(raw.visibleProperties)
				? raw.visibleProperties.map((v: unknown) => str(v)).filter(s => s.length > 0)
				: [];
			return list.length > 0 ? [...new Set(list)] : undefined;
		})(),
		tableProperties: (() => {
			const list = Array.isArray(raw.tableProperties)
				? raw.tableProperties.map((v: unknown) => str(v)).filter(s => s.length > 0)
				: [];
			return list.length > 0 ? [...new Set(list)] : undefined;
		})(),
		tableOrder: (() => {
			const list = Array.isArray(raw.tableOrder)
				? raw.tableOrder.map((v: unknown) => str(v)).filter(s => s.length > 0)
				: [];
			return list.length > 0 ? [...new Set(list)] : undefined;
		})(),
		tableHidden: (() => {
			const list = Array.isArray(raw.tableHidden)
				? raw.tableHidden.map((v: unknown) => str(v)).filter(s => s.length > 0)
				: [];
			return list.length > 0 ? [...new Set(list)] : undefined;
		})(),
		cardSize: ['small', 'medium', 'large'].includes(str(raw.cardSize ?? ''))
			? (raw.cardSize as import('./types').LibraryConfig['cardSize'])
			: undefined,
		folders: Array.isArray(raw.folders) ? raw.folders.map((v: unknown) => String(v)) : (typeof raw.folder === 'string' ? [raw.folder] : undefined),
		folderFilter: Array.isArray(raw.folderFilter) ? raw.folderFilter.map((v: unknown) => String(v)) : undefined,
		excludeFolders: Array.isArray(raw.excludeFolders) ? raw.excludeFolders.map((v: unknown) => String(v)) : undefined,
		includeFolders: Array.isArray(raw.includeFolders) ? raw.includeFolders.map((v: unknown) => String(v)) : undefined,
		// Multi-template list wins; the legacy single key upgrades into it.
		templatePaths: (() => {
			const list = Array.isArray(raw.templatePaths)
				? raw.templatePaths.map((v: unknown) => str(v)).filter(s => s.length > 0)
				: [];
			if (list.length > 0) return [...new Set(list)];
			return typeof raw.templatePath === 'string' && raw.templatePath.length > 0
				? [raw.templatePath] : undefined;
		})(),
		templatePath: typeof raw.templatePath === 'string' ? raw.templatePath : undefined,
		taskGroupBy: ['date', 'priority', 'none'].includes(str(raw.taskGroupBy ?? '')) ? (raw.taskGroupBy as import('./types').LibraryConfig['taskGroupBy']) : undefined,
			quickDateFilter: raw.quickDateFilter && typeof raw.quickDateFilter === 'object' ? {
				property: (raw.quickDateFilter as Record<string, unknown>).property === 'modified' ? 'modified' as const : 'created' as const,
				start: str((raw.quickDateFilter as Record<string, unknown>).start ?? ''),
				end: str((raw.quickDateFilter as Record<string, unknown>).end ?? ''),
				days: (() => {
					const d = (raw.quickDateFilter as Record<string, unknown>).days;
					return typeof d === 'number' && d > 0 ? d : undefined;
				})(),
			} : undefined,
		};
	}

/**
 * Per-sticky-section save/archive overrides (see StickyConfig). Fields are
 * optional; empty/absent ones drop out, an all-empty block parses to
 * undefined so the serialized file stays clean and round-trips stay
 * idempotent.
 */
function parseStickyConfig(raw: Record<string, unknown>): StickyConfig | undefined {
	const out: StickyConfig = {};
	const memoFolder = str(raw.memoFolder ?? '').trim();
	const memoTemplate = str(raw.memoTemplate ?? '').trim();
	const taskArchivePath = str(raw.taskArchivePath ?? '').trim();
	const target = str(raw.taskArchiveTarget ?? '').trim();
	if (memoFolder) out.memoFolder = memoFolder;
	if (memoTemplate) out.memoTemplate = memoTemplate;
	if (target === 'file' || target === 'daily') out.taskArchiveTarget = target;
	if (taskArchivePath) out.taskArchivePath = taskArchivePath;
	return Object.keys(out).length > 0 ? out : undefined;
}

function parseWereadConfig(raw: Record<string, unknown>): WereadConfig {
	const validView = (v: unknown): WereadConfig['widgets'][number]['view'] =>
		['shelf', 'stats', 'notes'].includes(str(v ?? '')) ? str(v) as WereadConfig['widgets'][number]['view'] : 'shelf';
	const validList = <T extends string>(value: unknown, allowed: readonly T[]): T[] | undefined => {
		if (!Array.isArray(value)) return undefined;
		const accepted = value.map(item => str(item)).filter((item): item is T => allowed.includes(item as T));
		return accepted.length > 0 ? [...new Set(accepted)] : undefined;
	};
	const validGroupBy = (value: unknown): WereadConfig['widgets'][number]['groupBy'] => {
		const groupBy = str(value ?? 'readingState');
		return ['none', 'readingState', 'contentType', 'recency', 'notes'].includes(groupBy)
			? groupBy as WereadConfig['widgets'][number]['groupBy']
			: 'readingState';
	};

	// New shape: widgets[]
	if (Array.isArray(raw.widgets)) {
		const widgets = (raw.widgets as Array<Record<string, unknown>>)
			.filter(w => w && typeof w === 'object')
			.map((w, i) => ({
				id: String((w.id ?? `w${i + 1}`) as string | number | boolean),
				view: validView(w.view),
				progressFilters: validList(w.progressFilters, ['notStarted', 'reading', 'finished'] as const),
				contentTypeFilters: validList(w.contentTypeFilters, ['book', 'audio', 'article'] as const),
				recencyFilters: validList(w.recencyFilters, ['recent7', 'recent30', 'older', 'never'] as const),
				noteFilters: validList(w.noteFilters, ['highlights', 'ideas', 'none'] as const),
				// Conditional spread: absent statsItems stays an absent key, so
				// round-trip equality with the pre-field shape holds.
				...(validList(w.statsItems, ['kpi', 'trend', 'topRead', 'preferCategory'] as const)
					? { statsItems: validList(w.statsItems, ['kpi', 'trend', 'topRead', 'preferCategory'] as const) }
					: {}),
				groupBy: validGroupBy(w.groupBy),
				categoryFilters: Array.isArray(w.categoryFilters) ? (w.categoryFilters as Array<unknown>).map(c => String(c as string | number | boolean)) : undefined,
				title: w.title ? String(w.title as string | number | boolean) : undefined,
			}));
		if (widgets.length > 0) return { widgets };
	}
	// Legacy shape: single view (+ bookFilter) → migrate to a category filter.
	const legacyFilter = typeof raw.bookFilter === 'string' ? raw.bookFilter : undefined;
	return {
		widgets: [{
			id: 'w1',
			view: validView(raw.view),
			categoryFilters: legacyFilter && legacyFilter !== 'all' ? [legacyFilter] : undefined,
		}],
	};
}

function parseTickTickConfig(raw: Record<string, unknown>): TickTickConfig {
	const view: TickTickConfig['view'] = raw['view'] === 'lists' ? 'lists' : 'today';
	const hiddenProjects = Array.isArray(raw['hiddenProjects'])
		? (raw['hiddenProjects'] as Array<unknown>).map(v => String(v as string | number | boolean)).filter(v => v.length > 0)
		: undefined;
	return { view, hiddenProjects: hiddenProjects?.length ? hiddenProjects : undefined };
}

function parseDataviewConfig(raw: Record<string, unknown>): DataviewConfig {
	const query = str(raw.query ?? '');
	const title = raw.title ? str(raw.title) : undefined;
	return {
		query,
		title: title && title.length > 0 ? title : undefined,
		excludeFolders: Array.isArray(raw.excludeFolders) ? raw.excludeFolders.map((v: unknown) => String(v)) : undefined,
	};
}

function parseWebConfig(raw: Record<string, unknown>): WebEmbedConfig {
	const url = str(raw.url ?? '');
	// Legacy `mode:` lines (the engine became fully automatic) are read-and-
	// dropped: a pre-2.3.1 pinned iframe/webview mode falls away on the next
	// save and the section follows the automatic route from then on.
	const zoomRaw = typeof raw.zoom === 'number' ? raw.zoom : undefined;
	// Out-of-range and 1 values drop to undefined: 1 is the default zoom, and
	// dropping it keeps serialize(parse(serialize(x))) === serialize(x).
	const zoom = zoomRaw != null && zoomRaw >= 0.5 && zoomRaw <= 2 && zoomRaw !== 1 ? zoomRaw : undefined;
	return { url, zoom };
}

function parseRssConfig(raw: Record<string, unknown>): RssConfig {
	const feeds: RssFeedSource[] = [];
	if (Array.isArray(raw.feeds)) {
		for (const entry of raw.feeds) {
			if (typeof entry !== 'object' || entry === null) continue;
			const rec = entry as Record<string, unknown>;
			const url = str(rec.url ?? '').trim();
			if (!url) continue;
			const name = str(rec.name ?? '').trim();
			const group = str(rec.group ?? '').trim();
			feeds.push({
				...(name ? { name } : {}),
				url,
				...(group ? { group } : {}),
			});
		}
	}
	const downloadFolder = str(raw.downloadFolder ?? '').trim().replace(/^\/+|\/+$/g, '');
	const groups = (Array.isArray(raw.groups) ? raw.groups : [])
		.map((g: unknown) => str(g).trim())
		.filter((g: string) => g.length > 0);
	const groupByRaw = str(raw.groupBy ?? '');
	const groupBy = groupByRaw === 'none' || groupByRaw === 'feed' ? groupByRaw : undefined;
	const pageSizeRaw = typeof raw.pageSize === 'number' ? raw.pageSize : undefined;
	const pageSize = pageSizeRaw != null && [10, 20, 50, 100].includes(pageSizeRaw) && pageSizeRaw !== 20 ? pageSizeRaw : undefined;
	return {
		feeds,
		downloadFolder,
		...(groups.length > 0 ? { groups } : {}),
		...(groupBy ? { groupBy } : {}),
		...(pageSize ? { pageSize } : {}),
	};
}

function parsePipelineConfig(raw: Record<string, unknown>): PipelineConfig {
	const stages: PipelineStage[] = [];
	if (Array.isArray(raw.stages)) {
		for (const entry of raw.stages) {
			if (typeof entry !== 'object' || entry === null) continue;
			const rec = entry as Record<string, unknown>;
			const label = str(rec.label ?? '').trim();
			const value = str(rec.value ?? '').trim();
			if (!value) continue;
			const color = str(rec.color ?? '').trim();
			const folder = str(rec.folder ?? '').trim().replace(/^\/+|\/+$/g, '');
			const widthRaw = typeof rec.width === 'number' ? rec.width : undefined;
			const width = widthRaw != null && widthRaw >= 160 && widthRaw <= 460 ? Math.round(widthRaw) : undefined;
			stages.push({
				label: label || value,
				value,
				...(color ? { color } : { color: '#a9a69c' }),
				...(folder ? { folder } : {}),
				...(width ? { width } : {}),
			});
		}
	}
	const skills: PipelineSkill[] = [];
	if (Array.isArray(raw.skills)) {
		for (const entry of raw.skills) {
			if (typeof entry !== 'object' || entry === null) continue;
			const rec = entry as Record<string, unknown>;
			const label = str(rec.label ?? '').trim();
			const stage = str(rec.stage ?? '').trim();
			if (!label || !stage) continue;
			// Unknown agent targets fall back to Claudian for older or hand-edited files.
			const agent: AgentTarget = rec.agent === 'copilot' || rec.agent === 'codex' || rec.agent === 'zcode' || rec.agent === 'workbuddy' || rec.agent === 'grokbot' || rec.agent === 'deepseek' || rec.agent === 'kimi' || rec.agent === 'hermes' ? rec.agent : 'claudian';
			const scope = rec.scope === 'stage' ? 'stage' : 'card';
			skills.push({
				id: str(rec.id ?? '').trim() || `sk_${skills.length + 1}_${Math.random().toString(36).slice(2, 8)}`,
				label,
				icon: str(rec.icon ?? '').trim() || 'sparkles',
				agent,
				stage,
				scope,
				skillName: str(rec.skillName ?? '').trim(),
				promptTemplate: str(rec.promptTemplate ?? ''),
			});
		}
	}
	const actions: PipelineAction[] = [];
	if (Array.isArray(raw.actions)) {
		for (const entry of raw.actions) {
			if (typeof entry !== 'object' || entry === null) continue;
			const rec = entry as Record<string, unknown>;
			const label = str(rec.label ?? '').trim();
			const field = str(rec.field ?? '').trim();
			// Options: a YAML list of scalars, trimmed, empties dropped, order
			// kept, deduped — a half-typed row never renders a dead menu item.
			const options = [...new Set((Array.isArray(rec.options) ? rec.options : [])
				.map((o: unknown) => str(o).trim())
				.filter((o: string) => o.length > 0))];
			if (!label || !field || options.length === 0) continue;
			actions.push({
				id: str(rec.id ?? '').trim() || `act_${actions.length + 1}_${Math.random().toString(36).slice(2, 8)}`,
				label,
				icon: str(rec.icon ?? '').trim() || 'square-pen',
				field,
				options,
			});
		}
	}
	const templatePath = str(raw.templatePath ?? '').trim();
	const archiveFolder = str(raw.archiveFolder ?? '').trim().replace(/^\/+|\/+$/g, '');
	const boardStyleRaw = str(raw.boardStyle ?? '').trim();
	const boardStyle = boardStyleRaw === 'trello' || boardStyleRaw === 'solid' || boardStyleRaw === 'blush' ? boardStyleRaw : undefined;
	const filterFields = [...new Set((Array.isArray(raw.filterFields) ? raw.filterFields : [])
		.map((f: unknown) => str(f).trim())
		.filter((f: string) => f.length > 0))];
	const filterDimRaw = str((raw.filter as Record<string, unknown> | undefined)?.dim ?? '').trim();
	const filterDim = filterDimRaw || undefined;
	const filterValue = str((raw.filter as Record<string, unknown> | undefined)?.value ?? '').trim();
	const sortByRaw = str(raw.sortBy ?? '').trim();
	const sortBy = sortByRaw === 'ctime' || sortByRaw === 'platform' || sortByRaw === 'name' || sortByRaw === 'manual' ? sortByRaw : undefined;
	const sortDirRaw = str(raw.sortDir ?? '').trim();
	const sortDir = sortDirRaw === 'asc' || sortDirRaw === 'desc' ? sortDirRaw : undefined;
	const stageOrder: Record<string, string[]> = {};
	if (raw.stageOrder && typeof raw.stageOrder === 'object' && !Array.isArray(raw.stageOrder)) {
		for (const [key, value] of Object.entries(raw.stageOrder as Record<string, unknown>)) {
			if (Array.isArray(value)) stageOrder[key] = [...new Set(value.filter((v): v is string => typeof v === 'string'))];
		}
	}
	const excludeFolders = (Array.isArray(raw.excludeFolders) ? raw.excludeFolders : [])
		.map((f: unknown) => str(f).trim().replace(/^\/+|\/+$/g, ''))
		.filter((f: string) => f.length > 0);
	const cardProperties = (Array.isArray(raw.cardProperties) ? raw.cardProperties : [])
		.map((p: unknown) => str(p).trim())
		.filter((p: string) => p.length > 0);
	// 'status' is the default status field (Rae's vault); the serializer omits
	// it so files stay clean.
	const statusField = str(raw.statusField ?? '').trim() || 'status';
	return {
		rootFolder: str(raw.rootFolder ?? '').trim().replace(/^\/+|\/+$/g, ''),
		statusField,
		stages,
		skills,
		...(actions.length > 0 ? { actions } : {}),
		...(boardStyle ? { boardStyle } : {}),
		...(sortBy ? { sortBy } : {}),
		...(sortDir ? { sortDir } : {}),
		...(Object.keys(stageOrder).length ? { stageOrder } : {}),
		...(filterFields.length > 0 ? { filterFields } : {}),
		...(filterDim ? { filter: { dim: filterDim, ...(filterValue ? { value: filterValue } : {}) } } : {}),
		...(templatePath ? { templatePath } : {}),
		...(archiveFolder ? { archiveFolder } : {}),
		...(excludeFolders.length > 0 ? { excludeFolders } : {}),
		...(cardProperties.length > 0 ? { cardProperties } : {}),
		...(raw.directSend === true ? { directSend: true } : {}),
		...(str(raw.view ?? '').trim() === 'list' ? { view: 'list' as const } : {}),
		...(str(raw.view ?? '').trim() === 'cards' ? { view: 'cards' as const } : {}),
		...(str(raw.stageFilter ?? '').trim() ? { stageFilter: str(raw.stageFilter).trim() } : {}),
	};
}

const SKILLS_HOME_STORE_IDS = new Set(['claude', 'codex', 'workbuddy']);

function parseSkillsConfig(raw: Record<string, unknown>): SkillsSectionConfig {
	const stores = [...new Set((Array.isArray(raw.stores) ? raw.stores : [])
		.map(s => str(s).trim())
		.filter(s => SKILLS_HOME_STORE_IDS.has(s)))];
	const sortModeRaw = str(raw.sortMode ?? '');
	const sortMode = sortModeRaw === 'recent' ? 'recent' as const : undefined;
	const sortDirRaw = str(raw.sortDir ?? '');
	const sortDirDefault = sortMode === 'recent' ? 'desc' : 'asc';
	const sortDir = sortDirRaw === 'asc' || sortDirRaw === 'desc' ? (sortDirRaw !== sortDirDefault ? sortDirRaw : undefined) : undefined;
	const pageSizeRaw = typeof raw.pageSize === 'number' ? raw.pageSize : undefined;
	const pageSize = pageSizeRaw != null && [10, 20, 50, 100].includes(pageSizeRaw) && pageSizeRaw !== 50 ? pageSizeRaw : undefined;
	const pinned = (Array.isArray(raw.pinned) ? raw.pinned : [])
		.map(s => str(s).trim())
		.filter(s => s.length > 0);
	const importTargets = [...new Set((Array.isArray(raw.importTargets) ? raw.importTargets : [])
		.map(s => str(s).trim())
		.filter(s => SKILLS_HOME_STORE_IDS.has(s) || s.startsWith('custom:')))];
	const groups: SkillSectionGroup[] = [];
	if (Array.isArray(raw.groups)) {
		for (const entry of raw.groups) {
			if (typeof entry !== 'object' || entry === null) continue;
			const rec = entry as Record<string, unknown>;
			const id = str(rec.id ?? '').trim();
			const name = str(rec.name ?? '').trim();
			if (!id || !name) continue;
			const keywords = str(rec.keywords ?? '').trim();
			groups.push({ id, name, ...(keywords ? { keywords } : {}) });
		}
	}
	const assignments: Record<string, string> = {};
	if (raw.assignments && typeof raw.assignments === 'object' && !Array.isArray(raw.assignments)) {
		for (const [skill, groupId] of Object.entries(raw.assignments as Record<string, unknown>)) {
			const cleanSkill = skill.trim();
			const cleanId = str(groupId).trim();
			if (cleanSkill && cleanId) assignments[cleanSkill] = cleanId;
		}
	}
	return {
		...(raw.stores !== undefined ? { stores } : {}),
		...(sortMode ? { sortMode } : {}),
		...(sortDir ? { sortDir } : {}),
		...(pinned.length > 0 ? { pinned } : {}),
		...(pageSize ? { pageSize } : {}),
		...(importTargets.length > 0 ? { importTargets } : {}),
		...(raw.groups !== undefined ? { groups } : {}),
		...(Object.keys(assignments).length > 0 ? { assignments } : {}),
		...(raw.groupView === 'groups' || raw.groupView === 'kanban' ? { groupView: raw.groupView } : {}),
		...parseSkillCreateConfig(raw.createSkill),
		...parseCardButtons(raw.cardButtons),
	};
}

/** Per-skill custom launch buttons: { skill: [{id,label,icon,agent,
 *  promptTemplate,directSend}] }. Rows with an unknown agent or a blank id
 *  are dropped (a hand-edited file must not produce dead buttons). */
function parseCardButtons(raw: unknown): { cardButtons?: Record<string, SkillCardButton[]> } {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
	const out: Record<string, SkillCardButton[]> = {};
	for (const [skillName, value] of Object.entries(raw as Record<string, unknown>)) {
		const cleanName = skillName.trim();
		if (!cleanName || !Array.isArray(value)) continue;
		const buttons: SkillCardButton[] = [];
		for (const entry of value) {
			if (typeof entry !== 'object' || entry === null) continue;
			const rec = entry as Record<string, unknown>;
			const agent = str(rec.agent ?? '');
			const id = str(rec.id ?? '').trim();
			if (!SKILL_AGENTS.has(agent) || !id) continue;
			buttons.push({
				id,
				label: str(rec.label ?? ''),
				icon: str(rec.icon ?? ''),
				agent: agent as SkillCardButton['agent'],
				promptTemplate: str(rec.promptTemplate ?? ''),
				...(rec.directSend === true ? { directSend: true } : {}),
			});
		}
		if (buttons.length > 0) out[cleanName] = buttons;
	}
	return Object.keys(out).length > 0 ? { cardButtons: out } : {};
}

/** Localized default PM stages: seeded by parsePmConfig when a pm section
 *  carries none, so a hand-added section works out of the box. Serialize
 *  omits a stage list equal to these (round-trip idempotency). */
export function defaultPmStages(): PmStage[] {
	return [
		t('pm.stage.lead'), t('pm.stage.proposal'), t('pm.stage.contract'),
		t('pm.stage.executing'), t('pm.stage.acceptance'), t('pm.stage.done'),
	].map(label => ({ label }));
}

/** Default PM field schema: every built-in enabled, no label overrides, no
 *  customs. Serialize omits a schema equal to this (round-trip
 *  idempotency); parse falls back to it on a malformed block. */
export function defaultPmFields(): PmFieldSetting[] {
	return PM_DEFAULT_FIELD_ORDER.map(key => ({ key }));
}

/** True when the schema equals defaultPmFields() after normalization. */
function isDefaultPmFields(fields: readonly PmFieldSetting[]): boolean {
	const defaults = defaultPmFields();
	if (fields.length !== defaults.length) return false;
	return fields.every((field, index) =>
		field.key === defaults[index]!.key && !field.label && field.enabled !== false);
}

const PM_FIELD_KEY_RE = /^[A-Za-z0-9_\-]{1,40}$/;

/** Parse the `fields` schema block: built-in keys as-is, other keys gated by
 *  the safe single-line key shape and the reserved-key blacklist (a hand-
 *  authored `type`/`custom` entry could blank the project's membership flag
 *  or flatten its custom map); duplicates drop out (first wins). Returns
 *  undefined for absent/empty/malformed blocks (the default schema). */
function parsePmFields(raw: unknown): PmFieldSetting[] | undefined {
	if (!Array.isArray(raw) || raw.length === 0) return undefined;
	const seen = new Set<string>();
	const out: PmFieldSetting[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
		const rec = item as Record<string, unknown>;
		const key = str(rec.key ?? '').trim();
		if (!key || seen.has(key)) continue;
		if (!isPmBuiltInField(key) && !isValidPmCustomFieldKey(key)) continue;
		seen.add(key);
		const label = str(rec.label ?? '').trim();
		out.push({
			key,
			...(label ? { label } : {}),
			...(rec.enabled === false ? { enabled: false as const } : {}),
		});
	}
	return out.length > 0 ? out : undefined;
}

const PM_AGENTS = new Set(['claudian', 'copilot', 'codex', 'zcode', 'workbuddy', 'grokbot', 'deepseek', 'kimi', 'hermes']);

function parsePmConfig(raw: Record<string, unknown>): PmConfig {
	const pinned = [...new Set(Array.isArray(raw.pinned)
		? (raw.pinned as unknown[]).map(v => str(v).trim()).filter(Boolean)
		: [])];
	const stages: PmStage[] = [];
	const rawStages = raw.stages;
	if (Array.isArray(rawStages)) {
		for (const item of rawStages) {
			const rec = item as Record<string, unknown>;
			const label = str(rec.label ?? '').trim();
			if (!label) continue;
			const color = str(rec.color ?? '').trim();
			stages.push(color ? { label, color } : { label });
		}
	}
	const skills: PmSkill[] = [];
	const rawSkills = raw.skills;
	if (Array.isArray(rawSkills)) {
		for (const item of rawSkills) {
			const rec = item as Record<string, unknown>;
			const label = str(rec.label ?? '').trim();
			if (!label) continue;
			const agent = str(rec.agent ?? '').trim();
			if (!PM_AGENTS.has(agent)) continue;
			skills.push({
				id: str(rec.id ?? '').trim() || `pms_${label}_${skills.length}`,
				label,
				icon: str(rec.icon ?? '').trim() || 'sparkles',
				agent: agent as PmSkill['agent'],
				skillName: str(rec.skillName ?? '').trim(),
				promptTemplate: str(rec.promptTemplate ?? ''),
				...(rec.directSend === true ? { directSend: true } : {}),
			});
		}
	}
	const excludeFolders = Array.isArray(raw.excludeFolders)
		? (raw.excludeFolders as unknown[]).map(v => str(v).trim()).filter(Boolean)
		: [];
	const order = [...new Set(Array.isArray(raw.order)
		? (raw.order as unknown[]).map(v => str(v).trim()).filter(Boolean)
		: [])];
	const sortModeRaw = str(raw.sortMode ?? '');
	const sortMode = sortModeRaw === 'name' || sortModeRaw === 'milestone' || sortModeRaw === 'keyDate' ? sortModeRaw : undefined;
	// Compact cards survive as a parse-level escape hatch (the toggle left
	// the UI with the overview-card redesign): hand-written
	// `cardSize: compact` still yields the tight kanban cards.
	const pmCardSize = str(raw.cardSize ?? '').trim() === 'compact' ? 'compact' as const : undefined;
	const ganttSources: NonNullable<PmConfig['ganttSources']> = [];
	if (Array.isArray(raw.ganttSources)) {
		for (const value of raw.ganttSources as unknown[]) {
			if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
			const source = value as Record<string, unknown>;
			if (typeof source.path !== 'string' || typeof source.chartId !== 'string') continue;
			ganttSources.push({ path: source.path, chartId: source.chartId,
				...(source.kind === 'project' || source.kind === 'chart' ? { kind: source.kind } : {}) });
		}
	}
	const fields = parsePmFields(raw.fields);
	return {
		rootFolder: str(raw.rootFolder ?? '').trim(),
		...(raw.viewMode === 'gantt' ? { viewMode: 'gantt' as const } : {}),
		...(['day', 'week', 'month'].includes(str(raw.ganttScale)) ? { ganttScale: raw.ganttScale as PmConfig['ganttScale'] } : {}),
		...(['projects', 'todos', 'milestones', 'all'].includes(str(raw.ganttFilter)) ? { ganttFilter: raw.ganttFilter as PmConfig['ganttFilter'] } : {}),
		...(str(raw.ganttProjectPath ?? '').trim() ? { ganttProjectPath: str(raw.ganttProjectPath).trim() } : {}),
		...(Array.isArray(raw.ganttCollapsed) ? { ganttCollapsed: raw.ganttCollapsed.filter((v): v is string => typeof v === 'string') } : {}),
		...(Array.isArray(raw.ganttSources) ? { ganttSources } : {}),
		stages: stages.length > 0 ? stages : defaultPmStages(),
		...(fields ? { fields } : {}),
		...(str(raw.workNoteTemplate ?? '').trim() ? { workNoteTemplate: str(raw.workNoteTemplate).trim() } : {}),
		...(str(raw.archiveFolder ?? '').trim() ? { archiveFolder: str(raw.archiveFolder).trim() } : {}),
		...(skills.length > 0 ? { skills } : {}),
		...(excludeFolders.length > 0 ? { excludeFolders } : {}),
		...(order.length > 0 ? { order } : {}),
		...(sortMode ? { sortMode } : {}),
		...(pmCardSize ? { cardSize: pmCardSize } : {}),
		...(raw.groupView === 'blocks' || raw.groupView === 'kanban' ? { groupView: raw.groupView } : raw.groupView === true ? { groupView: 'blocks' as const } : {}),
		...(pinned.length > 0 ? { pinned } : {}),
		...(raw.showMoney === false ? { showMoney: false as const } : {}),
	};
}

const SKILL_AGENTS = new Set(['claudian', 'copilot', 'codex', 'zcode', 'workbuddy', 'grokbot', 'deepseek', 'kimi', 'hermes']);

function parseSkillCreateConfig(raw: unknown): { createSkill?: SkillCreateConfig } {
	if (typeof raw !== 'object' || raw === null) return {};
	const rec = raw as Record<string, unknown>;
	const agent = str(rec.agent ?? '');
	const skillName = str(rec.skillName ?? '').trim();
	if (!SKILL_AGENTS.has(agent) || !skillName) return {};
	const promptTemplate = str(rec.promptTemplate ?? '');
	return {
		createSkill: {
			agent: agent as SkillCreateConfig['agent'],
			skillName,
			promptTemplate,
			...(rec.directSend === true ? { directSend: true } : {}),
		},
	};
}

function splitByH2(body: string): Array<{ heading: string; content: string }> {
	const lines = body.split('\n');
	const sections: Array<{ heading: string; content: string }> = [];
	let current: { heading: string; lines: string[] } | null = null;

	for (const line of lines) {
		if (line.startsWith('## ')) {
			if (current) {
				sections.push({ heading: current.heading, content: current.lines.join('\n').trim() });
			}
			current = { heading: line.slice(3).trim(), lines: [] };
		} else if (current) {
			current.lines.push(line);
		}
	}

	if (current) {
		sections.push({ heading: current.heading, content: current.lines.join('\n').trim() });
	}

	return sections;
}

function parseCards(content: string, columnName: string): DashboardCard[] {
	const blocks = splitByH3(content);
	return blocks.map(block => parseCard(block, columnName));
}

function splitByH3(content: string): Array<{ title: string; body: string }> {
	const lines = content.split('\n');
	const blocks: Array<{ title: string; body: string }> = [];
	let current: { title: string; lines: string[] } | null = null;

	for (const line of lines) {
		if (line.startsWith('### ')) {
			if (current) {
				blocks.push({ title: current.title, body: current.lines.join('\n').trim() });
			}
			current = { title: line.slice(4).trim(), lines: [] };
		} else if (current) {
			current.lines.push(line);
		}
	}

	if (current) {
		blocks.push({ title: current.title, body: current.lines.join('\n').trim() });
	}

	return blocks;
}

function parseCard(block: { title: string; body: string }, columnName: string): DashboardCard {
	const { metadata, tasks, docs, blockquote, cleanBody } = extractCardParts(block.body);
	const cardType = detectCardType(tasks, blockquote, metadata);
	const weatherConfig = cardType === 'weather' ? parseWeatherConfig(metadata) : undefined;
	const trackerConfig = cardType === 'tracker' ? parseTrackerConfig(metadata) : undefined;

	return {
		id: metadata.id ?? generateId(block.title, columnName),
		title: block.title,
		type: cardType,
		noteStyle: metadata.noteStyle === 'cover' || metadata.noteStyle === 'plain' ? metadata.noteStyle : undefined,
		column: columnName,
		body: cleanBody,
		tasks,
		docs,
		url: extractUrl(metadata),
		wikiLink: extractWikiLink(metadata),
		progress: extractProgress(metadata),
		streak: extractStreak(metadata),
		dueDate: extractDue(metadata),
		blockquote,
		color: normalizeHexColor(metadata.color),
		coverImage: metadata.cover ?? '',
		coverPos: parseFocalPoint(metadata.coverPos),
		width: parseInt(metadata.width ?? '0', 10) || 0,
			size: parseCardSize(metadata.size),
		gridCols: parseInt(metadata.cols ?? '0', 10) || 0,
		gridRows: parseInt(metadata.rows ?? '0', 10) || 0,
		gridCol: parseInt(metadata.gcol ?? '0', 10) || 0,
		gridRow: parseInt(metadata.grow ?? '0', 10) || 0,
			weatherConfig,
			trackerConfig,
	};
}

export function extractCardParts(body: string): {
	metadata: Record<string, string>;
	tasks: TaskItem[];
	docs: DocNode[];
	blockquote: string;
	cleanBody: string;
} {
	const lines = body.split('\n');
	const metadata: Record<string, string> = {};
	let tasks: TaskItem[] = [];
	const docLines: string[] = [];
	const bodyLines: string[] = [];
	let blockquote = '';
	let ancestors: { indent: number; path: number[] }[] = [];

	for (const line of lines) {
		const trimmed = line.trim();
		const indent = (line.match(/^[\t ]*/)?.[0] ?? '').replace(/\t/g, '    ').length;

		const kvMatch = trimmed.match(/^(\w+):\s*(.+)$/);
		if (kvMatch && kvMatch[1] && kvMatch[2] && KNOWN_METADATA_KEYS.has(kvMatch[1])) {
			metadata[kvMatch[1]] = kvMatch[2];
			ancestors = [];
			continue;
		}

		const taskMatch = trimmed.match(/^- \[([ xX])\]\s*(.+)$/);
		if (taskMatch && taskMatch[1] && taskMatch[2]) {
			let taskText = taskMatch[2];
			let taskReminder: string | undefined;
			let taskDueDate: string | undefined;
			let taskScheduledDate: string | undefined;
			let taskCollapsed = false;
			const collapsedMatch = taskText.match(COLLAPSED_REGEX);
			if (collapsedMatch) {
				taskText = taskText.replace(COLLAPSED_REGEX, '');
				taskCollapsed = true;
			}
			const reminderMatch = taskText.match(REMINDER_REGEX);
			if (reminderMatch) {
				taskText = taskText.replace(REMINDER_REGEX, '');
				taskReminder = reminderMatch[2] ? `${reminderMatch[1]} ${reminderMatch[2]}` : reminderMatch[1];
			}
			const dueMatch = taskText.match(DUE_EMOJI_REGEX);
			if (dueMatch) {
				taskText = taskText.replace(DUE_EMOJI_REGEX, '');
				taskDueDate = dueMatch[1];
			}
			const scheduledMatch = taskText.match(SCHEDULED_EMOJI_REGEX);
			if (scheduledMatch) {
				taskText = taskText.replace(SCHEDULED_EMOJI_REGEX, '');
				taskScheduledDate = scheduledMatch[1];
			}
			taskText = taskText.split(TASK_NEWLINE_ESCAPE).join('\n');
			const node: TaskItem = { checked: taskMatch[1] !== ' ', text: taskText, reminder: taskReminder, dueDate: taskDueDate, scheduledDate: taskScheduledDate, collapsed: taskCollapsed };
			ancestors = ancestors.filter(parent => parent.indent < indent);
			const parent = ancestors[ancestors.length - 1];
			const path = parent
				? [...parent.path, getTaskByPath(tasks, parent.path)?.children?.length ?? 0]
				: [tasks.length];
			tasks = parent ? appendChild(tasks, parent.path, node) : [...tasks, node];
			ancestors = [...ancestors, { indent, path }];
			continue;
		}

		const docMatch = line.match(DOC_LINE_REGEX);
		if (docMatch) {
			docLines.push(line);
			continue;
		}

		ancestors = [];

		if (trimmed.startsWith('> ')) {
			blockquote += (blockquote ? '\n' : '') + trimmed.slice(2);
			continue;
		}

		if (trimmed) {
			bodyLines.push(trimmed);
		}
	}

	return { metadata, tasks, docs: parseDocTree(docLines), blockquote, cleanBody: bodyLines.join('\n') };
}

const DOC_TREE_INDENT = 4;

// Parse document-link lines (optionally nested list / indented) into a tree.
// Stack-based so arbitrary nesting depth is supported (unlike tasks' single parent).
function parseDocTree(rawLines: string[]): DocNode[] {
	const root: DocNode[] = [];
	const stack: { depth: number; node: DocNode }[] = [];
	for (const line of rawLines) {
		const m = line.match(DOC_LINE_REGEX);
		if (!m) continue;
		const indentSpaces = (m[1] ?? '').replace(/\t/g, '    ');
		const depth = Math.floor(indentSpaces.length / DOC_TREE_INDENT);
		const node: DocNode = { path: m[2]! };
		if (m[3]) node.collapsed = true;
		while (stack.length && stack[stack.length - 1]!.depth >= depth) stack.pop();
		if (stack.length === 0) {
			root.push(node);
		} else {
			const parent = stack[stack.length - 1]!.node;
			parent.children = [...(parent.children ?? []), node];
		}
		stack.push({ depth, node });
	}
	return root;
}

function serializeDocTree(docs: DocNode[]): string[] {
	const lines: string[] = [];
	const write = (node: DocNode, indent: number) => {
		const prefix = indent > 0 ? '    '.repeat(indent) : '';
		let line = `${prefix}- [[${node.path}]]`;
		if (node.collapsed) line += ` <!--collapsed-->`;
		lines.push(line);
		for (const child of node.children ?? []) write(child, indent + 1);
	};
	for (const doc of docs) write(doc, 0);
	return lines;
}

function detectCardType(
	tasks: TaskItem[],
	blockquote: string,
	metadata: Record<string, string>,
): CardType {
	if (metadata.type === 'generic') return 'generic';
	if (metadata.type === 'task') return 'task';
	if (metadata.type === 'project') return 'project';
	if (metadata.type === 'weather') return 'weather';
	if (metadata.type === 'tracker') return 'tracker';

	const link = metadata.link ?? '';

	if (tasks.length > 0) return 'task';
	if (blockquote) return 'note';
	if (metadata.streak) return 'habit';
	if (link.startsWith('[[')) return 'project';
	if (link.startsWith('http')) return 'link';
	if (metadata.progress) return 'project';
	return 'generic';
}

function parseCardSize(raw: string | undefined): CardSize {
	const v = (raw ?? '').toUpperCase().trim();
	if (v === 'S' || v === 'L') return v;
	return 'M';
}

function extractUrl(metadata: Record<string, string>): string {
	const link = metadata.link ?? '';
	return link.startsWith('http') ? link : '';
}

function extractWikiLink(metadata: Record<string, string>): string {
	const link = metadata.link ?? '';
	const match = link.match(/^\[\[(.+)]]$/);
	return match && match[1] ? match[1] : '';
}

function extractProgress(metadata: Record<string, string>): number {
	if (!metadata.progress) return -1;
	const num = parseInt(metadata.progress.replace('%', ''), 10);
	return isNaN(num) ? -1 : Math.min(100, Math.max(0, num));
}

function extractStreak(metadata: Record<string, string>): number {
	if (!metadata.streak) return 0;
	const num = parseInt(metadata.streak, 10);
	return isNaN(num) ? 0 : num;
}

function extractDue(metadata: Record<string, string>): string {
	return metadata.due ?? '';
}

function generateId(title: string, column: string): string {
	const raw = `${title}::${column}`;
	let hash = 0;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw.charCodeAt(i);
		hash = ((hash << 5) - hash) + ch;
		hash |= 0;
	}
	return `card-${Math.abs(hash).toString(36)}`;
}

function escapeYamlString(str: string): string {
	return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
}

function dequote(value: string): string {
	if (value.startsWith('"') && value.endsWith('"')) {
		return value.slice(1, -1).replace(/\\\\/g, '\\').replace(/\\"/g, '"');
	}
	if (value.startsWith("'") && value.endsWith("'")) {
		return value.slice(1, -1);
	}
	return value;
}

function parseWeatherConfig(metadata: Record<string, string>): WeatherConfig {
	return {
		latitude: parseFloat(metadata.lat ?? '0') || 0,
		longitude: parseFloat(metadata.lon ?? '0') || 0,
		cityName: dequote(metadata.city ?? ''),
	};
}

function parseTrackerConfig(metadata: Record<string, string>): TrackerConfig {
	const style = metadata.style ?? 'line';
	return {
		key: metadata.track ?? '',
		days: parseInt(metadata.days ?? '14', 10) || 14,
		style: style === 'heatmap' || style === 'bar' ? style : 'line',
	};
}
