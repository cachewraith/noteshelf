import { Emitter, type Unsubscribe } from '../utils/emitter';
import { isSameOrDescendant, replacePathPrefix } from '../utils/path';

/** What is needed to reverse one AI change exactly. */
export type UndoRecord =
	| {
			kind: 'move';
			/** Path of the board note. */
			path: string;
			task: string;
			from: string;
			to: string;
			/** The task that followed it before the move, to put it back in place. */
			beforeId: string | null;
	  }
	| { kind: 'create'; path: string; task: string; notes: string }
	| { kind: 'note'; path: string; task: string; line: string };

export type ActivityState = 'applied' | 'undone' | 'declined' | 'failed';

export interface ActivityEntry {
	id: number;
	time: number;
	tool: string;
	/** One line describing the change, for example “Moved Fix login: To do → Review”. */
	summary: string;
	project: string | null;
	state: ActivityState;
	/** Present for applied changes until they are undone. */
	undo: UndoRecord | null;
	/** Why a change failed, was declined or could not be undone. */
	detail?: string;
}

export const ACTIVITY_LOG_LIMIT = 200;

/**
 * In-memory log of every change an AI client asked for during this session.
 * Paths follow renames and moves so entries stay undoable.
 */
export class ActivityLog {
	private entries: ActivityEntry[] = [];
	private nextId = 1;
	private readonly changes = new Emitter<void>();

	constructor(private readonly now: () => number = () => Date.now()) {}

	onChange(listener: () => void): Unsubscribe {
		return this.changes.on(listener);
	}

	/** Entries, newest first. */
	list(): readonly ActivityEntry[] {
		return this.entries;
	}

	get(id: number): ActivityEntry | null {
		return this.entries.find((entry) => entry.id === id) ?? null;
	}

	add(entry: Omit<ActivityEntry, 'id' | 'time'>): ActivityEntry {
		const created: ActivityEntry = { ...entry, id: this.nextId++, time: this.now() };
		this.entries = [created, ...this.entries].slice(0, ACTIVITY_LOG_LIMIT);
		this.changes.emit();
		return created;
	}

	update(id: number, patch: Partial<Pick<ActivityEntry, 'state' | 'undo' | 'detail'>>): void {
		const index = this.entries.findIndex((entry) => entry.id === id);
		const current = this.entries[index];
		if (!current) return;
		this.entries = this.entries.map((entry, i) =>
			i === index ? { ...current, ...patch } : entry,
		);
		this.changes.emit();
	}

	clear(): void {
		if (this.entries.length === 0) return;
		this.entries = [];
		this.changes.emit();
	}

	handleRename(oldPath: string, newPath: string): void {
		let changed = false;
		this.entries = this.entries.map((entry) => {
			const project =
				entry.project === null
					? null
					: (replacePathPrefix(entry.project, oldPath, newPath) ?? entry.project);
			const undoPath = entry.undo
				? replacePathPrefix(entry.undo.path, oldPath, newPath)
				: null;
			if (project === entry.project && undoPath === null) return entry;
			changed = true;
			return {
				...entry,
				project,
				undo:
					entry.undo && undoPath !== null
						? { ...entry.undo, path: undoPath }
						: entry.undo,
			};
		});
		if (changed) this.changes.emit();
	}

	/** A deleted note can no longer be undone; its entries keep their history only. */
	handleDelete(deletedPath: string): void {
		let changed = false;
		this.entries = this.entries.map((entry) => {
			if (!entry.undo || !isSameOrDescendant(entry.undo.path, deletedPath)) return entry;
			changed = true;
			return { ...entry, undo: null, detail: 'The note was deleted.' };
		});
		if (changed) this.changes.emit();
	}
}
