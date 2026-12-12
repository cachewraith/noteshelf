import { TFile, TFolder, type App, type PaneType, type TAbstractFile } from 'obsidian';
import { UNTITLED_NOTE_NAME } from '../constants';
import { isSameOrDescendant, joinPath, normalizeFolderPath, parentPath } from '../utils/path';
import { validateItemName } from '../utils/validation';

/** Raised for problems that should be shown to the user as-is. */
export class UserFacingError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UserFacingError';
	}
}

export function isMarkdownFile(file: TAbstractFile | null): file is TFile {
	return file instanceof TFile && file.extension === 'md';
}

interface FileExplorerLike {
	revealInFolder(file: TAbstractFile): void;
}

function canRevealInFolder(view: unknown): view is FileExplorerLike {
	return (
		typeof view === 'object' &&
		view !== null &&
		typeof (view as Partial<FileExplorerLike>).revealInFolder === 'function'
	);
}

/**
 * All vault, file manager and workspace operations used by NoteShelf.
 * Everything goes through Obsidian's own APIs so links are updated, the
 * user's trash preference is honored, and other plugins see normal events.
 */
export class VaultService {
	constructor(private readonly app: App) {}

	getMarkdownFiles(): TFile[] {
		return this.app.vault.getMarkdownFiles();
	}

	getMarkdownFile(path: string): TFile | null {
		const file = this.app.vault.getAbstractFileByPath(path);
		return isMarkdownFile(file) ? file : null;
	}

	/** Returns the folder at `path`; '' resolves to the vault root. */
	getFolder(path: string): TFolder | null {
		const normalized = normalizeFolderPath(path);
		if (normalized === '') return this.app.vault.getRoot();
		const folder = this.app.vault.getAbstractFileByPath(normalized);
		return folder instanceof TFolder ? folder : null;
	}

	folderExists(path: string): boolean {
		return this.getFolder(path) !== null;
	}

	/** All folders except the vault root. */
	getAllFolders(): TFolder[] {
		return this.app.vault.getAllFolders(false);
	}

	cachedRead(file: TFile): Promise<string> {
		return this.app.vault.cachedRead(file);
	}

	/** Markdown notes in a folder, optionally including all subfolders. */
	getNotesInFolder(path: string, recursive: boolean): TFile[] {
		const folder = this.getFolder(path);
		if (!folder) return [];
		if (!recursive) return folder.children.filter(isMarkdownFile);
		const prefix = folder.isRoot() ? '' : folder.path;
		return this.getMarkdownFiles().filter((file) =>
			isSameOrDescendant(parentPath(file.path), prefix),
		);
	}

	/** Folder Obsidian would use for a new note, based on the user's preferences. */
	getDefaultNoteFolder(): TFolder {
		const active = this.app.workspace.getActiveFile();
		return this.app.fileManager.getNewFileParent(active?.path ?? '');
	}

	/** First free path such as `Folder/Untitled.md`, `Folder/Untitled 1.md`, ... */
	availablePath(folderPath: string, baseName: string, extension: string | null): string {
		const suffix = extension ? `.${extension}` : '';
		for (let index = 0; index < 10_000; index += 1) {
			const name = index === 0 ? baseName : `${baseName} ${index}`;
			const candidate = joinPath(folderPath, `${name}${suffix}`);
			if (!this.app.vault.getAbstractFileByPath(candidate)) return candidate;
		}
		throw new UserFacingError('Could not find a free name for the new item.');
	}

	async createNote(folderPath: string): Promise<TFile> {
		const folder = this.getFolder(folderPath);
		if (!folder) throw new UserFacingError('The collection no longer exists.');
		const prefix = folder.isRoot() ? '' : folder.path;
		return this.app.vault.create(this.availablePath(prefix, UNTITLED_NOTE_NAME, 'md'), '');
	}

	/** Creates a Markdown note with the given name and content. The name must be free. */
	async createNamedNote(folderPath: string, rawName: string, content: string): Promise<TFile> {
		const folder = this.getFolder(folderPath);
		if (!folder) throw new UserFacingError('The collection no longer exists.');
		const name = this.requireValidName(rawName);
		const path = joinPath(folder.isRoot() ? '' : folder.path, `${name}.md`);
		if (this.app.vault.getAbstractFileByPath(path)) {
			throw new UserFacingError(`“${name}” already exists here.`);
		}
		return this.app.vault.create(path, content);
	}

	/**
	 * Changes frontmatter through Obsidian, which rewrites only the YAML block and
	 * keeps the rest of the note as it is.
	 */
	processFrontMatter(
		file: TFile,
		update: (frontmatter: Record<string, unknown>) => void,
	): Promise<void> {
		return this.app.fileManager.processFrontMatter(file, update);
	}

	/** Atomically rewrites a note's contents. */
	process(file: TFile, update: (content: string) => string): Promise<string> {
		return this.app.vault.process(file, update);
	}

	async createFolder(parentFolderPath: string, rawName: string): Promise<TFolder> {
		const parent = this.getFolder(parentFolderPath);
		if (!parent) throw new UserFacingError('The parent collection no longer exists.');
		const name = this.requireValidName(rawName);
		const path = joinPath(parent.isRoot() ? '' : parent.path, name);
		if (this.app.vault.getAbstractFileByPath(path)) {
			throw new UserFacingError(`“${name}” already exists here.`);
		}
		return this.app.vault.createFolder(path);
	}

	/** Renames a note or folder in place, updating links according to user preferences. */
	async rename(item: TAbstractFile, rawName: string): Promise<string> {
		const name = this.requireValidName(rawName);
		const fileName = item instanceof TFile ? `${name}.${item.extension}` : name;
		const parent = item.parent && !item.parent.isRoot() ? item.parent.path : '';
		const newPath = joinPath(parent, fileName);
		if (newPath === item.path) return item.path;
		const existing = this.app.vault.getAbstractFileByPath(newPath);
		// Allow case-only renames, which refer to the same item on case-insensitive systems.
		if (existing && existing !== item) {
			throw new UserFacingError(`“${name}” already exists here.`);
		}
		await this.app.fileManager.renameFile(item, newPath);
		return newPath;
	}

	/** Moves a note or folder into another folder. */
	async move(item: TAbstractFile, targetFolder: TFolder): Promise<string> {
		const targetPath = targetFolder.isRoot() ? '' : targetFolder.path;
		if (item instanceof TFolder && isSameOrDescendant(targetPath, item.path)) {
			throw new UserFacingError('A collection cannot be moved into itself.');
		}
		const newPath = joinPath(targetPath, item.name);
		if (newPath === item.path) return item.path;
		if (this.app.vault.getAbstractFileByPath(newPath)) {
			throw new UserFacingError(`“${item.name}” already exists in the destination.`);
		}
		await this.app.fileManager.renameFile(item, newPath);
		return newPath;
	}

	/** Moves an item to the trash chosen in the user's Files and links settings. */
	async trash(item: TAbstractFile): Promise<boolean> {
		return this.app.fileManager.trashFile(item);
	}

	/** Shows Obsidian's own delete confirmation for a note. */
	async promptDeleteNote(file: TFile): Promise<boolean> {
		return this.app.fileManager.promptForDeletion(file);
	}

	async openFile(file: TFile, target: PaneType | boolean): Promise<void> {
		const leaf = this.app.workspace.getLeaf(target);
		await leaf.openFile(file);
	}

	/**
	 * Reveals a file in the core File Explorer. The explorer has no public API for
	 * this, so the method is feature-detected and the result reported to the caller.
	 */
	async revealInFileExplorer(file: TAbstractFile): Promise<boolean> {
		const leaf = this.app.workspace.getLeavesOfType('file-explorer')[0];
		if (!leaf) return false;
		await this.app.workspace.revealLeaf(leaf);
		const view: unknown = leaf.view;
		if (!canRevealInFolder(view)) return false;
		view.revealInFolder(file);
		return true;
	}

	/** Counts what deleting a folder would remove, for the confirmation dialog. */
	describeFolderContents(folder: TFolder): { notes: number; files: number; folders: number } {
		let notes = 0;
		let files = 0;
		let folders = 0;
		const visit = (item: TAbstractFile): void => {
			if (item instanceof TFolder) {
				if (item !== folder) folders += 1;
				item.children.forEach(visit);
			} else if (isMarkdownFile(item)) notes += 1;
			else files += 1;
		};
		visit(folder);
		return { notes, files, folders };
	}

	private requireValidName(rawName: string): string {
		const result = validateItemName(rawName);
		if (!result.ok) throw new UserFacingError(result.reason);
		return result.name;
	}
}
