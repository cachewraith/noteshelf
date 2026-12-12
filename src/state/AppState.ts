import { isSameSelection, type NavigationSelection } from '../types/Navigation';
import type { SearchScope } from '../types/Settings';
import { Emitter, type Unsubscribe } from '../utils/emitter';
import { isSameOrDescendant, parentPath, replacePathPrefix } from '../utils/path';

export interface NavigationState {
	selection: NavigationSelection;
	/** Folder whose subfolders are shown as cards; '' is the vault root. */
	browsePath: string;
	query: string;
	searchScope: SearchScope;
	/** Path of the note open in the active editor, used to highlight it. */
	activeFilePath: string | null;
}

export type StateKey = keyof NavigationState;

/** Small observable store for navigation state shared by the view and commands. */
export class AppState {
	private state: NavigationState;
	private readonly changes = new Emitter<ReadonlySet<StateKey>>();

	constructor(initial: NavigationState) {
		this.state = { ...initial };
	}

	get value(): Readonly<NavigationState> {
		return this.state;
	}

	onChange(listener: (keys: ReadonlySet<StateKey>) => void): Unsubscribe {
		return this.changes.on(listener);
	}

	set(patch: Partial<NavigationState>): void {
		const changed = new Set<StateKey>();
		const next = { ...this.state };
		for (const key of Object.keys(patch) as StateKey[]) {
			const value = patch[key];
			if (value === undefined) continue;
			const same =
				key === 'selection'
					? isSameSelection(this.state.selection, value as NavigationSelection)
					: this.state[key] === value;
			if (!same) {
				Object.assign(next, { [key]: value });
				changed.add(key);
			}
		}
		if (changed.size === 0) return;
		this.state = next;
		this.changes.emit(changed);
	}

	/** Selects a collection and shows its siblings, or its subfolders when drilling in. */
	selectCollection(path: string, drillIn: boolean): void {
		this.set({
			selection: { kind: 'collection', path },
			browsePath: drillIn ? path : parentPath(path),
		});
	}

	/** Keeps references valid after a file or folder was renamed or moved. */
	handleRename(oldPath: string, newPath: string): void {
		const patch: Partial<NavigationState> = {};
		const { selection, browsePath, activeFilePath } = this.state;
		if (selection.kind === 'collection') {
			const renamed = replacePathPrefix(selection.path, oldPath, newPath);
			if (renamed !== null) patch.selection = { kind: 'collection', path: renamed };
		}
		const browse = replacePathPrefix(browsePath, oldPath, newPath);
		if (browse !== null) patch.browsePath = browse;
		if (activeFilePath !== null) {
			const active = replacePathPrefix(activeFilePath, oldPath, newPath);
			if (active !== null) patch.activeFilePath = active;
		}
		this.set(patch);
	}

	/**
	 * Moves selection and browsing back to the nearest folder that still exists
	 * after `deletedPath` was removed.
	 */
	handleDelete(deletedPath: string, folderExists: (path: string) => boolean): void {
		const patch: Partial<NavigationState> = {};
		const { selection, browsePath, activeFilePath } = this.state;
		if (selection.kind === 'collection' && isSameOrDescendant(selection.path, deletedPath)) {
			const fallback = nearestExisting(parentPath(deletedPath), folderExists);
			patch.selection =
				fallback === ''
					? { kind: 'smart', id: 'all' }
					: { kind: 'collection', path: fallback };
		}
		if (browsePath !== '' && isSameOrDescendant(browsePath, deletedPath)) {
			patch.browsePath = nearestExisting(parentPath(deletedPath), folderExists);
		}
		if (activeFilePath !== null && isSameOrDescendant(activeFilePath, deletedPath)) {
			patch.activeFilePath = null;
		}
		this.set(patch);
	}
}

export function nearestExisting(path: string, folderExists: (path: string) => boolean): string {
	let current = path;
	while (current !== '' && !folderExists(current)) current = parentPath(current);
	return current;
}
