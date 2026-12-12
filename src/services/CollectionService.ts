import type { SettingsStore } from '../state/SettingsState';
import type { Collection } from '../types/Collection';
import type { AccentColor } from '../types/Settings';
import {
	isSameOrDescendant,
	lastSegment,
	parentPath,
	pathDepth,
	replacePathPrefix,
} from '../utils/path';
import type { VaultService } from './VaultService';

interface CollectionNode {
	path: string;
	name: string;
	parentPath: string;
	depth: number;
	noteCount: number;
	totalNoteCount: number;
	children: string[];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Folder tree with note counts, built from plain paths so it can be unit tested. */
export class CollectionIndex {
	private readonly nodes = new Map<string, CollectionNode>();
	private readonly rootChildren: string[] = [];

	constructor(folderPaths: Iterable<string>, notePaths: Iterable<string>) {
		for (const path of folderPaths) {
			if (path === '' || this.nodes.has(path)) continue;
			this.nodes.set(path, {
				path,
				name: lastSegment(path),
				parentPath: parentPath(path),
				depth: pathDepth(path),
				noteCount: 0,
				totalNoteCount: 0,
				children: [],
			});
		}
		for (const node of this.nodes.values()) {
			const parent = this.nodes.get(node.parentPath);
			if (parent) parent.children.push(node.path);
			else if (node.parentPath === '') this.rootChildren.push(node.path);
		}
		const byName = (a: string, b: string): number =>
			collator.compare(lastSegment(a), lastSegment(b));
		this.rootChildren.sort(byName);
		for (const node of this.nodes.values()) node.children.sort(byName);

		for (const notePath of notePaths) {
			let folder = parentPath(notePath);
			const direct = this.nodes.get(folder);
			if (direct) direct.noteCount += 1;
			while (folder !== '') {
				const node = this.nodes.get(folder);
				if (node) node.totalNoteCount += 1;
				folder = parentPath(folder);
			}
		}
	}

	get size(): number {
		return this.nodes.size;
	}

	has(path: string): boolean {
		return this.nodes.has(path);
	}

	get(path: string, color: AccentColor = 'default'): Collection | null {
		const node = this.nodes.get(path);
		if (!node) return null;
		return {
			path: node.path,
			name: node.name,
			parentPath: node.parentPath,
			depth: node.depth,
			noteCount: node.noteCount,
			totalNoteCount: node.totalNoteCount,
			childCount: node.children.length,
			color,
		};
	}

	/** Direct subfolder paths of `path` ('' for top-level collections), sorted by name. */
	childPaths(path: string): readonly string[] {
		if (path === '') return this.rootChildren;
		return this.nodes.get(path)?.children ?? [];
	}
}

/** Maps vault folders to collections and manages their accent colors. */
export class CollectionService {
	private index: CollectionIndex | null = null;

	constructor(
		private readonly vault: VaultService,
		private readonly settings: SettingsStore,
	) {}

	/** Marks the index stale. It is rebuilt the next time it is read. */
	invalidate(): void {
		this.index = null;
	}

	getIndex(): CollectionIndex {
		if (!this.index) {
			const folders = this.vault.getAllFolders().map((folder) => folder.path);
			const notes = this.vault.getMarkdownFiles().map((file) => file.path);
			this.index = new CollectionIndex(folders, notes);
		}
		return this.index;
	}

	get(path: string): Collection | null {
		return this.getIndex().get(path, this.getColor(path));
	}

	getChildren(path: string): Collection[] {
		const index = this.getIndex();
		return index.childPaths(path).flatMap((child) => {
			const collection = index.get(child, this.getColor(child));
			return collection ? [collection] : [];
		});
	}

	exists(path: string): boolean {
		return path === '' || this.getIndex().has(path);
	}

	getColor(path: string): AccentColor {
		return this.settings.value.collectionColors[path] ?? 'default';
	}

	setColor(path: string, color: AccentColor): void {
		const colors = { ...this.settings.value.collectionColors };
		if (color === 'default') delete colors[path];
		else colors[path] = color;
		this.settings.update({ collectionColors: colors });
	}

	/** Keeps colors attached to folders that were renamed or moved. */
	handleRename(oldPath: string, newPath: string): void {
		const colors = this.settings.value.collectionColors;
		let changed = false;
		const next: Record<string, AccentColor> = {};
		for (const [path, color] of Object.entries(colors)) {
			const renamed = replacePathPrefix(path, oldPath, newPath);
			if (renamed !== null) changed = true;
			next[renamed ?? path] = color;
		}
		if (changed) this.settings.update({ collectionColors: next });
	}

	handleDelete(deletedPath: string): void {
		const colors = this.settings.value.collectionColors;
		const next: Record<string, AccentColor> = {};
		let changed = false;
		for (const [path, color] of Object.entries(colors)) {
			if (isSameOrDescendant(path, deletedPath)) changed = true;
			else next[path] = color;
		}
		if (changed) this.settings.update({ collectionColors: next });
	}
}
