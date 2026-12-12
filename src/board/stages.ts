/**
 * Pure helpers for board stages and the `status` frontmatter property.
 * Kept free of Obsidian imports so they can be unit tested directly.
 */

export const MAX_COLUMNS = 20;
export const MAX_COLUMN_NAME_LENGTH = 60;
const PROPERTY_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_ -]{0,63}$/u;

function stageKey(name: string): string {
	return name.normalize('NFC').trim().toLocaleLowerCase();
}

/**
 * Reads a stage name from a frontmatter value. Strings and numbers are used
 * as-is, a list uses its first entry, anything else counts as no status.
 */
export function parseStatus(value: unknown): string | null {
	if (Array.isArray(value)) return value.length > 0 ? parseStatus(value[0]) : null;
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	if (typeof value !== 'string') return null;
	const trimmed = value.normalize('NFC').trim();
	return trimmed.length > 0 ? trimmed : null;
}

/** Index of the stage matching `status` (case-insensitive), or -1. */
export function findStageIndex(columns: readonly string[], status: string | null): number {
	if (status === null) return -1;
	const key = stageKey(status);
	return columns.findIndex((column) => stageKey(column) === key);
}

/**
 * Column a task belongs in. Notes without a status, or with an unknown one,
 * go to the first column, as the board must show every note in the project.
 */
export function resolveColumnIndex(columns: readonly string[], status: string | null): number {
	return Math.max(0, findStageIndex(columns, status));
}

/** The canonical stage name for user or AI input, or null when no stage matches. */
export function matchStage(columns: readonly string[], input: string): string | null {
	const index = findStageIndex(columns, parseStatus(input));
	return index === -1 ? null : (columns[index] ?? null);
}

/** Stage `offset` steps away from `current` (1 = next, -1 = previous), or null at the ends. */
export function adjacentStage(
	columns: readonly string[],
	current: string | null,
	offset: 1 | -1,
): string | null {
	const index = resolveColumnIndex(columns, current) + offset;
	return index >= 0 && index < columns.length ? (columns[index] ?? null) : null;
}

export type ColumnsValidation = { ok: true; columns: string[] } | { ok: false; reason: string };

/** Cleans a list of stage names: trims them and rejects empty, duplicate or oversized lists. */
export function validateColumns(input: readonly unknown[]): ColumnsValidation {
	const columns: string[] = [];
	const seen = new Set<string>();
	for (const entry of input) {
		if (typeof entry !== 'string') continue;
		const name = entry.normalize('NFC').replace(/\s+/g, ' ').trim();
		if (name.length === 0) continue;
		if (name.length > MAX_COLUMN_NAME_LENGTH) {
			return {
				ok: false,
				reason: `Stage names can be at most ${MAX_COLUMN_NAME_LENGTH} characters.`,
			};
		}
		const key = stageKey(name);
		if (seen.has(key)) return { ok: false, reason: `“${name}” is listed twice.` };
		seen.add(key);
		columns.push(name);
	}
	if (columns.length === 0) return { ok: false, reason: 'Add at least one stage.' };
	if (columns.length > MAX_COLUMNS) {
		return { ok: false, reason: `A board can have at most ${MAX_COLUMNS} stages.` };
	}
	return { ok: true, columns };
}

/** Splits the comma-separated stage list typed in a prompt. */
export function parseColumnList(text: string): ColumnsValidation {
	return validateColumns(text.split(','));
}

export function formatColumnList(columns: readonly string[]): string {
	return columns.join(', ');
}

/** True for a usable frontmatter property name such as `status` or `Stage`. */
export function isValidPropertyName(name: string): boolean {
	return PROPERTY_NAME.test(name.trim());
}
