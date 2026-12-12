/** Lightweight description of a Markdown note used by lists and search. */
export interface NoteSummary {
	path: string;
	basename: string;
	/** Parent folder path; an empty string means the vault root. */
	folderPath: string;
	mtime: number;
	ctime: number;
	tags: string[];
	hasAttachments: boolean;
	pinned: boolean;
}

/** Character range inside a string, end exclusive. */
export interface TextRange {
	start: number;
	end: number;
}

export interface SearchResult {
	path: string;
	score: number;
	titleRanges: TextRange[];
	/** True when at least one term was found in the note body. */
	contentMatch: boolean;
}

export interface Snippet {
	text: string;
	ranges: TextRange[];
}
