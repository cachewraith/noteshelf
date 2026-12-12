const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(timestamp: number): number {
	const date = new Date(timestamp);
	date.setHours(0, 0, 0, 0);
	return date.getTime();
}

/** Whole calendar days between two timestamps (local time). */
export function calendarDaysBetween(earlier: number, later: number): number {
	return Math.round((startOfDay(later) - startOfDay(earlier)) / DAY_MS);
}

/**
 * Formats a note timestamp the way Apple Notes does: a time for today,
 * "Yesterday", a weekday within the last week, and a short date otherwise.
 */
export function formatNoteDate(
	timestamp: number,
	now: number = Date.now(),
	locale?: string,
): string {
	if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
	const days = calendarDaysBetween(timestamp, now);
	const date = new Date(timestamp);
	if (days <= 0) {
		return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
	}
	if (days === 1) return 'Yesterday';
	if (days < 7) return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date);
	return new Intl.DateTimeFormat(locale, {
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
	}).format(date);
}

/** Full date and time, used for tooltips. */
export function formatFullDate(timestamp: number, locale?: string): string {
	if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
	return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
		new Date(timestamp),
	);
}

/**
 * Returns the label of the date group a timestamp belongs to, mirroring the
 * Apple Notes list: Today, Yesterday, Previous 7 days, Previous 30 days,
 * then month names for the current year and years before that.
 */
export function dateGroupLabel(
	timestamp: number,
	now: number = Date.now(),
	locale?: string,
): string {
	const days = calendarDaysBetween(timestamp, now);
	if (days <= 0) return 'Today';
	if (days === 1) return 'Yesterday';
	if (days <= 7) return 'Previous 7 days';
	if (days <= 30) return 'Previous 30 days';
	const date = new Date(timestamp);
	if (date.getFullYear() === new Date(now).getFullYear()) {
		return new Intl.DateTimeFormat(locale, { month: 'long' }).format(date);
	}
	return String(date.getFullYear());
}

export interface DateGroup<T> {
	label: string;
	items: T[];
}

/** Splits an already-sorted list into consecutive date groups. */
export function groupByDate<T>(
	items: readonly T[],
	getTimestamp: (item: T) => number,
	now: number = Date.now(),
	locale?: string,
): DateGroup<T>[] {
	const groups: DateGroup<T>[] = [];
	for (const item of items) {
		const label = dateGroupLabel(getTimestamp(item), now, locale);
		const current = groups[groups.length - 1];
		if (current && current.label === label) current.items.push(item);
		else groups.push({ label, items: [item] });
	}
	return groups;
}
