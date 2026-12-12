import type { TextRange } from '../types/Note';
import { markdownToPlainText } from './markdown';

/** Characters of context kept before the first match in a snippet. */
const SNIPPET_LEAD = 14;

export interface ParsedQuery {
	/** Lowercased free-text terms. */
	terms: string[];
	/** Lowercased tag terms without the leading `#`. */
	tags: string[];
	/** Lowercased free-text terms joined by single spaces. */
	phrase: string;
}

/** A note as seen by the search index. All text fields are lowercased. */
export interface SearchDocument {
	path: string;
	title: string;
	folder: string;
	tags: string[];
	/** Lowercased content, or null while not yet loaded. */
	content: string | null;
	mtime: number;
}

export function parseQuery(query: string): ParsedQuery {
	const terms: string[] = [];
	const tags: string[] = [];
	for (const raw of query.toLowerCase().split(/\s+/)) {
		if (raw.length === 0) continue;
		if (raw.startsWith('#') && raw.length > 1) tags.push(raw.slice(1));
		else if (raw !== '#') terms.push(raw);
	}
	return { terms, tags, phrase: terms.join(' ') };
}

export function isEmptyQuery(query: ParsedQuery): boolean {
	return query.terms.length === 0 && query.tags.length === 0;
}

function tagMatches(tag: string, term: string): boolean {
	return tag === term || tag.startsWith(term);
}

function countOccurrences(haystack: string, needle: string, limit: number): number {
	let count = 0;
	let index = haystack.indexOf(needle);
	while (index !== -1 && count < limit) {
		count += 1;
		index = haystack.indexOf(needle, index + needle.length);
	}
	return count;
}

function isWordStart(text: string, index: number): boolean {
	if (index === 0) return true;
	const previous = text.charAt(index - 1);
	return /[\s\-_./()[\]]/.test(previous);
}

/**
 * Scores a document against a query. Every term must match somewhere
 * (title, tags, folder path or content); otherwise the document is rejected.
 * Returns null for documents that do not match.
 */
export function scoreDocument(doc: SearchDocument, query: ParsedQuery): number | null {
	if (isEmptyQuery(query)) return null;
	let score = 0;

	for (const tag of query.tags) {
		if (!doc.tags.some((candidate) => tagMatches(candidate, tag))) return null;
		score += doc.tags.includes(tag) ? 24 : 18;
	}

	for (const term of query.terms) {
		const titleIndex = doc.title.indexOf(term);
		const inTags = doc.tags.some((tag) => tag.includes(term));
		const inFolder = doc.folder.includes(term);
		const inContent = doc.content !== null && doc.content.includes(term);
		if (titleIndex === -1 && !inTags && !inFolder && !inContent) return null;

		if (titleIndex !== -1) {
			score += 20;
			if (titleIndex === 0) score += 10;
			else if (isWordStart(doc.title, titleIndex)) score += 5;
		}
		if (inTags) score += 8;
		if (inFolder) score += 4;
		if (inContent && doc.content !== null) score += 2 + countOccurrences(doc.content, term, 5);
	}

	if (query.phrase.length > 0) {
		if (doc.title === query.phrase) score += 100;
		else if (doc.title.startsWith(query.phrase)) score += 50;
		else if (query.terms.length > 1 && doc.title.includes(query.phrase)) score += 25;
		else if (query.terms.length > 1 && doc.content?.includes(query.phrase)) score += 10;
	}
	return score;
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Finds case-insensitive matches of any term in `text`, merged and sorted. */
export function findMatchRanges(text: string, terms: readonly string[]): TextRange[] {
	const ranges: TextRange[] = [];
	for (const term of terms) {
		if (term.length === 0) continue;
		const pattern = new RegExp(escapeRegExp(term), 'giu');
		for (const match of text.matchAll(pattern)) {
			if (match.index === undefined || match[0].length === 0) continue;
			ranges.push({ start: match.index, end: match.index + match[0].length });
		}
	}
	return mergeRanges(ranges);
}

export function mergeRanges(ranges: readonly TextRange[]): TextRange[] {
	const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
	const merged: TextRange[] = [];
	for (const range of sorted) {
		const last = merged[merged.length - 1];
		if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
		else merged.push({ ...range });
	}
	return merged;
}

/**
 * Builds a snippet around the first match of any term in a note's content.
 * Returns null when no term appears in the readable text.
 */
export function buildSnippet(
	markdown: string,
	terms: readonly string[],
	maxLength: number,
): { text: string; ranges: TextRange[] } | null {
	if (terms.length === 0) return null;
	const plain = markdownToPlainText(markdown);
	const ranges = findMatchRanges(plain, terms);
	const first = ranges[0];
	if (!first) return null;

	// Keep the match near the start: sidebar rows show only the first few words.
	const lead = Math.min(SNIPPET_LEAD, Math.floor(maxLength * 0.3));
	let start = Math.max(0, first.start - lead);
	if (start > 0) {
		const space = plain.indexOf(' ', start);
		if (space !== -1 && space < first.start) start = space + 1;
	}
	const end = Math.min(plain.length, start + maxLength);
	const prefix = start > 0 ? '…' : '';
	const suffix = end < plain.length ? '…' : '';
	const text = `${prefix}${plain.slice(start, end)}${suffix}`;
	const offset = prefix.length - start;
	const visible = ranges
		.filter((range) => range.start >= start && range.end <= end)
		.map((range) => ({ start: range.start + offset, end: range.end + offset }));
	return { text, ranges: visible };
}
