import { describe, expect, it } from 'vitest';
import { groupNotes, sortNotes, type SortableNote } from '../../src/services/NoteService';

const now = new Date(2026, 11, 12, 12).getTime();
const day = 24 * 60 * 60 * 1000;

function note(path: string, mtime: number, ctime = mtime): SortableNote {
	const basename = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');
	return { path, basename, stat: { mtime, ctime } };
}

const notes = [
	note('b.md', now - 2 * day, now - 10 * day),
	note('a.md', now, now - 1 * day),
	note('Note 10.md', now - 40 * day, now),
	note('Note 2.md', now - 3 * day, now - 3 * day),
];

describe('sortNotes', () => {
	it('sorts by modification time', () => {
		expect(sortNotes(notes, 'modified-desc').map((n) => n.path)).toEqual([
			'a.md',
			'b.md',
			'Note 2.md',
			'Note 10.md',
		]);
		expect(sortNotes(notes, 'modified-asc').map((n) => n.path)).toEqual([
			'Note 10.md',
			'Note 2.md',
			'b.md',
			'a.md',
		]);
	});

	it('sorts by creation time', () => {
		expect(sortNotes(notes, 'created-desc')[0]?.path).toBe('Note 10.md');
	});

	it('sorts titles naturally', () => {
		expect(sortNotes(notes, 'title-asc').map((n) => n.basename)).toEqual([
			'a',
			'b',
			'Note 2',
			'Note 10',
		]);
		expect(sortNotes(notes, 'title-desc').map((n) => n.basename)).toEqual([
			'Note 10',
			'Note 2',
			'b',
			'a',
		]);
	});

	it('does not mutate the input', () => {
		const copy = [...notes];
		sortNotes(notes, 'title-asc');
		expect(notes).toEqual(copy);
	});
});

describe('groupNotes', () => {
	it('puts pinned notes first and groups the rest by date', () => {
		const sorted = sortNotes(notes, 'modified-desc');
		const groups = groupNotes(sorted, {
			order: 'modified-desc',
			pinnedFirst: true,
			groupByDate: true,
			isPinned: (path) => path === 'Note 2.md',
			now,
		});
		expect(groups.map((g) => [g.label, g.items.map((n) => n.path)])).toEqual([
			['Pinned', ['Note 2.md']],
			['Today', ['a.md']],
			['Previous 7 days', ['b.md']],
			['November', ['Note 10.md']],
		]);
	});

	it('uses a single unlabeled group for title sorts', () => {
		const groups = groupNotes(sortNotes(notes, 'title-asc'), {
			order: 'title-asc',
			pinnedFirst: false,
			groupByDate: true,
			isPinned: () => false,
			now,
		});
		expect(groups).toHaveLength(1);
		expect(groups[0]?.label).toBeNull();
	});

	it('labels the remaining notes when only pinned grouping applies', () => {
		const groups = groupNotes(sortNotes(notes, 'title-asc'), {
			order: 'title-asc',
			pinnedFirst: true,
			groupByDate: false,
			isPinned: (path) => path === 'a.md',
			now,
		});
		expect(groups.map((g) => g.label)).toEqual(['Pinned', 'Notes']);
	});

	it('returns no groups for an empty list', () => {
		expect(
			groupNotes([], {
				order: 'modified-desc',
				pinnedFirst: true,
				groupByDate: true,
				isPinned: () => false,
			}),
		).toEqual([]);
	});
});
