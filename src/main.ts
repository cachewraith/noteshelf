import {
	Notice,
	Platform,
	Plugin,
	TFile,
	TFolder,
	type TAbstractFile,
	type WorkspaceLeaf,
} from 'obsidian';
import { ActivityLog } from './ai/ActivityLog';
import { AiTaskService } from './ai/AiTaskService';
import {
	BOARD_ICON,
	NOTESHELF_ICON,
	VAULT_REFRESH_DELAY_MS,
	VIEW_TYPE_AI_PANEL,
	VIEW_TYPE_KANBAN,
	VIEW_TYPE_NOTESHELF,
} from './constants';
import type { NoteShelfContext } from './context';
import { NoteShelfActions } from './controllers/NoteShelfActions';
import { McpController } from './mcp/McpController';
import { ConfirmModal } from './modals/ConfirmModal';
import { BoardService } from './services/BoardService';
import { CollectionService } from './services/CollectionService';
import { NoteService } from './services/NoteService';
import { PinService } from './services/PinService';
import { SearchService } from './services/SearchService';
import { isMarkdownFile, UserFacingError, VaultService } from './services/VaultService';
import { AppState, nearestExisting, type NavigationState } from './state/AppState';
import { SettingsStore } from './state/SettingsState';
import { NoteShelfSettingsTab } from './settings/NoteShelfSettingsTab';
import type { NavigationSelection } from './types/Navigation';
import type { NoteShelfSettings } from './types/Settings';
import { debounce } from './utils/debounce';
import { Emitter, type Unsubscribe } from './utils/emitter';
import { isSameOrDescendant, parentPath, replacePathPrefix } from './utils/path';
import { AiPanelView } from './views/AiPanelView';
import { KanbanView } from './views/KanbanView';
import { NoteShelfView } from './views/NoteShelfView';

/** Settings that require the MCP server to start, stop or restart. */
const MCP_SETTINGS = ['mcpEnabled', 'mcpPort', 'mcpToken'] as const;

/** Picks the initial selection from the "Default section" preference. */
export function initialNavigation(
	settings: NoteShelfSettings,
): Pick<NavigationState, 'selection' | 'browsePath'> {
	switch (settings.defaultSection) {
		case 'last':
			return { selection: settings.lastSelection, browsePath: settings.lastBrowsePath };
		case 'collection':
			return settings.defaultCollection === ''
				? { selection: { kind: 'smart', id: 'all' }, browsePath: '' }
				: {
						selection: { kind: 'collection', path: settings.defaultCollection },
						browsePath: parentPath(settings.defaultCollection),
					};
		default:
			return { selection: { kind: 'smart', id: settings.defaultSection }, browsePath: '' };
	}
}

export default class NoteShelfPlugin extends Plugin implements NoteShelfContext {
	settingsStore!: SettingsStore;
	state!: AppState;
	vault!: VaultService;
	collections!: CollectionService;
	notes!: NoteService;
	pins!: PinService;
	search!: SearchService;
	actions!: NoteShelfActions;
	boards!: BoardService;
	activity!: ActivityLog;
	ai!: AiTaskService;
	mcp!: McpController;

	private activeBoard: string | null = null;
	private readonly activeBoardChanged = new Emitter<void>();
	private readonly dataChanged = new Emitter<void>();
	private readonly notifyDataChanged = debounce(
		() => this.dataChanged.emit(),
		VAULT_REFRESH_DELAY_MS,
	);

	override async onload(): Promise<void> {
		this.settingsStore = new SettingsStore({
			loadData: () => this.loadData(),
			saveData: (data) => this.saveData(data),
		});
		await this.settingsStore.load();

		this.vault = new VaultService(this.app);
		this.pins = new PinService(this.settingsStore);
		this.collections = new CollectionService(this.vault, this.settingsStore);
		this.notes = new NoteService(
			this.vault,
			this.app.metadataCache,
			this.pins,
			this.settingsStore,
		);
		this.search = new SearchService(this.vault, this.app.metadataCache, this.settingsStore);
		this.state = new AppState({
			...initialNavigation(this.settingsStore.value),
			query: '',
			searchScope: this.settingsStore.value.searchScope,
			activeFilePath: null,
		});
		this.actions = new NoteShelfActions(this);
		this.boards = new BoardService(this.vault, this.app.metadataCache, this.settingsStore);
		this.activity = new ActivityLog();
		this.ai = new AiTaskService({
			vault: this.vault,
			metadata: this.app.metadataCache,
			boards: this.boards,
			notes: this.notes,
			log: this.activity,
			requiresApproval: () => this.settingsStore.value.mcpRequireApproval,
			approve: ({ title, summary }) =>
				ConfirmModal.open(this.app, {
					title,
					message: summary,
					details: [
						`Requested by ${this.mcp.status.clientName ?? 'an AI client'} over MCP.`,
					],
					confirmText: 'Apply',
				}),
		});
		this.mcp = new McpController({
			settings: this.settingsStore,
			service: this.ai,
			version: this.manifest.version,
			isDesktop: Platform.isDesktopApp,
		});

		this.registerView(VIEW_TYPE_NOTESHELF, (leaf) => new NoteShelfView(leaf, this));
		this.registerView(VIEW_TYPE_KANBAN, (leaf) => new KanbanView(leaf, this));
		this.registerView(VIEW_TYPE_AI_PANEL, (leaf) => new AiPanelView(leaf, this));
		this.addRibbonIcon(NOTESHELF_ICON, 'Open NoteShelf', () => void this.activateView());
		this.registerCommands();
		this.addSettingTab(new NoteShelfSettingsTab(this.app, this));

		this.register(this.state.onChange((keys) => this.persistNavigation(keys)));
		this.register(this.settingsStore.onChange((keys) => this.handleSettingsChange(keys)));
		this.register(() => {
			this.notifyDataChanged.cancel();
			this.dataChanged.clear();
			this.activeBoardChanged.clear();
		});
		this.register(() => void this.mcp.stop());

		this.app.workspace.onLayoutReady(() => this.handleLayoutReady());
	}

	override onunload(): void {
		// Views are intentionally not detached so they reopen in place after an update.
		void this.settingsStore.flush();
	}

	/** Opens NoteShelf when the user enables the plugin for the first time. */
	override onUserEnable(): void {
		void this.activateView();
	}

	/** Called by Obsidian when data.json changed on disk, for example through sync. */
	override async onExternalSettingsChange(): Promise<void> {
		await this.settingsStore.reload();
	}

	onDataChanged(listener: () => void): Unsubscribe {
		return this.dataChanged.on(listener);
	}

	getActiveBoard(): string | null {
		return this.activeBoard;
	}

	setActiveBoard(path: string | null): void {
		if (path === this.activeBoard) return;
		this.activeBoard = path;
		this.activeBoardChanged.emit();
	}

	onActiveBoardChanged(listener: () => void): Unsubscribe {
		return this.activeBoardChanged.on(listener);
	}

	/**
	 * Opens a collection's board in the main area, reusing a tab that already
	 * shows it. Creates the board settings with the default stages if needed.
	 */
	async openBoard(path: string): Promise<void> {
		try {
			this.boards.ensureBoard(path);
		} catch (error) {
			if (error instanceof UserFacingError) new Notice(error.message);
			else throw error;
			return;
		}
		const { workspace } = this.app;
		const existing = workspace
			.getLeavesOfType(VIEW_TYPE_KANBAN)
			.find((leaf) => leaf.view instanceof KanbanView && leaf.view.projectPath === path);
		const leaf = existing ?? workspace.getLeaf('tab');
		if (!existing) {
			await leaf.setViewState({
				type: VIEW_TYPE_KANBAN,
				active: true,
				state: { project: path },
			});
		}
		await workspace.revealLeaf(leaf);
		this.setActiveBoard(path);
		// With AI access on, keep the context panel next to the board without taking focus.
		if (
			this.settingsStore.value.mcpEnabled &&
			workspace.getLeavesOfType(VIEW_TYPE_AI_PANEL).length === 0
		) {
			await workspace.ensureSideLeaf(VIEW_TYPE_AI_PANEL, 'right', {
				active: false,
				reveal: false,
			});
		}
	}

	async openAiPanel(): Promise<void> {
		const leaf = await this.app.workspace.ensureSideLeaf(VIEW_TYPE_AI_PANEL, 'right', {
			active: true,
			reveal: true,
		});
		await this.app.workspace.revealLeaf(leaf);
	}

	/** Board for the selected collection, or for the folder of the active note. */
	private boardTarget(): string | null {
		const { selection } = this.state.value;
		if (selection.kind === 'collection' && this.vault.folderExists(selection.path)) {
			return selection.path;
		}
		const file = this.app.workspace.getActiveFile();
		const folder = isMarkdownFile(file) ? parentPath(file.path) : '';
		return folder === '' ? null : folder;
	}

	refresh(): void {
		this.collections.invalidate();
		this.notifyDataChanged();
		this.notifyDataChanged.flush();
	}

	rebuildSearchIndex(): void {
		this.search.rebuild();
		this.notes.clearCache();
		this.refresh();
		new Notice('NoteShelf search index rebuilt.');
	}

	/**
	 * Reveals the NoteShelf view, reusing an existing one. A new view is only
	 * created when none exists, and always in the left sidebar.
	 */
	async activateView(): Promise<NoteShelfView | null> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE_NOTESHELF)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getLeftLeaf(false);
			if (!leaf) {
				new Notice('NoteShelf could not open a sidebar pane.');
				return null;
			}
			await leaf.setViewState({ type: VIEW_TYPE_NOTESHELF, active: true });
		}
		await workspace.revealLeaf(leaf);
		return leaf.view instanceof NoteShelfView ? leaf.view : null;
	}

	private registerCommands(): void {
		this.addCommand({
			id: 'open',
			name: 'Open',
			callback: () => void this.activateView(),
		});
		this.addCommand({
			id: 'create-note',
			name: 'Create note in selected collection',
			callback: () => void this.actions.createNote(),
		});
		this.addCommand({
			id: 'create-collection',
			name: 'Create collection',
			callback: () => void this.actions.createCollection(),
		});
		this.addCommand({
			id: 'search',
			name: 'Search notes',
			callback: () => void this.focusSearch(),
		});
		this.addCommand({
			id: 'refresh',
			name: 'Refresh navigation',
			callback: () => {
				this.refresh();
				new Notice('NoteShelf refreshed.', 2000);
			},
		});
		this.addCommand({
			id: 'toggle-compact-layout',
			name: 'Toggle compact layout',
			callback: () =>
				this.settingsStore.update({ compactMode: !this.settingsStore.value.compactMode }),
		});
		this.addCommand({
			id: 'open-board',
			name: 'Open board for selected collection',
			checkCallback: (checking) => {
				const target = this.boardTarget();
				if (target === null) return false;
				if (!checking) void this.openBoard(target);
				return true;
			},
		});
		this.addCommand({
			id: 'open-ai-panel',
			name: 'Open AI context panel',
			callback: () => void this.openAiPanel(),
		});
		this.addCommand({
			id: 'reveal-active-note',
			name: 'Show collection of current note',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!isMarkdownFile(file)) return false;
				if (!checking) void this.revealCollection(parentPath(file.path));
				return true;
			},
		});
	}

	private async focusSearch(): Promise<void> {
		const view = await this.activateView();
		view?.focusSearch();
	}

	/** Selects a folder (or All notes for the vault root) and shows NoteShelf. */
	async revealCollection(path: string): Promise<void> {
		if (path === '') this.state.set({ selection: { kind: 'smart', id: 'all' } });
		else this.state.selectCollection(path, false);
		await this.activateView();
	}

	private handleLayoutReady(): void {
		this.validateNavigation();
		this.state.set({ activeFilePath: this.app.workspace.getActiveFile()?.path ?? null });
		this.search.initialize();
		this.registerVaultEvents();
		this.dataChanged.emit();
		void this.mcp.sync();
	}

	/** Falls back gracefully when a remembered folder no longer exists. */
	private validateNavigation(): void {
		const exists = (path: string): boolean => this.vault.folderExists(path);
		const { selection, browsePath } = this.state.value;
		const patch: Partial<NavigationState> = {};
		if (selection.kind === 'collection' && !exists(selection.path)) {
			const fallback = nearestExisting(parentPath(selection.path), exists);
			const next: NavigationSelection =
				fallback === ''
					? { kind: 'smart', id: 'all' }
					: { kind: 'collection', path: fallback };
			patch.selection = next;
		}
		if (!exists(browsePath)) patch.browsePath = nearestExisting(browsePath, exists);
		this.state.set(patch);
	}

	/**
	 * Vault events are registered after the layout is ready so the initial
	 * vault load does not fire thousands of create events.
	 */
	private registerVaultEvents(): void {
		const { vault, metadataCache, workspace } = this.app;

		this.registerEvent(
			vault.on('create', (file) => {
				if (isMarkdownFile(file)) {
					this.search.handleCreate(file);
					this.pins.handleCreate(file.path);
				}
				this.onStructureChanged(file);
			}),
		);
		this.registerEvent(
			vault.on('delete', (file) => {
				this.pins.handleDelete(file.path);
				this.search.handleDelete(file.path);
				this.notes.forget(file.path);
				if (file instanceof TFolder) {
					this.collections.handleDelete(file.path);
					this.boards.handleDelete(file.path);
					if (
						this.activeBoard !== null &&
						isSameOrDescendant(this.activeBoard, file.path)
					)
						this.setActiveBoard(null);
				}
				this.activity.handleDelete(file.path);
				this.collections.invalidate();
				this.state.handleDelete(file.path, (path) => this.vault.folderExists(path));
				this.notifyDataChanged();
			}),
		);
		this.registerEvent(
			vault.on('rename', (file, oldPath) => {
				this.pins.handleRename(oldPath, file.path);
				this.search.handleRename(oldPath, file.path);
				this.notes.forget(oldPath);
				if (file instanceof TFolder) {
					this.collections.handleRename(oldPath, file.path);
					this.boards.handleRename(oldPath, file.path);
					if (this.activeBoard !== null) {
						const renamed = replacePathPrefix(this.activeBoard, oldPath, file.path);
						if (renamed !== null) this.setActiveBoard(renamed);
					}
				}
				this.activity.handleRename(oldPath, file.path);
				this.collections.invalidate();
				this.state.handleRename(oldPath, file.path);
				this.notifyDataChanged();
			}),
		);
		this.registerEvent(
			vault.on('modify', (file) => {
				if (isMarkdownFile(file)) this.notifyDataChanged();
			}),
		);
		this.registerEvent(
			metadataCache.on('changed', (file, data, cache) => {
				this.search.handleMetadataChange(file, data, cache);
				this.notes.storePreview(file, data);
				this.notifyDataChanged();
			}),
		);
		this.registerEvent(
			workspace.on('file-open', (file) =>
				this.state.set({ activeFilePath: file?.path ?? null }),
			),
		);
		this.registerEvent(
			workspace.on('file-menu', (menu, file) => {
				if (!(file instanceof TFolder) || file.isRoot()) return;
				menu.addItem((item) =>
					item
						.setTitle('Show in NoteShelf')
						.setIcon(NOTESHELF_ICON)
						.onClick(() => void this.revealCollection(file.path)),
				);
				menu.addItem((item) =>
					item
						.setTitle('Open as board')
						.setIcon(BOARD_ICON)
						.onClick(() => void this.openBoard(file.path)),
				);
			}),
		);
	}

	private onStructureChanged(file: TAbstractFile): void {
		if (file instanceof TFolder || (file instanceof TFile && file.extension === 'md')) {
			this.collections.invalidate();
			this.notifyDataChanged();
		}
	}

	private persistNavigation(keys: ReadonlySet<keyof NavigationState>): void {
		if (!keys.has('selection') && !keys.has('browsePath')) return;
		const { selection, browsePath } = this.state.value;
		this.settingsStore.update({ lastSelection: selection, lastBrowsePath: browsePath });
	}

	private handleSettingsChange(keys: ReadonlySet<keyof NoteShelfSettings>): void {
		if (keys.has('searchContent') && this.settingsStore.value.searchContent)
			this.search.rebuild();
		if (keys.has('searchScope'))
			this.state.set({ searchScope: this.settingsStore.value.searchScope });
		if (MCP_SETTINGS.some((key) => keys.has(key)) && this.app.workspace.layoutReady)
			void this.mcp.sync();
	}
}
