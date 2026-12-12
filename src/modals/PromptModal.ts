import { Modal, Setting, type App } from 'obsidian';

export interface PromptOptions {
	title: string;
	label: string;
	placeholder?: string;
	initialValue?: string;
	submitText: string;
	/** Returns an error message, or null when the value is acceptable. */
	validate?: (value: string) => string | null;
}

/** Asks for a single line of text. Resolves to null when cancelled. */
export class PromptModal extends Modal {
	private resolved = false;
	private value: string;
	private errorEl: HTMLElement | null = null;

	constructor(
		app: App,
		private readonly options: PromptOptions,
		private readonly resolve: (value: string | null) => void,
	) {
		super(app);
		this.value = options.initialValue ?? '';
	}

	static open(app: App, options: PromptOptions): Promise<string | null> {
		return new Promise((resolve) => new PromptModal(app, options, resolve).open());
	}

	override onOpen(): void {
		this.modalEl.addClass('noteshelf-modal');
		this.titleEl.setText(this.options.title);
		const form = this.contentEl.createEl('form', { cls: 'noteshelf-prompt' });
		new Setting(form).setName(this.options.label).addText((text) => {
			text.setValue(this.value);
			if (this.options.placeholder) text.setPlaceholder(this.options.placeholder);
			text.onChange((value) => {
				this.value = value;
				this.showError(null);
			});
			window.setTimeout(() => {
				text.inputEl.focus();
				text.inputEl.select();
			}, 0);
		});
		this.errorEl = form.createDiv({ cls: 'noteshelf-prompt-error', attr: { role: 'alert' } });

		// Buttons inside a form default to type="submit", and pressing Enter clicks the
		// first one. Both are plain buttons; Enter submits through the form instead.
		new Setting(form)
			.addButton((button) => {
				button.setButtonText('Cancel').onClick(() => this.close());
				button.buttonEl.setAttr('type', 'button');
			})
			.addButton((button) => {
				button
					.setButtonText(this.options.submitText)
					.setCta()
					.onClick(() => this.submit());
				button.buttonEl.setAttr('type', 'button');
			});
		form.addEventListener('submit', (event) => {
			event.preventDefault();
			this.submit();
		});
	}

	override onClose(): void {
		this.contentEl.empty();
		if (!this.resolved) {
			this.resolved = true;
			this.resolve(null);
		}
	}

	private submit(): void {
		const error = this.options.validate?.(this.value) ?? null;
		if (error) {
			this.showError(error);
			return;
		}
		this.resolved = true;
		this.resolve(this.value.trim());
		this.close();
	}

	private showError(message: string | null): void {
		this.errorEl?.setText(message ?? '');
		this.errorEl?.toggleClass('noteshelf-hidden', message === null);
	}
}
