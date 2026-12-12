import type { NoteShelfSettings } from '../types/Settings';

export const DEFAULT_BOARD_COLUMNS: readonly string[] = Object.freeze([
	'Backlog',
	'To do',
	'In progress',
	'Review',
	'Done',
]);
export const DEFAULT_STATUS_PROPERTY = 'status';
/** Default port of the local MCP server. */
export const DEFAULT_MCP_PORT = 27185;

export const DEFAULT_SETTINGS: Readonly<NoteShelfSettings> = Object.freeze({
	cardLayout: 'grid',
	compactMode: false,
	showFolderCounts: true,
	showNotePreviews: true,
	showIcons: true,
	motion: 'system',
	accentSource: 'noteshelf',
	groupByDate: true,

	defaultSection: 'last',
	defaultCollection: '',
	recentLimit: 20,
	sortOrder: 'modified-desc',
	includeSubfolderNotes: false,

	openMode: 'active',
	confirmFolderDelete: true,
	showPinnedSection: true,
	showRecentlyEdited: true,
	showRecentlyCreated: true,

	searchContent: true,
	searchScope: 'vault',

	statusProperty: DEFAULT_STATUS_PROPERTY,
	defaultColumns: [...DEFAULT_BOARD_COLUMNS],

	mcpEnabled: false,
	mcpPort: DEFAULT_MCP_PORT,
	mcpToken: '',
	mcpRequireApproval: false,

	pinnedPaths: [],
	collectionColors: {},
	lastSelection: { kind: 'smart', id: 'all' },
	lastBrowsePath: '',
	collapsedSections: [],
	boards: {},
} satisfies NoteShelfSettings);

/** Returns a fresh, mutable copy of the defaults. */
export function createDefaultSettings(): NoteShelfSettings {
	return {
		...DEFAULT_SETTINGS,
		pinnedPaths: [],
		collectionColors: {},
		lastSelection: { kind: 'smart', id: 'all' },
		collapsedSections: [],
		defaultColumns: [...DEFAULT_BOARD_COLUMNS],
		boards: {},
	};
}
