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

	// Plugin-managed navigation data (never written into notes)
	pinnedPaths: string[];
	collectionColors: Record<string, AccentColor>;
	lastSelection: NavigationSelection;
	lastBrowsePath: string;
	collapsedSections: CollapsibleSection[];
}

/** Keys that hold user navigation data rather than preferences. */
export const USER_DATA_KEYS = ['pinnedPaths', 'collectionColors'] as const;
