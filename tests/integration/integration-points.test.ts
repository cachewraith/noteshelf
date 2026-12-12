import { describe, expect, it } from 'vitest';
import { Menu } from '../mocks/obsidian';
import { $, key, noteRow, openView, settle, setup } from './harness';

const vault = { 'Work/Plan.md': 'plan', 'Work/Sub/Deep.md': 'deep', 'Top.md': 'top' };

describe('workspace integration', () => {
	it('adds "Show in NoteShelf" and "Open as board" to folder menus in the file explorer', async () => {
		const harness = await setup(vault);
		const folder = harness.app.vault.getFolderByPath('Work/Sub');
		const menu = new Menu();
		harness.app.workspace.trigger('file-menu', menu, folder, 'file-explorer');
		expect(menu.titles()).toEqual(['Show in NoteShelf', 'Open as board']);
		menu.click('Show in NoteShelf');
		await settle(20);
		expect(harness.plugin.state.value).toMatchObject({
			selection: { kind: 'collection', path: 'Work/Sub' },
			browsePath: 'Work',
		});
		expect(harness.app.workspace.getLeavesOfType('noteshelf-sidebar')).toHaveLength(1);
	});

	it('does not add menu items for files or the vault root', async () => {
		const harness = await setup(vault);
		const menu = new Menu();
		harness.app.workspace.trigger(
			'file-menu',
			menu,
			harness.app.vault.getFileByPath('Top.md'),
			'x',
		);
		harness.app.workspace.trigger('file-menu', menu, harness.app.vault.getRoot(), 'x');
		expect(menu.titles()).toEqual([]);
	});

	it('shows the collection of the active note', async () => {
		const harness = await setup(vault);
		const command = harness.app.commands.get('reveal-active-note');
		expect(command?.checkCallback?.(true)).toBe(false);
		harness.app.workspace.activeFile = harness.app.vault.getFileByPath('Work/Sub/Deep.md');
		expect(command?.checkCallback?.(true)).toBe(true);
		command?.checkCallback?.(false);
		await settle(20);
		expect(harness.plugin.state.value.selection).toEqual({
			kind: 'collection',
			path: 'Work/Sub',
		});
	});

	it('opens the focused note in a new tab with Ctrl+Enter', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		harness.plugin.state.set({ selection: { kind: 'collection', path: 'Work' } });
		await settle(20);
		key(noteRow(view, 'Work/Plan.md'), 'Enter', { ctrlKey: true });
		await settle(20);
		const leaves = harness.app.workspace.leaves.filter((leaf) => leaf.side === 'main');
		expect(leaves[0]?.openedFiles).toHaveLength(0);
		expect(leaves[1]?.openedFiles.map((file) => file.path)).toEqual(['Work/Plan.md']);
	});

	it('registers Mod+F in the view scope to focus search', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		const binding = (
			view.scope as unknown as {
				keys: { modifiers: string[]; key: string; func: () => unknown }[];
			}
		).keys[0];
		expect(binding).toMatchObject({ modifiers: ['Mod'], key: 'f' });
		binding?.func();
		expect(document.activeElement).toBe($(view, 'input.noteshelf-search-input'));
	});
});
