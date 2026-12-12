import type { NavigationSelection } from './Navigation';

export const CARD_LAYOUTS = ['grid', 'list'] as const;
export type CardLayout = (typeof CARD_LAYOUTS)[number];

export const MOTION_PREFERENCES = ['system', 'reduced'] as const;
export type MotionPreference = (typeof MOTION_PREFERENCES)[number];

export const ACCENT_SOURCES = ['noteshelf', 'theme'] as const;
export type AccentSource = (typeof ACCENT_SOURCES)[number];

export const SORT_ORDERS = [
	'modified-desc',
	'modified-asc',
	'created-desc',
	'created-asc',
	'title-asc',
	'title-desc',
] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export const OPEN_MODES = ['active', 'new-tab'] as const;
export type OpenMode = (typeof OPEN_MODES)[number];

export const SEARCH_SCOPES = ['vault', 'collection'] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

export const DEFAULT_SECTIONS = [
	'last',
	'all',
	'recent',
	'pinned',
	'created',
	'collection',
] as const;
export type DefaultSection = (typeof DEFAULT_SECTIONS)[number];

export const ACCENT_COLORS = [
	'default',
	'yellow',
	'orange',
	'red',
	'pink',
	'purple',
	'blue',
	'cyan',
	'green',
	'gray',
] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];

export const COLLAPSIBLE_SECTIONS = ['collections', 'smart'] as const;
export type CollapsibleSection = (typeof COLLAPSIBLE_SECTIONS)[number];

export const TASK_OPEN_MODES = ['popup', 'editor'] as const;
export type TaskOpenMode = (typeof TASK_OPEN_MODES)[number];

/** Per-board settings. The board note's path is the key in `boards`. */
export interface BoardConfig {
	/** When true, an MCP client may read and change this board. Off by default. */
	shareWithAi: boolean;
	/**
	 * Tags a task needs before an AI may see or change it. Empty means every
	 * task in a shared project is available to AI.
	 */
	aiLabels: string[];
}

export interface NoteShelfSettings {
	// Appearance
	cardLayout: CardLayout;
	compactMode: boolean;
	showFolderCounts: boolean;
	showNotePreviews: boolean;
	showIcons: boolean;
	motion: MotionPreference;
	accentSource: AccentSource;
	groupByDate: boolean;

	// Navigation
	defaultSection: DefaultSection;
	defaultCollection: string;
	recentLimit: number;
	sortOrder: SortOrder;
	includeSubfolderNotes: boolean;

	// Behavior
	openMode: OpenMode;
	confirmFolderDelete: boolean;
	showPinnedSection: boolean;
	showRecentlyEdited: boolean;
	showRecentlyCreated: boolean;

	// Search
	searchContent: boolean;
	searchScope: SearchScope;

	// Boards
	/** Stages given to a new board. */
	defaultColumns: string[];
	/** Clicking a task opens it in a popup, or in the note at the task's line. */
	taskOpenMode: TaskOpenMode;
	/** Show board notes as boards when they are opened. */
	openBoardsAsBoards: boolean;

	// AI assistant over MCP (desktop only, off by default)
	mcpEnabled: boolean;
	mcpPort: number;
	/** Per-vault bearer token required by the local MCP server. */
	mcpToken: string;
	/** Ask in Obsidian before applying each change an AI requests. */
	mcpRequireApproval: boolean;

	// Plugin-managed navigation data (never written into notes)
	pinnedPaths: string[];
	collectionColors: Record<string, AccentColor>;
	lastSelection: NavigationSelection;
	lastBrowsePath: string;
	collapsedSections: CollapsibleSection[];
	/** Settings per board note. */
	boards: Record<string, BoardConfig>;
}

/** Keys that hold user navigation data rather than preferences. */
export const USER_DATA_KEYS = ['pinnedPaths', 'collectionColors', 'boards', 'mcpToken'] as const;
