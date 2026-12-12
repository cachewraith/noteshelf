import { describe, expect, it } from 'vitest';
import { CollectionIndex } from '../../src/services/CollectionService';

const folders = ['Work', 'Work/Clients', 'Work/Clients/Acme', 'Home', 'Archive 10', 'Archive 2'];
const notes = [
	'root.md',
	'Work/a.md',
	'Work/b.md',
	'Work/Clients/c.md',
	'Work/Clients/Acme/d.md',
	'Home/e.md',
];

describe('CollectionIndex', () => {
	const index = new CollectionIndex(folders, notes);

	it('lists top-level collections in natural order', () => {
		expect(index.childPaths('')).toEqual(['Archive 2', 'Archive 10', 'Home', 'Work']);
	});

	it('handles nested folders', () => {
		expect(index.childPaths('Work')).toEqual(['Work/Clients']);
		expect(index.childPaths('Work/Clients')).toEqual(['Work/Clients/Acme']);
		expect(index.childPaths('Work/Clients/Acme')).toEqual([]);
		expect(index.get('Work/Clients/Acme')).toMatchObject({
			name: 'Acme',
			parentPath: 'Work/Clients',
			depth: 3,
		});
	});

	it('counts direct and nested notes', () => {
		expect(index.get('Work')).toMatchObject({ noteCount: 2, totalNoteCount: 4, childCount: 1 });
		expect(index.get('Work/Clients')).toMatchObject({ noteCount: 1, totalNoteCount: 2 });
		expect(index.get('Archive 2')).toMatchObject({
			noteCount: 0,
			totalNoteCount: 0,
			childCount: 0,
		});
	});

	it('returns null and empty lists for unknown folders', () => {
		expect(index.get('Missing')).toBeNull();
		expect(index.childPaths('Missing')).toEqual([]);
		expect(index.has('Missing')).toBe(false);
	});

	it('attaches the requested accent color', () => {
		expect(index.get('Home', 'blue')?.color).toBe('blue');
	});

	it('handles an empty vault', () => {
		const empty = new CollectionIndex([], []);
		expect(empty.size).toBe(0);
		expect(empty.childPaths('')).toEqual([]);
	});
});
