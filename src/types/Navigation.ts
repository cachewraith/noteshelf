export const SMART_SECTION_IDS = ['all', 'recent', 'pinned', 'created'] as const;
export type SmartSectionId = (typeof SMART_SECTION_IDS)[number];

/** What the note list is currently showing. */
export type NavigationSelection =
	{ kind: 'smart'; id: SmartSectionId } | { kind: 'collection'; path: string };

export function isSameSelection(a: NavigationSelection, b: NavigationSelection): boolean {
	if (a.kind === 'smart' && b.kind === 'smart') return a.id === b.id;
	if (a.kind === 'collection' && b.kind === 'collection') return a.path === b.path;
	return false;
}
