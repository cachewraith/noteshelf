import { Modal, Setting, type App } from 'obsidian';
import { formatLabelList, parseLabelList } from '../board/labels';
import type { BoardTask } from '../board/markdownBoard';
import { markDestructive } from '../utils/obsidianCompat';
import { ConfirmModal } from './ConfirmModal';

export interface TaskEdit {
	title: string;
	labels: string[];
	stage: number;
	done: boolean;
	notes: string;
}

export interface TaskModalOptions {
	task: BoardTask;
	stages: readonly string[];
	/** Saves the edit; resolves to false when it failed, keeping the popup open. */
	onSave: (edit: TaskEdit) => Promise<boolean>;
	onDelete: () => Promise<void>;
	/** Opens the board note in the editor at the task's line. */
	onOpenInEditor: () => void;
}

/**
 * Shows one task in a popup: its title, stage, done state, labels and notes,
 * with buttons to save, delete, or open the task in the full editor.
 */
export class TaskModal extends Modal {
	private title: string;
	private labels: string;
	private stage: number;
	private done: boolean;
	private notes: string;
	private errorEl: HTMLElement | null = null;

	constructor(
		app: App,
		private readonly options: TaskModalOptions,
	) {
		super(app);
		const { task } = options;
		this.title = task.title;
		this.labels = formatLabelList(task.labels);
		this.stage = task.column;
		this.done = task.checked;
		this.notes = task.notes;
	}

	override onOpen(): void {
		this.modalEl.addClass('noteshelf-modal', 'noteshelf-task-modal');
		this.titleEl.setText('Task');
		const { contentEl } = this;

		const titleInput = contentEl.createEl('textarea', {
			cls: 'noteshelf-task-title',
			attr: { rows: '2', 'aria-label': 'Task', placeholder: 'Task' },
		});
		titleInput.value = this.title;
		titleInput.addEventListener('input', () => {
			this.title = titleInput.value;
			this.showError(null);
		});
		window.setTimeout(() => titleInput.focus(), 0);

		new Setting(contentEl).setName('Stage').addDropdown((dropdown) => {
			this.options.stages.forEach((stage, index) => dropdown.addOption(String(index), stage));
			dropdown.setValue(String(this.stage)).onChange((value) => {
				this.stage = Number(value);
			});
		});
		new Setting(contentEl).setName('Done').addToggle((toggle) =>
			toggle.setValue(this.done).onChange((value) => {
				this.done = value;
			}),
		);
		new Setting(contentEl)
			.setName('Labels')
			.setDesc('Separated by commas, for example #bug, #frontend.')
			.addText((text) =>
				text
					.setPlaceholder('#label')
					.setValue(this.labels)
					.onChange((value) => {
						this.labels = value;
						this.showError(null);
					}),
			);

		contentEl.createDiv({ cls: 'noteshelf-task-notes-label', text: 'Notes' });
		const notesInput = contentEl.createEl('textarea', {
			cls: 'noteshelf-task-notes',
			attr: { rows: '6', 'aria-label': 'Notes', placeholder: 'Details, links, sub-tasks…' },
		});
		notesInput.value = this.notes;
		notesInput.addEventListener('input', () => {
			this.notes = notesInput.value;
		});

		this.errorEl = contentEl.createDiv({
			cls: 'noteshelf-prompt-error noteshelf-hidden',
			attr: { role: 'alert' },
		});

		const buttons = new Setting(contentEl).setClass('noteshelf-task-buttons');
		buttons.addButton((button) => {
			markDestructive(button.setButtonText('Delete')).onClick(() => void this.delete());
		});
		buttons.addButton((button) =>
			button.setButtonText('Open in editor').onClick(() => {
				this.close();
				this.options.onOpenInEditor();
			}),
		);
		buttons.addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()));
		buttons.addButton((button) =>
			button
				.setButtonText('Save')
				.setCta()
				.onClick(() => void this.save()),
		);

		// Ctrl/Cmd+Enter saves from any field.
		this.scope.register(['Mod'], 'Enter', () => {
			void this.save();
			return false;
		});
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	/** Saves the popup's values. Exposed for tests and the Mod+Enter shortcut. */
	async save(): Promise<void> {
		const title = this.title.replace(/\s+/g, ' ').trim();
		if (title.length === 0) {
			this.showError('Enter a task.');
			return;
		}
		const labels = parseLabelList(this.labels);
		if (!labels.ok) {
			this.showError(labels.reason);
			return;
		}
		const saved = await this.options.onSave({
			title,
			labels: labels.labels,
			stage: this.stage,
			done: this.done,
			notes: this.notes,
		});
		if (saved) this.close();
	}

	private async delete(): Promise<void> {
		const confirmed = await ConfirmModal.open(this.app, {
			title: 'Delete this task?',
			message: `“${this.options.task.title}” and its notes are removed from the board note.`,
			confirmText: 'Delete',
			destructive: true,
		});
		if (!confirmed) return;
		this.close();
		await this.options.onDelete();
	}

	private showError(message: string | null): void {
		this.errorEl?.setText(message ?? '');
		this.errorEl?.toggleClass('noteshelf-hidden', message === null);
	}
}
