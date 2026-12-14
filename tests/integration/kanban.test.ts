import { MarkdownView, Menu, Modal, Notice } from '../mocks/obsidian';
import { describe, expect, it } from 'vitest';
import { VIEW_TYPE_KANBAN } from '../../src/constants';
import { ConfirmModal } from '../../src/modals/ConfirmModal';
import { PromptModal } from '../../src/modals/PromptModal';
import { TaskModal } from '../../src/modals/TaskModal';
import type { KanbanView } from '../../src/views/KanbanView';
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
	type Harness,
} from './harness';

const BOARD = 'Projects/Website/Board.md';
const boardNote = [
	'---',
	'noteshelf-board: true',
	'---',
	'',
	'## To do',
	'',
	'- [ ] Fix login #bug #frontend',
	'\tUsers cannot sign in.',
	'- [ ] Write docs',
	'',
	'## In progress',
	'',
	'- [ ] Build API #backend',
	'',
	'## Done',
	'',
	'- [x] Set up CI',
	'',
].join('\n');

const vault = {
	[BOARD]: boardNote,
	// Other notes in the folder are not tasks.
	'Projects/Website/Meeting notes.md': '---\nstatus: To do\n---\nNotes.\n',
	'Projects/Website/Plan.md': 'Plan.\n',
};

async function submitPrompt(value: string): Promise<void> {
	await settle(5);
	const modal = Modal.latest(PromptModal);
	const input = modal.contentEl.querySelector('input');
	if (!input) throw new Error('prompt input missing');
	typeInto(input, value);
	modal.contentEl.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
}

/** Fills in the new-task dialog and saves it. */
async function submitTask(title: string, notes = '', files: File[] = []): Promise<TaskModal> {
	await settle(5);
	const modal = Modal.latest(TaskModal);
	const [titleInput, notesInput] = Array.from(modal.contentEl.querySelectorAll('textarea'));
	if (!titleInput || !notesInput) throw new Error('task fields missing');
	titleInput.value = title;
	titleInput.dispatchEvent(new Event('input'));
	notesInput.value = notes;
	notesInput.dispatchEvent(new Event('input'));
	if (files.length > 0) modal.addFiles(files);
	await modal.save();
	return modal;
}

function content(harness: Harness, path = BOARD): string {
	return harness.app.vault.peek(path) ?? '';
}

async function setupBoard(): Promise<{ harness: Harness; view: KanbanView }> {
	const harness = await setup(vault);
	const view = await openBoard(harness, BOARD);
	return { harness, view };
}

describe('board notes', () => {
	it('shows one note as a board: headings are stages and checkboxes are tasks', async () => {
		const { harness, view } = await setupBoard();
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)[0]?.side).toBe('main');
		expect(view.getDisplayText()).toBe('Board');
		expect(boardColumns(view)).toEqual({
			'To do': ['Fix login', 'Write docs'],
			'In progress': ['Build API'],
			Done: ['✓ Set up CI'],
		});
		expect(boardCard(view, 'Fix login').textContent).toContain('#bug');
		expect(boardCard(view, 'Fix login').textContent).toContain('Users cannot sign in.');
	});

	it('creates an empty board in the selected collection, even when it has notes', async () => {
		const harness = await setup(vault);
		const sidebar = await openView(harness);
		click(card(sidebar, 'Projects'));
		await settle();
		contextMenu(card(sidebar, 'Projects'));
		Menu.last?.click('New board');
		await settle(30);
		expect(content(harness, 'Projects/Board.md')).toBe(
			'---\nnoteshelf-board: true\n---\n\n## To do\n\n## In progress\n\n## Done\n',
		);
		const leaf = harness.app.workspace
			.getLeavesOfType(VIEW_TYPE_KANBAN)
			.find(
				(candidate) =>
					(candidate.view as unknown as KanbanView).boardPath === 'Projects/Board.md',
			);
		const view = leaf?.view as unknown as KanbanView;
		expect(boardColumns(view)).toEqual({ 'To do': [], 'In progress': [], Done: [] });

		// The command picks a free name in the selected collection.
		harness.plugin.state.set({ selection: { kind: 'collection', path: 'Projects/Website' } });
		harness.app.commands.get('create-board')?.callback?.();
		await settle(30);
		expect(content(harness, 'Projects/Website/Board 1.md')).toContain('## To do');
	});

	it('reuses the tab that already shows a board', async () => {
		const { harness } = await setupBoard();
		await openBoard(harness, BOARD);
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)).toHaveLength(1);
	});

	it('opens board notes as boards, and switches to Markdown and back', async () => {
		const harness = await setup(vault);
		const file = harness.app.vault.getFileByPath(BOARD);
		const leaf = harness.app.workspace.getLeaf(false);
		await leaf.openFile(file as never);
		await settle(30);
		expect(leaf.view.getViewType()).toBe(VIEW_TYPE_KANBAN);

		harness.app.workspace.setActiveLeaf(leaf);
		harness.app.commands.get('toggle-board-view')?.checkCallback?.(false);
		await settle(30);
		expect(leaf.view).toBeInstanceOf(MarkdownView);
		expect((leaf.view as MarkdownView).file?.path).toBe(BOARD);
		// Opening the note again keeps the Markdown view the user chose for this tab.
		await leaf.openFile(file as never);
		await settle(30);
		expect(leaf.view).toBeInstanceOf(MarkdownView);

		harness.app.commands.get('toggle-board-view')?.checkCallback?.(false);
		await settle(30);
		expect(leaf.view.getViewType()).toBe(VIEW_TYPE_KANBAN);
	});

	it('leaves ordinary notes in the editor, and can turn a note into a board', async () => {
		const harness = await setup({ 'Plan.md': '## Now\n\n- [ ] One\n' });
		const file = harness.app.vault.getFileByPath('Plan.md');
		const leaf = harness.app.workspace.getLeaf(false);
		await leaf.openFile(file as never);
		await settle(30);
		expect(leaf.view).toBeInstanceOf(MarkdownView);
		harness.app.workspace.setActiveLeaf(leaf);
		expect(harness.app.commands.get('toggle-board-view')?.checkCallback?.(true)).toBe(false);

		const view = await openBoard(harness, 'Plan.md');
		expect(view.contentEl.textContent).toContain('Not a board');
		click(view.contentEl.querySelector('.noteshelf-empty-action') as Element);
		await settle();
		expect(content(harness, 'Plan.md')).toBe(
			'---\nnoteshelf-board: true\n---\n## Now\n\n- [ ] One\n',
		);
		expect(boardColumns(view)).toEqual({ Now: ['One'] });
	});
});

describe('opening tasks', () => {
	it('opens a task in a popup and saves title, labels, stage and notes', async () => {
		const { harness, view } = await setupBoard();
		click(boardCard(view, 'Fix login'));
		await settle(5);
		const modal = Modal.latest(TaskModal);
		const [title, notes] = Array.from(modal.contentEl.querySelectorAll('textarea'));
		const labels = modal.contentEl.querySelector<HTMLInputElement>('input[type="text"]');
		if (!title || !notes || !labels) throw new Error('fields missing');
		expect(title.value).toBe('Fix login');
		expect(notes.value).toBe('Users cannot sign in.');
		expect(labels.value).toBe('#bug, #frontend');

		title.value = 'Fix the login page';
		title.dispatchEvent(new Event('input'));
		typeInto(labels, '#bug');
		notes.value = 'Cookie expires too early.\n- [ ] add test';
		notes.dispatchEvent(new Event('input'));
		(modal as unknown as { stage: number }).stage = 1;
		await modal.save();
		await settle();

		expect(boardColumns(view)['In progress']).toEqual(['Build API', 'Fix the login page']);
		expect(content(harness)).toContain(
			'- [ ] Fix the login page #bug\n\tCookie expires too early.\n\t- [ ] add test',
		);
		expect(Modal.openModals).not.toContain(modal);
	});

	it('ticks a task moved to the last stage in the popup', async () => {
		const { harness, view } = await setupBoard();
		click(boardCard(view, 'Write docs'));
		await settle(5);
		const modal = Modal.latest(TaskModal);
		(modal as unknown as { stage: number }).stage = 2;
		await modal.save();
		await settle();
		expect(boardColumns(view).Done).toEqual(['✓ Set up CI', '✓ Write docs']);
		expect(content(harness)).toContain('- [x] Write docs');
	});

	it('opens a task in the editor at its line, by setting, Ctrl-click and the popup', async () => {
		const { harness, view } = await setupBoard();
		const editors = () =>
			harness.app.workspace.leaves.filter((leaf) => leaf.view instanceof MarkdownView);
		// Ctrl-click does the other thing: the editor, while the setting is the popup.
		click(boardCard(view, 'Write docs'), { ctrlKey: true });
		await settle(20);
		expect(editors()).toHaveLength(1);
		expect((editors()[0]?.view as MarkdownView).line).toBe(8);
		// The editor tab stays in Markdown even though the note is a board.
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_KANBAN)).toHaveLength(1);

		harness.plugin.settingsStore.update({ taskOpenMode: 'editor' });
		await settle();
		click(boardCard(view, 'Fix login'));
		await settle(20);
		expect(editors()).toHaveLength(2);
		expect((editors()[1]?.view as MarkdownView).line).toBe(6);

		click(boardCard(view, 'Fix login'), { ctrlKey: true });
		await settle(5);
		const modal = Modal.latest(TaskModal);
		const button = Array.from(modal.contentEl.querySelectorAll('button')).find(
			(el) => el.textContent === 'Open in editor',
		);
		click(button as Element);
		await settle(20);
		expect(editors()).toHaveLength(3);
	});

	it('deletes a task from the popup after confirmation', async () => {
		const { harness, view } = await setupBoard();
		click(boardCard(view, 'Write docs'));
		await settle(5);
		const modal = Modal.latest(TaskModal);
		const remove = Array.from(modal.contentEl.querySelectorAll('button')).find(
			(el) => el.textContent === 'Delete',
		);
		click(remove as Element);
		await settle(5);
		click(Modal.latest(ConfirmModal).contentEl.querySelectorAll('button')[1] as Element);
		await settle();
		expect(boardColumns(view)['To do']).toEqual(['Fix login']);
		expect(content(harness)).not.toContain('Write docs');
	});
});

describe('moving tasks', () => {
	it('drags a card to another stage, before another card, keeping its notes', async () => {
		const { harness, view } = await setupBoard();
		boardCard(view, 'Fix login').dispatchEvent(new DragEvent('dragstart', { bubbles: true }));
		const target = boardCard(view, 'Build API');
		target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }));
		expect(boardColumn(view, 'In progress').hasClass('is-drop-target')).toBe(true);
		target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true }));
		await settle();
		expect(boardColumns(view)['In progress']).toEqual(['Fix login', 'Build API']);
		expect(content(harness)).toContain(
			'## In progress\n\n- [ ] Fix login #bug #frontend\n\tUsers cannot sign in.\n- [ ] Build API #backend',
		);
	});

	it('moves with Alt+Arrow keys, ticks tasks in the last stage and keeps focus', async () => {
		const { harness, view } = await setupBoard();
		boardCard(view, 'Build API').focus();
		key(boardCard(view, 'Build API'), 'ArrowRight', { altKey: true });
		await settle();
		expect(boardColumns(view).Done).toEqual(['✓ Set up CI', '✓ Build API']);
		expect(content(harness)).toContain('- [x] Build API #backend');
		expect(document.activeElement).toBe(boardCard(view, 'Build API'));

		key(boardCard(view, 'Build API'), 'ArrowLeft', { altKey: true });
		await settle();
		expect(boardColumns(view)['In progress']).toEqual(['Build API']);
		expect(content(harness)).toContain('- [ ] Build API #backend');

		key(boardCard(view, 'Set up CI'), 'ArrowRight', { altKey: true });
		await settle();
		expect(view.contentEl.querySelector('[aria-live]')?.textContent).toContain('last stage');
	});

	it('marks tasks done with Space and the card menu', async () => {
		const { harness, view } = await setupBoard();
		boardCard(view, 'Write docs').focus();
		key(boardCard(view, 'Write docs'), ' ');
		await settle();
		expect(content(harness)).toContain('- [x] Write docs');
		contextMenu(boardCard(view, 'Write docs'));
		Menu.last?.click('Mark as not done');
		await settle();
		expect(content(harness)).toContain('- [ ] Write docs');
	});

	it('offers both ways to open, every stage, labels and delete in the card menu', async () => {
		const { view } = await setupBoard();
		contextMenu(boardCard(view, 'Write docs'));
		expect(Menu.last?.titles()).toEqual([
			'Open',
			'Open in editor',
			'Mark as done',
			'Move to To do',
			'Move to In progress',
			'Move to Done',
			'Edit labels…',
			'#backend',
			'#bug',
			'#frontend',
			'Delete task…',
		]);
		Menu.last?.click('Move to Done');
		await settle();
		expect(boardColumns(view).Done).toEqual(['✓ Set up CI', '✓ Write docs']);
	});

	it('moves focus between cards with the arrow keys', async () => {
		const { view } = await setupBoard();
		boardCard(view, 'Fix login').focus();
		key(boardCard(view, 'Fix login'), 'ArrowDown');
		expect(document.activeElement).toBe(boardCard(view, 'Write docs'));
		key(document.activeElement as Element, 'ArrowRight');
		expect(document.activeElement).toBe(boardCard(view, 'Build API'));
	});
});

describe('editing the board', () => {
	it('adds a task from a column header', async () => {
		const { harness, view } = await setupBoard();
		click(boardColumn(view, 'In progress').querySelector('button') as Element);
		await submitTask('Review PR #web');
		await settle();
		expect(boardColumns(view)['In progress']).toEqual(['Build API', 'Review PR']);
		expect(content(harness)).toContain(
			'- [ ] Build API #backend\n- [ ] Review PR #web\n\n## Done',
		);
	});

	it('adds a task with a description and pasted attachments', async () => {
		const { harness, view } = await setupBoard();
		click(boardColumn(view, 'To do').querySelector('button') as Element);
		const image = new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' });
		const spec = new File(['spec'], 'spec #1.pdf', { type: 'application/pdf' });
		const modal = await submitTask('Design header', 'Match the mockup.\nUse the new logo.', [
			image,
			spec,
		]);
		await settle();
		expect(Modal.openModals).not.toContain(modal);
		const files = harness.app.vault.getFiles().map((file) => file.path);
		const pasted = files.find((path) =>
			/Projects\/Website\/Pasted image \d{14}\.png$/.test(path),
		);
		expect(pasted).toBeDefined();
		expect(files).toContain('Projects/Website/spec -1.pdf');
		const name = pasted?.split('/').pop() ?? '';
		expect(content(harness)).toContain(
			`- [ ] Design header\n\tMatch the mockup.\n\tUse the new logo.\n\t![[${name}]]\n\t![[spec -1.pdf]]\n`,
		);
		expect(boardColumns(view)['To do']).toEqual(['Fix login', 'Write docs', 'Design header']);
	});

	it('shows saved attachments again when a task is reopened', async () => {
		const { harness, view } = await setupBoard();
		click(boardColumn(view, 'To do').querySelector('button') as Element);
		const image = new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' });
		await submitTask('With image', 'Some text', [image]);
		await settle();
		expect(content(harness)).toContain('- [ ] With image\n\tSome text\n\t![[shot.png]]');

		click(boardCard(view, 'With image'));
		await settle(5);
		const modal = Modal.latest(TaskModal);
		const [, notes] = Array.from(modal.contentEl.querySelectorAll('textarea'));
		// The embed is shown as a thumbnail, not as text in the description.
		expect(notes?.value).toBe('Some text');
		const img = modal.contentEl.querySelector<HTMLImageElement>(
			'.noteshelf-task-attachment img',
		);
		expect(img?.getAttribute('src')).toBe('app://local/Projects/Website/shot.png');
		click(modal.contentEl.querySelector('.noteshelf-task-attachment') as Element);
		expect(harness.app.workspace.openedLinks).toEqual(['shot.png']);

		// Saving unchanged keeps the embed; removing the thumbnail removes only the embed.
		await modal.save();
		await settle();
		expect(content(harness)).toContain('- [ ] With image\n\tSome text\n\t![[shot.png]]');
		click(boardCard(view, 'With image'));
		await settle(5);
		const again = Modal.latest(TaskModal);
		click(again.contentEl.querySelector('.noteshelf-task-attachment-remove') as Element);
		expect(again.contentEl.querySelector('.noteshelf-task-attachment')).toBeNull();
		await again.save();
		await settle();
		expect(content(harness)).toContain('- [ ] With image\n\tSome text\n');
		expect(content(harness)).not.toContain('![[shot.png]]');
		expect(harness.app.vault.getFileByPath('Projects/Website/shot.png')).not.toBeNull();
	});

	it('keeps the new-task dialog open with Create more, and chooses the stage', async () => {
		const { harness, view } = await setupBoard();
		click(boardColumn(view, 'To do').querySelector('button') as Element);
		await settle(5);
		const modal = Modal.latest(TaskModal);
		const more = modal.contentEl.querySelector<HTMLInputElement>('input[type="checkbox"]');
		more?.click();
		const select = modal.contentEl.querySelector('select') as HTMLSelectElement;
		select.value = '2';
		select.dispatchEvent(new Event('change'));
		await submitTask('Ship it');
		await settle();
		expect(Modal.openModals).toContain(modal);
		expect(content(harness)).toContain('- [x] Ship it');
		const title = modal.contentEl.querySelector('textarea') as HTMLTextAreaElement;
		expect(title.value).toBe('');
		await modal.save();
		expect(modal.contentEl.textContent).toContain('Enter a task title.');
		modal.close();
		expect(boardColumns(view).Done).toEqual(['✓ Set up CI', '✓ Ship it']);
	});

	it('adds, renames, reorders and deletes stages', async () => {
		const { harness, view } = await setupBoard();
		click(view.contentEl.querySelector('.noteshelf-board-add-stage') as Element);
		await submitPrompt('Review');
		await settle();
		expect(Object.keys(boardColumns(view))).toEqual(['To do', 'In progress', 'Done', 'Review']);

		const menuButton = (stage: string) =>
			boardColumn(view, stage).querySelectorAll('button')[1] as Element;
		click(menuButton('Review'));
		Menu.last?.click('Move left');
		await settle();
		expect(Object.keys(boardColumns(view))).toEqual(['To do', 'In progress', 'Review', 'Done']);

		click(menuButton('Review'));
		Menu.last?.click('Rename stage…');
		await submitPrompt('QA');
		await settle();
		expect(content(harness)).toContain('## QA');

		click(menuButton('QA'));
		Menu.last?.click('Delete stage');
		await settle();
		expect(Object.keys(boardColumns(view))).toEqual(['To do', 'In progress', 'Done']);

		click(menuButton('Done'));
		Menu.last?.click('Delete stage');
		await settle();
		expect(Notice.messages).toContain(
			'“Done” still has tasks. Move them to another stage first.',
		);
	});

	it('follows edits made in the Markdown editor, and renames of the note', async () => {
		const { harness, view } = await setupBoard();
		const file = harness.app.vault.getFileByPath(BOARD);
		await harness.app.vault.modify(
			file as never,
			content(harness).replace('- [ ] Write docs', '- [ ] Write docs\n- [ ] Add search #web'),
		);
		await settle();
		expect(boardColumns(view)['To do']).toEqual(['Fix login', 'Write docs', 'Add search']);

		await harness.app.fileManager.renameFile(file as never, 'Projects/Website/Roadmap.md');
		await settle();
		expect(view.boardPath).toBe('Projects/Website/Roadmap.md');
		expect(view.getDisplayText()).toBe('Roadmap');

		await harness.app.fileManager.trashFile(file as never);
		await settle();
		expect(view.contentEl.textContent).toContain('Board not found');
	});
});

describe('labels', () => {
	it('filters by labels from the bar or a card, and keeps the filter in the tab', async () => {
		const { view } = await setupBoard();
		const chips = () =>
			Array.from(view.contentEl.querySelectorAll('.noteshelf-board-chip')).map((chip) =>
				chip.textContent?.replace(/\s+/g, ' '),
			);
		expect(chips()).toEqual(['All', '#backend1', '#bug1', '#frontend1']);
		click(view.contentEl.querySelector('.noteshelf-board-chip[data-label="bug"]') as Element);
		await settle(5);
		expect(boardColumns(view)).toEqual({ 'To do': ['Fix login'], 'In progress': [], Done: [] });
		expect(view.contentEl.querySelector('.noteshelf-board-subtitle')?.textContent).toContain(
			'1 of 4 tasks',
		);
		click(boardCard(view, 'Fix login').querySelector('[data-label="bug"]') as Element);
		await settle(5);
		expect(view.activeLabelFilter).toEqual([]);
		view.setLabelFilter(['#backend']);
		expect(view.getState()).toEqual({ file: BOARD, labels: ['backend'] });
	});

	it('edits labels with L or the card menu, changing only the task line', async () => {
		const { harness, view } = await setupBoard();
		boardCard(view, 'Write docs').focus();
		key(boardCard(view, 'Write docs'), 'l');
		await submitPrompt('#docs, #web');
		await settle();
		expect(content(harness)).toContain('- [ ] Write docs #docs #web\n\n## In progress');
		contextMenu(boardCard(view, 'Fix login'));
		Menu.last?.click('#bug');
		await settle();
		expect(content(harness)).toContain('- [ ] Fix login #frontend\n\tUsers cannot sign in.');
	});

	it('gives new tasks the labels the board is filtered by', async () => {
		const { harness, view } = await setupBoard();
		view.setLabelFilter(['bug']);
		click(boardColumn(view, 'To do').querySelector('button') as Element);
		await submitTask('Broken link');
		await settle();
		expect(content(harness)).toContain('- [ ] Broken link #bug');
		expect(boardColumns(view)['To do']).toEqual(['Fix login', 'Broken link']);
	});
});
