import { ItemView, Platform, Scope, type TFile, type WorkspaceLeaf } from 'obsidian';
import { CollectionGrid } from '../components/CollectionGrid';
import {
	showCollectionMenu,
	showNoteMenu,
	showSortMenu,
	showViewOptionsMenu,
} from '../components/ContextMenu';
import type { EmptyStateOptions } from '../components/EmptyState';
import { createIconButton, Header } from '../components/Header';
import { NoteList, type NoteListModel } from '../components/NoteList';
import type { NoteRowData } from '../components/NoteListItem';
import { SearchBar } from '../components/SearchBar';
import { Section } from '../components/Section';
import { SMART_SECTION_META, SmartNavigation } from '../components/SmartNavigation';
import { NOTESHELF_ICON, PLUGIN_DISPLAY_NAME, VIEW_TYPE_NOTESHELF } from '../constants';
import type { NoteShelfContext } from '../context';
import { groupNotes } from '../services/NoteService';
import type { SearchOutcome } from '../services/SearchService';
import type { StateKey } from '../state/AppState';
import type { SettingsKey } from '../state/SettingsState';
import type { NavigationSelection } from '../types/Navigation';
import type { CollapsibleSection } from '../types/Settings';
import { ancestorPaths, lastSegment } from '../utils/path';

type Region = 'classes' | 'collections' | 'smart' | 'notes' | 'search';

/** Which parts of the view depend on which settings. Unlisted keys need no re-render. */
const SETTINGS_REGIONS: Partial<Record<SettingsKey, Region[]>> = {
	cardLayout: ['classes'],
	compactMode: ['classes'],
	showIcons: ['classes'],
	motion: ['classes'],
	accentSource: ['classes'],
	showFolderCounts: ['collections', 'smart'],
	showNotePreviews: ['notes'],
	groupByDate: ['notes'],
	sortOrder: ['notes'],
	recentLimit: ['smart', 'notes'],
	includeSubfolderNotes: ['collections', 'notes'],
	showPinnedSection: ['smart', 'notes'],
	showRecentlyEdited: ['smart'],
	showRecentlyCreated: ['smart'],
	pinnedPaths: ['smart', 'notes'],
	collectionColors: ['collections'],
	searchContent: ['search'],
};

function plural(count: number, singular: string, pluralForm: string): string {
	return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}

/** The NoteShelf sidebar: header, search, collections, smart lists and notes. */
export class NoteShelfView extends ItemView {
	private searchBar!: SearchBar;
	private collectionsSection!: Section;
	private grid!: CollectionGrid;
	private smartSection!: Section;
	private smartNav!: SmartNavigation;
	private notesSection!: Section;
	private notesCountEl!: HTMLElement;
	private sortButton!: HTMLElement;
	private noteList!: NoteList;
	private searchRun = 0;
	private pendingRegions = new Set<Region>();
	private frame: number | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly ctx: NoteShelfContext,
	) {
		super(leaf);
		this.navigation = false;
	}

	getViewType(): string {
		return VIEW_TYPE_NOTESHELF;
	}

	getDisplayText(): string {
		return PLUGIN_DISPLAY_NAME;
	}

	override getIcon(): string {
		return NOTESHELF_ICON;
	}

	override async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass('noteshelf-view');

		this.scope = new Scope(this.app.scope);
		this.scope.register(['Mod'], 'f', () => {
			this.focusSearch();
			return false;
		});

		new Header(root, {
			onNewNote: () => void this.ctx.actions.createNote(),
			onNewCollection: () => void this.ctx.actions.createCollection(),
			onViewOptions: (event) => showViewOptionsMenu(event, this.ctx.settingsStore),
		});

		this.searchBar = new SearchBar(root, this, {
			onQuery: (query) => this.ctx.state.set({ query }),
			onSubmit: () => {
				const file = this.noteList.firstFile();
				if (file) void this.ctx.actions.openNote(file);
			},
			onArrowDown: () => {
				this.noteList.focusFirst();
			},
			onScopeChange: (searchScope) => {
				this.ctx.state.set({ searchScope });
				this.ctx.settingsStore.update({ searchScope });
			},
		});

		const scrollEl = root.createDiv({ cls: 'noteshelf-scroll' });
		this.buildCollections(scrollEl);
		this.buildSmart(scrollEl);
		this.buildNotes(scrollEl);

		this.register(this.ctx.settingsStore.onChange((keys) => this.handleSettingsChange(keys)));
		this.register(this.ctx.state.onChange((keys) => this.handleStateChange(keys)));
		this.register(
			this.ctx.onDataChanged(() => this.schedule(['collections', 'smart', 'notes'])),
		);
		this.register(() => this.searchBar.destroy());

		this.searchBar.setValue(this.ctx.state.value.query);
		this.applyClasses();
		this.renderCollections();
		this.renderSmart();
		this.renderNotes();
	}

	override async onClose(): Promise<void> {
		if (this.frame !== null) window.cancelAnimationFrame(this.frame);
		this.frame = null;
		this.contentEl.empty();
	}

	/** Focuses the search field, used by the "Search notes" command and Mod+F. */
	focusSearch(): void {
		this.searchBar.focus();
	}

	private buildCollections(parent: HTMLElement): void {
		const collapsed = this.ctx.settingsStore.value.collapsedSections;
		this.collectionsSection = new Section(parent, {
			cls: 'noteshelf-collections',
			title: 'Collections',
			collapsible: true,
			onToggle: (isCollapsed) => this.persistCollapsed('collections', isCollapsed),
		});
		this.collectionsSection.setCollapsed(collapsed.includes('collections'));
		createIconButton(this.collectionsSection.actionsEl, 'plus', 'New collection', () => {
			void this.ctx.actions.createCollection();
		});
		this.grid = new CollectionGrid(this.collectionsSection.bodyEl, this, {
			onSelect: (path) => this.ctx.state.set({ selection: { kind: 'collection', path } }),
			onDrill: (path) => this.ctx.state.selectCollection(path, true),
			onNavigate: (path) => {
				if (path === '') this.ctx.state.set({ browsePath: '' });
				else this.ctx.state.selectCollection(path, true);
			},
			onContextMenu: (event, path) => {
				const collection = this.ctx.collections.get(path);
				if (collection) showCollectionMenu(event, collection, this.ctx.actions, this.app);
			},
			onCreate: (parentPath) => void this.ctx.actions.createCollection(parentPath),
		});
	}

	private buildSmart(parent: HTMLElement): void {
		this.smartSection = new Section(parent, {
			cls: 'noteshelf-smart',
			title: 'Library',
			collapsible: true,
			onToggle: (isCollapsed) => this.persistCollapsed('smart', isCollapsed),
		});
		this.smartSection.setCollapsed(
			this.ctx.settingsStore.value.collapsedSections.includes('smart'),
		);
		this.smartNav = new SmartNavigation(this.smartSection.bodyEl, this, (id) =>
			this.ctx.state.set({ selection: { kind: 'smart', id } }),
		);
	}

	private buildNotes(parent: HTMLElement): void {
		this.notesSection = new Section(parent, {
			cls: 'noteshelf-notes',
			title: 'Notes',
			collapsible: false,
		});
		this.notesCountEl = this.notesSection.headerEl.createSpan({ cls: 'noteshelf-notes-count' });
		this.notesSection.headerEl.insertBefore(this.notesCountEl, this.notesSection.actionsEl);
		this.sortButton = createIconButton(
			this.notesSection.actionsEl,
			'arrow-up-down',
			'Sort notes',
			(event) => showSortMenu(event, this.ctx.settingsStore),
		);
		createIconButton(this.notesSection.actionsEl, 'square-pen', 'New note', () => {
			void this.ctx.actions.createNote();
		});

		this.noteList = new NoteList(this.notesSection.bodyEl, this, parent, {
			summarize: (file) => this.ctx.notes.summarize(file),
			peekPreview: (file) => this.ctx.notes.peekPreview(file),
			loadPreview: (file) => this.ctx.notes.getPreview(file),
			loadSnippet: (file, query) => this.ctx.search.getSnippet(file, query),
			onOpen: (file, event) => void this.openNote(file, event),
			onContextMenu: (event, file) =>
				showNoteMenu(
					event,
					file,
					this.ctx.pins.isPinned(file.path),
					this.ctx.actions,
					this.app,
				),
			onExitTop: () => this.searchBar.focus(false),
		});
	}

	private async openNote(file: TFile, event: MouseEvent | KeyboardEvent): Promise<void> {
		await this.ctx.actions.openNote(file, event);
		// On phones the sidebar covers the editor, so get out of the way like the file explorer does.
		if (Platform.isPhone) this.app.workspace.leftSplit.collapse();
	}

	private persistCollapsed(section: CollapsibleSection, collapsed: boolean): void {
		const current = new Set(this.ctx.settingsStore.value.collapsedSections);
		if (collapsed) current.add(section);
		else current.delete(section);
		this.ctx.settingsStore.update({ collapsedSections: [...current] });
	}

	private handleSettingsChange(keys: ReadonlySet<SettingsKey>): void {
		const regions = new Set<Region>();
		for (const key of keys) SETTINGS_REGIONS[key]?.forEach((region) => regions.add(region));
		if (keys.has('collapsedSections')) {
			const collapsed = this.ctx.settingsStore.value.collapsedSections;
			this.collectionsSection.setCollapsed(collapsed.includes('collections'));
			this.smartSection.setCollapsed(collapsed.includes('smart'));
		}
		this.schedule([...regions]);
	}

	private handleStateChange(keys: ReadonlySet<StateKey>): void {
		const regions = new Set<Region>();
		if (keys.has('selection')) {
			for (const region of ['collections', 'smart', 'notes'] as const) regions.add(region);
		}
		if (keys.has('browsePath')) regions.add('collections');
		if (keys.has('query') || keys.has('searchScope')) regions.add('notes');
		if (keys.has('query')) {
			this.searchBar.setValue(this.ctx.state.value.query);
			regions.add('classes');
		}
		if (keys.has('activeFilePath'))
			this.noteList.setActive(this.ctx.state.value.activeFilePath);
		// Selection changes are rendered right away so clicks feel immediate.
		this.render(regions);
	}

	/** Coalesces several change notifications into one render per frame. */
	private schedule(regions: Region[]): void {
		if (regions.length === 0) return;
		regions.forEach((region) => this.pendingRegions.add(region));
		if (this.frame !== null) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = null;
			const pending = this.pendingRegions;
			this.pendingRegions = new Set();
			this.render(pending);
		});
	}

	private render(regions: ReadonlySet<Region>): void {
		if (regions.has('classes')) this.applyClasses();
		if (regions.has('collections')) this.renderCollections();
		if (regions.has('smart')) this.renderSmart();
		if (regions.has('notes') || regions.has('search')) this.renderNotes();
	}

	private isSearching(): boolean {
		return this.ctx.state.value.query.trim().length > 0;
	}

	private applyClasses(): void {
		const settings = this.ctx.settingsStore.value;
		const root = this.contentEl;
		root.toggleClass('is-compact', settings.compactMode);
		root.toggleClass('noteshelf-layout-list', settings.cardLayout === 'list');
		root.toggleClass('noteshelf-hide-icons', !settings.showIcons);
		root.toggleClass('noteshelf-reduce-motion', settings.motion === 'reduced');
		root.toggleClass('noteshelf-accent-theme', settings.accentSource === 'theme');
		root.toggleClass('is-searching', this.isSearching());
	}

	private renderCollections(): void {
		const { browsePath, selection } = this.ctx.state.value;
		if (!this.ctx.collections.exists(browsePath)) {
			this.ctx.state.handleDelete(browsePath, (path) => this.ctx.collections.exists(path));
			return;
		}
		const settings = this.ctx.settingsStore.value;
		this.grid.update({
			collections: this.ctx.collections.getChildren(browsePath),
			selectedPath: selection.kind === 'collection' ? selection.path : null,
			browsePath,
			crumbs: ancestorPaths(browsePath).map((path) => ({ path, name: lastSegment(path) })),
			showCounts: settings.showFolderCounts,
			includeSubfolders: settings.includeSubfolderNotes,
		});
	}

	private renderSmart(): void {
		const settings = this.ctx.settingsStore.value;
		const counts = this.ctx.notes.getSmartCounts();
		const { selection } = this.ctx.state.value;
		this.smartNav.update(
			[
				{ id: 'all', ...SMART_SECTION_META.all, count: counts.all, visible: true },
				{
					id: 'pinned',
					...SMART_SECTION_META.pinned,
					count: counts.pinned,
					visible: settings.showPinnedSection,
				},
				{
					id: 'recent',
					...SMART_SECTION_META.recent,
					count: counts.recent,
					visible: settings.showRecentlyEdited,
				},
				{
					id: 'created',
					...SMART_SECTION_META.created,
					count: counts.created,
					visible: settings.showRecentlyCreated,
				},
			],
			selection.kind === 'smart' ? selection.id : null,
			settings.showFolderCounts,
		);
	}

	private renderNotes(): void {
		this.updateSearchScope();
		if (this.isSearching()) void this.runSearch();
		else {
			this.searchRun += 1;
			this.searchBar.setStatus('');
			this.renderSelection();
		}
	}

	private updateSearchScope(): void {
		const { selection, searchScope } = this.ctx.state.value;
		const collection =
			selection.kind === 'collection' ? this.ctx.collections.get(selection.path) : null;
		this.searchBar.setScope({
			visible: this.isSearching() && collection !== null,
			scope: searchScope,
			collectionName: collection?.name ?? '',
		});
	}

	private selectionTitle(selection: NavigationSelection): string {
		if (selection.kind === 'smart') return SMART_SECTION_META[selection.id].label;
		return this.ctx.collections.get(selection.path)?.name ?? lastSegment(selection.path);
	}

	private renderSelection(): void {
		const { selection, activeFilePath } = this.ctx.state.value;
		if (selection.kind === 'collection' && !this.ctx.collections.exists(selection.path)) {
			this.ctx.state.handleDelete(selection.path, (path) =>
				this.ctx.collections.exists(path),
			);
			return;
		}
		const settings = this.ctx.settingsStore.value;
		const files = this.ctx.notes.getNotes(selection);
		const order = this.ctx.notes.effectiveSortOrder(selection);
		const isFixedOrder =
			selection.kind === 'smart' && (selection.id === 'recent' || selection.id === 'created');
		const pinnedFirst =
			settings.showPinnedSection &&
			(selection.kind === 'collection' ||
				(selection.kind === 'smart' && selection.id === 'all'));
		const groups = groupNotes(files, {
			order,
			pinnedFirst,
			groupByDate: settings.groupByDate,
			isPinned: (path) => this.ctx.pins.isPinned(path),
		}).map((group) => ({
			label: group.label,
			items: group.items.map((file): NoteRowData => ({
				file,
				titleRanges: [],
				contentMatch: false,
			})),
		}));

		this.notesSection.setTitle(this.selectionTitle(selection));
		this.notesCountEl.setText(plural(files.length, 'note', 'notes'));
		this.sortButton.toggleClass('noteshelf-hidden', isFixedOrder);

		const model: NoteListModel = {
			key:
				selection.kind === 'smart'
					? `smart:${selection.id}`
					: `collection:${selection.path}`,
			groups,
			activePath: activeFilePath,
			showPreviews: settings.showNotePreviews,
			showFolder: selection.kind === 'smart' || settings.includeSubfolderNotes,
			dateField: order.startsWith('created') ? 'ctime' : 'mtime',
			query: null,
			empty: this.emptyStateFor(selection),
		};
		this.noteList.update(model);
	}

	private emptyStateFor(selection: NavigationSelection): EmptyStateOptions {
		const newNote = (folder?: string): NonNullable<EmptyStateOptions['action']> => ({
			label: 'New note',
			onClick: () => void this.ctx.actions.createNote(folder),
		});
		if (selection.kind === 'collection') {
			const collection = this.ctx.collections.get(selection.path);
			const hiddenInSubfolders =
				collection !== null &&
				!this.ctx.settingsStore.value.includeSubfolderNotes &&
				collection.totalNoteCount > collection.noteCount;
			return {
				icon: 'file-text',
				title: 'No notes',
				message: hiddenInSubfolders
					? `“${collection.name}” has notes only in its subfolders. Open a subfolder, or turn on “Include notes from subfolders” in the view options.`
					: `“${collection?.name ?? lastSegment(selection.path)}” is empty.`,
				action: newNote(selection.path),
			};
		}
		switch (selection.id) {
			case 'all':
				return {
					icon: 'notebook',
					title: 'No notes yet',
					message: 'Your vault has no Markdown notes.',
					action: newNote(),
				};
			case 'pinned':
				return {
					icon: 'pin',
					title: 'No pinned notes',
					message: 'Right-click a note and choose Pin to keep it here.',
				};
			case 'recent':
				return {
					icon: 'clock',
					title: 'Nothing edited yet',
					message: 'Notes you edit will appear here.',
					action: newNote(),
				};
			case 'created':
				return {
					icon: 'calendar-plus',
					title: 'No new notes',
					message: 'Notes you create will appear here.',
					action: newNote(),
				};
		}
	}

	private async runSearch(): Promise<void> {
		const run = ++this.searchRun;
		const { query, searchScope, selection } = this.ctx.state.value;
		const folder =
			searchScope === 'collection' && selection.kind === 'collection' ? selection.path : null;

		const outcome = await this.ctx.search.search(query, { folder });
		if (!outcome || run !== this.searchRun) return;
		this.showResults(outcome, folder);
		if (outcome.complete) return;

		this.searchBar.setStatus('Searching note contents…');
		try {
			await this.ctx.search.ensureContent();
		} catch (error) {
			console.error('NoteShelf: could not index note contents.', error);
			if (run === this.searchRun)
				this.searchBar.setStatus('Note contents could not be searched.');
			return;
		}
		if (run !== this.searchRun) return;
		const full = await this.ctx.search.search(query, { folder });
		if (full && run === this.searchRun) this.showResults(full, folder);
	}

	private showResults(outcome: SearchOutcome, folder: string | null): void {
		const items = outcome.results.flatMap((result): NoteRowData[] => {
			const file = this.ctx.vault.getMarkdownFile(result.path);
			return file
				? [{ file, titleRanges: result.titleRanges, contentMatch: result.contentMatch }]
				: [];
		});
		const query = this.ctx.state.value.query.trim();
		this.notesSection.setTitle('Results');
		this.notesCountEl.setText(
			outcome.total > items.length
				? `${items.length.toLocaleString()} of ${plural(outcome.total, 'result', 'results')}`
				: plural(outcome.total, 'result', 'results'),
		);
		this.sortButton.addClass('noteshelf-hidden');
		this.searchBar.setStatus(outcome.complete ? '' : 'Searching note contents…');

		const scopeName =
			folder !== null ? (this.ctx.collections.get(folder)?.name ?? folder) : null;
		this.noteList.update({
			key: `search:${folder ?? ''}`,
			groups: [{ label: null, items }],
			activePath: this.ctx.state.value.activeFilePath,
			showPreviews: this.ctx.settingsStore.value.showNotePreviews,
			showFolder: true,
			dateField: 'mtime',
			query: outcome.query,
			empty: {
				icon: 'search-x',
				title: 'No results',
				message: scopeName
					? `No notes in “${scopeName}” match “${query}”.`
					: `No notes match “${query}”.`,
				...(scopeName
					? {
							action: {
								label: 'Search all notes',
								onClick: () => {
									this.ctx.state.set({ searchScope: 'vault' });
									this.ctx.settingsStore.update({ searchScope: 'vault' });
								},
							},
						}
					: {}),
			},
		});
	}
}
