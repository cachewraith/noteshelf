import { Modal, Setting, type App } from 'obsidian';
import { markDestructive } from '../utils/obsidianCompat';

export interface ConfirmOptions {
	title: string;
	message: string;
	details?: string[];
	confirmText: string;
	destructive?: boolean;
}

/** Yes/no confirmation. Resolves to false when cancelled or closed. */
export class ConfirmModal extends Modal {
	private resolved = false;

	constructor(
		app: App,
		private readonly options: ConfirmOptions,
		private readonly resolve: (confirmed: boolean) => void,
	) {
		super(app);
	}

	static open(app: App, options: ConfirmOptions): Promise<boolean> {
		return new Promise((resolve) => new ConfirmModal(app, options, resolve).open());
	}

	override onOpen(): void {
		this.modalEl.addClass('noteshelf-modal');
		this.titleEl.setText(this.options.title);
		this.contentEl.createEl('p', {
			cls: 'noteshelf-confirm-message',
			text: this.options.message,
		});
		if (this.options.details && this.options.details.length > 0) {
			const list = this.contentEl.createEl('ul', { cls: 'noteshelf-confirm-details' });
			for (const detail of this.options.details) list.createEl('li', { text: detail });
		}
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()))
			.addButton((button) => {
				button.setButtonText(this.options.confirmText).onClick(() => this.finish(true));
				if (this.options.destructive) markDestructive(button);
				else button.setCta();
			});
	}

	override onClose(): void {
		this.contentEl.empty();
		this.finish(false);
	}

	private finish(confirmed: boolean): void {
		if (this.resolved) return;
		this.resolved = true;
		this.resolve(confirmed);
		if (confirmed) this.close();
	}
}
