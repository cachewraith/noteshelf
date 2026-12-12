import { setIcon, type TFile } from 'obsidian';
import type { NoteSummary, Snippet, TextRange } from '../types/Note';
import { formatFullDate, formatNoteDate } from '../utils/date';
import { lastSegment } from '../utils/path';

export interface NoteRowData {
	file: TFile;
	/** Matches to highlight in the title (search results only). */
	titleRanges: TextRange[];
	/** True for search results whose body matched; shows a snippet instead of a preview. */
	contentMatch: boolean;
}

export interface NoteRowOptions {
	showPreview: boolean;
	showFolder: boolean;
	dateField: 'mtime' | 'ctime';
	now: number;
}

/** Writes `text` into `el`, wrapping matched ranges in highlight elements. Never parses HTML. */
export function renderHighlighted(
	el: HTMLElement,
	text: string,
	ranges: readonly TextRange[],
): void {
	el.empty();
	let cursor = 0;
	for (const range of ranges) {
		if (range.start < cursor || range.end > text.length) continue;
		if (range.start > cursor) el.appendText(text.slice(cursor, range.start));
		el.createEl('mark', {
			cls: 'noteshelf-highlight',
			text: text.slice(range.start, range.end),
		});
		cursor = range.end;
	}
	if (cursor < text.length) el.appendText(text.slice(cursor));
}

/** One row in the note list, styled after the Apple Notes list. */
export class NoteListItem {
	readonly el: HTMLElement;
	private readonly pinEl: HTMLElement;
	private readonly titleEl: HTMLElement;
	private readonly attachmentEl: HTMLElement;
	private readonly dateEl: HTMLElement;
	private readonly previewEl: HTMLElement;
	private readonly folderEl: HTMLElement;
	private readonly folderNameEl: HTMLElement;
	private signature = '';
	/** Identifies the preview content currently shown, so stale loads are ignored. */
	previewKey = '';
	file: TFile;

	constructor(parent: HTMLElement, data: NoteRowData) {
		this.file = data.file;
		this.el = parent.createDiv({
			cls: 'noteshelf-note',
			attr: { role: 'option', tabindex: '-1', 'aria-selected': 'false' },
		});
		const titleRow = this.el.createDiv({ cls: 'noteshelf-note-title-row' });
		this.pinEl = titleRow.createSpan({
			cls: 'noteshelf-note-pin',
			attr: { 'aria-label': 'Pinned' },
		});
		setIcon(this.pinEl, 'pin');
		this.titleEl = titleRow.createSpan({ cls: 'noteshelf-note-title' });
		this.attachmentEl = titleRow.createSpan({
			cls: 'noteshelf-note-attachment',
			attr: { 'aria-label': 'Has attachments' },
		});
		setIcon(this.attachmentEl, 'paperclip');

		const metaRow = this.el.createDiv({ cls: 'noteshelf-note-meta' });
		this.dateEl = metaRow.createSpan({ cls: 'noteshelf-note-date' });
		this.previewEl = metaRow.createSpan({ cls: 'noteshelf-note-preview' });

		this.folderEl = this.el.createDiv({ cls: 'noteshelf-note-folder' });
		setIcon(this.folderEl.createSpan({ cls: 'noteshelf-note-folder-icon' }), 'folder');
		this.folderNameEl = this.folderEl.createSpan();
	}

	update(data: NoteRowData, summary: NoteSummary, options: NoteRowOptions): void {
		this.file = data.file;
		const timestamp = options.dateField === 'ctime' ? summary.ctime : summary.mtime;
		const dateText = formatNoteDate(timestamp, options.now);
		const signature = [
			summary.path,
			summary.basename,
			JSON.stringify(data.titleRanges),
			dateText,
			summary.pinned,
			summary.hasAttachments,
			options.showFolder,
			options.showPreview,
		].join('\u0000');
		if (signature === this.signature) return;
		this.signature = signature;

		this.el.setAttr('data-path', summary.path);
		renderHighlighted(this.titleEl, summary.basename, data.titleRanges);
		this.pinEl.toggleClass('noteshelf-hidden', !summary.pinned);
		this.attachmentEl.toggleClass('noteshelf-hidden', !summary.hasAttachments);
		this.dateEl.setText(dateText);
		this.dateEl.setAttr('title', formatFullDate(timestamp));
		this.previewEl.toggleClass('noteshelf-hidden', !options.showPreview);
		this.folderEl.toggleClass('noteshelf-hidden', !options.showFolder);
		this.folderNameEl.setText(
			summary.folderPath === '' ? 'Vault root' : lastSegment(summary.folderPath),
		);
	}

	setPreview(text: string): void {
		const shown = text.length > 0 ? text : 'No additional text';
		if (this.previewEl.textContent !== shown) this.previewEl.setText(shown);
		this.previewEl.toggleClass('is-empty', text.length === 0);
	}

	setSnippet(snippet: Snippet): void {
		renderHighlighted(this.previewEl, snippet.text, snippet.ranges);
		this.previewEl.removeClass('is-empty');
	}

	setActive(active: boolean): void {
		this.el.toggleClass('is-active', active);
		this.el.setAttr('aria-selected', String(active));
	}
}
