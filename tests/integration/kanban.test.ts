import { Menu, Modal, Notice } from '../mocks/obsidian';
import { describe, expect, it } from 'vitest';
import { VIEW_TYPE_KANBAN } from '../../src/constants';
import { PromptModal } from '../../src/modals/PromptModal';
import {
	boardCard,
	boardColumn,
	boardColumns,
	card,
	click,
	contextMenu,
	key,
	openBoard,
	openView,
	settle,
	setup,
	typeInto,
} from './harness';

const task = (status: string | null, body = '', extra = ''): string =>
	status === null && extra === ''
		? body
		: `---\n${extra}${status === null ? '' : `status: ${status}\n`}---\n${body}`;

const vault = {
	'Projects/Website/Fix login.md': task(
		'In progress',
		'Users cannot log in.\n',
		'priority: high\n',
	),
	'Projects/Website/Write docs.md': task('Done', 'Docs.\n'),
	'Projects/Website/Plan launch.md': task(null, 'No status here.\n'),
	'Projects/Website/Odd one.md': task('Someday', 'Unknown stage.\n'),
	'Projects/Website/Sub/Nested.md': task('Done'),
	'Projects/Other/Elsewhere.md': task('To do'),
	'Loose.md': 'root note',
};

async function submitPrompt(value: string): Promise<void> {
	await settle(5);
	const modal = Modal.latest(PromptModal);
	const input = modal.contentEl.querySelector('input');
	if (!input) throw new Error('prompt input missing');
	typeInto(input, value);
	modal.contentEl.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
}

describe('opening a board', () => {
	it('opens in the main area and places notes by their status property', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const leaf = harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)[0];
		expect(leaf?.side).toBe('main');
		expect(view.getDisplayText()).toBe('Website board');
		expect(boardColumns(view)).toEqual({
			// No status and unknown statuses go to the first column. Subfolder notes are not tasks.
			Backlog: ['Odd one', 'Plan launch'],
			'To do': [],
			'In progress': ['Fix login'],
			Review: [],
			Done: ['Write docs'],
		});
		expect(boardCard(view, 'Projects/Website/Odd one.md').textContent).toContain('Someday');
		expect(harness.plugin.settingsStore.value.boards['Projects/Website']).toEqual({
			columns: ['Backlog', 'To do', 'In progress', 'Review', 'Done'],
			shareWithAi: false,
			aiLabels: [],
		});
	});

	it('matches stages case-insensitively and accepts list values', async () => {
		const harness = await setup({
			'P/a.md': task('in PROGRESS'),
			'P/b.md': '---\nstatus: [Review, Done]\n---\n',
		});
		const view = await openBoard(harness, 'P');
		expect(boardColumns(view)['In progress']).toEqual(['a']);
		expect(boardColumns(view).Review).toEqual(['b']);
	});

	it('reuses the tab that already shows a project', async () => {
		const harness = await setup(vault);
		const first = await openBoard(harness, 'Projects/Website');
		const second = await openBoard(harness, 'Projects/Website');
		expect(second).toBe(first);
		await openBoard(harness, 'Projects/Other');
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)).toHaveLength(2);
	});

	it('opens from the collection context menu and the command', async () => {
		const harness = await setup(vault);
		const sidebar = await openView(harness);
		click(card(sidebar, 'Projects'));
		await settle();
		contextMenu(card(sidebar, 'Projects'));
		Menu.last?.click('Open as board');
		await settle(20);
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)).toHaveLength(1);

		const command = harness.app.commands.get('open-board');
		harness.plugin.state.set({ selection: { kind: 'smart', id: 'all' } });
		expect(command?.checkCallback?.(true)).toBe(false);
		harness.plugin.state.set({ selection: { kind: 'collection', path: 'Projects/Other' } });
		expect(command?.checkCallback?.(true)).toBe(true);
		command?.checkCallback?.(false);
		await settle(20);
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)).toHaveLength(2);
	});

	it('refuses to make a board for the vault root', async () => {
		const harness = await setup(vault);
		await harness.plugin.openBoard('');
		expect(Notice.messages).toContain('Boards can only be opened for a collection.');
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)).toHaveLength(0);
	});
});

describe('moving cards', () => {
	it('drags a card to another column and changes only the status property', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const path = 'Projects/Website/Fix login.md';
		const before = harness.app.vault.peek(path);

		boardCard(view, path).dispatchEvent(new DragEvent('dragstart', { bubbles: true }));
		const review = boardColumn(view, 'Review');
		review.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }));
		expect(review.hasClass('is-drop-target')).toBe(true);
		review.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true }));
		await settle();

		expect(boardColumns(view).Review).toEqual(['Fix login']);
		expect(boardColumns(view)['In progress']).toEqual([]);
		expect(harness.app.vault.peek(path)).toBe(before?.replace('In progress', 'Review'));
		expect(harness.app.vault.peek(path)).toContain('priority: high');
		expect(harness.app.vault.peek(path)).toContain('Users cannot log in.');
	});

	it('adds a status property to a note that had none', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const path = 'Projects/Website/Plan launch.md';
		await view.moveTask(harness.app.vault.getFileByPath(path) as never, 'To do');
		await settle();
		expect(harness.app.vault.peek(path)).toBe('---\nstatus: To do\n---\nNo status here.\n');
		expect(boardColumns(view)['To do']).toEqual(['Plan launch']);
	});

	it('moves the focused card with Alt+Arrow keys and keeps focus on it', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const path = 'Projects/Website/Fix login.md';
		boardCard(view, path).focus();
		key(boardCard(view, path), 'ArrowRight', { altKey: true });
		await settle();
		expect(boardColumns(view).Review).toEqual(['Fix login']);
		expect(document.activeElement).toBe(boardCard(view, path));
		expect(harness.app.vault.peek(path)).toContain('status: Review');

		key(boardCard(view, path), 'ArrowLeft', { altKey: true });
		await settle();
		expect(boardColumns(view)['In progress']).toEqual(['Fix login']);

		// The last stage has no next stage.
		const done = 'Projects/Website/Write docs.md';
		key(boardCard(view, done), 'ArrowRight', { altKey: true });
		await settle();
		expect(boardColumns(view).Done).toEqual(['Write docs']);
		expect(view.contentEl.querySelector('[aria-live]')?.textContent).toContain('last stage');
	});

	it('moves focus between cards with the arrow keys', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const odd = boardCard(view, 'Projects/Website/Odd one.md');
		odd.focus();
		key(odd, 'ArrowDown');
		expect(document.activeElement).toBe(boardCard(view, 'Projects/Website/Plan launch.md'));
		key(document.activeElement as Element, 'ArrowRight');
		// Empty columns are skipped.
		expect(document.activeElement).toBe(boardCard(view, 'Projects/Website/Fix login.md'));
		// Moving across keeps the row where possible.
		key(document.activeElement as Element, 'ArrowLeft');
		expect(document.activeElement).toBe(boardCard(view, 'Projects/Website/Odd one.md'));
	});

	it('offers every stage in the card menu', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const path = 'Projects/Website/Fix login.md';
		contextMenu(boardCard(view, path));
		expect(Menu.last?.titles()).toEqual([
			'Open in new tab',
			'Open to the right',
			'Move to Backlog',
			'Move to To do',
			'Move to In progress',
			'Move to Review',
			'Move to Done',
			'Edit labels…',
			'Rename…',
			'Delete…',
		]);
		Menu.last?.click('Move to Done');
		await settle();
		expect(boardColumns(view).Done).toEqual(['Fix login', 'Write docs']);
	});

	it('opens a card in a new tab so the board stays open', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		click(boardCard(view, 'Projects/Website/Fix login.md'));
		await settle(20);
		expect(harness.app.workspace.getActiveFile()?.path).toBe('Projects/Website/Fix login.md');
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)).toHaveLength(1);
	});
});

describe('live updates', () => {
	it('follows notes being created, changed, renamed and deleted', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const { vault: v, fileManager } = harness.app;

		await v.create('Projects/Website/New idea.md', '');
		await settle();
		expect(boardColumns(view).Backlog).toContain('New idea');

		const docs = v.getFileByPath('Projects/Website/Write docs.md');
		if (!docs) throw new Error('missing');
		await v.modify(docs, task('Review', 'Docs.\n'));
		await settle();
		expect(boardColumns(view).Review).toEqual(['Write docs']);

		await fileManager.renameFile(docs, 'Projects/Website/Write the docs.md');
		await settle();
		expect(boardColumns(view).Review).toEqual(['Write the docs']);

		await fileManager.renameFile(
			v.getFileByPath('Projects/Website/Fix login.md') as never,
			'Projects/Other/Fix login.md',
		);
		await settle();
		expect(boardColumns(view)['In progress']).toEqual([]);

		await fileManager.trashFile(v.getFileByPath('Projects/Website/Odd one.md') as never);
		await settle();
		expect(boardColumns(view).Backlog).toEqual(['New idea', 'Plan launch']);
	});

	it('keeps the board when its folder is renamed, and forgets it when deleted', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const folder = harness.app.vault.getFolderByPath('Projects');
		await harness.app.fileManager.renameFile(folder as never, 'Work');
		await settle();
		expect(view.projectPath).toBe('Work/Website');
		expect(Object.keys(harness.plugin.settingsStore.value.boards)).toEqual(['Work/Website']);
		expect(boardColumns(view)['In progress']).toEqual(['Fix login']);
		expect(harness.app.workspace.saveLayoutRequests).toBeGreaterThan(0);

		await harness.app.fileManager.trashFile(harness.app.vault.getFolderByPath('Work') as never);
		await settle();
		expect(harness.plugin.settingsStore.value.boards).toEqual({});
		expect(view.contentEl.textContent).toContain('Board not found');
	});
});

describe('editing a board', () => {
	it('adds a task from a column header with that column’s status', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const button = boardColumn(view, 'Review').querySelector('button');
		click(button as Element);
		await submitPrompt('Check copy');
		await settle();
		expect(harness.app.vault.peek('Projects/Website/Check copy.md')).toBe(
			'---\nstatus: Review\n---\n',
		);
		expect(boardColumns(view).Review).toEqual(['Check copy']);
	});

	it('rejects a task title that already exists', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		click(boardColumn(view, 'Backlog').querySelector('button') as Element);
		await submitPrompt('Fix login');
		await settle();
		expect(Notice.messages).toContain('“Fix login” already exists here.');
	});

	it('edits the stages of a board without touching notes', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		const before = harness.app.vault.peek('Projects/Website/Write docs.md');
		click(view.contentEl.querySelector('[aria-label="Edit stages"]') as Element);
		await submitPrompt('Ideas, In progress, Shipped');
		await settle();
		expect(boardColumns(view)).toEqual({
			Ideas: ['Odd one', 'Plan launch', 'Write docs'],
			'In progress': ['Fix login'],
			Shipped: [],
		});
		expect(harness.app.vault.peek('Projects/Website/Write docs.md')).toBe(before);
		expect(Notice.messages.some((message) => message.includes('removed stage'))).toBe(true);
	});

	it('validates the stage list', async () => {
		const harness = await setup(vault);
		const view = await openBoard(harness, 'Projects/Website');
		click(view.contentEl.querySelector('[aria-label="Edit stages"]') as Element);
		await submitPrompt('A, a');
		await settle(5);
		const modal = Modal.latest(PromptModal);
		expect(modal.contentEl.querySelector('.noteshelf-prompt-error')?.textContent).toBe(
			'“a” is listed twice.',
		);
	});

	it('uses a custom status property', async () => {
		const harness = await setup({ 'P/a.md': '---\nstage: Review\nstatus: Done\n---\n' });
		harness.plugin.settingsStore.update({ statusProperty: 'stage' });
		const view = await openBoard(harness, 'P');
		expect(boardColumns(view).Review).toEqual(['a']);
	});
});

describe('labels', () => {
	const labelled = {
		'P/Login bug.md': '---\nstatus: To do\ntags: [bug, frontend]\nowner: sam\n---\nBody.\n',
		'P/API.md': '---\nstatus: In progress\ntags: [backend]\n---\n',
		'P/Crash.md': '---\nstatus: Review\ntags: [bug/critical]\n---\n',
		'P/Docs.md': '---\nstatus: Done\n---\nSee #docs inline.\n',
	};

	async function labelBoard() {
		const harness = await setup(labelled);
		// Inline tags come from Obsidian's parser, which the mock does not run.
		const docs = harness.app.vault.getFileByPath('P/Docs.md');
		const cache = harness.app.metadataCache.getFileCache(docs as never) ?? {};
		harness.app.metadataCache.setCacheSilently('P/Docs.md', {
			...cache,
			tags: [{ tag: '#docs' }],
		});
		const view = await openBoard(harness, 'P');
		return { harness, view };
	}

	const chips = (view: Awaited<ReturnType<typeof openBoard>>) =>
		Array.from(view.contentEl.querySelectorAll('.noteshelf-board-chip')).map((chip) =>
			chip.textContent?.replace(/\s+/g, ' '),
		);

	it('lists the project labels with counts and filters by them', async () => {
		const { view } = await labelBoard();
		expect(chips(view)).toEqual([
			'All',
			'#backend1',
			'#bug1',
			'#bug/critical1',
			'#docs1',
			'#frontend1',
		]);

		click(view.contentEl.querySelector('.noteshelf-board-chip[data-label="bug"]') as Element);
		await settle(5);
		// A label also matches its nested tags.
		expect(boardColumns(view)).toMatchObject({
			'To do': ['Login bug'],
			'In progress': [],
			Review: ['Crash'],
		});
		expect(view.contentEl.querySelector('.noteshelf-board-subtitle')?.textContent).toContain(
			'2 of 4 tasks',
		);
		expect(boardColumn(view, 'Done').textContent).toContain('No matching tasks');

		click(
			view.contentEl.querySelector('.noteshelf-board-chip[data-label="backend"]') as Element,
		);
		await settle(5);
		expect(view.activeLabelFilter).toEqual(['bug', 'backend']);
		expect(boardColumns(view)['In progress']).toEqual(['API']);

		click(view.contentEl.querySelector('.noteshelf-board-chip') as Element);
		await settle(5);
		expect(view.activeLabelFilter).toEqual([]);
		expect(Object.values(boardColumns(view)).flat()).toHaveLength(4);
	});

	it('filters by a label clicked on a card without opening the note', async () => {
		const { harness, view } = await labelBoard();
		const tag = boardCard(view, 'P/Login bug.md').querySelector('[data-label="frontend"]');
		click(tag as Element);
		await settle(5);
		expect(view.activeLabelFilter).toEqual(['frontend']);
		expect(harness.app.workspace.getActiveFile()).toBeNull();
	});

	it('keeps the filter in the tab state', async () => {
		const { view } = await labelBoard();
		view.setLabelFilter(['#backend']);
		expect(view.getState()).toEqual({ project: 'P', labels: ['backend'] });
		await view.setState({ project: 'P', labels: ['bug', 'bad:label'] }, { history: false });
		expect(view.activeLabelFilter).toEqual([]);
		await view.setState({ project: 'P', labels: ['bug'] }, { history: false });
		expect(boardColumns(view)['To do']).toEqual(['Login bug']);
	});

	it('edits a card’s labels and changes only the tags property', async () => {
		const { harness, view } = await labelBoard();
		const card = boardCard(view, 'P/Login bug.md');
		card.focus();
		key(card, 'l');
		await settle(5);
		const modal = Modal.latest(PromptModal);
		expect(modal.contentEl.querySelector('input')?.value).toBe('#bug, #frontend');
		await submitPrompt('#bug, ux');
		await settle();
		expect(harness.app.vault.peek('P/Login bug.md')).toBe(
			'---\nstatus: To do\ntags: [bug, ux]\nowner: sam\n---\nBody.\n',
		);
		expect(boardCard(view, 'P/Login bug.md').textContent).toContain('#ux');
		expect(document.activeElement).toBe(boardCard(view, 'P/Login bug.md'));

		key(boardCard(view, 'P/Login bug.md'), 'l');
		await submitPrompt('');
		await settle();
		expect(harness.app.vault.peek('P/Login bug.md')).toBe(
			'---\nstatus: To do\nowner: sam\n---\nBody.\n',
		);
	});

	it('toggles project labels from the card menu', async () => {
		const { harness, view } = await labelBoard();
		contextMenu(boardCard(view, 'P/API.md'));
		const titles = Menu.last?.titles() ?? [];
		expect(titles).toContain('#bug');
		expect(
			Menu.last?.items.find((item) => item !== 'separator' && item.title === '#backend'),
		).toMatchObject({ checked: true });
		Menu.last?.click('#bug');
		await settle();
		expect(harness.app.vault.peek('P/API.md')).toContain('tags: [backend, bug]');

		contextMenu(boardCard(view, 'P/API.md'));
		Menu.last?.click('#backend');
		await settle();
		expect(harness.app.vault.peek('P/API.md')).toContain('tags: [bug]');
	});

	it('explains that inline labels are removed in the note text', async () => {
		const { harness, view } = await labelBoard();
		contextMenu(boardCard(view, 'P/Docs.md'));
		Menu.last?.click('#docs');
		await settle();
		expect(Notice.messages).toContain(
			'#docs is written in the text of “Docs”. Remove it there.',
		);
		expect(harness.app.vault.peek('P/Docs.md')).toContain('See #docs inline.');
	});

	it('gives new tasks the labels the board is filtered by', async () => {
		const { harness, view } = await labelBoard();
		view.setLabelFilter(['bug']);
		click(boardColumn(view, 'Backlog').querySelector('button') as Element);
		await submitPrompt('Broken link');
		await settle();
		expect(harness.app.vault.peek('P/Broken link.md')).toBe(
			'---\nstatus: Backlog\ntags: [bug]\n---\n',
		);
		expect(boardColumns(view).Backlog).toEqual(['Broken link']);
	});

	it('rejects invalid labels', async () => {
		const { view } = await labelBoard();
		void view.editLabels(view.app.vault.getFileByPath('P/API.md') as never);
		await submitPrompt('not:valid');
		await settle(5);
		expect(
			Modal.latest(PromptModal).contentEl.querySelector('.noteshelf-prompt-error')
				?.textContent,
		).toContain('not a valid tag');
	});
});
