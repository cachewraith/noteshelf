import type { Component, TFile } from 'obsidian';
import { NOTE_LIST_CHUNK_SIZE } from '../constants';
import type { NoteGroup } from '../services/NoteService';
import type { NoteSummary, Snippet } from '../types/Note';
import type { ParsedQuery } from '../utils/search';
import { renderEmptyState, type EmptyStateOptions } from './EmptyState';
import { NoteListItem, type NoteRowData } from './NoteListItem';

export interface NoteListModel {
	/** Identifies what is listed; a new key resets paging and replays the entry transition. */
	key: string;
	groups: NoteGroup<NoteRowData>[];
	activePath: string | null;
	showPreviews: boolean;
	showFolder: boolean;
	dateField: 'mtime' | 'ctime';
	/** Set for search results so snippets are shown for content matches. */
	query: ParsedQuery | null;
	empty: EmptyStateOptions;
}

export interface NoteListDeps {
	/** Builds row metadata; called only for rows that are rendered. */
	summarize: (file: TFile) => NoteSummary;
	peekPreview: (file: TFile) => string | undefined;
	loadPreview: (file: TFile) => Promise<string>;
	loadSnippet: (file: TFile, query: ParsedQuery) => Promise<Snippet | null>;
	onOpen: (file: TFile, event: MouseEvent | KeyboardEvent) => void;
	onContextMenu: (event: MouseEvent | KeyboardEvent, file: TFile) => void;
	/** Called when the user presses ArrowUp on the first row. */
	onExitTop: () => void;
}

type Row =
	| { kind: 'header'; key: string; label: string }
	| { kind: 'note'; key: string; data: NoteRowData };

/**
 * The note list. Rows are keyed by path and reused, long lists are rendered
 * in chunks as the user scrolls, and previews are read only for rows that
 * become visible.
 */
export class NoteList {
	readonly el: HTMLElement;
	private readonly listEl: HTMLElement;
	private readonly emptyEl: HTMLElement;
	private readonly sentinelEl: HTMLElement;
	private readonly items = new Map<string, NoteListItem>();
	private readonly headers = new Map<string, HTMLElement>();
	private readonly visibilityObserver: IntersectionObserver | null;
	private readonly pagingObserver: IntersectionObserver | null;
	private model: NoteListModel | null = null;
	private rows: Row[] = [];
	private renderLimit = NOTE_LIST_CHUNK_SIZE;
	private failureLogged = false;

	constructor(
		parent: HTMLElement,
		owner: Component,
		scrollRoot: HTMLElement,
		private readonly deps: NoteListDeps,
	) {
		this.el = parent.createDiv({ cls: 'noteshelf-note-list-wrapper' });
		this.listEl = this.el.createDiv({
			cls: 'noteshelf-note-list',
			attr: { role: 'listbox', 'aria-label': 'Notes' },
		});
		this.sentinelEl = this.el.createDiv({ cls: 'noteshelf-note-sentinel' });
		this.emptyEl = this.el.createDiv({ cls: 'noteshelf-hidden' });

		if (typeof IntersectionObserver === 'function') {
			this.visibilityObserver = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (!entry.isIntersecting) continue;
						this.visibilityObserver?.unobserve(entry.target);
						const path = entry.target.getAttr('data-path');
						const item = path ? this.items.get(path) : undefined;
						if (item) this.loadPreview(item);
					}
				},
				{ root: scrollRoot, rootMargin: '200px 0px' },
			);
			this.pagingObserver = new IntersectionObserver(
				(entries) => {
					if (entries.some((entry) => entry.isIntersecting)) this.showMore();
				},
				{ root: scrollRoot, rootMargin: '400px 0px' },
			);
			this.pagingObserver.observe(this.sentinelEl);
		} else {
			this.visibilityObserver = null;
			this.pagingObserver = null;
		}

		owner.register(() => this.destroy());
		owner.registerDomEvent(this.listEl, 'click', (event) => {
			const item = this.itemFromTarget(event.target);
			if (!item) return;
			this.focusItem(item);
			this.deps.onOpen(item.file, event);
		});
		owner.registerDomEvent(this.listEl, 'auxclick', (event) => {
			const item = this.itemFromTarget(event.target);
			if (!item || event.button !== 1) return;
			event.preventDefault();
			this.deps.onOpen(item.file, event);
		});
		owner.registerDomEvent(this.listEl, 'contextmenu', (event) => {
			const item = this.itemFromTarget(event.target);
			if (!item) return;
			event.preventDefault();
			this.deps.onContextMenu(event, item.file);
		});
		owner.registerDomEvent(this.listEl, 'keydown', (event) => this.handleKeydown(event));
	}

	update(model: NoteListModel): void {
		const keyChanged = this.model?.key !== model.key;
		this.model = model;
		if (keyChanged) this.renderLimit = NOTE_LIST_CHUNK_SIZE;

		this.rows = [];
		for (const group of model.groups) {
			if (group.items.length === 0) continue;
			if (group.label !== null) {
				this.rows.push({
					kind: 'header',
					key: `header:${group.label}`,
					label: group.label,
				});
			}
			for (const data of group.items)
				this.rows.push({ kind: 'note', key: data.file.path, data });
		}

		const hasNotes = this.rows.length > 0;
		this.listEl.toggleClass('noteshelf-hidden', !hasNotes);
		this.emptyEl.toggleClass('noteshelf-hidden', hasNotes);
		if (!hasNotes) {
			this.emptyEl.empty();
			renderEmptyState(this.emptyEl, model.empty);
		}
		this.render(keyChanged);
		if (keyChanged) this.replayEntryTransition();
	}

	/** Moves the active highlight without rebuilding rows. */
	setActive(path: string | null): void {
		if (this.model) this.model.activePath = path;
		for (const [itemPath, item] of this.items) item.setActive(itemPath === path);
	}

	focusFirst(): boolean {
		const first = this.listEl.querySelector<HTMLElement>('.noteshelf-note');
		const item = first ? this.itemFromTarget(first) : null;
		if (!item) return false;
		this.focusItem(item);
		return true;
	}

	/** First note in display order, used to open the top search result with Enter. */
	firstFile(): TFile | null {
		const first = this.rows.find((row) => row.kind === 'note');
		return first?.kind === 'note' ? first.data.file : null;
	}

	private render(resetFocus: boolean): void {
		const model = this.model;
		if (!model) return;
		const visibleRows = this.rows.slice(0, this.renderLimit);
		const wanted = new Set(visibleRows.map((row) => row.key));
		const now = Date.now();

		for (const [key, item] of this.items) {
			if (!wanted.has(key)) {
				this.visibilityObserver?.unobserve(item.el);
				item.el.remove();
				this.items.delete(key);
			}
		}
		for (const [key, el] of this.headers) {
			if (!wanted.has(key)) {
				el.remove();
				this.headers.delete(key);
			}
		}

		let previous: HTMLElement | null = null;
		for (const row of visibleRows) {
			const el =
				row.kind === 'header'
					? this.headerFor(row.key, row.label)
					: this.itemFor(row, model, now);
			const expected: Element | null = previous
				? previous.nextElementSibling
				: this.listEl.firstElementChild;
			if (expected !== el) {
				if (previous) previous.after(el);
				else this.listEl.prepend(el);
			}
			previous = el;
		}
		this.sentinelEl.toggleClass('noteshelf-hidden', this.rows.length <= this.renderLimit);
		this.ensureFocusable(resetFocus);
	}

	private headerFor(key: string, label: string): HTMLElement {
		let el = this.headers.get(key);
		if (!el) {
			el = createDiv({
				cls: 'noteshelf-group-label',
				text: label,
				attr: { role: 'presentation' },
			});
			this.headers.set(key, el);
		}
		return el;
	}

	private itemFor(
		row: Extract<Row, { kind: 'note' }>,
		model: NoteListModel,
		now: number,
	): HTMLElement {
		let item = this.items.get(row.key);
		if (!item) {
			item = new NoteListItem(this.listEl, row.data);
			this.items.set(row.key, item);
		}
		item.update(row.data, this.deps.summarize(row.data.file), {
			showPreview: model.showPreviews,
			showFolder: model.showFolder,
			dateField: model.dateField,
			now,
		});
		item.setActive(row.key === model.activePath);
		if (model.showPreviews) this.schedulePreview(item, row.data, model);
		return item.el;
	}

	private previewKeyFor(data: NoteRowData, model: NoteListModel): string {
		const useSnippet = model.query !== null && data.contentMatch;
		const queryKey = useSnippet && model.query ? model.query.terms.join(' ') : '';
		return `${data.file.path}|${data.file.stat.mtime}|${queryKey}`;
	}

	private schedulePreview(item: NoteListItem, data: NoteRowData, model: NoteListModel): void {
		const key = this.previewKeyFor(data, model);
		if (item.previewKey === key) return;
		const isSnippet = model.query !== null && data.contentMatch;
		const cached = isSnippet ? undefined : this.deps.peekPreview(data.file);
		if (cached !== undefined) {
			item.previewKey = key;
			item.setPreview(cached);
			return;
		}
		if (this.visibilityObserver) this.visibilityObserver.observe(item.el);
		else this.loadPreview(item);
	}

	private loadPreview(item: NoteListItem): void {
		const model = this.model;
		if (!model) return;
		const row = this.rows.find((candidate) => candidate.key === item.file.path);
		if (row?.kind !== 'note') return;
		const key = this.previewKeyFor(row.data, model);
		if (item.previewKey === key) return;
		item.previewKey = key;
		const file = row.data.file;
		const query = model.query;
		const request =
			query && row.data.contentMatch
				? this.deps.loadSnippet(file, query).then(async (snippet) => {
						if (item.previewKey !== key) return;
						if (snippet) item.setSnippet(snippet);
						else item.setPreview(await this.deps.loadPreview(file));
					})
				: this.deps.loadPreview(file).then((text) => {
						if (item.previewKey === key) item.setPreview(text);
					});
		request.catch((error: unknown) => {
			item.setPreview('');
			if (!this.failureLogged) {
				this.failureLogged = true;
				console.error(`NoteShelf: could not load a preview for ${file.path}.`, error);
			}
		});
	}

	private showMore(): void {
		if (this.rows.length <= this.renderLimit) return;
		this.renderLimit += NOTE_LIST_CHUNK_SIZE;
		this.render(false);
	}

	private replayEntryTransition(): void {
		this.listEl.removeClass('noteshelf-enter');
		window.requestAnimationFrame(() => this.listEl.addClass('noteshelf-enter'));
	}

	private itemFromTarget(target: EventTarget | null): NoteListItem | null {
		if (!(target instanceof Element)) return null;
		const path = target.closest<HTMLElement>('.noteshelf-note')?.getAttr('data-path');
		return path ? (this.items.get(path) ?? null) : null;
	}

	private noteElements(): HTMLElement[] {
		return Array.from(this.listEl.querySelectorAll<HTMLElement>('.noteshelf-note'));
	}

	/** Keeps exactly one row in the tab order (roving tabindex). */
	private ensureFocusable(reset: boolean): void {
		const elements = this.noteElements();
		const current = elements.find((el) => el.getAttr('tabindex') === '0');
		if (current && !reset) return;
		const target = elements.find((el) => el.hasClass('is-active')) ?? elements[0];
		for (const el of elements) el.setAttr('tabindex', el === target ? '0' : '-1');
	}

	private focusItem(item: NoteListItem): void {
		for (const el of this.noteElements()) el.setAttr('tabindex', el === item.el ? '0' : '-1');
		item.el.focus();
		item.el.scrollIntoView({ block: 'nearest' });
	}

	private handleKeydown(event: KeyboardEvent): void {
		const item = this.itemFromTarget(event.target);
		if (!item) return;
		const elements = this.noteElements();
		const index = elements.indexOf(item.el);
		let next: HTMLElement | undefined;
		switch (event.key) {
			case 'ArrowDown':
				if (index === elements.length - 1) this.showMore();
				next = this.noteElements()[index + 1];
				break;
			case 'ArrowUp':
				if (index === 0) {
					event.preventDefault();
					this.deps.onExitTop();
					return;
				}
				next = elements[index - 1];
				break;
			case 'Home':
				next = elements[0];
				break;
			case 'End':
				next = elements[elements.length - 1];
				break;
			case 'Enter':
				event.preventDefault();
				this.deps.onOpen(item.file, event);
				return;
			case 'ContextMenu':
				event.preventDefault();
				this.deps.onContextMenu(event, item.file);
				return;
			default:
				if (event.key === 'F10' && event.shiftKey) {
					event.preventDefault();
					this.deps.onContextMenu(event, item.file);
				}
				return;
		}
		event.preventDefault();
		const nextItem = next ? this.itemFromTarget(next) : null;
		if (nextItem) this.focusItem(nextItem);
	}

	private destroy(): void {
		this.visibilityObserver?.disconnect();
		this.pagingObserver?.disconnect();
		this.items.clear();
		this.headers.clear();
	}
}
