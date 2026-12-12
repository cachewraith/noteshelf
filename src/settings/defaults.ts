import type { NoteShelfSettings } from '../types/Settings';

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

	pinnedPaths: [],
	collectionColors: {},
	lastSelection: { kind: 'smart', id: 'all' },
	lastBrowsePath: '',
	collapsedSections: [],
} satisfies NoteShelfSettings);

/** Returns a fresh, mutable copy of the defaults. */
export function createDefaultSettings(): NoteShelfSettings {
	return {
		...DEFAULT_SETTINGS,
		pinnedPaths: [],
		collectionColors: {},
		lastSelection: { kind: 'smart', id: 'all' },
		collapsedSections: [],
	};
}
