import { getAllTags, type MetadataCache, type TFile } from 'obsidian';
import { PREVIEW_LENGTH } from '../constants';
import type { SettingsStore } from '../state/SettingsState';
import type { NavigationSelection } from '../types/Navigation';
import type { NoteSummary } from '../types/Note';
import type { SortOrder } from '../types/Settings';
import { groupByDate } from '../utils/date';
import { extractPreview } from '../utils/markdown';
import { fileExtension, parentPath } from '../utils/path';
import type { PinService } from './PinService';
import type { VaultService } from './VaultService';

/** The subset of TFile needed to sort notes. */
export interface SortableNote {
	path: string;
	basename: string;
	stat: { mtime: number; ctime: number };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function compareNotes(a: SortableNote, b: SortableNote, order: SortOrder): number {
	const byTitle = collator.compare(a.basename, b.basename) || a.path.localeCompare(b.path);
	switch (order) {
		case 'modified-desc':
			return b.stat.mtime - a.stat.mtime || byTitle;
		case 'modified-asc':
			return a.stat.mtime - b.stat.mtime || byTitle;
		case 'created-desc':
			return b.stat.ctime - a.stat.ctime || byTitle;
		case 'created-asc':
			return a.stat.ctime - b.stat.ctime || byTitle;
		case 'title-asc':
			return byTitle;
		case 'title-desc':
			return -byTitle;
	}
}

/** Returns a new array sorted by `order`. Ties fall back to title, then path. */
export function sortNotes<T extends SortableNote>(notes: readonly T[], order: SortOrder): T[] {
	return [...notes].sort((a, b) => compareNotes(a, b, order));
}

export interface NoteGroup<T> {
	/** Group heading, or null when the list is shown without headings. */
	label: string | null;
	items: T[];
}

export interface GroupOptions {
	order: SortOrder;
	pinnedFirst: boolean;
	groupByDate: boolean;
	isPinned: (path: string) => boolean;
	now?: number;
}

/**
 * Splits a sorted list into the groups shown in the note list: pinned notes
 * first (when requested), then date groups for newest-first date sorts.
 */
export function groupNotes<T extends SortableNote>(
	sorted: readonly T[],
	options: GroupOptions,
): NoteGroup<T>[] {
	const pinned = options.pinnedFirst ? sorted.filter((note) => options.isPinned(note.path)) : [];
	const rest =
		pinned.length > 0 ? sorted.filter((note) => !options.isPinned(note.path)) : [...sorted];
	const groups: NoteGroup<T>[] = [];
	if (pinned.length > 0) groups.push({ label: 'Pinned', items: pinned });

	const dateField =
		options.order === 'modified-desc'
			? 'mtime'
			: options.order === 'created-desc'
				? 'ctime'
				: null;
	if (options.groupByDate && dateField && rest.length > 0) {
		for (const group of groupByDate(rest, (note) => note.stat[dateField], options.now)) {
			groups.push({ label: group.label, items: group.items });
		}
	} else if (rest.length > 0) {
		groups.push({ label: pinned.length > 0 ? 'Notes' : null, items: rest });
	}
	return groups;
}

/** Selects the notes for a smart section or collection. */
export class NoteService {
	private readonly previews = new Map<string, { mtime: number; text: string }>();
	private readonly pendingPreviews = new Map<string, Promise<string>>();

	constructor(
		private readonly vault: VaultService,
		private readonly metadata: MetadataCache,
		private readonly pins: PinService,
		private readonly settings: SettingsStore,
	) {}

	/** Notes for a selection, sorted for display. */
	getNotes(selection: NavigationSelection): TFile[] {
		const { sortOrder, recentLimit, includeSubfolderNotes } = this.settings.value;
		if (selection.kind === 'collection') {
			return sortNotes(
				this.vault.getNotesInFolder(selection.path, includeSubfolderNotes),
				sortOrder,
			);
		}
		switch (selection.id) {
			case 'all':
				return sortNotes(this.vault.getMarkdownFiles(), sortOrder);
			case 'recent':
				return sortNotes(this.vault.getMarkdownFiles(), 'modified-desc').slice(
					0,
					recentLimit,
				);
			case 'created':
				return sortNotes(this.vault.getMarkdownFiles(), 'created-desc').slice(
					0,
					recentLimit,
				);
			case 'pinned':
				return sortNotes(this.getPinnedFiles(), sortOrder);
		}
	}

	/** Sort order actually used for a selection; smart lists have fixed orders. */
	effectiveSortOrder(selection: NavigationSelection): SortOrder {
		if (selection.kind === 'smart' && selection.id === 'recent') return 'modified-desc';
		if (selection.kind === 'smart' && selection.id === 'created') return 'created-desc';
		return this.settings.value.sortOrder;
	}

	getPinnedFiles(): TFile[] {
		return this.pins.getPinnedPaths().flatMap((path) => {
			const file = this.vault.getMarkdownFile(path);
			return file ? [file] : [];
		});
	}

	/** Counts shown next to smart sections. */
	getSmartCounts(): { all: number; recent: number; pinned: number; created: number } {
		const total = this.vault.getMarkdownFiles().length;
		const limited = Math.min(total, this.settings.value.recentLimit);
		return {
			all: total,
			recent: limited,
			created: limited,
			pinned: this.getPinnedFiles().length,
		};
	}

	summarize(file: TFile): NoteSummary {
		const cache = this.metadata.getFileCache(file);
		const tags = cache ? (getAllTags(cache) ?? []).map((tag) => tag.replace(/^#/, '')) : [];
		const hasAttachments =
			cache?.embeds?.some((embed) => {
				const target = embed.link.split(/[#|]/)[0] ?? '';
				const extension = fileExtension(target);
				return extension !== '' && extension !== 'md';
			}) ?? false;
		return {
			path: file.path,
			basename: file.basename,
			folderPath: parentPath(file.path),
			mtime: file.stat.mtime,
			ctime: file.stat.ctime,
			tags: [...new Set(tags)],
			hasAttachments,
			pinned: this.pins.isPinned(file.path),
		};
	}

	/** Returns a cached preview if it is still current. */
	peekPreview(file: TFile): string | undefined {
		const cached = this.previews.get(file.path);
		return cached && cached.mtime === file.stat.mtime ? cached.text : undefined;
	}

	/** Loads a preview lazily. Reads use Obsidian's content cache and never modify the note. */
	getPreview(file: TFile): Promise<string> {
		const cached = this.peekPreview(file);
		if (cached !== undefined) return Promise.resolve(cached);
		const pending = this.pendingPreviews.get(file.path);
		if (pending) return pending;
		const request = this.vault
			.cachedRead(file)
			.then((content) => this.storePreview(file, content))
			.finally(() => this.pendingPreviews.delete(file.path));
		this.pendingPreviews.set(file.path, request);
		return request;
	}

	/** Updates a preview from content Obsidian already parsed, avoiding another read. */
	storePreview(file: TFile, content: string): string {
		const text = extractPreview(content, file.basename, PREVIEW_LENGTH);
		this.previews.set(file.path, { mtime: file.stat.mtime, text });
		return text;
	}

	forget(path: string): void {
		for (const key of [...this.previews.keys()]) {
			if (key === path || key.startsWith(`${path}/`)) this.previews.delete(key);
		}
	}

	clearCache(): void {
		this.previews.clear();
	}
}
