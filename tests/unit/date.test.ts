import { describe, expect, it } from 'vitest';
import {
	calendarDaysBetween,
	dateGroupLabel,
	formatNoteDate,
	groupByDate,
} from '../../src/utils/date';

const now = new Date(2026, 11, 12, 15, 30).getTime();
const at = (days: number, hours = 10): number => {
	const date = new Date(2026, 11, 12 - days, hours, 5);
	return date.getTime();
};

describe('formatNoteDate', () => {
	it('shows a time for notes edited today', () => {
		expect(formatNoteDate(at(0), now, 'en-US')).toBe('10:05 AM');
	});

	it('shows Yesterday and weekdays for the last week', () => {
		expect(formatNoteDate(at(1), now, 'en-US')).toBe('Yesterday');
		expect(formatNoteDate(at(3), now, 'en-US')).toBe('Wednesday');
	});

	it('shows a short date for older notes', () => {
		expect(formatNoteDate(new Date(2025, 0, 5).getTime(), now, 'en-US')).toBe('1/5/2025');
	});

	it('returns an empty string for missing timestamps', () => {
		expect(formatNoteDate(0, now)).toBe('');
		expect(formatNoteDate(Number.NaN, now)).toBe('');
	});

	it('counts calendar days rather than 24-hour periods', () => {
		const lateYesterday = new Date(2026, 11, 11, 23, 59).getTime();
		const earlyToday = new Date(2026, 11, 12, 0, 1).getTime();
		expect(calendarDaysBetween(lateYesterday, earlyToday)).toBe(1);
	});
});

describe('date groups', () => {
	it('labels groups like Apple Notes', () => {
		expect(dateGroupLabel(at(0), now)).toBe('Today');
		expect(dateGroupLabel(at(1), now)).toBe('Yesterday');
		expect(dateGroupLabel(at(5), now)).toBe('Previous 7 days');
		expect(dateGroupLabel(at(20), now)).toBe('Previous 30 days');
		expect(dateGroupLabel(new Date(2026, 2, 3).getTime(), now, 'en-US')).toBe('March');
		expect(dateGroupLabel(new Date(2024, 2, 3).getTime(), now)).toBe('2024');
	});

	it('groups consecutive items of a sorted list', () => {
		const items = [at(0), at(0, 8), at(1), at(4), at(40)];
		const groups = groupByDate(items, (t) => t, now, 'en-US');
		expect(groups.map((g) => [g.label, g.items.length])).toEqual([
			['Today', 2],
			['Yesterday', 1],
			['Previous 7 days', 1],
			['November', 1],
		]);
	});
});
