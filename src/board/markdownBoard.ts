/**
 * A board is one Markdown note. Level-2 headings are its stages, and the
 * checkbox items directly under a heading are its tasks:
 *
 *     ---
 *     noteshelf-board: true
 *     ---
 *
 *     ## To do
 *
 *     - [ ] Fix login #bug
 *     	Users cannot sign in after the update.
 *
 *     ## Done
 *
 *     - [x] Set up CI
 *
 * Indented lines under a task are its notes. Everything else in the note is
 * kept exactly as it is: every change edits only the lines of the task or
 * heading involved. These helpers are pure so they can be tested directly.
 */

export const BOARD_FRONTMATTER_KEY = 'noteshelf-board';

export interface BoardTask {
	/** Stable while the task's text is unchanged: a hash of the text, plus a counter for duplicates. */
	id: string;
	checked: boolean;
	/** The text after the checkbox, including any #labels. */
	text: string;
	/** The text without #labels. */
	title: string;
	/** Labels (#tags) in the text, without the `#`. */
	labels: string[];
	/** Indented lines under the task, with the indentation removed. */
	notes: string;
	/** Index of the task's stage. */
	column: number;
	/** First line of the task and the line after its last line. */
	start: number;
	end: number;
}

export interface BoardColumn {
	name: string;
	/** Line of the heading. */
	line: number;
	/** Line after the last line of the section. */
	end: number;
	tasks: BoardTask[];
}

export interface ParsedBoard {
	lines: string[];
	/** Line ending used by the note, kept when writing. */
	eol: '\n' | '\r\n';
	/** First line after the frontmatter. */
	bodyStart: number;
	columns: BoardColumn[];
}

const HEADING = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const ANY_HEADING = /^#{1,6}[ \t]/;
const TASK = /^[-*+] \[([ xX])\](?:[ \t]+(.*))?$/;
const FENCE = /^(```|~~~)/;
const LABEL = /(^|\s)#([\p{L}\p{N}_/-]+)/gu;

/** FNV-1a, which is fast, stable and good enough to tell task texts apart. */
function hash(text: string): string {
	let value = 0x811c9dc5;
	for (let i = 0; i < text.length; i += 1) {
		value ^= text.charCodeAt(i);
		value = Math.imul(value, 0x01000193);
	}
	return (value >>> 0).toString(36);
}

export function labelsIn(text: string): string[] {
	const labels: string[] = [];
	const seen = new Set<string>();
	for (const match of text.matchAll(LABEL)) {
		const label = match[2] ?? '';
		if (/^\d+$/.test(label) || seen.has(label.toLocaleLowerCase())) continue;
		seen.add(label.toLocaleLowerCase());
		labels.push(label);
	}
	return labels;
}

export function titleOf(text: string): string {
	const title = text.replace(LABEL, '$1').replace(/\s+/g, ' ').trim();
	return title.length > 0 ? title : text.trim();
}

function isIndented(line: string): boolean {
	return /^[ \t]/.test(line);
}

function dedent(lines: string[]): string {
	const indents = lines
		.filter((line) => line.trim().length > 0)
		.map((line) => /^[ \t]*/.exec(line)?.[0].length ?? 0);
	const cut = indents.length > 0 ? Math.min(...indents) : 0;
	return lines
		.map((line) => line.slice(Math.min(cut, line.length)))
		.join('\n')
		.trim();
}

function frontmatterEnd(lines: readonly string[]): number {
	if (lines[0]?.trim() !== '---') return 0;
	for (let i = 1; i < lines.length; i += 1) {
		const line = lines[i]?.trim();
		if (line === '---' || line === '...') return i + 1;
	}
	return 0;
}

export function parseBoard(content: string): ParsedBoard {
	const eol = content.includes('\r\n') ? '\r\n' : '\n';
	const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
	const bodyStart = frontmatterEnd(lines);
	const columns: BoardColumn[] = [];
	const counts = new Map<string, number>();
	let inFence = false;

	for (let i = bodyStart; i < lines.length; i += 1) {
		const line = lines[i] ?? '';
		if (FENCE.test(line.trim())) inFence = !inFence;
		if (inFence) continue;
		const heading = HEADING.exec(line);
		if (heading && !line.startsWith('###')) {
			const previous = columns[columns.length - 1];
			if (previous) previous.end = i;
			columns.push({ name: heading[1] ?? '', line: i, end: lines.length, tasks: [] });
			continue;
		}
		if (ANY_HEADING.test(line) && !line.startsWith('###')) {
			// A level-1 heading ends the board's current section.
			const previous = columns[columns.length - 1];
			if (previous && previous.end === lines.length) previous.end = i;
			continue;
		}
		const column = columns[columns.length - 1];
		const match = TASK.exec(line);
		if (!column || column.end !== lines.length || !match) continue;

		let end = i + 1;
		let last = i + 1;
		while (end < lines.length) {
			const next = lines[end] ?? '';
			if (next.trim().length === 0) {
				end += 1;
				continue;
			}
			if (!isIndented(next)) break;
			end += 1;
			last = end;
		}
		const text = (match[2] ?? '').trim();
		const key = hash(text);
		const count = (counts.get(key) ?? 0) + 1;
		counts.set(key, count);
		column.tasks.push({
			id: count === 1 ? `t${key}` : `t${key}-${count}`,
			checked: match[1] !== ' ',
			text,
			title: titleOf(text),
			labels: labelsIn(text),
			notes: dedent(lines.slice(i + 1, last)),
			column: columns.length - 1,
			start: i,
			end: last,
		});
		i = last - 1;
	}
	return { lines, eol, bodyStart, columns };
}

export function serialize(board: ParsedBoard): string {
	return board.lines.join(board.eol);
}

export function findTask(board: ParsedBoard, id: string): BoardTask | null {
	for (const column of board.columns) {
		const task = column.tasks.find((candidate) => candidate.id === id);
		if (task) return task;
	}
	return null;
}

/** True when a note's frontmatter marks it as a NoteShelf board. */
export function isBoardFrontmatter(frontmatter: Record<string, unknown> | undefined): boolean {
	const value = frontmatter?.[BOARD_FRONTMATTER_KEY];
	return value === true || value === 'true';
}

/** The content of a new, empty board. */
export function createBoardContent(columns: readonly string[]): string {
	const sections = columns.map((name) => `## ${name}\n`).join('\n');
	return `---\n${BOARD_FRONTMATTER_KEY}: true\n---\n\n${sections}`;
}

/** The Markdown lines of a task. Notes are indented with a tab under the checkbox. */
export function taskLines(task: { checked: boolean; text: string; notes?: string }): string[] {
	const text = task.text.replace(/\s*\r?\n\s*/g, ' ').trim();
	const notes = (task.notes ?? '').replace(/\r\n?/g, '\n').trim();
	return [
		`- [${task.checked ? 'x' : ' '}] ${text}`,
		...(notes.length > 0
			? notes.split('\n').map((line) => (line.length > 0 ? `\t${line}` : ''))
			: []),
	];
}

/** Builds a task's text from a title and labels. */
export function composeText(title: string, labels: readonly string[]): string {
	const clean = title.replace(/\s+/g, ' ').trim();
	const tags = labels.map((label) => `#${label}`).join(' ');
	return [clean, tags].filter((part) => part.length > 0).join(' ');
}

export class BoardEditError extends Error {}

/** Removes lines [start, end) and collapses the blank lines that would meet there. */
function removeLines(lines: string[], start: number, end: number): void {
	lines.splice(start, end - start);
	if (
		start > 0 &&
		(lines[start - 1] ?? '').trim() === '' &&
		(lines[start] ?? 'x').trim() === ''
	) {
		lines.splice(start, 1);
	}
}

function requireTask(board: ParsedBoard, id: string): BoardTask {
	const task = findTask(board, id);
	if (!task) {
		throw new BoardEditError(
			'The task was not found. It may have been changed or removed; reload the board.',
		);
	}
	return task;
}

function requireColumn(board: ParsedBoard, index: number): BoardColumn {
	const column = board.columns[index];
	if (!column) throw new BoardEditError('That stage does not exist.');
	return column;
}

/** Where a new task goes in a column: before `beforeId`, or after the column's last task. */
function insertionPoint(board: ParsedBoard, column: BoardColumn, beforeId?: string | null): number {
	if (beforeId) {
		const before = column.tasks.find((task) => task.id === beforeId);
		if (before) return before.start;
	}
	const last = column.tasks[column.tasks.length - 1];
	if (last) return last.end;
	// An empty column: right after the heading and one blank line.
	let point = column.line + 1;
	while (point < column.end && (board.lines[point] ?? '').trim().length === 0) point += 1;
	return Math.min(point, column.line + 2);
}

/** Inserts task lines, keeping a blank line between them and an adjacent heading. */
function insertLines(board: ParsedBoard, at: number, block: string[]): string {
	const lines = [...board.lines];
	const insert = [...block];
	if (HEADING.test(lines[at - 1] ?? '')) insert.unshift('');
	const next = lines[at];
	if (next !== undefined && ANY_HEADING.test(next)) insert.push('');
	lines.splice(at, 0, ...insert);
	return lines.join(board.eol);
}

export interface MoveOptions {
	/** Insert before this task; otherwise at the end of the stage. */
	beforeId?: string | null;
	/** Tick the checkbox in the last stage and clear it elsewhere. Default true. */
	syncDone?: boolean;
}

/** Moves a task to another stage (or another place in its stage). Returns the new content. */
export function moveTask(
	content: string,
	id: string,
	toColumn: number,
	options: MoveOptions = {},
): string {
	const board = parseBoard(content);
	const task = requireTask(board, id);
	requireColumn(board, toColumn);
	if (options.beforeId === id) return content;
	const block = board.lines.slice(task.start, task.end);
	const syncDone = options.syncDone ?? true;
	if (syncDone && block[0] !== undefined) {
		const done = toColumn === board.columns.length - 1;
		block[0] = block[0].replace(/^([-*+] \[)[ xX](\])/, `$1${done ? 'x' : ' '}$2`);
	}
	// Remove the task, then insert it into the re-parsed board.
	const without = [...board.lines];
	removeLines(without, task.start, task.end);
	const rest = parseBoard(without.join(board.eol));
	const target = requireColumn(rest, toColumn);
	return insertLines(rest, insertionPoint(rest, target, options.beforeId), block);
}

export function addTask(
	content: string,
	column: number,
	task: { text: string; notes?: string; checked?: boolean },
): string {
	const board = parseBoard(content);
	const target = requireColumn(board, column);
	if (task.text.trim().length === 0) throw new BoardEditError('Enter a task.');
	const checked = task.checked ?? column === board.columns.length - 1;
	return insertLines(board, insertionPoint(board, target), taskLines({ ...task, checked }));
}

export function updateTask(
	content: string,
	id: string,
	patch: { text?: string; notes?: string; checked?: boolean },
): string {
	const board = parseBoard(content);
	const task = requireTask(board, id);
	const text = patch.text ?? task.text;
	if (text.trim().length === 0) throw new BoardEditError('Enter a task.');
	const lines = [...board.lines];
	const original = lines.slice(task.start, task.end);
	const next = taskLines({
		checked: patch.checked ?? task.checked,
		text,
		notes: patch.notes ?? task.notes,
	});
	// Keep the original notes lines untouched when the notes did not change.
	if (patch.notes === undefined) next.splice(1, next.length - 1, ...original.slice(1));
	// Keep the original bullet character.
	const bullet = original[0]?.[0] ?? '-';
	next[0] = `${bullet}${next[0]?.slice(1) ?? ''}`;
	lines.splice(task.start, task.end - task.start, ...next);
	return lines.join(board.eol);
}

export function deleteTask(content: string, id: string): string {
	const board = parseBoard(content);
	const task = requireTask(board, id);
	const lines = [...board.lines];
	removeLines(lines, task.start, task.end);
	return lines.join(board.eol);
}

/** Appends a line to a task's notes. */
export function appendTaskNote(content: string, id: string, line: string): string {
	const board = parseBoard(content);
	const task = requireTask(board, id);
	const lines = [...board.lines];
	lines.splice(task.end, 0, `\t${line.replace(/\s*\r?\n\s*/g, ' ').trim()}`);
	return lines.join(board.eol);
}

function validStageName(name: string): string {
	const clean = name.replace(/\s+/g, ' ').trim();
	if (clean.length === 0) throw new BoardEditError('Enter a stage name.');
	if (clean.length > 60) throw new BoardEditError('Stage names can be at most 60 characters.');
	if (clean.startsWith('#')) throw new BoardEditError('Stage names cannot start with #.');
	return clean;
}

export function addColumn(content: string, name: string): string {
	const board = parseBoard(content);
	const clean = validStageName(name);
	if (
		board.columns.some(
			(column) => column.name.toLocaleLowerCase() === clean.toLocaleLowerCase(),
		)
	) {
		throw new BoardEditError(`“${clean}” already exists.`);
	}
	const lines = [...board.lines];
	while (lines.length > board.bodyStart && (lines[lines.length - 1] ?? '').trim() === '')
		lines.pop();
	lines.push('', `## ${clean}`, '');
	return lines.join(board.eol);
}

export function renameColumn(content: string, index: number, name: string): string {
	const board = parseBoard(content);
	const column = requireColumn(board, index);
	const clean = validStageName(name);
	if (
		board.columns.some(
			(other, i) =>
				i !== index && other.name.toLocaleLowerCase() === clean.toLocaleLowerCase(),
		)
	) {
		throw new BoardEditError(`“${clean}” already exists.`);
	}
	const lines = [...board.lines];
	lines[column.line] = `## ${clean}`;
	return lines.join(board.eol);
}

/** Removes an empty stage. Stages that still have tasks cannot be removed. */
export function deleteColumn(content: string, index: number): string {
	const board = parseBoard(content);
	const column = requireColumn(board, index);
	if (column.tasks.length > 0) {
		throw new BoardEditError(
			`“${column.name}” still has tasks. Move them to another stage first.`,
		);
	}
	const section = board.lines.slice(column.line + 1, column.end);
	if (section.some((line) => line.trim().length > 0)) {
		throw new BoardEditError(
			`“${column.name}” contains other text. Remove it in the Markdown view first.`,
		);
	}
	const lines = [...board.lines];
	lines.splice(column.line, column.end - column.line);
	return lines.join(board.eol);
}

/** Swaps a stage, with its tasks, with the neighbouring stage. */
export function moveColumn(content: string, index: number, offset: 1 | -1): string {
	const board = parseBoard(content);
	const first = requireColumn(board, Math.min(index, index + offset));
	const second = requireColumn(board, Math.max(index, index + offset));
	const trim = (block: string[]): string[] => {
		const copy = [...block];
		while (copy.length > 1 && (copy[copy.length - 1] ?? '').trim() === '') copy.pop();
		return copy;
	};
	const { lines } = board;
	const result = [
		...lines.slice(0, first.line),
		...trim(lines.slice(second.line, second.end)),
		'',
		...lines.slice(first.end, second.line),
		...trim(lines.slice(first.line, first.end)),
		'',
		...lines.slice(second.end),
	];
	// Avoid piling up blank lines where the sections met.
	const collapsed = result.filter(
		(line, i) =>
			!(line.trim() === '' && (result[i - 1] ?? 'x').trim() === '' && i > first.line),
	);
	return collapsed.join(board.eol);
}

/** Removes one note line from a task, as added by appendTaskNote. */
export function removeTaskNoteLine(content: string, id: string, line: string): string {
	const board = parseBoard(content);
	const task = requireTask(board, id);
	const target = `\t${line.replace(/\s*\r?\n\s*/g, ' ').trim()}`;
	for (let i = task.end - 1; i > task.start; i -= 1) {
		if (board.lines[i] === target) {
			const lines = [...board.lines];
			lines.splice(i, 1);
			return lines.join(board.eol);
		}
	}
	throw new BoardEditError('The note was changed or removed since it was added.');
}
