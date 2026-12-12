import { describe, expect, it } from 'vitest';
import {
	adjacentStage,
	findStageIndex,
	isValidPropertyName,
	matchStage,
	parseColumnList,
	parseStatus,
	resolveColumnIndex,
	validateColumns,
} from '../../src/board/stages';

const columns = ['Backlog', 'To do', 'In progress', 'Review', 'Done'];

describe('parseStatus', () => {
	it('reads strings, numbers and the first entry of a list', () => {
		expect(parseStatus('  In progress ')).toBe('In progress');
		expect(parseStatus(3)).toBe('3');
		expect(parseStatus(['Review', 'Done'])).toBe('Review');
	});

	it('treats empty and unsupported values as no status', () => {
		for (const value of [undefined, null, '', '   ', [], {}, true, Number.NaN]) {
			expect(parseStatus(value)).toBeNull();
		}
	});
});

describe('stage matching', () => {
	it('matches stage names case-insensitively', () => {
		expect(findStageIndex(columns, 'in PROGRESS')).toBe(2);
		expect(matchStage(columns, ' done ')).toBe('Done');
		expect(matchStage(columns, 'Shipped')).toBeNull();
	});

	it('puts notes without a known status in the first column', () => {
		expect(resolveColumnIndex(columns, null)).toBe(0);
		expect(resolveColumnIndex(columns, 'Someday')).toBe(0);
		expect(resolveColumnIndex(columns, 'Review')).toBe(3);
	});

	it('finds the next and previous stage, stopping at the ends', () => {
		expect(adjacentStage(columns, 'To do', 1)).toBe('In progress');
		expect(adjacentStage(columns, 'To do', -1)).toBe('Backlog');
		expect(adjacentStage(columns, 'Done', 1)).toBeNull();
		expect(adjacentStage(columns, 'Backlog', -1)).toBeNull();
		// An unknown status counts as the first stage.
		expect(adjacentStage(columns, 'Someday', 1)).toBe('To do');
	});
});

describe('validateColumns', () => {
	it('trims names, collapses spaces and drops blanks', () => {
		expect(validateColumns([' Ideas ', '', 'In   progress', 3])).toEqual({
			ok: true,
			columns: ['Ideas', 'In progress'],
		});
		expect(parseColumnList('A, B ,,C')).toEqual({ ok: true, columns: ['A', 'B', 'C'] });
	});

	it('rejects empty, duplicate, oversized and overlong lists', () => {
		expect(validateColumns([])).toEqual({ ok: false, reason: 'Add at least one stage.' });
		expect(parseColumnList('Done, done')).toEqual({
			ok: false,
			reason: '“done” is listed twice.',
		});
		expect(validateColumns(Array.from({ length: 21 }, (_, i) => `S${i}`)).ok).toBe(false);
		expect(validateColumns(['x'.repeat(61)]).ok).toBe(false);
	});
});

describe('isValidPropertyName', () => {
	it('accepts ordinary property names only', () => {
		expect(isValidPropertyName('status')).toBe(true);
		expect(isValidPropertyName('Kanban stage')).toBe(true);
		expect(isValidPropertyName('')).toBe(false);
		expect(isValidPropertyName('a:b')).toBe(false);
		expect(isValidPropertyName('-x')).toBe(false);
	});
});
