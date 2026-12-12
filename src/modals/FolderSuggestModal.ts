import { FuzzySuggestModal, type App, type TFolder } from 'obsidian';

/** Lets the user pick a destination folder. Resolves to null when dismissed. */
export class FolderSuggestModal extends FuzzySuggestModal<TFolder> {
	private resolved = false;

	constructor(
		app: App,
		private readonly folders: TFolder[],
		placeholder: string,
		private readonly resolve: (folder: TFolder | null) => void,
	) {
		super(app);
		this.setPlaceholder(placeholder);
		this.modalEl.addClass('noteshelf-modal');
	}

	static pick(app: App, folders: TFolder[], placeholder: string): Promise<TFolder | null> {
		return new Promise((resolve) =>
			new FolderSuggestModal(app, folders, placeholder, resolve).open(),
		);
	}

	getItems(): TFolder[] {
		return this.folders;
	}

	getItemText(folder: TFolder): string {
		return folder.isRoot() ? '/' : folder.path;
	}

	onChooseItem(folder: TFolder): void {
		this.resolved = true;
		this.resolve(folder);
	}

	override onClose(): void {
		// Obsidian closes the modal before calling onChooseItem, so wait a tick.
		window.setTimeout(() => {
			if (!this.resolved) {
				this.resolved = true;
				this.resolve(null);
			}
		}, 0);
	}
}
