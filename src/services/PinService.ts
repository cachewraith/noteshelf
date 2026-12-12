import type { SettingsStore } from '../state/SettingsState';
import { isSameOrDescendant, replacePathPrefix } from '../utils/path';

/**
 * Pinned notes, stored as vault paths in plugin settings. Note files are never
 * modified. Paths follow rename and move events. When a pinned note is deleted
 * its pin is kept in memory for the session, so restoring the file (for
 * example with undo or from a sync conflict) brings the pin back.
 */
export class PinService {
	private readonly removed = new Map<string, number>();

	constructor(private readonly settings: SettingsStore) {}

	getPinnedPaths(): readonly string[] {
		return this.settings.value.pinnedPaths;
	}

	isPinned(path: string): boolean {
		return this.settings.value.pinnedPaths.includes(path);
	}

	pin(path: string): void {
		if (this.isPinned(path)) return;
		this.removed.delete(path);
		this.settings.update({ pinnedPaths: [...this.settings.value.pinnedPaths, path] });
	}

	unpin(path: string): void {
		if (!this.isPinned(path)) return;
		this.settings.update({
			pinnedPaths: this.settings.value.pinnedPaths.filter((pinned) => pinned !== path),
		});
	}

	toggle(path: string): boolean {
		if (this.isPinned(path)) {
			this.unpin(path);
			return false;
		}
		this.pin(path);
		return true;
	}

	/** Follows a renamed or moved note, or every pin inside a renamed folder. */
	handleRename(oldPath: string, newPath: string): void {
		const current = this.settings.value.pinnedPaths;
		let changed = false;
		const next = current.map((path) => {
			const renamed = replacePathPrefix(path, oldPath, newPath);
			if (renamed === null) return path;
			changed = true;
			return renamed;
		});
		if (changed) this.settings.update({ pinnedPaths: [...new Set(next)] });
	}

	/** Drops pins for a deleted note or for notes inside a deleted folder. */
	handleDelete(deletedPath: string): void {
		const current = this.settings.value.pinnedPaths;
		const kept: string[] = [];
		current.forEach((path, index) => {
			if (isSameOrDescendant(path, deletedPath)) this.removed.set(path, index);
			else kept.push(path);
		});
		if (kept.length !== current.length) this.settings.update({ pinnedPaths: kept });
	}

	/** Restores a pin when a note reappears at a path that was pinned earlier this session. */
	handleCreate(path: string): void {
		const index = this.removed.get(path);
		if (index === undefined) return;
		this.removed.delete(path);
		if (this.isPinned(path)) return;
		const next = [...this.settings.value.pinnedPaths];
		next.splice(Math.min(index, next.length), 0, path);
		this.settings.update({ pinnedPaths: next });
	}
}
