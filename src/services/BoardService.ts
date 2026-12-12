import { getAllTags, type MetadataCache, type TFile } from 'obsidian';
import { matchesLabels, normalizeLabel, validateLabels } from '../board/labels';
import {
	adjacentStage,
	findStageIndex,
	matchStage,
	parseStatus,
	resolveColumnIndex,
	validateColumns,
} from '../board/stages';
import type { SettingsStore } from '../state/SettingsState';
import type { BoardConfig } from '../types/Settings';
import { isSameOrDescendant, lastSegment, parentPath, replacePathPrefix } from '../utils/path';
import { sortNotes } from './NoteService';
import { UserFacingError, type VaultService } from './VaultService';

export interface BoardTask {
	file: TFile;
	/** The raw stage read from frontmatter; null when the note has none. */
	status: string | null;
	/** True when the note has a status that matches one of the board's stages. */
	known: boolean;
}

export interface BoardColumn {
	name: string;
	tasks: BoardTask[];
}

export interface Board {
	path: string;
	name: string;
	config: BoardConfig;
	columns: BoardColumn[];
}

export interface StatusChange {
	/** Status before the change; null when the property was absent. */
	previous: string | null;
	next: string;
}

/**
 * Projects are folders and tasks are the notes directly inside them. The
 * board is a view over those notes; the only thing it ever writes is the
 * status property, and only when the user or an AI explicitly moves a task.
 */
export class BoardService {
	constructor(
		private readonly vault: VaultService,
		private readonly metadata: MetadataCache,
		private readonly settings: SettingsStore,
	) {}

	get statusProperty(): string {
		return this.settings.value.statusProperty;
	}

	getConfig(path: string): BoardConfig | null {
		return this.settings.value.boards[path] ?? null;
	}

	hasBoard(path: string): boolean {
		return this.getConfig(path) !== null;
	}

	/** Folders that have a board, sorted by path. */
	getBoardPaths(): string[] {
		return Object.keys(this.settings.value.boards)
			.filter((path) => this.vault.folderExists(path))
			.sort((a, b) => a.localeCompare(b));
	}

	/** Returns the board settings for a folder, creating them with the default stages. */
	ensureBoard(path: string): BoardConfig {
		const existing = this.getConfig(path);
		if (existing) return existing;
		if (path === '' || !this.vault.folderExists(path)) {
			throw new UserFacingError('Boards can only be opened for a collection.');
		}
		const config: BoardConfig = {
			columns: [...this.settings.value.defaultColumns],
			shareWithAi: false,
			aiLabels: [],
		};
		this.updateBoards({ ...this.settings.value.boards, [path]: config });
		return config;
	}

	setColumns(path: string, columns: readonly string[]): void {
		const config = this.ensureBoard(path);
		const result = validateColumns(columns);
		if (!result.ok) throw new UserFacingError(result.reason);
		this.updateBoards({
			...this.settings.value.boards,
			[path]: { ...config, columns: result.columns },
		});
	}

	setShareWithAi(path: string, shareWithAi: boolean): void {
		const config = this.ensureBoard(path);
		this.updateBoards({ ...this.settings.value.boards, [path]: { ...config, shareWithAi } });
	}

	/** Sets the labels a task needs before AI may work on it. Empty allows every task. */
	setAiLabels(path: string, labels: readonly string[]): void {
		const config = this.ensureBoard(path);
		const result = validateLabels(labels);
		if (!result.ok) throw new UserFacingError(result.reason);
		this.updateBoards({
			...this.settings.value.boards,
			[path]: { ...config, aiLabels: result.labels },
		});
	}

	/** Tags of a note without the leading `#`, from the metadata cache. */
	getTags(file: TFile): string[] {
		const cache = this.metadata.getFileCache(file);
		const tags = cache ? (getAllTags(cache) ?? []) : [];
		return [...new Set(tags.map((tag) => tag.replace(/^#/, '')))];
	}

	/** True when the board's AI labels allow AI to work on this task. */
	isAiEligible(file: TFile, config: BoardConfig): boolean {
		return matchesLabels(this.getTags(file), config.aiLabels);
	}

	/** Labels used by a project's tasks with how many tasks have each, sorted by name. */
	getProjectLabels(path: string): { label: string; count: number }[] {
		const counts = new Map<string, { label: string; count: number }>();
		for (const file of this.getTasks(path)) {
			for (const tag of this.getTags(file)) {
				const key = tag.toLocaleLowerCase();
				const entry = counts.get(key) ?? { label: tag, count: 0 };
				entry.count += 1;
				counts.set(key, entry);
			}
		}
		return [...counts.values()].sort((a, b) =>
			a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
		);
	}

	/** Labels stored in the task's `tags` property (not inline #tags in its text). */
	getPropertyLabels(file: TFile): string[] {
		return labelsFromProperty(this.metadata.getFileCache(file)?.frontmatter?.tags);
	}

	/**
	 * Replaces the labels in a task's `tags` property, keeping every other
	 * property and the note's text. Inline #tags in the text are not touched.
	 */
	async setTaskLabels(file: TFile, labels: readonly string[]): Promise<void> {
		const result = validateLabels(labels);
		if (!result.ok) throw new UserFacingError(result.reason);
		await this.vault.processFrontMatter(file, (frontmatter) => {
			if (result.labels.length === 0) delete frontmatter.tags;
			else frontmatter.tags = [...result.labels];
		});
	}

	/** Adds or removes one label in a task's `tags` property. */
	async toggleTaskLabel(file: TFile, label: string, on: boolean): Promise<void> {
		const key = normalizeLabel(label).toLocaleLowerCase();
		const inText = this.getTags(file).some((tag) => tag.toLocaleLowerCase() === key);
		let removed = false;
		await this.vault.processFrontMatter(file, (frontmatter) => {
			const current = labelsFromProperty(frontmatter.tags);
			const others = current.filter((tag) => tag.toLocaleLowerCase() !== key);
			removed = others.length < current.length;
			const next = on ? [...others, normalizeLabel(label)] : others;
			if (next.length === 0) delete frontmatter.tags;
			else frontmatter.tags = next;
		});
		if (!on && !removed && inText) {
			throw new UserFacingError(
				`#${normalizeLabel(label)} is written in the text of “${file.basename}”. Remove it there.`,
			);
		}
	}

	/** Forgets a board's settings. The folder and its notes are not touched. */
	removeBoard(path: string): void {
		if (!this.hasBoard(path)) return;
		const boards = { ...this.settings.value.boards };
		delete boards[path];
		this.updateBoards(boards);
	}

	/** Reads a task's stage from the metadata cache. Never reads or writes the file. */
	getStatus(file: TFile): string | null {
		const frontmatter = this.metadata.getFileCache(file)?.frontmatter;
		return parseStatus(frontmatter?.[this.statusProperty]);
	}

	/** The project folder a note belongs to, when that folder has a board. */
	projectOf(file: TFile): string | null {
		const folder = parentPath(file.path);
		return folder !== '' && this.hasBoard(folder) ? folder : null;
	}

	getTasks(path: string): TFile[] {
		return sortNotes(this.vault.getNotesInFolder(path, false), this.settings.value.sortOrder);
	}

	getBoard(path: string): Board | null {
		const config = this.getConfig(path);
		if (!config || !this.vault.folderExists(path)) return null;
		const columns: BoardColumn[] = config.columns.map((name) => ({ name, tasks: [] }));
		for (const file of this.getTasks(path)) {
			const status = this.getStatus(file);
			const index = resolveColumnIndex(config.columns, status);
			columns[index]?.tasks.push({
				file,
				status,
				known: findStageIndex(config.columns, status) !== -1,
			});
		}
		return { path, name: lastSegment(path), config, columns };
	}

	/** Stage name the task is shown under. */
	columnOf(file: TFile, columns: readonly string[]): string {
		return columns[resolveColumnIndex(columns, this.getStatus(file))] ?? '';
	}

	/** Stage `offset` steps from the task's current stage, or null at either end. */
	adjacentStage(file: TFile, offset: 1 | -1): string | null {
		const project = this.requireProject(file);
		return adjacentStage(project.columns, this.getStatus(file), offset);
	}

	/**
	 * Moves a task to a stage by changing only its status property. Stage names
	 * are matched case-insensitively and written in the board's spelling.
	 */
	async moveTask(file: TFile, stage: string): Promise<StatusChange> {
		const project = this.requireProject(file);
		const next = matchStage(project.columns, stage);
		if (next === null) {
			throw new UserFacingError(
				`“${stage}” is not a stage of this board. Stages: ${project.columns.join(', ')}.`,
			);
		}
		const previous = await this.writeStatus(file, next);
		return { previous, next };
	}

	/**
	 * Sets or removes the status property without checking it against the
	 * board. Used to undo a move exactly. Returns the value before the change.
	 */
	async writeStatus(file: TFile, value: string | null): Promise<string | null> {
		const property = this.statusProperty;
		let previous: string | null = null;
		await this.vault.processFrontMatter(file, (frontmatter) => {
			previous = parseStatus(frontmatter[property]);
			if (value === null) delete frontmatter[property];
			else frontmatter[property] = value;
		});
		return previous;
	}

	/** Creates a task note in a project with the given stage. */
	async createTask(
		path: string,
		title: string,
		stage: string,
		body = '',
		tags: readonly string[] = [],
	): Promise<TFile> {
		const config = this.getConfig(path);
		if (!config) throw new UserFacingError('This collection has no board.');
		const status = matchStage(config.columns, stage);
		if (status === null) throw new UserFacingError(`“${stage}” is not a stage of this board.`);
		const file = await this.vault.createNamedNote(path, title, body);
		const property = this.statusProperty;
		await this.vault.processFrontMatter(file, (frontmatter) => {
			frontmatter[property] = status;
			if (tags.length > 0) frontmatter.tags = [...tags];
		});
		return file;
	}

	/** Keeps boards attached to folders that were renamed or moved. */
	handleRename(oldPath: string, newPath: string): void {
		const boards = this.settings.value.boards;
		let changed = false;
		const next: Record<string, BoardConfig> = {};
		for (const [path, config] of Object.entries(boards)) {
			const renamed = replacePathPrefix(path, oldPath, newPath);
			if (renamed !== null) changed = true;
			next[renamed ?? path] = config;
		}
		if (changed) this.updateBoards(next);
	}

	handleDelete(deletedPath: string): void {
		const boards = this.settings.value.boards;
		const next: Record<string, BoardConfig> = {};
		let changed = false;
		for (const [path, config] of Object.entries(boards)) {
			if (isSameOrDescendant(path, deletedPath)) changed = true;
			else next[path] = config;
		}
		if (changed) this.updateBoards(next);
	}

	private requireProject(file: TFile): BoardConfig {
		const project = this.projectOf(file);
		const config = project === null ? null : this.getConfig(project);
		if (!config) throw new UserFacingError('This note is not part of a board.');
		return config;
	}

	private updateBoards(boards: Record<string, BoardConfig>): void {
		this.settings.update({ boards });
	}
}

/** Reads the `tags` property, which may be a list or a comma/space separated string. */
export function labelsFromProperty(value: unknown): string[] {
	const raw = Array.isArray(value)
		? value.filter((entry): entry is string => typeof entry === 'string')
		: typeof value === 'string'
			? value.split(/[,\s]+/)
			: [];
	const seen = new Set<string>();
	const labels: string[] = [];
	for (const entry of raw) {
		const label = normalizeLabel(entry);
		const key = label.toLocaleLowerCase();
		if (label === '' || seen.has(key)) continue;
		seen.add(key);
		labels.push(label);
	}
	return labels;
}
