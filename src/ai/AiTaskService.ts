import { getAllTags, type MetadataCache, type TFile } from 'obsidian';
import { formatLabelList } from '../board/labels';
import { matchStage, parseStatus } from '../board/stages';
import type { Board, BoardService } from '../services/BoardService';
import type { NoteService } from '../services/NoteService';
import { UserFacingError, type VaultService } from '../services/VaultService';
import { lastSegment, normalizeFolderPath, parentPath } from '../utils/path';
import type { ActivityEntry, ActivityLog, UndoRecord } from './ActivityLog';

/** Longest task body returned by get_task, in characters. */
export const TASK_CONTENT_LIMIT = 100_000;
/** Longest body accepted by create_task. */
export const CREATE_CONTENT_LIMIT = 50_000;
/** Longest note accepted by add_task_note. */
export const TASK_NOTE_LIMIT = 10_000;
/** Longest project context returned as a resource. */
export const CONTEXT_LIMIT = 200_000;

/** Asks the user whether to apply a change. Resolves to false when declined. */
export type ApprovalHandler = (request: { title: string; summary: string }) => Promise<boolean>;

export interface AiTaskDeps {
	vault: VaultService;
	metadata: MetadataCache;
	boards: BoardService;
	notes: NoteService;
	log: ActivityLog;
	/** Whether each change must be approved in Obsidian first. */
	requiresApproval: () => boolean;
	approve: ApprovalHandler;
	now?: () => Date;
}

export interface TaskSummary {
	path: string;
	title: string;
	stage: string;
	/** The raw status property; null when the note has none. */
	status: string | null;
	tags: string[];
	modified: string;
}

export interface ProjectSummary {
	path: string;
	name: string;
	stages: string[];
	/** Tags a task needs before AI may work on it; empty means every task. */
	aiLabels: string[];
	/** Tasks available to AI. */
	taskCount: number;
	tasksPerStage: Record<string, number>;
}

export interface BoardSnapshot {
	project: string;
	name: string;
	stages: string[];
	columns: { stage: string; tasks: TaskSummary[] }[];
}

export interface TaskDetails extends TaskSummary {
	project: string;
	stages: string[];
	created: string;
	frontmatter: Record<string, unknown>;
	content: string;
	truncated: boolean;
}

export interface ChangeResult {
	path: string;
	activityId: number;
}

function pad(value: number): string {
	return String(value).padStart(2, '0');
}

export function formatStamp(date: Date): string {
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Builds the callout appended by add_task_note, separated from existing text. */
export function buildNoteBlock(existing: string, note: string, stamp: string): string {
	const lines = note.replace(/\r\n?/g, '\n').trim().split('\n');
	const callout = [`> [!note] AI note · ${stamp}`, ...lines.map((line) => `> ${line}`)].join(
		'\n',
	);
	const separator = existing.length === 0 ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
	return `${separator}${callout}\n`;
}

function jsonSafe(value: unknown): Record<string, unknown> {
	if (typeof value !== 'object' || value === null) return {};
	try {
		return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
	} catch {
		return {};
	}
}

/**
 * Everything an AI client can do with boards. Access is limited to projects
 * the user shared, there is no way to delete or rename notes, and every change
 * is logged with what is needed to undo it.
 */
export class AiTaskService {
	private readonly now: () => Date;

	constructor(private readonly deps: AiTaskDeps) {
		this.now = deps.now ?? ((): Date => new Date());
	}

	/** Board folders the user shared with AI. */
	sharedProjects(): string[] {
		const { boards } = this.deps;
		return boards.getBoardPaths().filter((path) => boards.getConfig(path)?.shareWithAi);
	}

	listProjects(): { projects: ProjectSummary[] } {
		return {
			projects: this.sharedProjects().flatMap((path) => {
				const board = this.aiBoard(path);
				if (!board) return [];
				const tasksPerStage: Record<string, number> = {};
				for (const column of board.columns)
					tasksPerStage[column.name] = column.tasks.length;
				return [
					{
						path,
						name: board.name,
						stages: [...board.config.columns],
						aiLabels: [...board.config.aiLabels],
						taskCount: board.columns.reduce(
							(sum, column) => sum + column.tasks.length,
							0,
						),
						tasksPerStage,
					},
				];
			}),
		};
	}

	getBoard(projectInput: unknown): BoardSnapshot {
		const project = this.requireProject(projectInput);
		const board = this.aiBoard(project);
		if (!board) throw new UserFacingError(`Project “${project}” was not found.`);
		return {
			project,
			name: board.name,
			stages: [...board.config.columns],
			columns: board.columns.map((column) => ({
				stage: column.name,
				tasks: column.tasks.map((task) => this.summarize(task.file, column.name)),
			})),
		};
	}

	async getTask(taskInput: unknown): Promise<TaskDetails> {
		const { file, project } = this.requireTask(taskInput);
		const stages = this.stagesOf(project);
		const content = await this.deps.vault.cachedRead(file);
		const truncated = content.length > TASK_CONTENT_LIMIT;
		return {
			...this.summarize(file, this.deps.boards.columnOf(file, stages)),
			project,
			stages,
			created: new Date(file.stat.ctime).toISOString(),
			frontmatter: jsonSafe(this.deps.metadata.getFileCache(file)?.frontmatter),
			content: truncated ? content.slice(0, TASK_CONTENT_LIMIT) : content,
			truncated,
		};
	}

	/** Moves a task to a named stage, or one step forward or back when no stage is given. */
	async moveTask(
		taskInput: unknown,
		stageInput: unknown,
		directionInput: unknown,
	): Promise<ChangeResult & { from: string; to: string }> {
		const { file, project } = this.requireTask(taskInput);
		const stages = this.stagesOf(project);
		const from = this.deps.boards.columnOf(file, stages);
		let target: string;
		if (stageInput !== undefined && stageInput !== null && stageInput !== '') {
			target = requireString(stageInput, 'stage', 100);
		} else {
			const direction = directionInput ?? 'next';
			if (direction !== 'next' && direction !== 'previous') {
				throw new UserFacingError('direction must be "next" or "previous".');
			}
			const next = this.deps.boards.adjacentStage(file, direction === 'next' ? 1 : -1);
			if (next === null) {
				throw new UserFacingError(
					`“${file.basename}” is already in the ${direction === 'next' ? 'last' : 'first'} stage (${from}).`,
				);
			}
			target = next;
		}
		const summary = `Move “${file.basename}”: ${from} → ${target}`;
		let to = target;
		const entry = await this.applyChange('move_task', project, summary, async () => {
			const change = await this.deps.boards.moveTask(file, target);
			to = change.next;
			return {
				undo: {
					kind: 'status',
					path: file.path,
					previous: change.previous,
					applied: change.next,
				},
				summary: `Moved “${file.basename}”: ${from} → ${change.next}`,
			};
		});
		return { path: file.path, from, to, activityId: entry.id };
	}

	async createTask(
		projectInput: unknown,
		titleInput: unknown,
		stageInput: unknown,
		contentInput: unknown,
	): Promise<ChangeResult & { stage: string }> {
		const project = this.requireProject(projectInput);
		const stages = this.stagesOf(project);
		// A new task gets the board's first AI label so the AI can keep working on it.
		const label = this.deps.boards.getConfig(project)?.aiLabels[0];
		const title = requireString(titleInput, 'title', 200);
		const stage =
			stageInput === undefined || stageInput === null || stageInput === ''
				? (stages[0] ?? '')
				: requireString(stageInput, 'stage', 100);
		const content =
			contentInput === undefined || contentInput === null
				? ''
				: requireString(contentInput, 'content', CREATE_CONTENT_LIMIT, true);
		let path = '';
		const entry = await this.applyChange(
			'create_task',
			project,
			`Create “${title}” in ${lastSegment(project)} (${stage})`,
			async () => {
				const file = await this.deps.boards.createTask(
					project,
					title,
					stage,
					content,
					label === undefined ? [] : [label],
				);
				path = file.path;
				const written = await this.deps.vault.cachedRead(file);
				return {
					undo: { kind: 'create', path: file.path, content: written },
					summary: `Created “${file.basename}” in ${lastSegment(project)} (${stage})`,
				};
			},
		);
		return { path, stage: matchStage(stages, stage) ?? stage, activityId: entry.id };
	}

	async addTaskNote(taskInput: unknown, noteInput: unknown): Promise<ChangeResult> {
		const { file, project } = this.requireTask(taskInput);
		const note = requireString(noteInput, 'note', TASK_NOTE_LIMIT);
		const preview = note.length > 60 ? `${note.slice(0, 57)}…` : note;
		const entry = await this.applyChange(
			'add_task_note',
			project,
			`Add a note to “${file.basename}”: ${preview}`,
			async () => {
				const stamp = formatStamp(this.now());
				let block = '';
				await this.deps.vault.process(file, (content) => {
					block = buildNoteBlock(content, note, stamp);
					return content + block;
				});
				return {
					undo: { kind: 'append', path: file.path, block },
					summary: `Added a note to “${file.basename}”`,
				};
			},
		);
		return { path: file.path, activityId: entry.id };
	}

	/** Reverses one logged change if the note was not changed again since. */
	async undo(id: number): Promise<void> {
		const entry = this.deps.log.get(id);
		if (!entry || entry.state !== 'applied' || !entry.undo) {
			throw new UserFacingError('This change can no longer be undone.');
		}
		const record = entry.undo;
		const file = this.deps.vault.getMarkdownFile(record.path);
		if (!file) throw new UserFacingError('The note no longer exists.');
		await this.reverse(file, record);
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

	/** A Markdown overview of a project: stages, tasks and a short preview of each. */
	async projectContext(projectInput: unknown): Promise<string> {
		const snapshot = this.getBoard(projectInput);
		const lines = [
			`# Project: ${snapshot.name}`,
			'',
			`Folder: ${snapshot.project}`,
			`Stages: ${snapshot.stages.join(' → ')}`,
			`Tasks are notes in this folder. Their stage is the “${this.deps.boards.statusProperty}” frontmatter property.`,
		];
		const labels = this.deps.boards.getConfig(snapshot.project)?.aiLabels ?? [];
		if (labels.length > 0) {
			lines.push(
				`You may only work on tasks tagged ${formatLabelList(labels)}; only those are listed.`,
			);
		}
		let length = lines.join('\n').length;
		for (const column of snapshot.columns) {
			lines.push('', `## ${column.stage} (${column.tasks.length})`);
			for (const task of column.tasks) {
				const file = this.deps.vault.getMarkdownFile(task.path);
				const preview = file ? await this.deps.notes.getPreview(file) : '';
				const tags =
					task.tags.length > 0 ? ` ${task.tags.map((tag) => `#${tag}`).join(' ')}` : '';
				const line = `- **${task.title}** (\`${task.path}\`)${tags}${preview ? `: ${preview}` : ''}`;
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

	private async reverse(file: TFile, record: UndoRecord): Promise<void> {
		switch (record.kind) {
			case 'status': {
				const property = this.deps.boards.statusProperty;
				await this.deps.vault.processFrontMatter(file, (frontmatter) => {
					if (parseStatus(frontmatter[property]) !== record.applied) {
						throw new UserFacingError(
							`“${file.basename}” was moved again since, so this change was not undone.`,
						);
					}
					if (record.previous === null) delete frontmatter[property];
					else frontmatter[property] = record.previous;
				});
				return;
			}
			case 'create': {
				const content = await this.deps.vault.cachedRead(file);
				if (content !== record.content) {
					throw new UserFacingError(
						`“${file.basename}” was edited after it was created, so it was not deleted. Delete it yourself if you no longer need it.`,
					);
				}
				await this.deps.vault.trash(file);
				return;
			}
			case 'append':
				await this.deps.vault.process(file, (content) => {
					if (!content.endsWith(record.block)) {
						throw new UserFacingError(
							`The end of “${file.basename}” changed since the note was added, so it was not removed.`,
						);
					}
					return content.slice(0, content.length - record.block.length);
				});
				return;
		}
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

	private summarize(file: TFile, stage: string): TaskSummary {
		const cache = this.deps.metadata.getFileCache(file);
		const tags = cache ? (getAllTags(cache) ?? []).map((tag) => tag.replace(/^#/, '')) : [];
		return {
			path: file.path,
			title: file.basename,
			stage,
			status: this.deps.boards.getStatus(file),
			tags: [...new Set(tags)],
			modified: new Date(file.stat.mtime).toISOString(),
		};
	}

	private stagesOf(project: string): string[] {
		return [...(this.deps.boards.getConfig(project)?.columns ?? [])];
	}

	/** Resolves a project path the user shared. Unshared and missing projects look the same. */
	private requireProject(input: unknown): string {
		const path = normalizeFolderPath(requireString(input, 'project', 1000));
		if (!this.sharedProjects().includes(path)) {
			throw new UserFacingError(
				`Project “${path}” was not found or is not shared with AI. Call list_projects to see the available projects.`,
			);
		}
		return path;
	}

	/** Resolves a task path inside a shared project. The “.md” extension is optional. */
	private requireTask(input: unknown): { file: TFile; project: string } {
		let path = normalizeFolderPath(requireString(input, 'task', 1000));
		if (!path.toLowerCase().endsWith('.md')) path = `${path}.md`;
		const file = this.deps.vault.getMarkdownFile(path);
		const project = parentPath(path);
		if (!file || !this.sharedProjects().includes(project)) {
			throw new UserFacingError(
				`Task “${path}” was not found in a shared project. Use the path returned by get_board.`,
			);
		}
		const config = this.deps.boards.getConfig(project);
		if (config && !this.deps.boards.isAiEligible(file, config)) {
			throw new UserFacingError(
				`Task “${path}” is not available to AI. In this project, AI may only work on tasks tagged ${formatLabelList(config.aiLabels)}.`,
			);
		}
		return { file, project };
	}

	/** The board as an AI client sees it: only tasks whose labels allow AI work. */
	private aiBoard(project: string): Board | null {
		const board = this.deps.boards.getBoard(project);
		if (!board || board.config.aiLabels.length === 0) return board;
		return {
			...board,
			columns: board.columns.map((column) => ({
				...column,
				tasks: column.tasks.filter((task) =>
					this.deps.boards.isAiEligible(task.file, board.config),
				),
			})),
		};
	}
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
