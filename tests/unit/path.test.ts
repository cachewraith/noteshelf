import { describe, expect, it } from 'vitest';
import {
	ancestorPaths,
	fileExtension,
	isSameOrDescendant,
	joinPath,
	lastSegment,
	normalizeFolderPath,
	parentPath,
	pathDepth,
	replacePathPrefix,
} from '../../src/utils/path';

describe('normalizeFolderPath', () => {
	it.each([
		['', ''],
		['/', ''],
		['Projects', 'Projects'],
		['/Projects/', 'Projects'],
		['Projects//Work', 'Projects/Work'],
		['Projects\\Work', 'Projects/Work'],
		['./Projects/./Work', 'Projects/Work'],
		[' Projects / Work ', 'Projects/Work'],
		['Notes Archive', 'Notes Archive'],
	])('normalizes %j to %j', (input, expected) => {
		expect(normalizeFolderPath(input)).toBe(expected);
	});

	it('normalizes Unicode to NFC so identical names compare equal', () => {
		const decomposed = 'Café';
		expect(normalizeFolderPath(decomposed)).toBe('Café');
	});
});

describe('nested path helpers', () => {
	it('finds parents, names and depth', () => {
		expect(parentPath('A/B/C')).toBe('A/B');
		expect(parentPath('A')).toBe('');
		expect(lastSegment('A/B/C.md')).toBe('C.md');
		expect(pathDepth('')).toBe(0);
		expect(pathDepth('A/B/C')).toBe(3);
		expect(joinPath('', 'A')).toBe('A');
		expect(joinPath('A/B', 'C')).toBe('A/B/C');
	});

	it('lists ancestors from the top down', () => {
		expect(ancestorPaths('')).toEqual([]);
		expect(ancestorPaths('A/B/C')).toEqual(['A', 'A/B', 'A/B/C']);
	});

	it('detects descendants without matching sibling prefixes', () => {
		expect(isSameOrDescendant('A/B', 'A')).toBe(true);
		expect(isSameOrDescendant('A', 'A')).toBe(true);
		expect(isSameOrDescendant('AB/C', 'A')).toBe(false);
		expect(isSameOrDescendant('anything', '')).toBe(true);
	});

	it('rewrites prefixes for renamed folders only', () => {
		expect(replacePathPrefix('A/B/note.md', 'A', 'Z')).toBe('Z/B/note.md');
		expect(replacePathPrefix('A', 'A', 'Z')).toBe('Z');
		expect(replacePathPrefix('AB/note.md', 'A', 'Z')).toBeNull();
		expect(replacePathPrefix('A/note.md', 'A', '')).toBe('note.md');
	});

	it('reads file extensions', () => {
		expect(fileExtension('img/photo.PNG')).toBe('png');
		expect(fileExtension('.hidden')).toBe('');
		expect(fileExtension('noext')).toBe('');
	});
});
