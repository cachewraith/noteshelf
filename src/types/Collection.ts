import type { AccentColor } from './Settings';

/** A vault folder presented as a collection. The folder path is its identity. */
export interface Collection {
	/** Normalized vault-relative folder path, for example `Projects/Work`. */
	path: string;
	name: string;
	/** Parent folder path; an empty string means the vault root. */
	parentPath: string;
	depth: number;
	/** Markdown notes directly inside the folder. */
	noteCount: number;
	/** Markdown notes in the folder and all of its subfolders. */
	totalNoteCount: number;
	/** Number of direct subfolders. */
	childCount: number;
	color: AccentColor;
}
