import { formatLabelList } from '../board/labels';
import {
	addTask,
	appendTaskNote,
	composeText,
	deleteTask,
	findTask,
	moveTask,
	parseBoard,
	removeTaskNoteLine,
	type BoardTask,
	type ParsedBoard,
} from '../board/markdownBoard';
import { matchStage } from '../board/stages';
import type { Board, BoardService } from '../services/BoardService';
import { UserFacingError } from '../services/VaultService';
import { normalizeFolderPath } from '../utils/path';
import type { ActivityEntry, ActivityLog, UndoRecord } from './ActivityLog';

/** Longest task title accepted by create_task. */
export const TASK_TITLE_LIMIT = 500;
/** Longest notes accepted by create_task. */
export const CREATE_NOTES_LIMIT = 20_000;
/** Longest note accepted by add_task_note. */
export const TASK_NOTE_LIMIT = 2_000;
/** Longest project context returned as a resource. */
export const CONTEXT_LIMIT = 200_000;

/** Asks the user whether to apply a change. Resolves to false when declined. */
export type ApprovalHandler = (request: { title: string; summary: string }) => Promise<boolean>;

export interface AiTaskDeps {
	boards: BoardService;
	log: ActivityLog;
	/** Whether each change must be approved in Obsidian first. */
	requiresApproval: () => boolean;
	approve: ApprovalHandler;
	now?: () => Date;
}

export interface TaskSummary {
	id: string;
	title: string;
	/** The task line as written, including #labels. */
	text: string;
	labels: string[];
	done: boolean;
	stage: string;
	notes: string;
}

export interface ProjectSummary {
	/** Vault path of the board note. */
	path: string;
	name: string;
	stages: string[];
	/** Labels a task needs before AI may work on it; empty means every task. */
	aiLabels: string[];
	/** Tasks available to AI. */
	taskCount: number;
	tasksPerStage: Record<string, number>;
}

export interface BoardSnapshot {
	project: string;
	name: string;
	stages: string[];
	aiLabels: string[];
	columns: { stage: string; tasks: TaskSummary[] }[];
}

export interface ChangeResult {
	project: string;
	task: string;
	activityId: number;
}

function pad(value: number): string {
	return String(value).padStart(2, '0');
}

export function formatStamp(date: Date): string {
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The note line add_task_note appends under a task. */
export function noteLine(note: string, stamp: string): string {
	return `AI note (${stamp}): ${note.replace(/\s*\r?\n\s*/g, ' ').trim()}`;
}

/** Validates a string argument from an AI client. */
export function requireString(
	value: unknown,
	name: string,
	maxLength: number,
	allowEmpty = false,
): string {
	if (typeof value !== 'string') throw new UserFacingError(`${name} must be a string.`);
	if (!allowEmpty && value.trim().length === 0) throw new UserFacingError(`${name} is empty.`);
	if (value.length > maxLength) {
		throw new UserFacingError(`${name} is too long (at most ${maxLength} characters).`);
	}
	return value;
}

function optional(value: unknown): boolean {
	return value === undefined || value === null || value === '';
}

/** Applies the reverse of a logged change, refusing when it would overwrite later edits. */
function reverse(content: string, record: UndoRecord): string {
	const board = parseBoard(content);
	const task = findTask(board, record.task);
	if (!task) {
		throw new UserFacingError('The task was changed or removed since, so this was not undone.');
	}
	const stages = board.columns.map((column) => column.name);
	switch (record.kind) {
		case 'move': {
			if (stages[task.column] !== record.to) {
				throw new UserFacingError(
					`“${task.title}” was moved again since, so this change was not undone.`,
				);
			}
			const from = stages.indexOf(record.from);
			if (from === -1)
				throw new UserFacingError(`The stage “${record.from}” no longer exists.`);
			return moveTask(content, task.id, from, { beforeId: record.beforeId });
		}
		case 'create':
			if (task.notes !== record.notes.trim()) {
				throw new UserFacingError(
					`“${task.title}” was edited after it was created, so it was not removed.`,
				);
			}
			return deleteTask(content, task.id);
		case 'note':
			return removeTaskNoteLine(content, task.id, record.line);
	}
}

/**
 * Everything an AI client can do with boards. Access is limited to board
 * notes the user shared, and to tasks with the board's AI labels when it has
 * any. There is no way to delete tasks or edit their text, and every change
 * is logged with what is needed to undo it.
 */
export class AiTaskService {
	private readonly now: () => Date;

	constructor(private readonly deps: AiTaskDeps) {
		this.now = deps.now ?? ((): Date => new Date());
	}

	/** Paths of board notes the user shared with AI. */
	sharedProjects(): string[] {
		const { boards } = this.deps;
		return boards
			.getBoardFiles()
			.filter((file) => boards.getConfig(file.path).shareWithAi)
			.map((file) => file.path);
	}

	async listProjects(): Promise<{ projects: ProjectSummary[] }> {
		const projects: ProjectSummary[] = [];
		for (const path of this.sharedProjects()) {
			const board = await this.readShared(path);
			const tasksPerStage: Record<string, number> = {};
			let taskCount = 0;
			for (const column of board.parsed.columns) {
				const count = this.visibleTasks(board, column.tasks).length;
				tasksPerStage[column.name] = count;
				taskCount += count;
			}
			projects.push({
				path,
				name: board.name,
				stages: board.parsed.columns.map((column) => column.name),
				aiLabels: [...board.config.aiLabels],
				taskCount,
				tasksPerStage,
			});
		}
		return { projects };
	}

	async getBoard(projectInput: unknown): Promise<BoardSnapshot> {
		const board = await this.readShared(this.requireProject(projectInput));
		return {
			project: board.path,
			name: board.name,
			stages: board.parsed.columns.map((column) => column.name),
			aiLabels: [...board.config.aiLabels],
			columns: board.parsed.columns.map((column) => ({
				stage: column.name,
				tasks: this.visibleTasks(board, column.tasks).map((task) =>
					this.summarize(board.parsed, task),
				),
			})),
		};
	}

	async getTask(
		projectInput: unknown,
		taskInput: unknown,
	): Promise<TaskSummary & { project: string; stages: string[] }> {
		const { board, task } = await this.requireTask(projectInput, taskInput);
		return {
			...this.summarize(board.parsed, task),
			project: board.path,
			stages: board.parsed.columns.map((column) => column.name),
		};
	}

	/** Moves a task to a named stage, or one step forward or back when no stage is given. */
	async moveTask(
		projectInput: unknown,
		taskInput: unknown,
		stageInput: unknown,
		directionInput: unknown,
	): Promise<ChangeResult & { from: string; to: string }> {
		const { board, task } = await this.requireTask(projectInput, taskInput);
		const stages = board.parsed.columns.map((column) => column.name);
		const from = stages[task.column] ?? '';
		let toIndex: number;
		if (!optional(stageInput)) {
			const name = matchStage(stages, requireString(stageInput, 'stage', 100));
			if (name === null) {
				throw new UserFacingError(
					`“${String(stageInput)}” is not a stage of this board. Stages: ${stages.join(', ')}.`,
				);
			}
			toIndex = stages.indexOf(name);
		} else {
			const direction = directionInput ?? 'next';
			if (direction !== 'next' && direction !== 'previous') {
				throw new UserFacingError('direction must be "next" or "previous".');
			}
			toIndex = task.column + (direction === 'next' ? 1 : -1);
			if (toIndex < 0 || toIndex >= stages.length) {
				throw new UserFacingError(
					`“${task.title}” is already in the ${direction === 'next' ? 'last' : 'first'} stage (${from}).`,
				);
			}
		}
		const to = stages[toIndex] ?? '';
		const column = board.parsed.columns[task.column];
		const next = column?.tasks[column.tasks.indexOf(task) + 1] ?? null;
		const entry = await this.applyChange(
			'move_task',
			board.path,
			`Move “${task.title}”: ${from} → ${to}`,
			async () => {
				await this.deps.boards.edit(board.file, (content) =>
					moveTask(content, task.id, toIndex),
				);
				return {
					undo: {
						kind: 'move',
						path: board.path,
						task: task.id,
						from,
						to,
						beforeId: next?.id ?? null,
					},
					summary: `Moved “${task.title}”: ${from} → ${to}`,
				};
			},
		);
		return { project: board.path, task: task.id, from, to, activityId: entry.id };
	}

	async createTask(
		projectInput: unknown,
		titleInput: unknown,
		stageInput: unknown,
		notesInput: unknown,
	): Promise<ChangeResult & { stage: string }> {
		const board = await this.readShared(this.requireProject(projectInput));
		const stages = board.parsed.columns.map((column) => column.name);
		if (stages.length === 0) throw new UserFacingError('This board has no stages yet.');
		const title = requireString(titleInput, 'title', TASK_TITLE_LIMIT).trim();
		const stage = optional(stageInput)
			? (stages[0] ?? '')
			: matchStage(stages, requireString(stageInput, 'stage', 100));
		if (stage === null) {
			throw new UserFacingError(
				`“${String(stageInput)}” is not a stage of this board. Stages: ${stages.join(', ')}.`,
			);
		}
		const notes = optional(notesInput)
			? ''
			: requireString(notesInput, 'notes', CREATE_NOTES_LIMIT, true).trim();
		// A new task gets the board's first AI label so the AI can keep working on it.
		const label = board.config.aiLabels[0];
		const tags = (title.match(/#[\p{L}\p{N}_/-]+/gu) ?? []).map((tag) =>
			tag.slice(1).toLocaleLowerCase(),
		);
		const text =
			label !== undefined && !tags.includes(label.toLocaleLowerCase())
				? composeText(title, [label])
				: title;
		const column = stages.indexOf(stage);
		let taskId = '';
		const entry = await this.applyChange(
			'create_task',
			board.path,
			`Create “${title}” in ${board.name} (${stage})`,
			async () => {
				const updated = await this.deps.boards.edit(board.file, (content) =>
					addTask(content, column, { text, notes }),
				);
				const created = [...(parseBoard(updated).columns[column]?.tasks ?? [])]
					.reverse()
					.find((task) => task.text === text);
				taskId = created?.id ?? '';
				return {
					undo: { kind: 'create', path: board.path, task: taskId, notes },
					summary: `Created “${title}” in ${board.name} (${stage})`,
				};
			},
		);
		return { project: board.path, task: taskId, stage, activityId: entry.id };
	}

	async addTaskNote(
		projectInput: unknown,
		taskInput: unknown,
		noteInput: unknown,
	): Promise<ChangeResult> {
		const { board, task } = await this.requireTask(projectInput, taskInput);
		const note = requireString(noteInput, 'note', TASK_NOTE_LIMIT);
		const preview = note.length > 60 ? `${note.slice(0, 57)}…` : note;
		const entry = await this.applyChange(
			'add_task_note',
			board.path,
			`Add a note to “${task.title}”: ${preview}`,
			async () => {
				const line = noteLine(note, formatStamp(this.now()));
				await this.deps.boards.edit(board.file, (content) =>
					appendTaskNote(content, task.id, line),
				);
				return {
					undo: { kind: 'note', path: board.path, task: task.id, line },
					summary: `Added a note to “${task.title}”`,
				};
			},
		);
		return { project: board.path, task: task.id, activityId: entry.id };
	}

	/** Reverses one logged change if the board was not changed in a conflicting way since. */
	async undo(id: number): Promise<void> {
		const entry = this.deps.log.get(id);
		if (!entry || entry.state !== 'applied' || !entry.undo) {
			throw new UserFacingError('This change can no longer be undone.');
		}
		const record = entry.undo;
		const file = this.deps.boards.getBoardFile(record.path);
		if (!file) throw new UserFacingError('The board no longer exists.');
		await this.deps.boards.edit(file, (content) => reverse(content, record));
		this.deps.log.update(id, { state: 'undone', undo: null });
	}

	/** Recent activity as returned by the activity resource. */
	activitySnapshot(): { entries: Omit<ActivityEntry, 'undo'>[] } {
		const shared = new Set(this.sharedProjects());
		return {
			entries: this.deps.log
				.list()
				.filter((entry) => entry.project === null || shared.has(entry.project))
				.map(({ undo: _undo, ...rest }) => rest),
		};
	}

	/** A Markdown overview of a board: stages and the tasks available to AI. */
	async projectContext(projectInput: unknown): Promise<string> {
		const snapshot = await this.getBoard(projectInput);
		const lines = [
			`# Board: ${snapshot.name}`,
			'',
			`Note: ${snapshot.project}`,
			`Stages: ${snapshot.stages.join(' → ')}`,
			'Tasks are checkboxes under the stage headings. Use the task ids below with the task tools.',
		];
		if (snapshot.aiLabels.length > 0) {
			lines.push(
				`You may only work on tasks labelled ${formatLabelList(snapshot.aiLabels)}; only those are listed.`,
			);
		}
		let length = lines.join('\n').length;
		for (const column of snapshot.columns) {
			lines.push('', `## ${column.stage} (${column.tasks.length})`);
			for (const task of column.tasks) {
				const notes = task.notes ? `\n  ${task.notes.replace(/\n/g, '\n  ')}` : '';
				const line = `- [${task.done ? 'x' : ' '}] ${task.text} (id: ${task.id})${notes}`;
				length += line.length + 1;
				if (length > CONTEXT_LIMIT) {
					lines.push('- …the list was shortened.');
					return lines.join('\n');
				}
				lines.push(line);
			}
		}
		return lines.join('\n');
	}

	/**
	 * Asks for approval when required, applies the change and logs the outcome.
	 * Declined and failed changes are logged too, and reported to the client.
	 */
	private async applyChange(
		tool: string,
		project: string,
		summary: string,
		apply: () => Promise<{ undo: UndoRecord; summary: string }>,
	): Promise<ActivityEntry> {
		if (this.deps.requiresApproval()) {
			const approved = await this.deps.approve({ title: 'Apply AI change?', summary });
			if (!approved) {
				this.deps.log.add({ tool, project, summary, state: 'declined', undo: null });
				throw new UserFacingError('The user declined this change in Obsidian.');
			}
		}
		try {
			const result = await apply();
			return this.deps.log.add({
				tool,
				project,
				summary: result.summary,
				state: 'applied',
				undo: result.undo,
			});
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			this.deps.log.add({ tool, project, summary, state: 'failed', undo: null, detail });
			throw error;
		}
	}

	private summarize(board: ParsedBoard, task: BoardTask): TaskSummary {
		return {
			id: task.id,
			title: task.title,
			text: task.text,
			labels: [...task.labels],
			done: task.checked,
			stage: board.columns[task.column]?.name ?? '',
			notes: task.notes,
		};
	}

	private visibleTasks(board: Board, tasks: readonly BoardTask[]): BoardTask[] {
		return tasks.filter((task) => this.deps.boards.isAiEligible(task, board.config));
	}

	private async readShared(path: string): Promise<Board> {
		const file = this.deps.boards.getBoardFile(path);
		if (!file) throw new UserFacingError(`Board “${path}” was not found.`);
		return this.deps.boards.read(file);
	}

	/** Resolves a board the user shared. Unshared and missing boards look the same. */
	private requireProject(input: unknown): string {
		let path = normalizeFolderPath(requireString(input, 'project', 1000));
		if (!path.toLowerCase().endsWith('.md')) path = `${path}.md`;
		if (!this.sharedProjects().includes(path)) {
			throw new UserFacingError(
				`Board “${path}” was not found or is not shared with AI. Call list_projects to see the available boards.`,
			);
		}
		return path;
	}

	private async requireTask(
		projectInput: unknown,
		taskInput: unknown,
	): Promise<{ board: Board; task: BoardTask }> {
		const board = await this.readShared(this.requireProject(projectInput));
		const id = requireString(taskInput, 'task', 100).trim();
		const task = findTask(board.parsed, id);
		if (!task) {
			throw new UserFacingError(
				`Task “${id}” was not found on this board. Task ids change when a task's text changes; call get_board for current ids.`,
			);
		}
		if (!this.deps.boards.isAiEligible(task, board.config)) {
			throw new UserFacingError(
				`Task “${task.title}” is not available to AI. On this board, AI may only work on tasks labelled ${formatLabelList(board.config.aiLabels)}.`,
			);
		}
		return { board, task };
	}
}
