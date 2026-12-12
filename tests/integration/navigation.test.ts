import { Menu, Modal } from '../mocks/obsidian';
import { describe, expect, it } from 'vitest';
import { ConfirmModal } from '../../src/modals/ConfirmModal';
import { FolderSuggestModal } from '../../src/modals/FolderSuggestModal';
import { PromptModal } from '../../src/modals/PromptModal';
import {
	$,
	$$,
	card,
	cardCount,
	cardNames,
	chooseSuggestion,
	click,
	contextMenu,
	noteRow,
	noteTitles,
	openView,
	settle,
	setup,
	typeInto,
} from './harness';

const vault = {
	'Inbox.md': 'Root note',
	'Work/Plan.md': '# Plan\nQuarterly goals and budget',
	'Work/Ideas.md': 'Some ideas',
	'Work/Clients/Acme.md': 'Contract details',
	'Home/Groceries.md': 'Milk, eggs',
	'Empty/': '',
};

async function submitPrompt(value: string): Promise<void> {
	await settle(5);
	const modal = Modal.latest(PromptModal);
	const input = modal.contentEl.querySelector('input');
	if (!input) throw new Error('prompt input missing');
	typeInto(input, value);
	modal.contentEl.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
}

describe('collections', () => {
	it('shows real vault folders as cards with note counts', async () => {
		const view = await openView(await setup(vault));
		expect(cardNames(view)).toEqual(['Empty', 'Home', 'Work']);
		expect(cardCount(view, 'Work')).toBe('2');
		expect(card(view, 'Work').querySelector('.noteshelf-card-meta')?.textContent).toBe(
			'1 folder',
		);
		expect(card(view, 'Work').hasClass('has-children')).toBe(true);
		expect(card(view, 'Home').hasClass('has-children')).toBe(false);
	});

	it('selects a collection and lists only its notes', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		click(card(view, 'Work'));
		expect(card(view, 'Work').hasClass('is-selected')).toBe(true);
		expect(noteTitles(view).sort()).toEqual(['Ideas', 'Plan']);
		expect($(view, '.noteshelf-notes .noteshelf-section-title').textContent).toBe('Work');
		expect(harness.plugin.state.value.selection).toEqual({ kind: 'collection', path: 'Work' });
	});

	it('navigates into nested folders and back to all collections', async () => {
		const view = await openView(await setup(vault));
		click(card(view, 'Work').querySelector('[data-action="drill"]') as Element);
		expect(cardNames(view)).toEqual(['Clients']);
		expect(noteTitles(view).sort()).toEqual(['Ideas', 'Plan']);
		const crumbs = $$(view, '.noteshelf-crumb').map((el) => el.textContent);
		expect(crumbs).toEqual(['All', 'Work']);

		click(card(view, 'Work/Clients'));
		expect(noteTitles(view)).toEqual(['Acme']);

		click($(view, '.noteshelf-crumb-back'));
		expect(cardNames(view)).toEqual(['Empty', 'Home', 'Work']);
	});

	it('shows an empty state for a collection without notes', async () => {
		const view = await openView(await setup(vault));
		click(card(view, 'Empty'));
		expect($(view, '.noteshelf-notes .noteshelf-empty-title').textContent).toBe('No notes');
		expect($(view, '.noteshelf-notes .noteshelf-empty-action').textContent).toBe('New note');
	});

	it('shows an empty state when the vault has no folders', async () => {
		const view = await openView(await setup({ 'a.md': '' }));
		expect($(view, '.noteshelf-collections .noteshelf-empty-title').textContent).toBe(
			'No collections yet',
		);
	});

	it('creates a collection through the header action', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		click($(view, '.noteshelf-header [aria-label="New collection"]'));
		await submitPrompt('Travel');
		await settle();
		expect(harness.app.vault.getFolderByPath('Travel')).not.toBeNull();
		expect(cardNames(view)).toContain('Travel');
		expect(harness.plugin.state.value.selection).toEqual({
			kind: 'collection',
			path: 'Travel',
		});
	});

	it('keeps dialog buttons from acting as form submit buttons', async () => {
		// Pressing Enter in a form clicks its first submit button; that must never be Cancel.
		const harness = await setup(vault);
		void harness.plugin.actions.createCollection('');
		await settle(5);
		const buttons = Modal.latest(PromptModal).contentEl.querySelectorAll('button');
		expect(buttons).toHaveLength(2);
		buttons.forEach((button) => expect(button.getAttribute('type')).toBe('button'));
	});

	it('rejects invalid collection names without creating anything', async () => {
		const harness = await setup(vault);
		const before = harness.app.vault.getAllFolders().length;
		void harness.plugin.actions.createCollection('');
		await submitPrompt('bad/name');
		const modal = Modal.latest(PromptModal);
		expect(modal.contentEl.querySelector('.noteshelf-prompt-error')?.textContent).toContain(
			'cannot contain',
		);
		expect(harness.app.vault.getAllFolders()).toHaveLength(before);
	});

	it('renames a folder from its context menu and keeps references', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		harness.plugin.pins.pin('Work/Plan.md');
		harness.plugin.collections.setColor('Work', 'blue');
		click(card(view, 'Work'));

		contextMenu(card(view, 'Work'));
		expect(Menu.last?.titles()).toEqual([
			'Open collection',
			'Open as board',
			'New note in collection',
			'New subfolder',
			'Rename…',
			'Move to…',
			'Change accent color…',
			'Refresh',
			'Delete…',
		]);
		Menu.last?.click('Rename…');
		await submitPrompt('Job');
		await settle();

		expect(cardNames(view)).toEqual(['Empty', 'Home', 'Job']);
		expect(harness.plugin.state.value.selection).toEqual({ kind: 'collection', path: 'Job' });
		expect(harness.plugin.pins.getPinnedPaths()).toEqual(['Job/Plan.md']);
		expect(harness.plugin.settingsStore.value.collectionColors).toEqual({ Job: 'blue' });
		expect(card(view, 'Job').hasClass('noteshelf-accent-blue')).toBe(true);
	});

	it('asks before deleting a non-empty folder and honors cancel', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		contextMenu(card(view, 'Home'));
		Menu.last?.click('Delete…');
		await settle(5);
		const modal = Modal.latest(ConfirmModal);
		expect(modal.contentEl.textContent).toContain('1 note');
		modal.close();
		await settle();
		expect(harness.app.vault.getFolderByPath('Home')).not.toBeNull();
	});

	it('deletes a folder after confirmation and moves navigation to a valid place', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		harness.plugin.pins.pin('Work/Clients/Acme.md');
		harness.plugin.state.selectCollection('Work/Clients', false);
		await settle();

		const deletion = harness.plugin.actions.deleteCollection('Work/Clients');
		await settle(5);
		click(Modal.latest(ConfirmModal).contentEl.querySelectorAll('button')[1] as Element);
		expect(await deletion).toBe(true);
		await settle();

		expect(harness.app.vault.getFolderByPath('Work/Clients')).toBeNull();
		expect(harness.plugin.state.value.selection).toEqual({ kind: 'collection', path: 'Work' });
		expect(harness.plugin.pins.getPinnedPaths()).toEqual([]);
		expect(noteTitles(view).sort()).toEqual(['Ideas', 'Plan']);

		// Restoring the note (for example with undo) restores its pin.
		await harness.app.vault.createFolder('Work/Clients');
		await harness.app.vault.create('Work/Clients/Acme.md', 'Contract details');
		expect(harness.plugin.pins.getPinnedPaths()).toEqual(['Work/Clients/Acme.md']);
	});

	it('deletes empty folders without a prompt when confirmation is turned off', async () => {
		const harness = await setup(vault);
		harness.plugin.settingsStore.update({ confirmFolderDelete: false });
		expect(await harness.plugin.actions.deleteCollection('Empty')).toBe(true);
		expect(harness.app.vault.getFolderByPath('Empty')).toBeNull();
	});

	it('refreshes counts when files are added or removed', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		await harness.app.vault.create('Home/Recipes.md', '');
		await settle();
		expect(cardCount(view, 'Home')).toBe('2');
		const file = harness.app.vault.getFileByPath('Home/Groceries.md');
		if (file) await harness.app.vault.delete(file);
		await settle();
		expect(cardCount(view, 'Home')).toBe('1');
	});
});

describe('notes', () => {
	it('opens a note in the editor without modifying it', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		click(card(view, 'Work'));
		let modified = 0;
		harness.app.vault.on('modify', () => (modified += 1));
		click(noteRow(view, 'Work/Plan.md'));
		await settle(20);
		const mainLeaf = harness.app.workspace.getLeaf(false);
		expect(mainLeaf.openedFiles.map((f) => f.path)).toEqual(['Work/Plan.md']);
		expect(modified).toBe(0);
		expect(noteRow(view, 'Work/Plan.md').hasClass('is-active')).toBe(true);
	});

	it('opens a new tab with a modifier key or the open mode setting', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		click(card(view, 'Work'));
		click(noteRow(view, 'Work/Plan.md'), { ctrlKey: true });
		await settle(20);
		expect(harness.app.workspace.getLeaf(false).openedFiles).toHaveLength(0);
		harness.plugin.settingsStore.update({ openMode: 'new-tab' });
		click(noteRow(view, 'Work/Ideas.md'));
		await settle(20);
		expect(harness.app.workspace.getLeaf(false).openedFiles).toHaveLength(0);
	});

	it('shows previews loaded lazily from note content', async () => {
		const view = await openView(await setup(vault));
		click(card(view, 'Work'));
		await settle(20);
		expect(
			noteRow(view, 'Work/Plan.md').querySelector('.noteshelf-note-preview')?.textContent,
		).toBe('Quarterly goals and budget');
	});

	it('moves a note to another folder and keeps its pin', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		click(card(view, 'Work'));
		harness.plugin.pins.pin('Work/Ideas.md');
		contextMenu(noteRow(view, 'Work/Ideas.md'));
		expect(Menu.last?.titles()).toEqual([
			'Open in new tab',
			'Unpin',
			'Rename…',
			'Move to…',
			'Reveal in file explorer',
			'Delete…',
		]);
		Menu.last?.click('Move to…');
		await settle(5);
		chooseSuggestion(Modal.latest(FolderSuggestModal), (folder) => folder.path === 'Home');
		await settle();
		expect(harness.app.vault.getFileByPath('Home/Ideas.md')).not.toBeNull();
		expect(harness.plugin.pins.getPinnedPaths()).toEqual(['Home/Ideas.md']);
		expect(noteTitles(view)).toEqual(['Plan']);
		expect(cardCount(view, 'Home')).toBe('2');
	});

	it('renames a note and keeps its pin', async () => {
		const harness = await setup(vault);
		harness.plugin.pins.pin('Inbox.md');
		const file = harness.app.vault.getFileByPath('Inbox.md');
		if (!file) throw new Error('missing');
		void harness.plugin.actions.renameNote(file as never);
		await submitPrompt('Today');
		await settle();
		expect(harness.app.vault.getFileByPath('Today.md')).not.toBeNull();
		expect(harness.plugin.pins.getPinnedPaths()).toEqual(['Today.md']);
	});

	it('creates a note inside the selected collection and opens it', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		click(card(view, 'Home'));
		click($(view, '.noteshelf-notes [aria-label="New note"]'));
		await settle();
		expect(harness.app.vault.getFileByPath('Home/Untitled.md')).not.toBeNull();
		expect(harness.app.workspace.getLeaf(false).openedFiles.map((f) => f.path)).toEqual([
			'Home/Untitled.md',
		]);
		await harness.plugin.actions.createNote('Home');
		expect(harness.app.vault.getFileByPath('Home/Untitled 1.md')).not.toBeNull();
	});
});

describe('smart navigation', () => {
	it('lists pinned, recently edited and recently created notes from real data', async () => {
		const harness = await setup({
			'old.md': { mtime: 1_000, ctime: 1_000 },
			'mid.md': { mtime: 5_000, ctime: 2_000 },
			'new.md': { mtime: 9_000, ctime: 3_000 },
		});
		const view = await openView(harness);
		const select = (id: string): void =>
			click($(view, `.noteshelf-smart-item[data-id="${id}"]`));

		select('recent');
		expect(noteTitles(view)).toEqual(['new', 'mid', 'old']);
		select('created');
		expect(noteTitles(view)).toEqual(['new', 'mid', 'old']);

		select('pinned');
		expect($(view, '.noteshelf-notes .noteshelf-empty-title').textContent).toBe(
			'No pinned notes',
		);
		harness.plugin.pins.pin('old.md');
		await settle(20);
		expect(noteTitles(view)).toEqual(['old']);
		expect(
			$(view, '.noteshelf-smart-item[data-id="pinned"] .noteshelf-smart-count').textContent,
		).toBe('1');

		harness.plugin.settingsStore.update({ recentLimit: 5 });
		select('all');
		expect(
			$(view, '.noteshelf-smart-item[data-id="all"] .noteshelf-smart-count').textContent,
		).toBe('3');
	});

	it('updates recently edited when a note changes', async () => {
		const harness = await setup({ 'a.md': { mtime: 1_000 }, 'b.md': { mtime: 2_000 } });
		const view = await openView(harness);
		click($(view, '.noteshelf-smart-item[data-id="recent"]'));
		expect(noteTitles(view)).toEqual(['b', 'a']);
		const a = harness.app.vault.getFileByPath('a.md');
		if (a) await harness.app.vault.modify(a, 'changed');
		await settle();
		expect(noteTitles(view)).toEqual(['a', 'b']);
	});

	it('keeps pinned notes at the top of collections', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		harness.plugin.pins.pin('Work/Ideas.md');
		click(card(view, 'Work'));
		expect($$(view, '.noteshelf-group-label')[0]?.textContent).toBe('Pinned');
		expect(noteTitles(view)[0]).toBe('Ideas');
	});
});
