import {
	ItemView,
	Keymap,
	Menu,
	Notice,
	setIcon,
	type TFile,
	type ViewStateResult,
	type WorkspaceLeaf,
} from 'obsidian';
import { formatLabelList, matchesLabels, parseLabelList, validateLabels } from '../board/labels';
import {
	addColumn,
	addTask,
	composeText,
	deleteColumn,
	deleteTask,
	findTask,
	labelsIn,
	moveColumn,
	moveTask,
	renameColumn,
	titleOf,
	updateTask,
	type BoardTask,
} from '../board/markdownBoard';
import { showMenu } from '../components/ContextMenu';
import { renderEmptyState } from '../components/EmptyState';
import { createIconButton } from '../components/Header';
import { BOARD_ICON, VIEW_TYPE_KANBAN } from '../constants';
import type { NoteShelfContext } from '../context';
import { ConfirmModal } from '../modals/ConfirmModal';
import { PromptModal } from '../modals/PromptModal';
import { TaskModal, type TaskEdit } from '../modals/TaskModal';
import type { Board } from '../services/BoardService';
import { UserFacingError } from '../services/VaultService';
import type { SettingsKey } from '../state/SettingsState';
import { replacePathPrefix } from '../utils/path';

/** MIME type used while dragging a card, so drops from elsewhere are ignored. */
const DRAG_TYPE = 'application/x-noteshelf-task';

const BOARD_SETTINGS: SettingsKey[] = ['boards', 'showNotePreviews', 'taskOpenMode'];

function plural(count: number, singular: string, pluralForm: string): string {
	return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Closest ancestor matching `selector` for an event target. Works for elements
 * in popout windows, where `instanceof HTMLElement` would be false.
 */
function closestFrom(target: EventTarget | null, selector: string): HTMLElement | null {
	const candidate = target as Partial<HTMLElement> | null;
	return typeof candidate?.closest === 'function'
		? candidate.closest<HTMLElement>(selector)
		: null;
}

/** Task text for a title and labels, without repeating labels already in the title. */
function textFor(title: string, labels: readonly string[]): string {
	const inTitle = new Set(labelsIn(title).map((label) => label.toLocaleLowerCase()));
	return composeText(
		title,
		labels.filter((label) => !inTitle.has(label.toLocaleLowerCase())),
	);
}

/**
 * Shows a board note as a Kanban board in the main area. Stages are the
 * note's `##` headings and cards are the checkboxes under them. The note
 * stays plain Markdown and can be switched back to the editor at any time.
 */
export class KanbanView extends ItemView {
	private filePath = '';
	private board: Board | null = null;
	private loaded = false;
	private loadRun = 0;
	private columnsEl: HTMLElement | null = null;
	private liveEl: HTMLElement | null = null;
	private dragging: string | null = null;
	/** Task to focus after the next render, for example after a keyboard move. */
	private focusTask: string | null = null;
	/** Labels the board is filtered by; a task is shown when it has any of them. */
	private labelFilter: string[] = [];

	constructor(
		leaf: WorkspaceLeaf,
		private readonly ctx: NoteShelfContext,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_KANBAN;
	}

	getDisplayText(): string {
		if (this.board) return this.board.name;
		const name = this.filePath.split('/').pop()?.replace(/\.md$/i, '') ?? '';
		return name === '' ? 'Board' : name;
	}

	override getIcon(): string {
		return BOARD_ICON;
	}

	get boardPath(): string {
		return this.filePath;
	}

	get activeLabelFilter(): readonly string[] {
		return this.labelFilter;
	}

	/** The parsed board as last read. */
	get current(): Board | null {
		return this.board;
	}

	override getState(): Record<string, unknown> {
		return { file: this.filePath, labels: [...this.labelFilter] };
	}

	override async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const record =
			typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};
		if (typeof record.file === 'string' && record.file !== this.filePath) {
			this.filePath = record.file;
			this.board = null;
			this.loaded = false;
			this.labelFilter = [];
			this.ctx.setActiveBoard(this.filePath);
		}
		if (Array.isArray(record.labels)) {
			const labels = validateLabels(record.labels);
			this.labelFilter = labels.ok ? labels.labels : [];
		}
		await this.reload();
		await super.setState(state, result);
	}

	override async onOpen(): Promise<void> {
		this.contentEl.addClass('noteshelf-board-view');
		this.register(this.ctx.onDataChanged(() => void this.reload()));
		this.register(
			this.ctx.settingsStore.onChange((keys) => {
				if (BOARD_SETTINGS.some((key) => keys.has(key))) void this.reload();
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				const renamed = replacePathPrefix(this.filePath, oldPath, file.path);
				if (renamed !== null && renamed !== this.filePath) {
					this.filePath = renamed;
					this.ctx.setActiveBoard(renamed);
					// Updates the tab title and the saved workspace state.
					(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
					void this.app.workspace.requestSaveLayout();
					void this.reload();
				}
			}),
		);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', (leaf) => {
				if (leaf === this.leaf && this.filePath !== '')
					this.ctx.setActiveBoard(this.filePath);
			}),
		);
		this.render();
	}

	override async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	/** Re-reads the board note and renders it. Overlapping reloads keep the latest. */
	async reload(): Promise<void> {
		const run = ++this.loadRun;
		const file = this.filePath === '' ? null : this.ctx.vault.getMarkdownFile(this.filePath);
		const board = file ? await this.ctx.boards.read(file) : null;
		if (run !== this.loadRun) return;
		this.board = board;
		this.loaded = true;
		this.render();
	}

	setLabelFilter(labels: readonly string[]): void {
		const result = validateLabels(labels);
		this.labelFilter = result.ok ? result.labels : [];
		void this.app.workspace.requestSaveLayout();
		this.render();
	}

	toggleLabelFilter(label: string): void {
		const key = label.toLocaleLowerCase();
		const active = this.labelFilter.some((entry) => entry.toLocaleLowerCase() === key);
		this.setLabelFilter(
			active
				? this.labelFilter.filter((entry) => entry.toLocaleLowerCase() !== key)
				: [...this.labelFilter, label],
		);
	}

	/** Renders from the last read of the note. */
	render(): void {
		const root = this.contentEl;
		const focused =
			this.focusTask ??
			(root.contains(activeDocument.activeElement)
				? (activeDocument.activeElement?.getAttribute('data-task') ?? null)
				: null);
		this.focusTask = null;
		root.empty();
		this.columnsEl = null;
		if (!this.loaded) return;

		const board = this.board;
		if (!board) {
			renderEmptyState(root, {
				icon: BOARD_ICON,
				title: 'Board not found',
				message: 'The note for this board no longer exists.',
			});
			return;
		}
		if (!this.ctx.boards.isBoardFile(board.file)) {
			this.renderNotABoard(root, board.file);
			return;
		}

		this.renderHeader(root, board);
		this.renderFilters(root, board);
		const columns = root.createDiv({
			cls: 'noteshelf-board-columns',
			attr: { role: 'group', 'aria-label': `${board.name} board` },
		});
		this.columnsEl = columns;
		board.parsed.columns.forEach((_, index) => this.renderColumn(columns, board, index));
		const add = columns.createEl('button', {
			cls: 'noteshelf-board-add-stage',
			attr: { type: 'button' },
		});
		setIcon(add.createSpan(), 'plus');
		add.createSpan({
			text: board.parsed.columns.length === 0 ? 'Add the first stage' : 'Add stage',
		});
		add.addEventListener('click', () => void this.addStage());
		this.registerColumnEvents(columns);

		this.liveEl = root.createDiv({
			cls: 'noteshelf-sr-only',
			attr: { 'aria-live': 'polite', role: 'status' },
		});

		if (focused !== null) {
			columns
				.querySelector<HTMLElement>(
					`.noteshelf-board-card[data-task="${CSS.escape(focused)}"]`,
				)
				?.focus();
		}
	}

	private renderNotABoard(root: HTMLElement, file: TFile): void {
		renderEmptyState(root, {
			icon: BOARD_ICON,
			title: 'Not a board',
			message: `“${file.basename}” is not marked as a board. Turning it into one adds “noteshelf-board: true” to its properties; its ## headings become stages and the checkboxes under them become tasks.`,
			action: {
				label: 'Turn into a board',
				onClick: () => void this.ctx.convertToBoard(file),
			},
		});
	}

	private visibleTasks(tasks: readonly BoardTask[]): BoardTask[] {
		if (this.labelFilter.length === 0) return [...tasks];
		return tasks.filter((task) => matchesLabels(task.labels, this.labelFilter));
	}

	private renderHeader(root: HTMLElement, board: Board): void {
		const header = root.createDiv({ cls: 'noteshelf-board-header' });
		const titles = header.createDiv({ cls: 'noteshelf-board-titles' });
		titles.createDiv({ cls: 'noteshelf-board-title', text: board.name });
		const all = board.parsed.columns.flatMap((column) => column.tasks);
		const shown = this.visibleTasks(all).length;
		const details = [
			board.path,
			shown === all.length
				? plural(all.length, 'task', 'tasks')
				: `${shown.toLocaleString()} of ${plural(all.length, 'task', 'tasks')}`,
		];
		if (board.config.shareWithAi) details.push('Shared with AI');
		titles.createDiv({ cls: 'noteshelf-board-subtitle', text: details.join(' · ') });

		const actions = header.createDiv({ cls: 'noteshelf-board-actions' });
		createIconButton(actions, 'plus', 'New task', () => {
			if (board.parsed.columns.length > 0) this.createTask(0);
			else void this.addStage();
		});
		createIconButton(actions, 'columns-3', 'Add stage', () => void this.addStage());
		createIconButton(actions, 'file-text', 'Open as Markdown', () =>
			this.ctx.showBoardAsMarkdown(this.leaf, board.file),
		);
		createIconButton(
			actions,
			'bot',
			'Open AI context panel',
			() => void this.ctx.openAiPanel(),
		);
	}

	/** Label chips that filter the board. Hidden when no task has a label. */
	private renderFilters(root: HTMLElement, board: Board): void {
		const labels = this.ctx.boards.labelsOf(board.parsed);
		for (const active of this.labelFilter) {
			const known = labels.some(
				(entry) => entry.label.toLocaleLowerCase() === active.toLocaleLowerCase(),
			);
			if (!known) labels.push({ label: active, count: 0 });
		}
		if (labels.length === 0) return;
		const bar = root.createDiv({
			cls: 'noteshelf-board-filters',
			attr: { role: 'toolbar', 'aria-label': 'Filter by label' },
		});
		setIcon(bar.createSpan({ cls: 'noteshelf-board-filters-icon' }), 'tag');
		const isActive = (label: string): boolean =>
			this.labelFilter.some(
				(entry) => entry.toLocaleLowerCase() === label.toLocaleLowerCase(),
			);
		const all = bar.createEl('button', {
			cls: 'noteshelf-board-chip',
			text: 'All',
			attr: { type: 'button', 'aria-pressed': String(this.labelFilter.length === 0) },
		});
		all.toggleClass('is-active', this.labelFilter.length === 0);
		all.addEventListener('click', () => this.setLabelFilter([]));
		for (const { label, count } of labels) {
			const chip = bar.createEl('button', {
				cls: 'noteshelf-board-chip',
				attr: {
					type: 'button',
					'aria-pressed': String(isActive(label)),
					'data-label': label,
				},
			});
			chip.createSpan({ text: `#${label}` });
			chip.createSpan({ cls: 'noteshelf-board-chip-count', text: String(count) });
			chip.toggleClass('is-active', isActive(label));
			chip.addEventListener('click', () => this.toggleLabelFilter(label));
		}
	}

	private renderColumn(parent: HTMLElement, board: Board, index: number): void {
		const source = board.parsed.columns[index];
		if (!source) return;
		const tasks = this.visibleTasks(source.tasks);
		const column = parent.createDiv({
			cls: 'noteshelf-board-column',
			attr: { 'data-stage': source.name, 'data-index': String(index) },
		});
		const header = column.createDiv({ cls: 'noteshelf-board-column-header' });
		const headingId = `noteshelf-board-${index}-${Math.random().toString(36).slice(2, 8)}`;
		header.createSpan({
			cls: 'noteshelf-board-column-name',
			text: source.name,
			attr: { id: headingId },
		});
		header.createSpan({ cls: 'noteshelf-board-column-count', text: String(tasks.length) });
		createIconButton(header, 'plus', `New task in ${source.name}`, () =>
			this.createTask(index),
		);
		createIconButton(header, 'more-horizontal', `${source.name} stage options`, (event) =>
			this.showStageMenu(event, board, index),
		);

		const list = column.createDiv({
			cls: 'noteshelf-board-cards',
			attr: { role: 'list', 'aria-labelledby': headingId },
		});
		if (tasks.length === 0) {
			list.createDiv({
				cls: 'noteshelf-board-empty',
				text: this.labelFilter.length > 0 ? 'No matching tasks' : 'No tasks',
			});
			return;
		}
		const showNotes = this.ctx.settingsStore.value.showNotePreviews;
		for (const task of tasks) this.renderCard(list, board, task, showNotes);
	}

	private renderCard(
		parent: HTMLElement,
		board: Board,
		task: BoardTask,
		showNotes: boolean,
	): void {
		const stage = board.parsed.columns[task.column]?.name ?? '';
		const card = parent.createDiv({
			cls: 'noteshelf-board-card',
			attr: {
				role: 'listitem',
				tabindex: '0',
				draggable: 'true',
				'data-task': task.id,
				'aria-label': `${task.title}, ${stage}${task.checked ? ', done' : ''}`,
				'aria-description':
					'Enter opens the task. Space marks it done. Alt+Left and Alt+Right move it to another stage. L edits its labels.',
			},
		});
		card.toggleClass('is-done', task.checked);
		const top = card.createDiv({ cls: 'noteshelf-board-card-top' });
		const check = top.createSpan({
			cls: 'noteshelf-board-card-check',
			attr: { 'aria-hidden': 'true' },
		});
		setIcon(check, task.checked ? 'check-circle-2' : 'circle');
		top.createDiv({ cls: 'noteshelf-board-card-title', text: task.title });
		if (showNotes && task.notes.length > 0) {
			const first = task.notes.split('\n').find((line) => line.trim().length > 0) ?? '';
			card.createDiv({
				cls: 'noteshelf-board-card-preview',
				text: first.replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, ''),
			});
		}
		const ai = this.showAiMarker(board, task);
		if (task.labels.length === 0 && !ai) return;
		const meta = card.createDiv({ cls: 'noteshelf-board-card-meta' });
		for (const label of task.labels.slice(0, 6)) {
			meta.createSpan({
				cls: 'noteshelf-board-card-tag',
				text: `#${label}`,
				attr: { 'data-label': label, title: `Show only tasks labelled #${label}` },
			});
		}
		if (ai) {
			const marker = meta.createSpan({
				cls: 'noteshelf-board-card-ai',
				attr: {
					'aria-label': 'AI may work on this task',
					title: 'AI may work on this task',
				},
			});
			setIcon(marker, 'bot');
		}
	}

	private showAiMarker(board: Board, task: BoardTask): boolean {
		return (
			board.config.shareWithAi &&
			board.config.aiLabels.length > 0 &&
			this.ctx.boards.isAiEligible(task, board.config)
		);
	}

	private taskOf(target: EventTarget | null): BoardTask | null {
		const id = closestFrom(target, '.noteshelf-board-card')?.getAttribute('data-task');
		return id && this.board ? findTask(this.board.parsed, id) : null;
	}

	private registerColumnEvents(columns: HTMLElement): void {
		columns.addEventListener('click', (event) => {
			// A label on a card filters the board by that label.
			const label = closestFrom(event.target, '.noteshelf-board-card-tag')?.getAttribute(
				'data-label',
			);
			if (label) {
				event.stopPropagation();
				this.toggleLabelFilter(label);
				return;
			}
			const task = this.taskOf(event.target);
			if (task) this.openTask(task, event);
		});
		columns.addEventListener('contextmenu', (event) => {
			const task = this.taskOf(event.target);
			if (!task) return;
			event.preventDefault();
			this.showCardMenu(event, task);
		});
		columns.addEventListener('keydown', (event) => this.handleKeydown(event));

		columns.addEventListener('dragstart', (event) => {
			const card = closestFrom(event.target, '.noteshelf-board-card');
			const id = card?.getAttribute('data-task');
			if (!card || !id) return;
			this.dragging = id;
			if (event.dataTransfer) {
				event.dataTransfer.effectAllowed = 'move';
				event.dataTransfer.setData(DRAG_TYPE, id);
			}
			card.addClass('is-dragging');
		});
		const clearDropMarks = (): void => {
			columns.querySelectorAll('.is-drop-target, .is-drop-before').forEach((el) => {
				el.removeClass('is-drop-target');
				el.removeClass('is-drop-before');
			});
		};
		columns.addEventListener('dragend', () => {
			this.dragging = null;
			columns.querySelectorAll('.is-dragging').forEach((el) => el.removeClass('is-dragging'));
			clearDropMarks();
		});
		columns.addEventListener('dragover', (event) => {
			const column = closestFrom(event.target, '.noteshelf-board-column');
			if (!column || this.dragging === null) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
			clearDropMarks();
			column.addClass('is-drop-target');
			closestFrom(event.target, '.noteshelf-board-card')?.addClass('is-drop-before');
		});
		columns.addEventListener('dragleave', (event) => {
			const column = closestFrom(event.target, '.noteshelf-board-column');
			const related = event.relatedTarget as Node | null;
			if (column && (!related || !column.contains(related)))
				column.removeClass('is-drop-target');
		});
		columns.addEventListener('drop', (event) => {
			const column = closestFrom(event.target, '.noteshelf-board-column');
			const id = event.dataTransfer?.getData(DRAG_TYPE) || this.dragging;
			this.dragging = null;
			clearDropMarks();
			if (!column || !id) return;
			event.preventDefault();
			const before = closestFrom(event.target, '.noteshelf-board-card')?.getAttribute(
				'data-task',
			);
			const index = Number(column.getAttribute('data-index'));
			void this.moveTask(id, index, before && before !== id ? before : null);
		});
	}

	private handleKeydown(event: KeyboardEvent): void {
		const card = closestFrom(event.target, '.noteshelf-board-card');
		const task = this.taskOf(event.target);
		if (!card || !task || !this.board) return;
		const column = card.closest<HTMLElement>('.noteshelf-board-column');
		const columnIndex = Number(column?.getAttribute('data-index') ?? '0');
		const cards = column
			? Array.from(column.querySelectorAll<HTMLElement>('.noteshelf-board-card'))
			: [];
		const cardIndex = cards.indexOf(card);
		const stages = this.board.parsed.columns;

		if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && event.altKey) {
			event.preventDefault();
			const target = columnIndex + (event.key === 'ArrowRight' ? 1 : -1);
			if (target < 0 || target >= stages.length) {
				this.announce(
					event.key === 'ArrowRight'
						? `${task.title} is already in the last stage.`
						: `${task.title} is already in the first stage.`,
				);
				return;
			}
			void this.moveTask(task.id, target, null);
			return;
		}
		switch (event.key) {
			case 'Enter':
				event.preventDefault();
				this.openTask(task, event);
				return;
			case ' ':
				event.preventDefault();
				this.focusTask = task.id;
				void this.setDone(task, !task.checked);
				return;
			case 'ArrowDown':
			case 'ArrowUp':
				event.preventDefault();
				cards[cardIndex + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
				return;
			case 'ArrowLeft':
			case 'ArrowRight': {
				event.preventDefault();
				const step = event.key === 'ArrowRight' ? 1 : -1;
				const all = Array.from(
					this.columnsEl?.querySelectorAll<HTMLElement>('.noteshelf-board-column') ?? [],
				);
				for (let i = columnIndex + step; i >= 0 && i < all.length; i += step) {
					const targets = all[i]?.querySelectorAll<HTMLElement>('.noteshelf-board-card');
					if (targets && targets.length > 0) {
						targets[Math.min(cardIndex, targets.length - 1)]?.focus();
						return;
					}
				}
				return;
			}
			case 'l':
			case 'L':
				if (event.altKey || event.ctrlKey || event.metaKey) return;
				event.preventDefault();
				void this.editLabels(task);
				return;
			case 'Delete':
			case 'Backspace':
				event.preventDefault();
				void this.confirmDelete(task);
				return;
			case 'ContextMenu':
				event.preventDefault();
				this.showCardMenu(event, task);
				return;
			case 'F10':
				if (event.shiftKey) {
					event.preventDefault();
					this.showCardMenu(event, task);
				}
				return;
		}
	}

	private showCardMenu(event: MouseEvent | KeyboardEvent, task: BoardTask): void {
		const board = this.board;
		if (!board) return;
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle('Open')
				.setIcon('panel-top')
				.onClick(() => this.showTaskPopup(task)),
		);
		menu.addItem((item) =>
			item
				.setTitle('Open in editor')
				.setIcon('file-text')
				.onClick(() => this.openInEditor(task)),
		);
		menu.addItem((item) =>
			item
				.setTitle(task.checked ? 'Mark as not done' : 'Mark as done')
				.setIcon(task.checked ? 'circle' : 'check-circle-2')
				.onClick(() => void this.setDone(task, !task.checked)),
		);
		menu.addSeparator();
		board.parsed.columns.forEach((column, index) => {
			menu.addItem((item) =>
				item
					.setTitle(`Move to ${column.name}`)
					.setChecked(index === task.column)
					.onClick(() => {
						if (index !== task.column) void this.moveTask(task.id, index, null);
					}),
			);
		});
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle('Edit labels…')
				.setIcon('tag')
				.onClick(() => void this.editLabels(task)),
		);
		const own = task.labels.map((label) => label.toLocaleLowerCase());
		for (const { label } of this.ctx.boards.labelsOf(board.parsed).slice(0, 10)) {
			const has = own.includes(label.toLocaleLowerCase());
			const next = has
				? task.labels.filter(
						(entry) => entry.toLocaleLowerCase() !== label.toLocaleLowerCase(),
					)
				: [...task.labels, label];
			menu.addItem((item) =>
				item
					.setTitle(`#${label}`)
					.setChecked(has)
					.onClick(() => void this.setLabels(task, next)),
			);
		}
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle('Delete task…')
				.setIcon('trash-2')
				.setWarning(true)
				.onClick(() => void this.confirmDelete(task)),
		);
		showMenu(menu, event);
	}

	private showStageMenu(event: MouseEvent, board: Board, index: number): void {
		if (!board.parsed.columns[index]) return;
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle('Rename stage…')
				.setIcon('pencil')
				.onClick(() => void this.renameStage(index)),
		);
		if (index > 0) {
			menu.addItem((item) =>
				item
					.setTitle('Move left')
					.setIcon('arrow-left')
					.onClick(() => void this.edit((content) => moveColumn(content, index, -1))),
			);
		}
		if (index < board.parsed.columns.length - 1) {
			menu.addItem((item) =>
				item
					.setTitle('Move right')
					.setIcon('arrow-right')
					.onClick(() => void this.edit((content) => moveColumn(content, index, 1))),
			);
		}
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle('Delete stage')
				.setIcon('trash-2')
				.setWarning(true)
				.onClick(() => void this.edit((content) => deleteColumn(content, index))),
		);
		showMenu(menu, event);
	}

	/** Opens a task the way the user prefers: in a popup, or in the editor. Ctrl/Cmd picks the other. */
	openTask(task: BoardTask, event?: MouseEvent | KeyboardEvent): void {
		const popup = this.ctx.settingsStore.value.taskOpenMode === 'popup';
		const other = event ? Keymap.isModEvent(event) !== false : false;
		if (popup !== other) this.showTaskPopup(task);
		else this.openInEditor(task);
	}

	showTaskPopup(task: BoardTask): void {
		const board = this.board;
		if (!board) return;
		new TaskModal(this.app, {
			task,
			stages: board.parsed.columns.map((column) => column.name),
			boardName: board.name,
			sourcePath: board.path,
			onSave: (edit) => this.saveTask(task, edit),
			onDelete: () => this.deleteTask(task),
			onOpenInEditor: () => this.openInEditor(task),
		}).open();
	}

	openInEditor(task: BoardTask): void {
		if (this.board) void this.ctx.openBoardInEditor(this.board.file, task.start);
	}

	/** Applies an edit to the board note, then shows the result. Returns false when it failed. */
	private async edit(
		change: (content: string) => string,
		announcement?: string,
	): Promise<boolean> {
		const board = this.board;
		if (!board) return false;
		try {
			await this.ctx.boards.edit(board.file, change);
		} catch (error) {
			this.reportError(error);
			return false;
		}
		await this.reload();
		if (announcement) this.announce(announcement);
		return true;
	}

	async moveTask(id: string, column: number, beforeId: string | null): Promise<boolean> {
		const task = this.board ? findTask(this.board.parsed, id) : null;
		const stage = this.board?.parsed.columns[column]?.name ?? '';
		if (!task) return false;
		this.focusTask = id;
		return this.edit(
			(content) => moveTask(content, id, column, { beforeId }),
			`Moved ${task.title} to ${stage}.`,
		);
	}

	private async setDone(task: BoardTask, done: boolean): Promise<void> {
		await this.edit(
			(content) => updateTask(content, task.id, { checked: done }),
			`${task.title} marked as ${done ? 'done' : 'not done'}.`,
		);
	}

	private async setLabels(task: BoardTask, labels: readonly string[]): Promise<void> {
		const text = textFor(titleOf(task.text), labels);
		await this.edit(
			(content) => updateTask(content, task.id, { text }),
			labels.length === 0
				? `Removed the labels of ${task.title}.`
				: `${task.title} is labelled ${formatLabelList(labels)}.`,
		);
	}

	private async editLabels(task: BoardTask): Promise<void> {
		const value = await PromptModal.open(this.app, {
			title: `Labels of ${task.title}`,
			label: 'Labels, separated by commas',
			placeholder: '#bug, #frontend',
			initialValue: formatLabelList(task.labels),
			submitText: 'Save',
			validate: (text) => {
				const result = parseLabelList(text);
				return result.ok ? null : result.reason;
			},
		});
		if (value === null) return;
		const result = parseLabelList(value);
		if (result.ok) await this.setLabels(task, result.labels);
	}

	/** Saves the task popup. Stage and done are applied together with the text and notes. */
	private async saveTask(task: BoardTask, edit: TaskEdit): Promise<boolean> {
		const last = (this.board?.parsed.columns.length ?? 1) - 1;
		const stageChanged = edit.stage !== task.column;
		const doneChanged = edit.done !== task.checked;
		// Moving into or out of the last stage ticks the task, unless done was changed by hand.
		const checked = doneChanged || !stageChanged ? edit.done : edit.stage === last;
		return this.edit((content) => {
			const moved = stageChanged
				? moveTask(content, task.id, edit.stage, { syncDone: false })
				: content;
			return updateTask(moved, task.id, {
				text: textFor(edit.title, edit.labels),
				notes: edit.notes,
				checked,
			});
		}, `Saved ${edit.title}.`);
	}

	private async deleteTask(task: BoardTask): Promise<void> {
		await this.edit((content) => deleteTask(content, task.id), `Deleted ${task.title}.`);
	}

	private async confirmDelete(task: BoardTask): Promise<void> {
		const confirmed = await ConfirmModal.open(this.app, {
			title: 'Delete this task?',
			message: `“${task.title}” and its notes are removed from the board note.`,
			confirmText: 'Delete',
			destructive: true,
		});
		if (confirmed) await this.deleteTask(task);
	}

	/** Opens the task dialog to create a task, starting in the given stage. */
	createTask(column: number): void {
		const board = this.board;
		if (!board) return;
		new TaskModal(this.app, {
			task: null,
			stages: board.parsed.columns.map((stage) => stage.name),
			initialStage: column,
			boardName: board.name,
			sourcePath: board.path,
			// New tasks get the labels the board is filtered by, so they stay visible.
			onSave: (edit) =>
				this.addTask({ ...edit, labels: [...edit.labels, ...this.labelFilter] }),
		}).open();
	}

	private async addTask(edit: TaskEdit): Promise<boolean> {
		const stage = this.board?.parsed.columns[edit.stage]?.name ?? '';
		const seen = new Set<string>();
		const labels = edit.labels.filter((label) => {
			const key = label.toLocaleLowerCase();
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		const text = textFor(edit.title, labels);
		const added = await this.edit(
			(content) =>
				addTask(content, edit.stage, { text, notes: edit.notes, checked: edit.done }),
			`Added ${titleOf(text)} to ${stage}.`,
		);
		const tasks = this.board?.parsed.columns[edit.stage]?.tasks ?? [];
		const created = [...tasks].reverse().find((task) => task.text === text);
		if (added && created) {
			this.focusTask = created.id;
			this.render();
		}
		return added;
	}

	private async addStage(): Promise<void> {
		const name = await PromptModal.open(this.app, {
			title: 'Add stage',
			label: 'Name',
			placeholder: 'For example Review',
			submitText: 'Add',
			validate: (value) => (value.trim().length === 0 ? 'Enter a stage name.' : null),
		});
		if (name !== null) {
			await this.edit((content) => addColumn(content, name), `Added the stage ${name}.`);
		}
	}

	private async renameStage(index: number): Promise<void> {
		const current = this.board?.parsed.columns[index]?.name ?? '';
		const name = await PromptModal.open(this.app, {
			title: 'Rename stage',
			label: 'Name',
			initialValue: current,
			submitText: 'Rename',
			validate: (value) => (value.trim().length === 0 ? 'Enter a stage name.' : null),
		});
		if (name !== null && name !== current) {
			await this.edit(
				(content) => renameColumn(content, index, name),
				`Renamed ${current} to ${name}.`,
			);
		}
	}

	private announce(message: string): void {
		this.liveEl?.setText(message);
	}

	private reportError(error: unknown): void {
		if (error instanceof UserFacingError) {
			new Notice(error.message);
			return;
		}
		console.error('NoteShelf: could not update the board.', error);
		new Notice('NoteShelf could not update the board. See the developer console for details.');
	}
}
