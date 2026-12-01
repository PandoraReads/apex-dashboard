/**
 * PM board modal × field schema (Rae, 2026-12-01): the dossier tiles and the
 * edit form follow the section's configurable metadata schema — disabled
 * fields drop out everywhere, labels honor overrides, custom frontmatter-key
 * fields tile AND edit through their raw key.
 *
 * Frontmatter writes go through a fileManager.processFrontMatter stub that
 * mirrors the real one's observe-and-mutate contract over an in-memory note.
 *
 * Run: `npm run test:pm-fields-ui`
 */
import { strict as assert } from 'node:assert';
import { El, findByClass } from './mini-dom';
import { Notice } from 'obsidian';
import { PmBoardModal } from '../src/pm-board-modal';
import { PmConfigModal } from '../src/pm-config-modal';
import { parseNoteFrontmatter } from '../src/pm-model';
import { t } from '../src/i18n';

const stubBody = new El('body');
(globalThis as unknown as Record<string, unknown>).activeDocument = {
	querySelector: () => null,
	addEventListener: () => {},
	removeEventListener: () => {},
	dispatchEvent: () => true,
	body: stubBody,
};

const BODY = [
	'## 里程碑',
	'- [x] 需求确认',
	'- [ ] 初稿',
	'## 待办',
	'- [ ] 发素材',
	'',
].join('\n');

/** In-memory note: the frontmatter record is the source of truth; reads
 *  regenerate the markdown from it (the board re-reads after every write). */
let fm: Record<string, unknown> = {
	type: 'project', intro: '官网改版', stage: '执行中', status: '等素材',
	client: 'Acme', income: 12000, budget: '30000', payment: '尾款 30%',
	nextStep: '发初稿', deliverables: '5 页官网',
};

const content = (): string => {
	const lines = ['---'];
	for (const [key, value] of Object.entries(fm)) {
		lines.push(typeof value === 'number' ? `${key}: ${value}` : `${key}: ${JSON.stringify(String(value))}`);
	}
	lines.push('---', '', BODY);
	return lines.join('\n');
};

const file = { path: '项目/A官网.md', basename: 'A官网', stat: { mtime: 1, ctime: 1 } };
const app = {
	vault: {
		read: async (): Promise<string> => content(),
		getFiles: (): Array<{ path: string }> => [],
	},
	metadataCache: { getFileCache: () => ({ frontmatter: fm }) },
	fileManager: {
		// Mirror processFrontMatter: hand the callback a mutable record, then
		// the note re-renders from it on the next read.
		processFrontMatter: async (_f: unknown, cb: (obj: Record<string, unknown>) => void): Promise<void> => {
			cb(fm);
		},
	},
	workspace: { on: () => () => {}, offref: () => {} },
};

const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

/** The stub Notice records every toast; typed through a cast because the
 *  real obsidian typings (used by tsc) have no static `messages`. */
const noticeLog = (): string[] => (Notice as unknown as { messages: string[] }).messages;

async function main(): Promise<void> {
	const schema = [
		{ key: 'intro' }, { key: 'stage' }, { key: 'client', label: '甲方' }, { key: 'cycle' },
		{ key: 'keyDate' }, { key: 'nextStep' }, { key: 'deliverables' }, { key: 'payment' },
		{ key: 'status', enabled: false }, { key: 'income', enabled: false },
		{ key: 'budget' },
	];
	const modal = new PmBoardModal(app as never, file as never, {
		rootFolder: '项目', stages: [{ label: '执行中' }], fields: schema,
	} as never);
	modal.open();
	(modal as unknown as { onOpen(): void }).onOpen();
	await flush();

	const board = modal.contentEl as unknown as El;

	// --- 1. Dossier: schema-gated tiles with overridden labels. ---
	{
		const ov = findByClass(board, 'dashboard-pmsec-ov')[0] ?? assert.fail('dossier rendered');
		const tileLabels = findByClass(ov, 'dashboard-pmsec-tile-label').map(el => el.textContent);
		assert.ok(tileLabels.includes('甲方'), 'client tile carries the overridden label');
		assert.ok(!tileLabels.includes('客户'), 'default client label replaced');
		assert.ok(!tileLabels.includes('状态'), 'disabled status never tiles');
		assert.ok(!tileLabels.includes('收入'), 'disabled income never tiles');
		assert.ok(!ov.textContent.includes('等素材'), 'disabled status value absent from the dossier');
		assert.ok(ov.textContent.includes('30000'), 'custom budget value tiles');
		// The dossier keeps its pre-schema layout: the next-step hero leads.
		assert.equal(tileLabels[0], t('pm.nextUp'), 'next-step hero tile still leads the dossier');
	}

	// --- 2. Edit form: rows follow the schema; custom keys edit their raw key. ---
	{
		const editBtn = findByClass(board, 'dashboard-pmsec-ov-edit')[0] ?? assert.fail('edit entry rendered');
		editBtn.click();
		await flush();
		const form = findByClass(board, 'dashboard-pmsec-edit')[0] ?? assert.fail('edit form rendered');
		const rows = findByClass(form, 'dashboard-library-config-inline-row');
		const labels = rows.map(row => findByClass(row, 'dashboard-library-config-inline-label')[0]?.textContent ?? '');
		assert.ok(labels.includes('甲方'), 'client row carries the override label');
		assert.ok(!labels.includes('状态'), 'disabled status has no form row');
		assert.ok(!labels.includes('收入'), 'disabled income has no form row');
		assert.ok(labels.includes('budget'), 'custom budget row present (label defaults to the key)');
		assert.ok(labels.includes('分组标签'), 'structural group row stays');
		// Type into the budget row → change writes frontmatter budget.
		const budgetRow = rows.find(row => (findByClass(row, 'dashboard-library-config-inline-label')[0]?.textContent ?? '') === 'budget')!;
		const input = findByClass(budgetRow, 'dashboard-modal-input')[0]!;
		assert.equal(input.value, '30000', 'budget input seeded from frontmatter');
		input.value = '50000';
		input.dispatchEvent({ type: 'change', target: input });
		await flush();
		assert.equal(fm['budget'], '50000', 'custom field writes under its raw frontmatter key');
		assert.equal(fm['status'], '等素材', 'disabled field data untouched');
		assert.equal(fm['income'], 12000, 'disabled income data untouched');
	}

	// --- 3. Round-trip sanity: the re-read frontmatter parses back. ---
	assert.equal(parseNoteFrontmatter(content())['budget'], '50000', 'note content reflects the write');

	(modal as unknown as { close(): void }).close();

	// --- 4. Config modal: label + toggle edits must survive each other, and
	//     reserved keys are refused (review 2026-12-01). ---
	{
		const saved: Array<{ fields?: Array<{ key: string; label?: string; enabled?: boolean }>; stages?: Array<{ label?: string; color?: string }> }> = [];
		const cfgModal = new PmConfigModal(app as never, {
			rootFolder: '项目', stages: [{ label: '执行中' }],
			fields: [
				{ key: 'intro' }, { key: 'stage' }, { key: 'status' }, { key: 'client' }, { key: 'income' },
				{ key: 'cycle' }, { key: 'keyDate' }, { key: 'nextStep' }, { key: 'deliverables' }, { key: 'payment' },
			],
		} as never, config => {
			saved.push(config as { fields?: Array<{ key: string; label?: string; enabled?: boolean }>; stages?: Array<{ label?: string; color?: string }> });
		});
		cfgModal.open();
		(cfgModal as unknown as { onOpen(): void }).onOpen();

		const root = cfgModal.contentEl as unknown as El;
		const fieldRows = findByClass(root, 'dashboard-pmsec-cfg-field-row');
		assert.equal(fieldRows.length, 10, 'one row per built-in');
		// The client row: type a label, THEN flip the toggle — both must land
		// in the saved schema (the stale-closure bug kept only the last one).
		const clientRow = fieldRows[3]!;
		const labelInput = findByClass(clientRow, 'dashboard-pipeline-cfg-input')[0]!;
		labelInput.value = '甲方';
		labelInput.dispatchEvent({ type: 'input', target: labelInput });
		const toggle = findByClass(clientRow, 'dashboard-pipeline-cfg-toggle')[0]!;
		toggle.checked = false;
		toggle.dispatchEvent({ type: 'change', target: toggle });
		// Stages rows share the fixed closure bug — prove the same fix there.
		const stageRow = findByClass(root, 'dashboard-pipeline-cfg-stage-row')[0]!;
		const stageLabel = findByClass(stageRow, 'dashboard-pipeline-cfg-input')[0]!;
		stageLabel.value = '意向';
		stageLabel.dispatchEvent({ type: 'input', target: stageLabel });
		const stageColor = findByClass(stageRow, 'dashboard-pipeline-cfg-color')[0]!;
		stageColor.value = '#123456';
		stageColor.dispatchEvent({ type: 'input', target: stageColor });

		const saveBtn = findByClass(root, 'dashboard-modal-btn--confirm');
		(saveBtn[saveBtn.length - 1] ?? assert.fail('save button rendered')).click();

		const emitted = saved[0] ?? assert.fail('save emitted a config');
		const client = emitted.fields?.find(f => f.key === 'client');
		assert.deepEqual(client, { key: 'client', label: '甲方', enabled: false }, 'label AND disabled state both survive');
		assert.equal(emitted.fields?.find(f => f.key === 'stage')?.enabled, undefined, 'untouched rows stay enabled');
		assert.equal(emitted.stages?.[0]?.label, '意向', 'stage label kept');
		assert.equal(emitted.stages?.[0]?.color, '#123456', 'stage color kept alongside the label');

		// Reserved keys refused with the dedicated message.
		(cfgModal as unknown as { onOpen(): void }).onOpen();
		const root2 = cfgModal.contentEl as unknown as El;
		const keyInput = findByClass(root2, 'dashboard-pipeline-cfg-input')
			.find(el => el.getAttribute('placeholder') === t('pm.cfgFieldKeyPh')) ?? assert.fail('add-field key input rendered');
		const addBtn = findByClass(root2, 'dashboard-modal-btn--confirm')
			.find(el => el.textContent === t('pm.cfgAddField')) ?? assert.fail('add-field button rendered');
		const before = noticeLog().length;
		keyInput.value = 'type';
		addBtn.click();
		assert.equal(noticeLog().length - before, 1, 'reserved key refused with one notice');
		assert.equal(noticeLog()[noticeLog().length - 1], t('pm.cfgFieldReservedKey'), 'the reserved-key message names the problem');
		(cfgModal as unknown as { close(): void }).close();
	}

	console.log('verify-pm-fields-ui: all assertions passed');
}

void main();
