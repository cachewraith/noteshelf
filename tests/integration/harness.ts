import { App } from '../mocks/obsidian';
import manifestJson from '../../manifest.json';
import NoteShelfPlugin from '../../src/main';
import { VIEW_TYPE_NOTESHELF } from '../../src/constants';
import { NoteShelfView } from '../../src/views/NoteShelfView';

export type VaultSpec = Record<
	string,
	string | { content?: string; mtime?: number; ctime?: number }
>;

export interface Harness {
	app: App;
	plugin: NoteShelfPlugin;
}

/** Creates an app with the given files (keys ending in "/" are folders) and loads the plugin. */
export async function setup(files: VaultSpec = {}, savedData: unknown = null): Promise<Harness> {
	const app = new App();
	for (const [path, spec] of Object.entries(files)) {
		if (path.endsWith('/')) app.vault.addFolder(path.slice(0, -1));
		else if (typeof spec === 'string') app.vault.addFile(path, spec);
		else app.vault.addFile(path, spec.content ?? '', spec);
	}
	const plugin = new NoteShelfPlugin(app as never, manifestJson);
	(plugin as unknown as { storedData: unknown }).storedData = savedData;
	await plugin.onload();
	app.workspace.triggerLayoutReady();
	return { app, plugin };
}

export async function openView(harness: Harness): Promise<NoteShelfView> {
	const view = await harness.plugin.activateView();
	if (!view) throw new Error('NoteShelf view did not open');
	await settle();
	return view;
}

/** Waits for debounced vault refreshes, search debounce and animation frames. */
export async function settle(ms = 220): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, ms));
	await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
	await Promise.resolve();
}

export function viewLeaves(harness: Harness): number {
	return harness.app.workspace.getLeavesOfType(VIEW_TYPE_NOTESHELF).length;
}

export function $(view: NoteShelfView, selector: string): HTMLElement {
	const el = view.contentEl.querySelector<HTMLElement>(selector);
	if (!el) throw new Error(`Missing element ${selector}`);
	return el;
}

export function $$(view: NoteShelfView, selector: string): HTMLElement[] {
	return Array.from(view.contentEl.querySelectorAll<HTMLElement>(selector));
}

export function cardNames(view: NoteShelfView): string[] {
	return $$(view, '.noteshelf-card .noteshelf-card-name').map((el) => el.textContent ?? '');
}

export function noteTitles(view: NoteShelfView): string[] {
	return $$(view, '.noteshelf-note .noteshelf-note-title').map((el) => el.textContent ?? '');
}

export function card(view: NoteShelfView, path: string): HTMLElement {
	return $(view, `.noteshelf-card[data-path="${CSS.escape(path)}"]`);
}

/** The visible note count on a collection card. */
export function cardCount(view: NoteShelfView, path: string): string {
	return (
		card(view, path).querySelector('.noteshelf-card-count > span:first-child')?.textContent ??
		''
	);
}

export function noteRow(view: NoteShelfView, path: string): HTMLElement {
	return $(view, `.noteshelf-note[data-path="${CSS.escape(path)}"]`);
}

/** Picks an item in a suggest modal the way Obsidian does: close first, then choose. */
export function chooseSuggestion<T>(
	modal: { getItems(): T[] },
	predicate: (item: T) => boolean,
): void {
	const item = modal.getItems().find(predicate);
	if (item === undefined) throw new Error('Suggestion not offered');
	(modal as unknown as { choose(item: T): void }).choose(item);
}

export function click(el: Element, init: MouseEventInit = {}): void {
	el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
}

export function contextMenu(el: Element): void {
	el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}

export function key(el: Element, keyName: string, init: KeyboardEventInit = {}): void {
	el.dispatchEvent(
		new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...init }),
	);
}

export function typeInto(input: HTMLInputElement, value: string): void {
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
}
