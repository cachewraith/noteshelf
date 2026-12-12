import { describe, expect, it } from 'vitest';
import { VIEW_TYPE_NOTESHELF } from '../../src/constants';
import { NoteShelfView } from '../../src/views/NoteShelfView';
import { $, openView, settle, setup, viewLeaves } from './harness';

describe('plugin initialization', () => {
	it('registers the view, commands, ribbon icon and settings tab', async () => {
		const { app, plugin } = await setup();
		expect(app.viewRegistry.has(VIEW_TYPE_NOTESHELF)).toBe(true);
		expect([...app.commands.keys()].sort()).toEqual([
			'create-board',
			'create-collection',
			'create-note',
			'open',
			'open-ai-panel',
			'refresh',
			'reveal-active-note',
			'search',
			'toggle-board-view',
			'toggle-compact-layout',
		]);
		for (const id of app.commands.keys()) expect(id.startsWith('noteshelf')).toBe(false);
		expect((plugin as unknown as { ribbonIcons: unknown[] }).ribbonIcons).toHaveLength(1);
		expect(app.settingTabs).toHaveLength(1);
	});

	it('does not open or rearrange views on its own when loading', async () => {
		const harness = await setup({ 'a.md': '' });
		expect(viewLeaves(harness)).toBe(0);
	});

	it('opens the view when the user enables the plugin', async () => {
		const harness = await setup();
		harness.plugin.onUserEnable();
		await settle(20);
		expect(viewLeaves(harness)).toBe(1);
	});
});

describe('opening the view', () => {
	it('creates a single view in the left sidebar and reuses it', async () => {
		const harness = await setup({ 'a.md': '' });
		const first = await openView(harness);
		const second = await openView(harness);
		expect(second).toBe(first);
		expect(viewLeaves(harness)).toBe(1);
		const leaf = harness.app.workspace.getLeavesOfType(VIEW_TYPE_NOTESHELF)[0];
		expect(leaf?.side).toBe('left');
		expect(harness.app.workspace.revealed).toHaveLength(2);
	});

	it('runs the open and search commands without duplicating views', async () => {
		const harness = await setup();
		harness.app.commands.get('open')?.callback?.();
		await settle(20);
		harness.app.commands.get('search')?.callback?.();
		await settle(20);
		expect(viewLeaves(harness)).toBe(1);
		const view: unknown = harness.app.workspace.getLeavesOfType(VIEW_TYPE_NOTESHELF)[0]?.view;
		if (!(view instanceof NoteShelfView)) throw new Error('NoteShelf view missing');
		expect(document.activeElement).toBe($(view, 'input.noteshelf-search-input'));
	});

	it('toggles the compact layout from its command', async () => {
		const harness = await setup();
		const view = await openView(harness);
		harness.app.commands.get('toggle-compact-layout')?.callback?.();
		await settle(20);
		expect(view.contentEl.hasClass('is-compact')).toBe(true);
	});
});

describe('cleanup', () => {
	it('removes vault listeners on unload and leaves views in place', async () => {
		const harness = await setup({ 'a.md': '' });
		await openView(harness);
		const { vault, metadataCache } = harness.app;
		expect(vault.listenerCount('create')).toBeGreaterThan(0);
		harness.plugin.unload();
		expect(vault.listenerCount('create')).toBe(0);
		expect(vault.listenerCount('rename')).toBe(0);
		expect(metadataCache.listenerCount('changed')).toBe(0);
		expect(viewLeaves(harness)).toBe(1);
	});

	it('releases view subscriptions when the view closes', async () => {
		const harness = await setup({ 'a.md': '' });
		const view = await openView(harness);
		const leaf = harness.app.workspace.getLeavesOfType(VIEW_TYPE_NOTESHELF)[0];
		await leaf?.detach();
		expect(view.contentEl.childElementCount).toBe(0);
		// Changing settings after close must not touch the detached view.
		harness.plugin.settingsStore.update({ compactMode: true });
		await settle(20);
		expect(view.contentEl.hasClass('is-compact')).toBe(false);
	});
});
