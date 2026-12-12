import {
	ItemView,
	Keymap,
	Menu,
	Notice,
	setIcon,
	type PaneType,
	type TFile,
	type ViewStateResult,
	type WorkspaceLeaf,
} from 'obsidian';
import { parseColumnList, formatColumnList, matchStage, findStageIndex } from '../board/stages';
import { formatLabelList, matchesLabels, parseLabelList, validateLabels } from '../board/labels';
import { renderEmptyState } from '../components/EmptyState';
import { createIconButton } from '../components/Header';
import { showMenu } from '../components/ContextMenu';
import { BOARD_ICON, VIEW_TYPE_KANBAN } from '../constants';
import type { NoteShelfContext } from '../context';
import { PromptModal } from '../modals/PromptModal';
import type { Board, BoardTask } from '../services/BoardService';
import { UserFacingError } from '../services/VaultService';
import type { SettingsKey } from '../state/SettingsState';
import { formatFullDate, formatNoteDate } from '../utils/date';
import { lastSegment, replacePathPrefix } from '../utils/path';
import { validateItemName } from '../utils/validation';

export interface KanbanViewState extends Record<string, unknown> {
	project: string;
}

/** MIME type used while dragging a card, so drops from elsewhere are ignored. */
const DRAG_TYPE = 'application/x-noteshelf-task';
/** How long an optimistic move is shown while Obsidian re-reads the note. */
const PENDING_MOVE_MS = 3000;

const BOARD_SETTINGS: SettingsKey[] = ['boards', 'statusProperty', 'sortOrder', 'showNotePreviews'];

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

function plural(count: number, singular: string, pluralForm: string): string {
	return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}

/**
 * A project board in the main area. Columns are the project's stages and
 * cards are the notes in the project folder, placed by their status property.
 */
export class KanbanView extends ItemView {
	private project = '';
	private columnsEl: HTMLElement | null = null;
	private liveEl: HTMLElement | null = null;
	private frame: number | null = null;
	private dragging: string | null = null;
	/** Path to focus after the next render, for example after a keyboard move. */
	private focusPath: string | null = null;
	/** Moves already written but not yet visible in Obsidian's metadata cache. */
	private readonly pendingMoves = new Map<string, { stage: string; until: number }>();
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
		return this.project === '' ? 'Board' : `${lastSegment(this.project)} board`;
	}

	override getIcon(): string {
		return BOARD_ICON;
	}

	get projectPath(): string {
		return this.project;
	}

	override getState(): Record<string, unknown> {
		return { project: this.project, labels: [...this.labelFilter] };
	}

	get activeLabelFilter(): readonly string[] {
		return this.labelFilter;
	}

	/** Shows only tasks with any of `labels`; an empty list shows every task. */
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

	override async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const project =
			typeof state === 'object' && state !== null && 'project' in state
				? state.project
				: undefined;
		const labels =
			typeof state === 'object' && state !== null && 'labels' in state
				? state.labels
				: undefined;
		if (typeof project === 'string' && project !== this.project) {
			this.project = project;
			this.pendingMoves.clear();
			this.labelFilter = [];
			this.ctx.setActiveBoard(project);
		}
		if (Array.isArray(labels)) {
			const result = validateLabels(labels);
			this.labelFilter = result.ok ? result.labels : [];
		}
		if (typeof project === 'string') this.render();
		await super.setState(state, result);
	}

	override async onOpen(): Promise<void> {
		this.contentEl.addClass('noteshelf-board-view');
		this.register(this.ctx.onDataChanged(() => this.schedule()));
		this.register(
			this.ctx.settingsStore.onChange((keys) => {
				if (BOARD_SETTINGS.some((key) => keys.has(key))) this.schedule();
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				const renamed = replacePathPrefix(this.project, oldPath, file.path);
				if (renamed !== null && renamed !== this.project) {
					this.project = renamed;
					this.ctx.setActiveBoard(renamed);
					// Updates the tab title and the saved workspace state.
					(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
					void this.app.workspace.requestSaveLayout();
				}
			}),
		);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', (leaf) => {
				if (leaf === this.leaf && this.project !== '')
					this.ctx.setActiveBoard(this.project);
			}),
		);
		this.render();
	}

	override async onClose(): Promise<void> {
		if (this.frame !== null) window.cancelAnimationFrame(this.frame);
		this.frame = null;
		this.contentEl.empty();
	}

	/** Coalesces vault and settings changes into one render per frame. */
	private schedule(): void {
		if (this.frame !== null) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = null;
			this.render();
		});
	}

	/** Re-renders now. Used by tests and after explicit actions. */
	render(): void {
		const root = this.contentEl;
		const focusedPath =
			this.focusPath ??
			(root.contains(activeDocument.activeElement)
				? (activeDocument.activeElement?.getAttribute('data-path') ?? null)
				: null);
		this.focusPath = null;
		root.empty();
		this.columnsEl = null;

		const board = this.project === '' ? null : this.ctx.boards.getBoard(this.project);
		if (!board) {
			this.renderMissing(root);
			return;
		}
		this.applyPendingMoves(board);
		const total = board.columns.reduce((sum, column) => sum + column.tasks.length, 0);
		if (this.labelFilter.length > 0) {
			board.columns = board.columns.map((column) => ({
				...column,
				tasks: column.tasks.filter((task) =>
					matchesLabels(this.ctx.boards.getTags(task.file), this.labelFilter),
				),
			}));
		}
		this.renderHeader(root, board, total);
		this.renderFilters(root, board);

		const columns = root.createDiv({
			cls: 'noteshelf-board-columns',
			attr: { role: 'group', 'aria-label': `${board.name} board` },
		});
		this.columnsEl = columns;
		board.columns.forEach((column, index) =>
			this.renderColumn(columns, board, column.name, column.tasks, index),
		);
		this.registerColumnEvents(columns, board);

		this.liveEl = root.createDiv({
			cls: 'noteshelf-sr-only',
			attr: { 'aria-live': 'polite', role: 'status' },
		});

		if (focusedPath !== null) {
			const card = columns.querySelector<HTMLElement>(
				`.noteshelf-board-card[data-path="${CSS.escape(focusedPath)}"]`,
			);
			card?.focus();
		}
	}

	private renderMissing(root: HTMLElement): void {
		const exists = this.project !== '' && this.ctx.vault.folderExists(this.project);
		renderEmptyState(root, {
			icon: BOARD_ICON,
			title: exists ? 'No board yet' : 'Board not found',
			message: exists
				? `“${lastSegment(this.project)}” does not have a board. Creating one adds its stages to NoteShelf's settings; your notes are not changed.`
				: 'The collection for this board no longer exists.',
			...(exists
				? {
						action: {
							label: 'Create board',
							onClick: () => {
								this.run(() => this.ctx.boards.ensureBoard(this.project));
								this.render();
							},
						},
					}
				: {}),
		});
	}

	private renderHeader(root: HTMLElement, board: Board, total: number): void {
		const header = root.createDiv({ cls: 'noteshelf-board-header' });
		const titles = header.createDiv({ cls: 'noteshelf-board-titles' });
		titles.createDiv({ cls: 'noteshelf-board-title', text: board.name });
		const shown = board.columns.reduce((sum, column) => sum + column.tasks.length, 0);
		const details = [
			board.path,
			shown === total
				? plural(total, 'task', 'tasks')
				: `${shown.toLocaleString()} of ${plural(total, 'task', 'tasks')}`,
		];
		if (board.config.shareWithAi) details.push('Shared with AI');
		titles.createDiv({ cls: 'noteshelf-board-subtitle', text: details.join(' · ') });

		const actions = header.createDiv({ cls: 'noteshelf-board-actions' });
		createIconButton(actions, 'plus', 'New task', () => {
			const first = board.config.columns[0];
			if (first) void this.createTask(first);
		});
		createIconButton(actions, 'columns-3', 'Edit stages', () => void this.editStages(board));
		createIconButton(
			actions,
			'bot',
			'Open AI context panel',
			() => void this.ctx.openAiPanel(),
		);
	}

	/** Label chips that filter the board. Hidden when the project uses no labels. */
	private renderFilters(root: HTMLElement, board: Board): void {
		const labels = this.ctx.boards.getProjectLabels(board.path);
		for (const active of this.labelFilter) {
			if (
				!labels.some(
					(entry) => entry.label.toLocaleLowerCase() === active.toLocaleLowerCase(),
				)
			)
				labels.push({ label: active, count: 0 });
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

	private renderColumn(
		parent: HTMLElement,
		board: Board,
		stage: string,
		tasks: BoardTask[],
		index: number,
	): void {
		const column = parent.createDiv({
			cls: 'noteshelf-board-column',
			attr: { 'data-stage': stage, 'data-index': String(index) },
		});
		const header = column.createDiv({ cls: 'noteshelf-board-column-header' });
		const headingId = `noteshelf-board-${index}-${Math.random().toString(36).slice(2, 8)}`;
		header.createSpan({
			cls: 'noteshelf-board-column-name',
			text: stage,
			attr: { id: headingId },
		});
		header.createSpan({ cls: 'noteshelf-board-column-count', text: String(tasks.length) });
		createIconButton(header, 'plus', `New task in ${stage}`, () => void this.createTask(stage));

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
		const showPreviews = this.ctx.settingsStore.value.showNotePreviews;
		for (const task of tasks) this.renderCard(list, board, stage, task, showPreviews);
	}

	private renderCard(
		parent: HTMLElement,
		board: Board,
		stage: string,
		task: BoardTask,
		showPreviews: boolean,
	): void {
		const { file } = task;
		const summary = this.ctx.notes.summarize(file);
		const card = parent.createDiv({
			cls: 'noteshelf-board-card',
			attr: {
				role: 'listitem',
				tabindex: '0',
				draggable: 'true',
				'data-path': file.path,
				'aria-label': `${file.basename}, ${stage}`,
				'aria-description':
					'Enter opens the note. Alt+Left and Alt+Right move it to another stage. L edits its labels.',
			},
		});
		card.createDiv({ cls: 'noteshelf-board-card-title', text: file.basename });
		if (showPreviews) {
			const preview = card.createDiv({ cls: 'noteshelf-board-card-preview' });
			const cached = this.ctx.notes.peekPreview(file);
			if (cached !== undefined) preview.setText(cached);
			else {
				void this.ctx.notes.getPreview(file).then((text) => {
					if (card.isConnected) preview.setText(text);
				});
			}
		}
		const meta = card.createDiv({ cls: 'noteshelf-board-card-meta' });
		for (const tag of summary.tags.slice(0, 4)) {
			meta.createSpan({
				cls: 'noteshelf-board-card-tag',
				text: `#${tag}`,
				attr: { 'data-label': tag, title: `Show only tasks tagged #${tag}` },
			});
		}
		if (!task.known && task.status !== null && board.config.columns.length > 0) {
			const badge = meta.createSpan({
				cls: 'noteshelf-board-card-unknown',
				text: task.status,
				attr: {
					title: `“${task.status}” is not a stage of this board, so the task is shown in ${stage}.`,
				},
			});
			setIcon(badge.createSpan({ cls: 'noteshelf-board-card-unknown-icon' }), 'circle-help');
		}
		if (
			board.config.shareWithAi &&
			board.config.aiLabels.length > 0 &&
			this.ctx.boards.isAiEligible(file, board.config)
		) {
			const ai = meta.createSpan({
				cls: 'noteshelf-board-card-ai',
				attr: {
					'aria-label': 'AI may work on this task',
					title: 'AI may work on this task',
				},
			});
			setIcon(ai, 'bot');
		}
		meta.createSpan({
			cls: 'noteshelf-board-card-date',
			text: formatNoteDate(file.stat.mtime, Date.now()),
			attr: { title: formatFullDate(file.stat.mtime) },
		});
	}

	private registerColumnEvents(columns: HTMLElement, board: Board): void {
		const cardOf = (target: EventTarget | null): HTMLElement | null =>
			closestFrom(target, '.noteshelf-board-card');
		const fileOf = (card: HTMLElement | null): TFile | null => {
			const path = card?.getAttribute('data-path');
			return path ? this.ctx.vault.getMarkdownFile(path) : null;
		};

		columns.addEventListener('click', (event) => {
			// A label on a card filters the board by that label.
			const tag = closestFrom(event.target, '.noteshelf-board-card-tag');
			const label = tag?.getAttribute('data-label');
			if (label) {
				event.stopPropagation();
				this.toggleLabelFilter(label);
				return;
			}
			const file = fileOf(cardOf(event.target));
			if (file) void this.openTask(file, event);
		});
		columns.addEventListener('auxclick', (event) => {
			if (event.button !== 1) return;
			const file = fileOf(cardOf(event.target));
			if (file) void this.openTask(file, event);
		});
		columns.addEventListener('contextmenu', (event) => {
			const card = cardOf(event.target);
			const file = fileOf(card);
			if (!file) return;
			event.preventDefault();
			this.showCardMenu(event, file, board);
		});
		columns.addEventListener('keydown', (event) => this.handleKeydown(event, board));

		columns.addEventListener('dragstart', (event) => {
			const card = cardOf(event.target);
			const path = card?.getAttribute('data-path');
			if (!card || !path) return;
			this.dragging = path;
			if (event.dataTransfer) {
				event.dataTransfer.effectAllowed = 'move';
				event.dataTransfer.setData(DRAG_TYPE, path);
			}
			card.addClass('is-dragging');
		});
		columns.addEventListener('dragend', () => {
			this.dragging = null;
			columns.querySelectorAll('.is-dragging, .is-drop-target').forEach((el) => {
				el.removeClass('is-dragging');
				el.removeClass('is-drop-target');
			});
		});
		columns.addEventListener('dragover', (event) => {
			const column = closestFrom(event.target, '.noteshelf-board-column');
			if (!column || this.dragging === null) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
			columns.querySelectorAll('.is-drop-target').forEach((el) => {
				if (el !== column) el.removeClass('is-drop-target');
			});
			column.addClass('is-drop-target');
		});
		columns.addEventListener('dragleave', (event) => {
			const column = closestFrom(event.target, '.noteshelf-board-column');
			const related = event.relatedTarget as Node | null;
			if (column && (!related || !column.contains(related)))
				column.removeClass('is-drop-target');
		});
		columns.addEventListener('drop', (event) => {
			const column = closestFrom(event.target, '.noteshelf-board-column');
			const path = event.dataTransfer?.getData(DRAG_TYPE) || this.dragging;
			this.dragging = null;
			column?.removeClass('is-drop-target');
			const stage = column?.getAttribute('data-stage');
			if (!column || !path || !stage) return;
			event.preventDefault();
			const file = this.ctx.vault.getMarkdownFile(path);
			if (file) void this.moveTask(file, stage);
		});
	}

	private handleKeydown(event: KeyboardEvent, board: Board): void {
		const card = closestFrom(event.target, '.noteshelf-board-card');
		const path = card?.getAttribute('data-path');
		const file = path ? this.ctx.vault.getMarkdownFile(path) : null;
		if (!card || !file) return;
		const column = card.closest<HTMLElement>('.noteshelf-board-column');
		const columnIndex = Number(column?.getAttribute('data-index') ?? '0');
		const cards = column
			? Array.from(column.querySelectorAll<HTMLElement>('.noteshelf-board-card'))
			: [];
		const cardIndex = cards.indexOf(card);

		if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && event.altKey) {
			event.preventDefault();
			const target =
				board.config.columns[columnIndex + (event.key === 'ArrowRight' ? 1 : -1)];
			if (target === undefined) {
				this.announce(
					event.key === 'ArrowRight'
						? `${file.basename} is already in the last stage.`
						: `${file.basename} is already in the first stage.`,
				);
				return;
			}
			this.focusPath = file.path;
			void this.moveTask(file, target);
			return;
		}
		switch (event.key) {
			case 'Enter':
			case ' ':
				event.preventDefault();
				void this.openTask(file, event);
				return;
			case 'ArrowDown':
			case 'ArrowUp': {
				event.preventDefault();
				const next = cards[cardIndex + (event.key === 'ArrowDown' ? 1 : -1)];
				next?.focus();
				return;
			}
			case 'ArrowLeft':
			case 'ArrowRight': {
				event.preventDefault();
				const step = event.key === 'ArrowRight' ? 1 : -1;
				const allColumns = Array.from(
					this.columnsEl?.querySelectorAll<HTMLElement>('.noteshelf-board-column') ?? [],
				);
				for (let i = columnIndex + step; i >= 0 && i < allColumns.length; i += step) {
					const targetCards =
						allColumns[i]?.querySelectorAll<HTMLElement>('.noteshelf-board-card');
					if (targetCards && targetCards.length > 0) {
						targetCards[Math.min(cardIndex, targetCards.length - 1)]?.focus();
						return;
					}
				}
				return;
			}
			case 'l':
			case 'L':
				if (event.altKey || event.ctrlKey || event.metaKey) return;
				event.preventDefault();
				this.focusPath = file.path;
				void this.editLabels(file);
				return;
			case 'ContextMenu':
				event.preventDefault();
				this.showCardMenu(event, file, board);
				return;
			case 'F10':
				if (event.shiftKey) {
					event.preventDefault();
					this.showCardMenu(event, file, board);
				}
				return;
		}
	}

	private showCardMenu(event: MouseEvent | KeyboardEvent, file: TFile, board: Board): void {
		const current = this.ctx.boards.columnOf(file, board.config.columns);
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle('Open in new tab')
				.setIcon('file-plus')
				.onClick(() => void this.ctx.vault.openFile(file, 'tab')),
		);
		menu.addItem((item) =>
			item
				.setTitle('Open to the right')
				.setIcon('separator-vertical')
				.onClick(() => void this.ctx.vault.openFile(file, 'split')),
		);
		menu.addSeparator();
		for (const stage of board.config.columns) {
			menu.addItem((item) =>
				item
					.setTitle(`Move to ${stage}`)
					.setChecked(stage === current)
					.onClick(() => {
						if (stage !== current) {
							this.focusPath = file.path;
							void this.moveTask(file, stage);
						}
					}),
			);
		}
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle('Edit labels…')
				.setIcon('tag')
				.onClick(() => void this.editLabels(file)),
		);
		const own = this.ctx.boards.getTags(file).map((tag) => tag.toLocaleLowerCase());
		for (const { label } of this.ctx.boards.getProjectLabels(board.path).slice(0, 10)) {
			const has = own.includes(label.toLocaleLowerCase());
			menu.addItem((item) =>
				item
					.setTitle(`#${label}`)
					.setChecked(has)
					.onClick(() => void this.toggleLabel(file, label, !has)),
			);
		}
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle('Rename…')
				.setIcon('pencil')
				.onClick(() => void this.ctx.actions.renameNote(file)),
		);
		menu.addItem((item) =>
			item
				.setTitle('Delete…')
				.setIcon('trash-2')
				.setWarning(true)
				.onClick(() => void this.ctx.actions.deleteNote(file)),
		);
		showMenu(menu, event);
	}

	/** Opens a task without replacing the board: a new tab by default, or where a modifier says. */
	private async openTask(file: TFile, event?: MouseEvent | KeyboardEvent): Promise<void> {
		const modifier = event ? Keymap.isModEvent(event) : false;
		const target: PaneType = modifier === false || modifier === true ? 'tab' : modifier;
		await this.ctx.vault.openFile(file, target);
	}

	/** Moves a task by changing its status property. Shows the result before Obsidian re-reads the note. */
	async moveTask(file: TFile, stage: string): Promise<boolean> {
		const board = this.ctx.boards.getBoard(this.project);
		if (!board) return false;
		const target = matchStage(board.config.columns, stage);
		if (target === null) return false;
		if (this.ctx.boards.columnOf(file, board.config.columns) === target) return true;
		this.pendingMoves.set(file.path, { stage: target, until: Date.now() + PENDING_MOVE_MS });
		this.render();
		try {
			await this.ctx.boards.moveTask(file, target);
			this.announce(`Moved ${file.basename} to ${target}.`);
			return true;
		} catch (error) {
			this.pendingMoves.delete(file.path);
			this.reportError('move the task', error);
			this.render();
			return false;
		}
	}

	private async createTask(stage: string): Promise<void> {
		const title = await PromptModal.open(this.app, {
			title: `New task in ${stage}`,
			label: 'Title',
			placeholder: 'Task title',
			submitText: 'Create',
			validate: (value) => {
				const result = validateItemName(value);
				return result.ok ? null : result.reason;
			},
		});
		if (title === null) return;
		try {
			// New tasks get the labels the board is filtered by, so they stay visible.
			const file = await this.ctx.boards.createTask(
				this.project,
				title,
				stage,
				'',
				this.labelFilter,
			);
			this.pendingMoves.set(file.path, { stage, until: Date.now() + PENDING_MOVE_MS });
			this.focusPath = file.path;
			this.render();
			this.announce(`Created ${file.basename} in ${stage}.`);
		} catch (error) {
			this.reportError('create the task', error);
		}
	}

	/** Edits the labels in a task's `tags` property. */
	async editLabels(file: TFile): Promise<void> {
		const current = this.ctx.boards.getPropertyLabels(file);
		const value = await PromptModal.open(this.app, {
			title: `Labels of ${file.basename}`,
			label: 'Labels, separated by commas',
			placeholder: '#bug, #frontend',
			initialValue: formatLabelList(current),
			submitText: 'Save',
			validate: (text) => {
				const result = parseLabelList(text);
				return result.ok ? null : result.reason;
			},
		});
		if (value === null) return;
		const result = parseLabelList(value);
		if (!result.ok) return;
		try {
			await this.ctx.boards.setTaskLabels(file, result.labels);
			this.announce(
				result.labels.length === 0
					? `Removed the labels of ${file.basename}.`
					: `${file.basename} is labelled ${formatLabelList(result.labels)}.`,
			);
		} catch (error) {
			this.reportError('change the labels', error);
		}
	}

	private async toggleLabel(file: TFile, label: string, on: boolean): Promise<void> {
		try {
			await this.ctx.boards.toggleTaskLabel(file, label, on);
			this.announce(
				`${on ? 'Added' : 'Removed'} #${label} ${on ? 'to' : 'from'} ${file.basename}.`,
			);
		} catch (error) {
			this.reportError('change the labels', error);
		}
	}

	private async editStages(board: Board): Promise<void> {
		const value = await PromptModal.open(this.app, {
			title: `Stages of ${board.name}`,
			label: 'Stages, separated by commas',
			initialValue: formatColumnList(board.config.columns),
			submitText: 'Save',
			validate: (text) => {
				const result = parseColumnList(text);
				return result.ok ? null : result.reason;
			},
		});
		if (value === null) return;
		const result = parseColumnList(value);
		if (!result.ok) return;
		this.run(() => this.ctx.boards.setColumns(board.path, result.columns));
		const orphaned = board.columns
			.filter((column) => findStageIndex(result.columns, column.name) === -1)
			.reduce((sum, column) => sum + column.tasks.length, 0);
		if (orphaned > 0) {
			new Notice(
				`${plural(orphaned, 'task is', 'tasks are')} in a removed stage and now show in ${result.columns[0] ?? 'the first stage'}. Their notes were not changed.`,
			);
		}
	}

	/** Keeps optimistic moves visible until the metadata cache catches up. */
	private applyPendingMoves(board: Board): void {
		if (this.pendingMoves.size === 0) return;
		const now = Date.now();
		const moved: BoardTask[] = [];
		for (const column of board.columns) {
			column.tasks = column.tasks.filter((task) => {
				const pending = this.pendingMoves.get(task.file.path);
				if (!pending) return true;
				if (
					now > pending.until ||
					matchStage([pending.stage], task.status ?? '') !== null
				) {
					this.pendingMoves.delete(task.file.path);
					return true;
				}
				if (column.name === pending.stage) return true;
				moved.push({ ...task, status: pending.stage, known: true });
				return false;
			});
		}
		for (const task of moved) {
			const stage = this.pendingMoves.get(task.file.path)?.stage;
			board.columns.find((column) => column.name === stage)?.tasks.push(task);
		}
		if (this.pendingMoves.size > 0) window.setTimeout(() => this.schedule(), PENDING_MOVE_MS);
	}

	private announce(message: string): void {
		this.liveEl?.setText(message);
	}

	private run(task: () => void): void {
		try {
			task();
		} catch (error) {
			this.reportError('update the board', error);
		}
	}

	private reportError(description: string, error: unknown): void {
		if (error instanceof UserFacingError) {
			new Notice(error.message);
			return;
		}
		console.error(`NoteShelf: could not ${description}.`, error);
		new Notice(`NoteShelf could not ${description}. See the developer console for details.`);
	}
}
