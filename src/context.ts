import type { App, TFile, WorkspaceLeaf } from 'obsidian';
import type { ActivityLog } from './ai/ActivityLog';
import type { AiTaskService } from './ai/AiTaskService';
import type { McpController } from './mcp/McpController';
import type { BoardService } from './services/BoardService';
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
	readonly boards: BoardService;
	readonly ai: AiTaskService;
	readonly activity: ActivityLog;
	readonly mcp: McpController;
	/** Subscribes to coalesced vault changes that affect navigation. */
	onDataChanged(listener: () => void): Unsubscribe;
	/** Invalidates cached navigation data and refreshes open views. */
	refresh(): void;
	/** Drops the search index and preview cache. */
	rebuildSearchIndex(): void;
	/** Opens (or reveals) a board note as a board in the main area. */
	openBoard(path: string): Promise<void>;
	/** Creates an empty board note in a folder and opens it. */
	createBoard(folderPath?: string): Promise<void>;
	/** Shows a board in the Markdown editor in the same tab. */
	showBoardAsMarkdown(leaf: WorkspaceLeaf, file: TFile): void;
	/** Opens a board note in the editor in a new tab, at a line. */
	openBoardInEditor(file: TFile, line: number): Promise<void>;
	/** Marks a note as a board by adding the board property. */
	convertToBoard(file: TFile): Promise<void>;
	/** Opens the AI context panel in the right sidebar. */
	openAiPanel(): Promise<void>;
	/** Project of the board the user worked with last, shown in the AI panel. */
	getActiveBoard(): string | null;
	setActiveBoard(path: string | null): void;
	onActiveBoardChanged(listener: () => void): Unsubscribe;
}
