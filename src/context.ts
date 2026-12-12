import type { App } from 'obsidian';
import type { NoteShelfActions } from './controllers/NoteShelfActions';
import type { CollectionService } from './services/CollectionService';
import type { NoteService } from './services/NoteService';
import type { PinService } from './services/PinService';
import type { SearchService } from './services/SearchService';
import type { VaultService } from './services/VaultService';
import type { AppState } from './state/AppState';
import type { SettingsStore } from './state/SettingsState';
import type { Unsubscribe } from './utils/emitter';

/** Services shared by the view, commands and settings tab. Implemented by the plugin. */
export interface NoteShelfContext {
	readonly app: App;
	readonly settingsStore: SettingsStore;
	readonly state: AppState;
	readonly vault: VaultService;
	readonly collections: CollectionService;
	readonly notes: NoteService;
	readonly pins: PinService;
	readonly search: SearchService;
	readonly actions: NoteShelfActions;
	/** Subscribes to coalesced vault changes that affect navigation. */
	onDataChanged(listener: () => void): Unsubscribe;
	/** Invalidates cached navigation data and refreshes open views. */
	refresh(): void;
	/** Drops the search index and preview cache. */
	rebuildSearchIndex(): void;
}
