import { Modal, Setting } from '../mocks/obsidian';
import { describe, expect, it } from 'vitest';
import { ConfirmModal } from '../../src/modals/ConfirmModal';
import type { NoteShelfSettingsTab } from '../../src/settings/NoteShelfSettingsTab';
import { card, click, openView, settle, setup } from './harness';

function stored(harness: Awaited<ReturnType<typeof setup>>): Record<string, unknown> {
	return (harness.plugin as unknown as { storedData: Record<string, unknown> }).storedData;
}

describe('settings persistence', () => {
	it('saves changes with loadData/saveData and restores them after a reload', async () => {
		const first = await setup({ 'Work/a.md': '' });
		const view = await openView(first);
		first.plugin.settingsStore.update({ compactMode: true, sortOrder: 'title-asc' });
		first.plugin.pins.pin('Work/a.md');
		click(card(view, 'Work'));
		await first.plugin.settingsStore.flush();

		const data = stored(first);
		expect(data).toMatchObject({
			compactMode: true,
			sortOrder: 'title-asc',
			pinnedPaths: ['Work/a.md'],
			lastSelection: { kind: 'collection', path: 'Work' },
		});

		const second = await setup({ 'Work/a.md': '' }, data);
		expect(second.plugin.settingsStore.value.compactMode).toBe(true);
		expect(second.plugin.pins.isPinned('Work/a.md')).toBe(true);
		expect(second.plugin.state.value.selection).toEqual({ kind: 'collection', path: 'Work' });
		const reopened = await openView(second);
		expect(reopened.contentEl.hasClass('is-compact')).toBe(true);
		expect(card(reopened, 'Work').hasClass('is-selected')).toBe(true);
	});

	it('debounces writes instead of saving on every change', async () => {
		const harness = await setup();
		const before = (harness.plugin as unknown as { saveCount: number }).saveCount;
		for (let i = 0; i < 10; i += 1)
			harness.plugin.settingsStore.update({ compactMode: i % 2 === 0 });
		expect((harness.plugin as unknown as { saveCount: number }).saveCount).toBe(before);
		await settle(700);
		expect((harness.plugin as unknown as { saveCount: number }).saveCount).toBe(before + 1);
	});

	it('flushes pending changes when the plugin unloads', async () => {
		const harness = await setup();
		harness.plugin.settingsStore.update({ showIcons: false });
		harness.plugin.unload();
		await settle(5);
		expect(stored(harness)).toMatchObject({ showIcons: false });
	});

	it('falls back to defaults for invalid saved data', async () => {
		const harness = await setup({}, { cardLayout: 42, recentLimit: -3, pinnedPaths: 'nope' });
		expect(harness.plugin.settingsStore.value.cardLayout).toBe('grid');
		expect(harness.plugin.settingsStore.value.recentLimit).toBe(5);
		expect(harness.plugin.settingsStore.value.pinnedPaths).toEqual([]);
	});

	it('falls back gracefully when the remembered collection was deleted', async () => {
		const harness = await setup(
			{ 'Home/a.md': '' },
			{ lastSelection: { kind: 'collection', path: 'Gone/Sub' } },
		);
		expect(harness.plugin.state.value.selection).toEqual({ kind: 'smart', id: 'all' });
	});

	it('honors the default section and default collection', async () => {
		const smart = await setup({}, { defaultSection: 'pinned' });
		expect(smart.plugin.state.value.selection).toEqual({ kind: 'smart', id: 'pinned' });
		const folder = await setup(
			{ 'Work/Sub/a.md': '' },
			{ defaultSection: 'collection', defaultCollection: 'Work/Sub' },
		);
		expect(folder.plugin.state.value).toMatchObject({
			selection: { kind: 'collection', path: 'Work/Sub' },
			browsePath: 'Work',
		});
	});

	it('reloads when data.json changes externally', async () => {
		const harness = await setup();
		const view = await openView(harness);
		(harness.plugin as unknown as { storedData: unknown }).storedData = { cardLayout: 'list' };
		await harness.plugin.onExternalSettingsChange();
		await settle(20);
		expect(view.contentEl.hasClass('noteshelf-layout-list')).toBe(true);
	});
});

describe('settings tab', () => {
	function renderTab(harness: Awaited<ReturnType<typeof setup>>): NoteShelfSettingsTab {
		const tab = harness.app.settingTabs[0] as unknown as NoteShelfSettingsTab;
		Setting.all = [];
		tab.display();
		return tab;
	}

	it('groups settings under headings without the word "settings"', async () => {
		const harness = await setup();
		renderTab(harness);
		const headings = Setting.all.filter((s) => s.isHeading).map((s) => s.nameEl.textContent);
		expect(headings).toEqual([
			'Appearance',
			'Navigation',
			'Behavior',
			'Search',
			'Boards',
			'AI access over MCP',
			'Maintenance',
		]);
	});

	it('updates the store from controls', async () => {
		const harness = await setup();
		renderTab(harness);
		const compact = Setting.all.find((s) => s.nameEl.textContent === 'Compact layout');
		const toggle = compact?.components[0] as { toggle(): void };
		toggle.toggle();
		expect(harness.plugin.settingsStore.value.compactMode).toBe(true);

		const openIn = Setting.all.find((s) => s.nameEl.textContent === 'Open notes in');
		(openIn?.components[0] as { select(v: string): void }).select('new-tab');
		expect(harness.plugin.settingsStore.value.openMode).toBe('new-tab');
	});

	it('resets preferences after confirmation and keeps pins', async () => {
		const harness = await setup({ 'a.md': '' }, { compactMode: true, pinnedPaths: ['a.md'] });
		renderTab(harness);
		const reset = Setting.all.find((s) => s.nameEl.textContent === 'Reset settings');
		click(reset?.controlEl.querySelector('button') as Element);
		await settle(5);
		click(Modal.latest(ConfirmModal).contentEl.querySelectorAll('button')[1] as Element);
		await settle(5);
		expect(harness.plugin.settingsStore.value.compactMode).toBe(false);
		expect(harness.plugin.settingsStore.value.pinnedPaths).toEqual(['a.md']);
	});
});
