import { getAllTags, type CachedMetadata, type MetadataCache, type TFile } from 'obsidian';
import {
	PREVIEW_LENGTH,
	SEARCH_CONTENT_CAP,
	SEARCH_INDEX_BATCH_SIZE,
	SEARCH_RESULT_LIMIT,
} from '../constants';
import type { SettingsStore } from '../state/SettingsState';
import type { SearchResult, Snippet } from '../types/Note';
import { isSameOrDescendant, parentPath, replacePathPrefix } from '../utils/path';
import {
	buildSnippet,
	findMatchRanges,
	isEmptyQuery,
	parseQuery,
	scoreDocument,
	type ParsedQuery,
	type SearchDocument,
} from '../utils/search';
import type { VaultService } from './VaultService';

export interface SearchOptions {
	/** Restrict results to this folder and its subfolders; null searches the whole vault. */
	folder: string | null;
	limit?: number;
}

export interface SearchOutcome {
	query: ParsedQuery;
	results: SearchResult[];
	total: number;
	/** False while note contents are still being indexed; results cover titles, tags and folders. */
	complete: boolean;
}

function yieldToUi(): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function prepareContent(content: string): string {
	const capped =
		content.length > SEARCH_CONTENT_CAP ? content.slice(0, SEARCH_CONTENT_CAP) : content;
	return capped.toLowerCase();
}

/**
 * In-memory search index. Titles, tags and folders come from the vault and
 * metadata cache; note contents are read lazily the first time a content
 * search runs and then kept current from metadata change events, so files
 * are never re-read on each keystroke.
 */
export class SearchService {
	private readonly docs = new Map<string, SearchDocument>();
	private contentLoad: Promise<void> | null = null;
	private contentReady = false;
	/** Incremented for every search; used to discard stale results. */
	private generation = 0;
	/** Incremented when the index is rebuilt; aborts an in-progress content load. */
	private epoch = 0;
	private initialized = false;

	constructor(
		private readonly vault: VaultService,
		private readonly metadata: MetadataCache,
		private readonly settings: SettingsStore,
	) {}

	get isContentReady(): boolean {
		return this.contentReady || !this.settings.value.searchContent;
	}

	/** Indexes titles, tags and folders. Cheap: no file contents are read. */
	initialize(): void {
		this.docs.clear();
		for (const file of this.vault.getMarkdownFiles())
			this.docs.set(file.path, this.createDocument(file));
		this.initialized = true;
	}

	/** Drops everything, including loaded contents, and indexes metadata again. */
	rebuild(): void {
		this.generation += 1;
		this.epoch += 1;
		this.contentLoad = null;
		this.contentReady = false;
		this.initialize();
	}

	/** Forgets loaded contents under a folder so they are read again on the next search. */
	invalidateFolder(folder: string): void {
		for (const doc of this.docs.values()) {
			if (isSameOrDescendant(parentPath(doc.path), folder)) {
				doc.content = null;
				this.contentReady = false;
			}
		}
	}

	handleCreate(file: TFile): void {
		if (!this.initialized) return;
		this.docs.set(file.path, this.createDocument(file));
		// New files are usually empty; the metadata "changed" event fills in content.
		const doc = this.docs.get(file.path);
		if (doc && this.contentReady) doc.content = '';
	}

	handleDelete(path: string): void {
		for (const key of [...this.docs.keys()]) {
			if (isSameOrDescendant(key, path)) this.docs.delete(key);
		}
	}

	/** Re-keys a renamed note, or every note inside a renamed folder. */
	handleRename(oldPath: string, newPath: string): void {
		for (const [key, doc] of [...this.docs.entries()]) {
			const renamed = replacePathPrefix(key, oldPath, newPath);
			if (renamed === null) continue;
			this.docs.delete(key);
			const file = this.vault.getMarkdownFile(renamed);
			if (!file) continue;
			const updated = this.createDocument(file);
			updated.content = doc.content;
			this.docs.set(renamed, updated);
		}
	}

	/** Updates a note after Obsidian re-parsed it. `content` is the full file text. */
	handleMetadataChange(file: TFile, content: string, cache: CachedMetadata): void {
		if (!this.initialized) return;
		const doc = this.createDocument(file, cache);
		if (this.settings.value.searchContent) doc.content = prepareContent(content);
		this.docs.set(file.path, doc);
	}

	/**
	 * Runs a search. Resolves to null when a newer search started meanwhile,
	 * so callers can ignore stale results.
	 */
	async search(rawQuery: string, options: SearchOptions): Promise<SearchOutcome | null> {
		const generation = ++this.generation;
		const query = parseQuery(rawQuery);
		if (isEmptyQuery(query)) return { query, results: [], total: 0, complete: true };
		if (!this.initialized) this.initialize();

		// Let the event loop breathe so fast typing can supersede this search.
		await Promise.resolve();
		if (generation !== this.generation) return null;
		return this.runQuery(query, options);
	}

	/**
	 * Loads note contents into the index if content search is enabled.
	 * Concurrent callers share the same work.
	 */
	ensureContent(): Promise<void> {
		if (!this.settings.value.searchContent || this.contentReady) return Promise.resolve();
		if (!this.contentLoad) {
			const load = this.loadContent().finally(() => {
				if (this.contentLoad === load) this.contentLoad = null;
			});
			this.contentLoad = load;
		}
		return this.contentLoad;
	}

	/** Builds a highlighted excerpt for a result that matched note content. */
	async getSnippet(file: TFile, query: ParsedQuery): Promise<Snippet | null> {
		const content = await this.vault.cachedRead(file);
		return buildSnippet(content, query.terms, PREVIEW_LENGTH);
	}

	private runQuery(query: ParsedQuery, options: SearchOptions): SearchOutcome {
		const scored: { doc: SearchDocument; score: number }[] = [];
		for (const doc of this.docs.values()) {
			if (
				options.folder !== null &&
				!isSameOrDescendant(parentPath(doc.path), options.folder)
			) {
				continue;
			}
			const score = scoreDocument(doc, query);
			if (score !== null) scored.push({ doc, score });
		}
		scored.sort((a, b) => b.score - a.score || b.doc.mtime - a.doc.mtime);

		const limit = options.limit ?? SEARCH_RESULT_LIMIT;
		const results = scored.slice(0, limit).map(({ doc, score }): SearchResult => {
			const basename = doc.path.slice(doc.path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
			return {
				path: doc.path,
				score,
				titleRanges: findMatchRanges(basename, query.terms),
				contentMatch:
					doc.content !== null &&
					query.terms.some((term) => doc.content?.includes(term) === true),
			};
		});
		return { query, results, total: scored.length, complete: this.isContentReady };
	}

	private async loadContent(): Promise<void> {
		const epochAtStart = this.epoch;
		const pending = [...this.docs.values()].filter((doc) => doc.content === null);
		let failures = 0;
		for (let start = 0; start < pending.length; start += SEARCH_INDEX_BATCH_SIZE) {
			const batch = pending.slice(start, start + SEARCH_INDEX_BATCH_SIZE);
			await Promise.all(
				batch.map(async (doc) => {
					const file = this.vault.getMarkdownFile(doc.path);
					if (!file) {
						this.docs.delete(doc.path);
						return;
					}
					let content = '';
					try {
						content = prepareContent(await this.vault.cachedRead(file));
					} catch (error) {
						// Index the note without its body so it stays findable by title.
						failures += 1;
						if (failures === 1)
							console.error(
								`NoteShelf: could not read ${doc.path} for search.`,
								error,
							);
					}
					const current = this.docs.get(doc.path);
					if (current && current.content === null) current.content = content;
				}),
			);
			await yieldToUi();
			// The index was rebuilt meanwhile; the next search schedules a fresh load.
			if (this.epoch !== epochAtStart) return;
		}
		if (failures > 1)
			console.error(`NoteShelf: ${failures} notes could not be read for search.`);
		if (this.epoch !== epochAtStart) return;
		// Notes created while loading may still lack content; mark ready only if none remain.
		this.contentReady = [...this.docs.values()].every((doc) => doc.content !== null);
		if (!this.contentReady) await this.loadContent();
	}

	private createDocument(file: TFile, cache?: CachedMetadata | null): SearchDocument {
		const metadata = cache ?? this.metadata.getFileCache(file);
		const tags = metadata ? (getAllTags(metadata) ?? []) : [];
		const existing = this.docs.get(file.path);
		return {
			path: file.path,
			title: file.basename.toLowerCase(),
			folder: parentPath(file.path).toLowerCase(),
			tags: [...new Set(tags.map((tag) => tag.replace(/^#/, '').toLowerCase()))],
			content: existing?.content ?? null,
			mtime: file.stat.mtime,
		};
	}
}
