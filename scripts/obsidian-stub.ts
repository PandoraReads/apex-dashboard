// Minimal `obsidian` stub so test bundles can import modules that pull in
// `requestUrl` at runtime. Only what the scripts under test need; network
// paths are never exercised by these checks.
import { El } from './mini-dom';

export interface StubRequestUrlResponse {
	json?: unknown;
	status?: number;
	text?: string;
}
type RequestUrlLike = (opts: unknown) => Promise<StubRequestUrlResponse>;

let requestUrlImpl: RequestUrlLike = async () => ({ json: {} });

export const requestUrl: RequestUrlLike = (opts) => requestUrlImpl(opts);

/** Test seam: swap the network function for a verification script. Pass null
 *  to restore the default no-op response. */
export function __stubRequestUrl(impl: RequestUrlLike | null): void {
	requestUrlImpl = impl ?? (async () => ({ json: {} }));
}

// Modal base for config-modal tests: wire contentEl/containerEl to mini-DOM
// nodes, with `parentElement` staying null so optional-chained parent calls
// (e.g. `containerEl.parentElement?.addClass(...)`) short-circuit like a
// top-level modal in Obsidian.
export class Modal {
	app: unknown;
	contentEl: El;
	containerEl: El;
	modalEl: El;
	/** Most recently OPENED modal instance (same pattern as Menu.last) — lets
	 *  verification scripts capture modals a UI under test spawns internally. */
	static last: Modal | null = null;

	constructor(app: unknown) {
		this.app = app;
		this.contentEl = new El('div');
		this.containerEl = new El('div');
		this.modalEl = new El('div');
	}

	open(): void { Modal.last = this; }
	close(): void {}
}

// Runtime markers for value imports in modules under test.
export class TFolder {}
export class App {}
export class TFile {}
export class MarkdownView {}
export class WorkspaceLeaf {}

// ItemView base for lifecycle tests (material view): containerEl mirrors the
// real two-child layout (header, content) so views rendering into
// `children[1]` mount unchanged, and `app` is whatever the test seeded on the
// leaf. registerEvent is a no-op — vault listeners are driven by hand where a
// script needs them.
export class ItemView {
	app: App;
	leaf: WorkspaceLeaf;
	containerEl: El;
	constructor(leaf: WorkspaceLeaf) {
		this.leaf = leaf;
		this.app = (leaf as unknown as { app?: App }).app ?? new App();
		this.containerEl = new El('div');
		this.containerEl.appendChild(new El('div'));
		this.containerEl.appendChild(new El('div'));
	}
	registerEvent(_ref: unknown): unknown { return null; }
}
export class Notice {
	/** Every message ever shown, in order — lets verification scripts assert
	 *  on notice text without a real toast. */
	static messages: string[] = [];
	constructor(message: string) { Notice.messages.push(message); }
	show() {}
	hide() {}
}
// Functional Menu stub: records items (title + click) so scripts can drive
// native menus without a DOM — click an item to fire its onClick, `dismiss()`
// to fire the onHide callback (menu closed without a pick). `Menu.last`
// exposes the most recently created menu to the test.
export interface StubMenuItem {
	title: string;
	checked: boolean;
	click(): void;
}
export class Menu {
	static last: Menu | null = null;
	items: StubMenuItem[] = [];
	private hideCb: (() => void) | null = null;

	constructor() {
		Menu.last = this;
	}

	addItem(cb: (item: unknown) => void): this {
		let clickFn: (() => void) | null = null;
		const item = {
			title: '',
			checked: false,
			setTitle(t: string) { this.title = t; return this; },
			setIcon(_icon: string) { return this; },
			setChecked(c: boolean) { this.checked = c; return this; },
			setDisabled(_disabled: boolean) { return this; },
			setWarning(_warning: boolean) { return this; },
			onClick(fn: () => void) { clickFn = fn; return this; },
			click: () => { clickFn?.(); },
		};
		cb(item);
		this.items.push(item);
		return this;
	}

	addSeparator(): this { return this; }

	showAtMouseEvent(_e: unknown): this { return this; }
	showAtPosition(_pos: unknown): this { return this; }
	onHide(cb: () => void): this { this.hideCb = cb; return this; }
	dismiss(): void { this.hideCb?.(); }
}
export function normalizePath(path: string): string { return path; }
export const Platform = { isMobile: false, isMobileApp: false };
// Records the icon name on the element's dataset so tests can assert icon
// selection (mini-dom's dataset proxy stores it as data-icon).
export function setIcon(el: unknown, icon: string): void {
	const dataset = (el as { dataset?: Record<string, string> }).dataset;
	if (dataset) dataset.icon = icon;
}
// Registered custom icons are inert in tests — nothing asserts their pixels.
export function addIcon(_name: string, _svg: string): void {}
export function removeIcon(_name: string): void {}

// Component base for MarkdownRenderer.render's lifecycle argument (the real
// one is the ItemView). Trivial here — nothing in the scripts loads children,
// but load/unload must exist (the RSS reader modal manages one's lifecycle).
export class Component {
	load(): void {}
	unload(): void {}
}
// MarkdownRenderer stand-in: records the exact markdown source it was handed
// as a CHILD ELEMENT (appendText's text slot would be invisible to
// textContent once the container has element children), so verify scripts can
// assert what the memo view would render and that the swap moved real nodes.
export const MarkdownRenderer = {
	render: async (_app: unknown, markdown: string, el: unknown): Promise<void> => {
		(el as unknown as { createDiv(o?: { text?: string }): void }).createDiv({ text: `[md]${markdown}` });
	},
};

// FuzzySuggestModal base for modules that import it: enough surface for the
// icon-picker checks (getItems/getSuggestions/onChooseItem round trip).
export interface FuzzyMatch<T> {
	item: T;
}
export class FuzzySuggestModal<T> {
	app: unknown;
	emptyStateText = '';
	constructor(app: unknown) { this.app = app; }
	open(): void {}
	close(): void {}
	setPlaceholder(_text: string): void {}
	// Narrow the unused-generic warning; the stand-in never items items.
	getItems(): T[] { return []; }
	getItemText(_item: T): string { return ''; }
	onChooseItem(_item: T): void {}
	getSuggestions(query: string): FuzzyMatch<T>[] {
		const q = query.toLowerCase();
		return this.getItems()
			.filter(item => this.getItemText(item).toLowerCase().includes(q))
			.map(item => ({ item }));
	}
}

// Minimal moment() for date-only code paths (daily-notes computes note paths
// and "today" via momentOf/nowMoment + .format('YYYY-MM-DD')). Only the
// surface datetime.ts declares; calendar units are granular enough for the
// scripts that rely on them.
type StubMoment = {
	format(fmt?: string): string;
	startOf(unit: string): StubMoment;
	subtract(amount: number, unit: string): StubMoment;
	clone(): StubMoment;
	valueOf(): number;
	isValid(): boolean;
};
export function moment(input?: number | string, _format?: string, _strict?: boolean): StubMoment {
	const date = input == null
		? new Date()
		: typeof input === 'number'
			? new Date(input)
			: new Date(/^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T00:00:00` : input);
	const wrap = (d: Date): StubMoment => ({
		format: (fmt = 'YYYY-MM-DD') => fmt
			.replace('YYYY', String(d.getFullYear()))
			.replace('MM', String(d.getMonth() + 1).padStart(2, '0'))
			.replace('DD', String(d.getDate()).padStart(2, '0'))
			.replace('HH', String(d.getHours()).padStart(2, '0'))
			.replace('mm', String(d.getMinutes()).padStart(2, '0'))
			.replace('ss', String(d.getSeconds()).padStart(2, '0')),
		startOf: (unit) => wrap(startOfUnit(d, unit)),
		subtract: (amount, unit) => wrap(addUnit(d, -amount, unit)),
		clone: () => wrap(new Date(d.getTime())),
		valueOf: () => d.getTime(),
		isValid: () => !isNaN(d.getTime()),
	});
	return wrap(date);
}
function startOfUnit(d: Date, unit: string): Date {
	const out = new Date(d.getTime());
	if (unit.startsWith('day')) out.setHours(0, 0, 0, 0);
	else if (unit.startsWith('month')) { out.setDate(1); out.setHours(0, 0, 0, 0); }
	else if (unit.startsWith('year')) { out.setMonth(0, 1); out.setHours(0, 0, 0, 0); }
	else if (unit.startsWith('hour')) out.setMinutes(0, 0, 0);
	else if (unit.startsWith('minute')) out.setSeconds(0, 0);
	return out;
}
function addUnit(d: Date, amount: number, unit: string): Date {
	const out = new Date(d.getTime());
	if (unit.startsWith('day')) out.setDate(out.getDate() + amount);
	else if (unit.startsWith('month')) out.setMonth(out.getMonth() + amount);
	else if (unit.startsWith('year')) out.setFullYear(out.getFullYear() + amount);
	else if (unit.startsWith('hour')) out.setHours(out.getHours() + amount);
	else if (unit.startsWith('minute')) out.setMinutes(out.getMinutes() + amount);
	return out;
}

/** Minimal Setting stand-in: verify scripts never instantiate it — the export
 *  only needs to exist so bundles importing it from 'obsidian' resolve. */
export class Setting {
	constructor(_container?: unknown) {}
	setName() { return this; }
	setDesc() { return this; }
	setHeading() { return this; }
	addText() { return this; }
	addToggle() { return this; }
	addDropdown() { return this; }
	addSlider() { return this; }
	addButton() { return this; }
	addExtraButton() { return this; }
}
