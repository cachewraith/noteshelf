import { Keymap, Notice, TFolder, type PaneType, type TFile } from 'obsidian';
import type { NoteShelfContext } from '../context';
import { ColorModal } from '../modals/ColorModal';
import { ConfirmModal } from '../modals/ConfirmModal';
import { FolderSuggestModal } from '../modals/FolderSuggestModal';
import { PromptModal } from '../modals/PromptModal';
import { UserFacingError } from '../services/VaultService';
import { isSameOrDescendant, lastSegment } from '../utils/path';
import { validateItemName } from '../utils/validation';

function nameError(value: string): string | null {
	const result = validateItemName(value);
	return result.ok ? null : result.reason;
}

function plural(count: number, singular: string, pluralForm: string): string {
	return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * User-level operations triggered from menus, commands and the view. Each
 * action reports failures with a Notice and never throws to the caller.
 */
export class NoteShelfActions {
	constructor(private readonly ctx: NoteShelfContext) {}

	/** Folder for a new note: the selected collection, or Obsidian's default location. */
	targetFolderForNewNote(): string {
		const { selection } = this.ctx.state.value;
		if (selection.kind === 'collection' && this.ctx.vault.folderExists(selection.path)) {
			return selection.path;
		}
		const folder = this.ctx.vault.getDefaultNoteFolder();
		return folder.isRoot() ? '' : folder.path;
	}

	async createNote(folderPath: string = this.targetFolderForNewNote()): Promise<TFile | null> {
		return this.run('create the note', async () => {
			const file = await this.ctx.vault.createNote(folderPath);
			await this.ctx.vault.openFile(
				file,
				this.ctx.settingsStore.value.openMode === 'new-tab' ? 'tab' : false,
			);
			return file;
		});
	}

	async createCollection(
		parentPath: string = this.ctx.state.value.browsePath,
	): Promise<string | null> {
		const parentName = parentPath === '' ? null : lastSegment(parentPath);
		const name = await PromptModal.open(this.ctx.app, {
			title: parentName ? `New folder in “${parentName}”` : 'New collection',
			label: 'Name',
			placeholder: 'Collection name',
			submitText: 'Create',
			validate: nameError,
		});
		if (name === null) return null;
		return this.run('create the collection', async () => {
			const folder = await this.ctx.vault.createFolder(parentPath, name);
			this.ctx.collections.invalidate();
			this.ctx.state.selectCollection(folder.path, false);
			return folder.path;
		});
	}

	/** Selects a collection; drills into it when it has subfolders. */
	openCollection(path: string): void {
		const collection = this.ctx.collections.get(path);
		if (!collection) {
			new Notice('This collection no longer exists.');
			this.ctx.refresh();
			return;
		}
		this.ctx.state.selectCollection(path, collection.childCount > 0);
	}

	/** Creates an empty board note in a collection and opens it. */
	async createBoard(path: string): Promise<void> {
		await this.ctx.createBoard(path);
	}

	async renameCollection(path: string): Promise<void> {
		const folder = this.requireFolder(path);
		if (!folder) return;
		const name = await PromptModal.open(this.ctx.app, {
			title: 'Rename collection',
			label: 'Name',
			initialValue: folder.name,
			submitText: 'Rename',
			validate: nameError,
		});
		if (name === null || name === folder.name) return;
		await this.run('rename the collection', () => this.ctx.vault.rename(folder, name));
	}

	async moveCollection(path: string): Promise<void> {
		const folder = this.requireFolder(path);
		if (!folder) return;
		const destinations = [
			this.ctx.app.vault.getRoot(),
			...this.ctx.vault.getAllFolders(),
		].filter(
			(candidate) =>
				!isSameOrDescendant(candidate.path, folder.path) && candidate !== folder.parent,
		);
		const target = await FolderSuggestModal.pick(
			this.ctx.app,
			destinations,
			`Move “${folder.name}” to…`,
		);
		if (!target) return;
		await this.run('move the collection', () => this.ctx.vault.move(folder, target));
	}

	/** Moves a folder to the trash after confirmation. Non-empty folders always ask first. */
	async deleteCollection(path: string): Promise<boolean> {
		const folder = this.requireFolder(path);
		if (!folder) return false;
		const contents = this.ctx.vault.describeFolderContents(folder);
		const isEmpty = contents.notes + contents.files + contents.folders === 0;
		if (!isEmpty || this.ctx.settingsStore.value.confirmFolderDelete) {
			const details = [
				contents.notes > 0 ? plural(contents.notes, 'note', 'notes') : null,
				contents.folders > 0 ? plural(contents.folders, 'subfolder', 'subfolders') : null,
				contents.files > 0 ? plural(contents.files, 'other file', 'other files') : null,
			].filter((detail): detail is string => detail !== null);
			const confirmed = await ConfirmModal.open(this.ctx.app, {
				title: `Delete “${folder.name}”?`,
				message: isEmpty
					? 'This empty folder will be moved to the trash.'
					: 'The folder and everything inside it will be moved to the trash configured in Settings → Files and links:',
				details,
				confirmText: 'Delete',
				destructive: true,
			});
			if (!confirmed) return false;
		}
		const deleted = await this.run('delete the collection', () => this.ctx.vault.trash(folder));
		if (deleted) new Notice(`Moved “${folder.name}” to the trash.`);
		return deleted === true;
	}

	async changeCollectionColor(path: string): Promise<void> {
		const collection = this.ctx.collections.get(path);
		if (!collection) return;
		const color = await ColorModal.pick(this.ctx.app, collection.name, collection.color);
		if (color !== null) this.ctx.collections.setColor(path, color);
	}

	/** Re-reads a collection's notes for search and refreshes counts. */
	refreshCollection(path: string): void {
		this.ctx.search.invalidateFolder(path);
		this.ctx.notes.forget(path);
		this.ctx.refresh();
	}

	async openNote(file: TFile, event?: MouseEvent | KeyboardEvent): Promise<void> {
		const modifier = event ? Keymap.isModEvent(event) : false;
		const target: PaneType | boolean =
			modifier !== false
				? modifier
				: this.ctx.settingsStore.value.openMode === 'new-tab'
					? 'tab'
					: false;
		await this.run('open the note', () => this.ctx.vault.openFile(file, target));
	}

	async openNoteInNewTab(file: TFile): Promise<void> {
		await this.run('open the note', () => this.ctx.vault.openFile(file, 'tab'));
	}

	togglePin(file: TFile): void {
		const pinned = this.ctx.pins.toggle(file.path);
		new Notice(pinned ? `Pinned “${file.basename}”.` : `Unpinned “${file.basename}”.`, 2000);
	}

	async renameNote(file: TFile): Promise<void> {
		const name = await PromptModal.open(this.ctx.app, {
			title: 'Rename note',
			label: 'Name',
			initialValue: file.basename,
			submitText: 'Rename',
			validate: nameError,
		});
		if (name === null || name === file.basename) return;
		await this.run('rename the note', () => this.ctx.vault.rename(file, name));
	}

	async moveNote(file: TFile): Promise<void> {
		const destinations = [
			this.ctx.app.vault.getRoot(),
			...this.ctx.vault.getAllFolders(),
		].filter((folder) => folder !== file.parent);
		const target = await FolderSuggestModal.pick(
			this.ctx.app,
			destinations,
			`Move “${file.basename}” to…`,
		);
		if (!target) return;
		await this.run('move the note', () => this.ctx.vault.move(file, target));
	}

	async deleteNote(file: TFile): Promise<void> {
		await this.run('delete the note', () => this.ctx.vault.promptDeleteNote(file));
	}

	async revealNote(file: TFile): Promise<void> {
		const revealed = await this.run('reveal the note', () =>
			this.ctx.vault.revealInFileExplorer(file),
		);
		if (revealed === false) {
			new Notice(
				'The file explorer is not available. Enable the Files core plugin to use this.',
			);
		}
	}

	private requireFolder(path: string): TFolder | null {
		const folder = this.ctx.vault.getFolder(path);
		if (folder instanceof TFolder && !folder.isRoot()) return folder;
		new Notice('This collection no longer exists.');
		this.ctx.refresh();
		return null;
	}

	/** Runs an operation and turns failures into a Notice. Returns null on failure. */
	private async run<T>(description: string, task: () => Promise<T>): Promise<T | null> {
		try {
			return await task();
		} catch (error) {
			if (error instanceof UserFacingError) {
				new Notice(error.message);
			} else {
				console.error(`NoteShelf: could not ${description}.`, error);
				new Notice(
					`NoteShelf could not ${description}. See the developer console for details.`,
				);
			}
			return null;
		}
	}
}
