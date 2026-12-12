import { Modal } from '../mocks/obsidian';
import { describe, expect, it } from 'vitest';
import { ClientSetupModal } from '../../src/modals/ClientSetupModal';
import { ConfirmModal } from '../../src/modals/ConfirmModal';
import { NoteShelfSettingsTab } from '../../src/settings/NoteShelfSettingsTab';
import { renderSettings } from './settingsRenderer';
import { card, click, openView, settle, setup, typeInto } from './harness';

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
	function tabOf(harness: Awaited<ReturnType<typeof setup>>): NoteShelfSettingsTab {
		return harness.app.settingTabs[0] as unknown as NoteShelfSettingsTab;
	}

	function render(harness: Awaited<ReturnType<typeof setup>>) {
		return renderSettings(tabOf(harness));
	}

	it('uses the declarative settings API with headings that avoid the word "settings"', async () => {
		const harness = await setup();
		const tab = render(harness);
		expect(tab.headings).toEqual([
			'Appearance',
			'Navigation',
			'Behavior',
			'Search',
			'Boards',
			'Your boards',
			'AI access over MCP',
			'Maintenance',
		]);
		// Obsidian only calls display() when there are no definitions.
		expect(
			Object.prototype.hasOwnProperty.call(NoteShelfSettingsTab.prototype, 'display'),
		).toBe(false);
	});

	it('reads and writes the settings store through its controls', async () => {
		const harness = await setup();
		const tab = render(harness);
		(tab.row('Compact layout').components[0] as { toggle(): void }).toggle();
		expect(harness.plugin.settingsStore.value.compactMode).toBe(true);
		(tab.row('Open notes in').components[0] as { select(v: string): void }).select('new-tab');
		expect(harness.plugin.settingsStore.value.openMode).toBe('new-tab');

		const stages = tab.row('Default stages').components[0] as { inputEl: HTMLInputElement };
		expect(stages.inputEl.value).toBe('To do, In progress, Done');
		typeInto(stages.inputEl, 'Ideas, Doing, Done');
		expect(harness.plugin.settingsStore.value.defaultColumns).toEqual([
			'Ideas',
			'Doing',
			'Done',
		]);
		typeInto(stages.inputEl, 'A, a');
		expect(tab.row('Default stages').settingEl.getAttribute('data-error')).toBe(
			'“a” is listed twice.',
		);
		expect(harness.plugin.settingsStore.value.defaultColumns).toEqual([
			'Ideas',
			'Doing',
			'Done',
		]);

		(tab.row('Open tasks in').components[0] as { select(v: string): void }).select('editor');
		expect(harness.plugin.settingsStore.value.taskOpenMode).toBe('editor');
		(tab.row('Open board notes as boards').components[0] as { toggle(): void }).toggle();
		expect(harness.plugin.settingsStore.value.openBoardsAsBoards).toBe(false);
	});

	it('shows the default collection only when it is used', async () => {
		const harness = await setup({ 'Work/a.md': '' });
		expect(render(harness).names()).not.toContain('Default collection');
		harness.plugin.settingsStore.update({ defaultSection: 'collection' });
		const tab = render(harness);
		const field = tab.row('Default collection').components[0] as { inputEl: HTMLInputElement };
		typeInto(field.inputEl, '/Work/');
		expect(harness.plugin.settingsStore.value.defaultCollection).toBe('Work');
	});

	it('lists board notes and edits their AI settings', async () => {
		const boardNote = '---\nnoteshelf-board: true\n---\n\n## To do\n';
		expect(render(await setup()).emptyStates[0]).toContain('No boards yet');
		const harness = await setup({ 'P/Board.md': boardNote, 'P/Other.md': 'not a board' });
		const tab = render(harness);
		expect(tab.names()).toContain('P/Board.md');
		expect(tab.names()).not.toContain('P/Other.md');
		const row = tab.row('P/Board.md');
		const labels = (row.components[0] as { inputEl: HTMLInputElement }).inputEl;
		labels.value = '#ai';
		labels.dispatchEvent(new Event('input'));
		(row.components[1] as { toggle(): void }).toggle();
		expect(harness.plugin.settingsStore.value.boards['P/Board.md']).toEqual({
			shareWithAi: true,
			aiLabels: ['ai'],
		});
	});

	it('rebuilds the tab only when board notes come or go, so fields keep focus', async () => {
		const harness = await setup({ 'P/a.md': '' });
		const tab = tabOf(harness) as unknown as { updateCount: number; refreshCount: number };
		const updates = tab.updateCount;
		harness.plugin.settingsStore.update({ compactMode: true, boards: {} });
		expect(tab.refreshCount).toBeGreaterThan(0);
		expect(tab.updateCount).toBe(updates);
		await harness.app.vault.create('P/Board.md', '---\nnoteshelf-board: true\n---\n');
		await settle();
		expect(tab.updateCount).toBe(updates + 1);
		await harness.app.vault.modify(
			harness.app.vault.getFileByPath('P/Board.md') as never,
			'---\nnoteshelf-board: true\n---\n\n## A\n',
		);
		await settle();
		expect(tab.updateCount).toBe(updates + 1);
	});

	it('shows AI settings only when AI access is on, and the client setup without the clipboard', async () => {
		const harness = await setup();
		expect(render(harness).names()).not.toContain('Port');
		harness.plugin.settingsStore.update({
			mcpEnabled: true,
			mcpPort: 40000 + Math.floor(Math.random() * 20000),
		});
		const tab = render(harness);
		expect(tab.names()).toEqual(
			expect.arrayContaining([
				'Status',
				'Port',
				'Ask before applying AI changes',
				'Connect a client',
			]),
		);
		click(tab.row('Connect a client').settingEl);
		await settle(5);
		const modal = Modal.latest(ClientSetupModal);
		const texts = Array.from(modal.contentEl.querySelectorAll('textarea')).map(
			(area) => area.value,
		);
		expect(texts).toHaveLength(3);
		expect(texts[0]).toContain(
			`Authorization: Bearer ${harness.plugin.settingsStore.value.mcpToken}`,
		);
		expect(modal.contentEl.querySelector('textarea')?.hasAttribute('readonly')).toBe(true);
		await harness.plugin.mcp.stop();
	});

	it('regenerates the token after confirmation', async () => {
		const harness = await setup(
			{},
			{
				mcpEnabled: true,
				mcpToken: 'a'.repeat(64),
				mcpPort: 40000 + Math.floor(Math.random() * 20000),
			},
		);
		const tab = render(harness);
		click(tab.row('Regenerate access token').settingEl);
		await settle(5);
		click(Modal.latest(ConfirmModal).contentEl.querySelectorAll('button')[1] as Element);
		await settle(5);
		expect(harness.plugin.settingsStore.value.mcpToken).toMatch(/^[0-9a-f]{64}$/);
		expect(harness.plugin.settingsStore.value.mcpToken).not.toBe('a'.repeat(64));
		await harness.plugin.mcp.stop();
	});

	it('resets preferences after confirmation and keeps pins and boards', async () => {
		const harness = await setup(
			{ 'a.md': '', 'P/Board.md': '---\nnoteshelf-board: true\n---\n' },
			{ compactMode: true, pinnedPaths: ['a.md'] },
		);
		harness.plugin.boards.setShareWithAi('P/Board.md', true);
		const tab = render(harness);
		click(tab.row('Reset settings').settingEl);
		await settle(5);
		const confirm = Modal.latest(ConfirmModal);
		expect(
			confirm.contentEl.querySelectorAll('button')[1]?.classList.contains('mod-destructive'),
		).toBe(true);
		click(confirm.contentEl.querySelectorAll('button')[1] as Element);
		await settle(5);
		expect(harness.plugin.settingsStore.value.compactMode).toBe(false);
		expect(harness.plugin.settingsStore.value.pinnedPaths).toEqual(['a.md']);
		expect(Object.keys(harness.plugin.settingsStore.value.boards)).toEqual(['P/Board.md']);
	});
});
