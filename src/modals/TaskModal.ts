import { Modal, Notice, setIcon, TFile, type App } from 'obsidian';
import {
	embedTarget,
	isImage,
	joinEmbeds,
	saveAttachments,
	splitEmbeds,
} from '../board/attachments';
import { formatLabelList, parseLabelList } from '../board/labels';
import type { BoardTask } from '../board/markdownBoard';
import { ConfirmModal } from './ConfirmModal';

export interface TaskEdit {
	title: string;
	labels: string[];
	stage: number;
	done: boolean;
	notes: string;
}

export interface TaskModalOptions {
	/** The task to edit, or null to create a new one. */
	task: BoardTask | null;
	stages: readonly string[];
	/** Stage of a new task. Ignored when editing. */
	initialStage?: number;
	/** Name of the board, shown in the header. */
	boardName: string;
	/** Path of the board note; attachments are saved next to it. */
	sourcePath: string;
	/** Saves the task; resolves to false when it failed, keeping the popup open. */
	onSave: (edit: TaskEdit) => Promise<boolean>;
	/** Only when editing. */
	onDelete?: () => Promise<void>;
	/** Only when editing. Opens the board note in the editor at the task's line. */
	onOpenInEditor?: () => void;
}

interface Pending {
	file: File;
	url: string | null;
}

/**
 * The task dialog, used to create and to edit tasks. Laid out like a modern
 * issue tracker: a large title, a description, a row of property pills
 * (stage, done, labels, attach) and a footer with the actions. Images can be
 * pasted or dropped anywhere in the dialog; files are only written to the
 * vault when the task is saved.
 */
export class TaskModal extends Modal {
	private title: string;
	private labels: string;
	private stage: number;
	private done: boolean;
	/** True once the user set done by hand, so changing the stage no longer syncs it. */
	private doneTouched = false;
	private notes: string;
	private pending: Pending[] = [];
	/** Embed lines already in the notes, shown as attachments instead of text. */
	private embeds: string[];
	private createMore = false;
	private saving = false;

	private titleInput: HTMLTextAreaElement | null = null;
	private notesInput: HTMLTextAreaElement | null = null;
	private stageSelect: HTMLSelectElement | null = null;
	private doneButton: HTMLButtonElement | null = null;
	private attachmentsEl: HTMLElement | null = null;
	private crumbStageEl: HTMLElement | null = null;
	private errorEl: HTMLElement | null = null;

	constructor(
		app: App,
		private readonly options: TaskModalOptions,
	) {
		super(app);
		const { task } = options;
		const last = options.stages.length - 1;
		this.title = task?.title ?? '';
		this.labels = task ? formatLabelList(task.labels) : '';
		this.stage = task?.column ?? Math.max(0, Math.min(options.initialStage ?? 0, last));
		this.done = task?.checked ?? this.stage === last;
		const { text, embeds } = splitEmbeds(task?.notes ?? '');
		this.notes = text;
		this.embeds = embeds;
	}

	private get isNew(): boolean {
		return this.options.task === null;
	}

	override onOpen(): void {
		this.modalEl.addClass('noteshelf-modal', 'noteshelf-task-modal');
		this.renderHeader();
		const { contentEl } = this;

		const body = contentEl.createDiv({ cls: 'noteshelf-task-body' });
		// Labelled by hidden text rather than aria-label, which Obsidian shows as a hover tooltip.
		const fieldId = `noteshelf-task-${Math.random().toString(36).slice(2, 8)}`;
		body.createSpan({
			cls: 'noteshelf-sr-only',
			text: 'Task title',
			attr: { id: `${fieldId}-title` },
		});
		body.createSpan({
			cls: 'noteshelf-sr-only',
			text: 'Description',
			attr: { id: `${fieldId}-notes` },
		});
		const titleInput = body.createEl('textarea', {
			cls: 'noteshelf-task-title',
			attr: { rows: '1', 'aria-labelledby': `${fieldId}-title`, placeholder: 'Task title' },
		});
		titleInput.value = this.title;
		titleInput.addEventListener('input', () => {
			this.title = titleInput.value;
			this.showError(null);
		});
		// The title is one line: Enter saves instead of adding a line break.
		titleInput.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
				event.preventDefault();
				void this.save();
			}
		});
		this.titleInput = titleInput;

		const notesInput = body.createEl('textarea', {
			cls: 'noteshelf-task-notes',
			attr: {
				rows: '4',
				'aria-labelledby': `${fieldId}-notes`,
				placeholder: 'Add description… Paste or drop images to attach them.',
			},
		});
		notesInput.value = this.notes;
		notesInput.addEventListener('input', () => {
			this.notes = notesInput.value;
		});
		this.notesInput = notesInput;

		this.attachmentsEl = body.createDiv({ cls: 'noteshelf-task-attachments noteshelf-hidden' });
		this.renderAttachments();

		this.renderProperties(contentEl);

		this.errorEl = contentEl.createDiv({
			cls: 'noteshelf-prompt-error noteshelf-task-error noteshelf-hidden',
			attr: { role: 'alert' },
		});

		this.renderFooter(contentEl);
		this.registerFileEvents();

		// Ctrl/Cmd+Enter saves from any field.
		this.scope.register(['Mod'], 'Enter', () => {
			void this.save();
			return false;
		});
		window.setTimeout(() => {
			titleInput.focus();
			if (!this.isNew)
				titleInput.setSelectionRange(titleInput.value.length, titleInput.value.length);
		}, 0);
	}

	override onClose(): void {
		this.clearPending();
		this.contentEl.empty();
	}

	private renderHeader(): void {
		this.titleEl.empty();
		this.titleEl.addClass('noteshelf-task-crumbs');
		this.titleEl.createSpan({ cls: 'noteshelf-task-crumb', text: this.options.boardName });
		this.titleEl.createSpan({ cls: 'noteshelf-task-crumb-sep', text: '›' });
		this.crumbStageEl = this.titleEl.createSpan({ cls: 'noteshelf-task-crumb' });
		this.titleEl.createSpan({ cls: 'noteshelf-task-crumb-sep', text: '›' });
		this.titleEl.createSpan({
			cls: 'noteshelf-task-crumb is-current',
			text: this.isNew ? 'New task' : 'Edit task',
		});
		this.updateCrumb();
	}

	private updateCrumb(): void {
		this.crumbStageEl?.setText(this.options.stages[this.stage] ?? '');
	}

	private renderProperties(parent: HTMLElement): void {
		const row = parent.createDiv({ cls: 'noteshelf-task-props' });

		// Stage: a native select dressed as a pill, so it stays keyboard and screen reader friendly.
		const stagePill = row.createEl('label', { cls: 'noteshelf-task-pill' });
		setIcon(stagePill.createSpan({ cls: 'noteshelf-task-pill-icon' }), 'columns-3');
		const select = stagePill.createEl('select', {
			cls: 'noteshelf-task-pill-select',
			attr: { 'aria-label': 'Stage' },
		});
		this.options.stages.forEach((stage, index) =>
			select.createEl('option', { text: stage, attr: { value: String(index) } }),
		);
		select.value = String(this.stage);
		select.addEventListener('change', () => this.setStage(Number(select.value)));
		this.stageSelect = select;

		const done = row.createEl('button', {
			cls: 'noteshelf-task-pill',
			attr: { type: 'button', 'aria-label': 'Done' },
		});
		done.addEventListener('click', () => {
			this.doneTouched = true;
			this.done = !this.done;
			this.updateDone();
		});
		this.doneButton = done;
		this.updateDone();

		const labelsPill = row.createEl('label', { cls: 'noteshelf-task-pill is-input' });
		setIcon(labelsPill.createSpan({ cls: 'noteshelf-task-pill-icon' }), 'tag');
		const labels = labelsPill.createEl('input', {
			cls: 'noteshelf-task-pill-input',
			attr: { type: 'text', 'aria-label': 'Labels', placeholder: 'Labels' },
		});
		labels.value = this.labels;
		labels.addEventListener('input', () => {
			this.labels = labels.value;
			this.showError(null);
		});

		const attach = row.createEl('button', {
			cls: 'noteshelf-task-pill',
			attr: { type: 'button', 'aria-label': 'Attach files' },
		});
		setIcon(attach.createSpan({ cls: 'noteshelf-task-pill-icon' }), 'paperclip');
		attach.createSpan({ text: 'Attach' });
		const picker = row.createEl('input', {
			cls: 'noteshelf-hidden',
			attr: { type: 'file', multiple: '', tabindex: '-1', 'aria-hidden': 'true' },
		});
		attach.addEventListener('click', () => picker.click());
		picker.addEventListener('change', () => {
			this.addFiles(Array.from(picker.files ?? []));
			picker.value = '';
		});
	}

	private updateDone(): void {
		const button = this.doneButton;
		if (!button) return;
		button.empty();
		button.toggleClass('is-on', this.done);
		button.setAttr('aria-pressed', String(this.done));
		setIcon(
			button.createSpan({ cls: 'noteshelf-task-pill-icon' }),
			this.done ? 'check-circle-2' : 'circle',
		);
		button.createSpan({ text: this.done ? 'Done' : 'Not done' });
	}

	private setStage(stage: number): void {
		this.stage = stage;
		if (this.stageSelect) this.stageSelect.value = String(stage);
		// Moving into or out of the last stage ticks the task, unless done was set by hand.
		if (!this.doneTouched) {
			this.done = stage === this.options.stages.length - 1;
			this.updateDone();
		}
		this.updateCrumb();
	}

	private renderFooter(parent: HTMLElement): void {
		const footer = parent.createDiv({ cls: 'noteshelf-task-footer' });
		const left = footer.createDiv({ cls: 'noteshelf-task-footer-left' });
		if (this.isNew) {
			const toggle = left.createEl('label', { cls: 'noteshelf-task-create-more' });
			const box = toggle.createEl('input', { attr: { type: 'checkbox' } });
			box.addEventListener('change', () => {
				this.createMore = box.checked;
			});
			toggle.createSpan({ text: 'Create more' });
		} else {
			const { onDelete, onOpenInEditor } = this.options;
			if (onDelete) {
				const remove = left.createEl('button', {
					cls: 'noteshelf-task-ghost mod-warning',
					text: 'Delete',
					attr: { type: 'button' },
				});
				remove.addEventListener('click', () => void this.delete());
			}
			if (onOpenInEditor) {
				const open = left.createEl('button', {
					cls: 'noteshelf-task-ghost',
					text: 'Open in editor',
					attr: { type: 'button' },
				});
				open.addEventListener('click', () => {
					this.close();
					onOpenInEditor();
				});
			}
		}

		const right = footer.createDiv({ cls: 'noteshelf-task-footer-right' });
		right.createSpan({ cls: 'noteshelf-task-hint', text: 'Ctrl+Enter' });
		const cancel = right.createEl('button', { text: 'Cancel', attr: { type: 'button' } });
		cancel.addEventListener('click', () => this.close());
		const save = right.createEl('button', {
			cls: 'mod-cta',
			text: this.isNew ? 'Create task' : 'Save',
			attr: { type: 'button' },
		});
		save.addEventListener('click', () => void this.save());
	}

	/** Paste and drop anywhere in the dialog attach the files; plain text pastes as usual. */
	private registerFileEvents(): void {
		const el = this.modalEl;
		el.addEventListener('paste', (event: ClipboardEvent) => {
			const files = Array.from(event.clipboardData?.files ?? []);
			if (files.length === 0) return;
			event.preventDefault();
			this.addFiles(files);
		});
		el.addEventListener('dragover', (event: DragEvent) => {
			if (!event.dataTransfer?.types.includes('Files')) return;
			event.preventDefault();
			el.addClass('is-drop-target');
		});
		el.addEventListener('dragleave', (event: DragEvent) => {
			if (event.relatedTarget && el.contains(event.relatedTarget as Node)) return;
			el.removeClass('is-drop-target');
		});
		el.addEventListener('drop', (event: DragEvent) => {
			el.removeClass('is-drop-target');
			const files = Array.from(event.dataTransfer?.files ?? []);
			if (files.length === 0) return;
			event.preventDefault();
			this.addFiles(files);
		});
	}

	/** Queues files to attach on save. Exposed for tests. */
	addFiles(files: readonly File[]): void {
		for (const file of files) {
			const url =
				isImage(file) && typeof URL.createObjectURL === 'function'
					? URL.createObjectURL(file)
					: null;
			this.pending.push({ file, url });
		}
		this.renderAttachments();
	}

	private renderAttachments(): void {
		const el = this.attachmentsEl;
		if (!el) return;
		el.empty();
		el.toggleClass('noteshelf-hidden', this.embeds.length + this.pending.length === 0);
		this.embeds.forEach((embed, index) => {
			const target = embedTarget(embed) ?? embed;
			const file = this.app.metadataCache.getFirstLinkpathDest(
				target,
				this.options.sourcePath,
			);
			const name = file?.name ?? target.split('/').pop() ?? target;
			const url =
				file instanceof TFile && isImage({ name: file.name, type: '' })
					? this.app.vault.getResourcePath(file)
					: null;
			const chip = this.renderChip(el, name, url, () => {
				this.embeds.splice(index, 1);
				this.renderAttachments();
			});
			chip.addClass('is-saved');
			if (!file) chip.addClass('is-missing');
			chip.setAttr('title', file ? `Open ${name}` : `${name} was not found`);
			chip.addEventListener('click', (event) => {
				if (!file || (event.target as Element | null)?.closest('button')) return;
				void this.app.workspace.openLinkText(target, this.options.sourcePath, 'tab');
			});
		});
		this.pending.forEach((item, index) => {
			this.renderChip(el, item.file.name, item.url, () => {
				if (item.url) URL.revokeObjectURL(item.url);
				this.pending.splice(index, 1);
				this.renderAttachments();
			});
		});
	}

	/** One attachment: a thumbnail for images, otherwise an icon and the file name. */
	private renderChip(
		parent: HTMLElement,
		name: string,
		url: string | null,
		onRemove: () => void,
	): HTMLElement {
		const chip = parent.createDiv({ cls: 'noteshelf-task-attachment' });
		if (url) {
			chip.addClass('is-image');
			chip.createEl('img', { attr: { src: url, alt: name } });
		} else {
			setIcon(chip.createSpan({ cls: 'noteshelf-task-attachment-icon' }), 'file');
			chip.createSpan({ cls: 'noteshelf-task-attachment-name', text: name });
		}
		const remove = chip.createEl('button', {
			cls: 'noteshelf-task-attachment-remove',
			attr: { type: 'button', 'aria-label': `Remove ${name}` },
		});
		setIcon(remove, 'x');
		remove.addEventListener('click', onRemove);
		return chip;
	}

	private clearPending(): void {
		for (const item of this.pending) if (item.url) URL.revokeObjectURL(item.url);
		this.pending = [];
		this.renderAttachments();
	}

	/** Saves the dialog's values. Exposed for tests and the Mod+Enter shortcut. */
	async save(): Promise<void> {
		if (this.saving) return;
		const title = this.title.replace(/\s+/g, ' ').trim();
		if (title.length === 0) {
			this.showError('Enter a task title.');
			this.titleInput?.focus();
			return;
		}
		const labels = parseLabelList(this.labels);
		if (!labels.ok) {
			this.showError(labels.reason);
			return;
		}
		this.saving = true;
		try {
			if (this.pending.length > 0) {
				let embeds: string[];
				try {
					embeds = await saveAttachments(
						this.app,
						this.pending.map((item) => item.file),
						this.options.sourcePath,
					);
				} catch (error) {
					console.error('NoteShelf: could not save the attachments.', error);
					this.showError('The attachments could not be saved.');
					return;
				}
				// Written once: a retry after a failed save must not write them again.
				this.pending.forEach((item) => item.url && URL.revokeObjectURL(item.url));
				this.pending = [];
				this.embeds.push(...embeds);
				this.renderAttachments();
			}
			const saved = await this.options.onSave({
				title,
				labels: labels.labels,
				stage: this.stage,
				done: this.done,
				notes: joinEmbeds(this.notes, this.embeds),
			});
			if (!saved) return;
			if (this.isNew && this.createMore) this.reset(title);
			else this.close();
		} finally {
			this.saving = false;
		}
	}

	/** Clears the fields for the next task, keeping the stage and labels. */
	private reset(created: string): void {
		this.title = '';
		this.notes = '';
		this.embeds = [];
		this.renderAttachments();
		if (this.titleInput) {
			this.titleInput.value = '';
			this.titleInput.focus();
		}
		if (this.notesInput) {
			this.notesInput.value = '';
		}
		new Notice(`Created “${created}”.`);
	}

	private async delete(): Promise<void> {
		const { task, onDelete } = this.options;
		if (!task || !onDelete) return;
		const confirmed = await ConfirmModal.open(this.app, {
			title: 'Delete this task?',
			message: `“${task.title}” and its notes are removed from the board note.`,
			confirmText: 'Delete',
			destructive: true,
		});
		if (!confirmed) return;
		this.close();
		await onDelete();
	}

	private showError(message: string | null): void {
		this.errorEl?.setText(message ?? '');
		this.errorEl?.toggleClass('noteshelf-hidden', message === null);
	}
}
