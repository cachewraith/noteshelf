import { Notice, Plugin, TFile, TFolder, type TAbstractFile, type WorkspaceLeaf } from 'obsidian';
import { NOTESHELF_ICON, VAULT_REFRESH_DELAY_MS, VIEW_TYPE_NOTESHELF } from './constants';
import type { NoteShelfContext } from './context';
import { NoteShelfActions } from './controllers/NoteShelfActions';
import { CollectionService } from './services/CollectionService';
import { NoteService } from './services/NoteService';
import { PinService } from './services/PinService';
import { SearchService } from './services/SearchService';
import { isMarkdownFile, VaultService } from './services/VaultService';
import { AppState, nearestExisting, type NavigationState } from './state/AppState';
import { SettingsStore } from './state/SettingsState';
import { NoteShelfSettingsTab } from './settings/NoteShelfSettingsTab';
import type { NavigationSelection } from './types/Navigation';
import type { NoteShelfSettings } from './types/Settings';
import { debounce } from './utils/debounce';
import { Emitter, type Unsubscribe } from './utils/emitter';
import { parentPath } from './utils/path';
import { NoteShelfView } from './views/NoteShelfView';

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

		this.registerView(VIEW_TYPE_NOTESHELF, (leaf) => new NoteShelfView(leaf, this));
		this.addRibbonIcon(NOTESHELF_ICON, 'Open NoteShelf', () => void this.activateView());
		this.registerCommands();
		this.addSettingTab(new NoteShelfSettingsTab(this.app, this));

		this.register(this.state.onChange((keys) => this.persistNavigation(keys)));
		this.register(this.settingsStore.onChange((keys) => this.handleSettingsChange(keys)));
		this.register(() => {
			this.notifyDataChanged.cancel();
			this.dataChanged.clear();
		});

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
				if (file instanceof TFolder) this.collections.handleDelete(file.path);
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
				if (file instanceof TFolder) this.collections.handleRename(oldPath, file.path);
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
	}
}
