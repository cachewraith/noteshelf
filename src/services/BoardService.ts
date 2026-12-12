import type { MetadataCache, TFile } from 'obsidian';
import { matchesLabels, validateLabels } from '../board/labels';
import {
	BoardEditError,
	createBoardContent,
	isBoardFrontmatter,
	parseBoard,
	type BoardTask,
	type ParsedBoard,
} from '../board/markdownBoard';
import type { SettingsStore } from '../state/SettingsState';
import type { BoardConfig } from '../types/Settings';
import { isSameOrDescendant, replacePathPrefix } from '../utils/path';
import { UserFacingError, type VaultService } from './VaultService';

export type { BoardTask, ParsedBoard } from '../board/markdownBoard';

export interface Board {
	file: TFile;
	path: string;
	name: string;
	config: BoardConfig;
	parsed: ParsedBoard;
}

const NO_CONFIG: Readonly<BoardConfig> = Object.freeze({ shareWithAi: false, aiLabels: [] });

/**
 * Boards are Markdown notes with `noteshelf-board: true` in their
 * frontmatter. Stages are the note's `##` headings and tasks are the
 * checkboxes under them. Every change rewrites only the affected lines,
 * atomically through Vault.process, and only when the user or an AI asks.
 */
export class BoardService {
	constructor(
		private readonly vault: VaultService,
		private readonly metadata: MetadataCache,
		private readonly settings: SettingsStore,
	) {}

	isBoardFile(file: TFile | null): file is TFile {
		return file !== null && isBoardFrontmatter(this.metadata.getFileCache(file)?.frontmatter);
	}

	/** Every board note in the vault, sorted by path. */
	getBoardFiles(): TFile[] {
		return this.vault
			.getMarkdownFiles()
			.filter((file) => this.isBoardFile(file))
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	getBoardFile(path: string): TFile | null {
		const file = this.vault.getMarkdownFile(path);
		return this.isBoardFile(file) ? file : null;
	}

	getConfig(path: string): BoardConfig {
		return this.settings.value.boards[path] ?? NO_CONFIG;
	}

	async read(file: TFile): Promise<Board> {
		const content = await this.vault.cachedRead(file);
		return {
			file,
			path: file.path,
			name: file.basename,
			config: this.getConfig(file.path),
			parsed: parseBoard(content),
		};
	}

	/**
	 * Applies an edit to a board note. The edit gets the current content and
	 * returns the new content; editing errors become user-facing errors.
	 */
	async edit(file: TFile, change: (content: string) => string): Promise<string> {
		try {
			return await this.vault.process(file, change);
		} catch (error) {
			if (error instanceof BoardEditError) throw new UserFacingError(error.message);
			throw error;
		}
	}

	/** Creates an empty board note with the default stages. */
	async createBoard(folderPath: string, name: string): Promise<TFile> {
		return this.vault.createNamedNote(
			folderPath,
			name,
			createBoardContent(this.settings.value.defaultColumns),
		);
	}

	/** First free board name in a folder: Board, Board 1, Board 2, ... */
	availableBoardName(folderPath: string): string {
		const path = this.vault.availablePath(folderPath, 'Board', 'md');
		return path.slice(path.lastIndexOf('/') + 1, -3);
	}

	setShareWithAi(path: string, shareWithAi: boolean): void {
		this.updateConfig(path, { shareWithAi });
	}

	/** Sets the labels a task needs before AI may work on it. Empty allows every task. */
	setAiLabels(path: string, labels: readonly string[]): void {
		const result = validateLabels(labels);
		if (!result.ok) throw new UserFacingError(result.reason);
		this.updateConfig(path, { aiLabels: result.labels });
	}

	/** True when the board's AI labels allow AI to work on this task. */
	isAiEligible(task: BoardTask, config: BoardConfig): boolean {
		return matchesLabels(task.labels, config.aiLabels);
	}

	/** Labels used by a board's tasks with how many tasks have each, sorted by name. */
	labelsOf(board: ParsedBoard): { label: string; count: number }[] {
		const counts = new Map<string, { label: string; count: number }>();
		for (const column of board.columns) {
			for (const task of column.tasks) {
				for (const label of task.labels) {
					const key = label.toLocaleLowerCase();
					const entry = counts.get(key) ?? { label, count: 0 };
					entry.count += 1;
					counts.set(key, entry);
				}
			}
		}
		return [...counts.values()].sort((a, b) =>
			a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
		);
	}

	/** Keeps board settings attached to notes that were renamed or moved. */
	handleRename(oldPath: string, newPath: string): void {
		const boards = this.settings.value.boards;
		let changed = false;
		const next: Record<string, BoardConfig> = {};
		for (const [path, config] of Object.entries(boards)) {
			const renamed = replacePathPrefix(path, oldPath, newPath);
			if (renamed !== null) changed = true;
			next[renamed ?? path] = config;
		}
		if (changed) this.settings.update({ boards: next });
	}

	handleDelete(deletedPath: string): void {
		const boards = this.settings.value.boards;
		const next: Record<string, BoardConfig> = {};
		let changed = false;
		for (const [path, config] of Object.entries(boards)) {
			if (isSameOrDescendant(path, deletedPath)) changed = true;
			else next[path] = config;
		}
		if (changed) this.settings.update({ boards: next });
	}

	private updateConfig(path: string, patch: Partial<BoardConfig>): void {
		const next = { ...this.getConfig(path), ...patch };
		const boards = { ...this.settings.value.boards };
		if (!next.shareWithAi && next.aiLabels.length === 0) delete boards[path];
		else boards[path] = { shareWithAi: next.shareWithAi, aiLabels: [...next.aiLabels] };
		this.settings.update({ boards });
	}
}
