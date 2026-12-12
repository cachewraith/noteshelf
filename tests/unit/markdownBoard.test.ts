import { describe, expect, it } from 'vitest';
import {
	addColumn,
	addTask,
	appendTaskNote,
	composeText,
	createBoardContent,
	deleteColumn,
	deleteTask,
	isBoardFrontmatter,
	moveColumn,
	moveTask,
	parseBoard,
	renameColumn,
	updateTask,
} from '../../src/board/markdownBoard';

const sample = [
	'---',
	'noteshelf-board: true',
	'owner: sam',
	'---',
	'',
	'Intro text stays.',
	'',
	'## To do',
	'',
	'- [ ] Fix login #bug #frontend',
	'\tUsers cannot sign in.',
	'\t- check cookies',
	'- [ ] Write docs',
	'',
	'## In progress',
	'',
	'## Done',
	'',
	'- [x] Set up CI',
	'',
].join('\n');

const columns = (content: string) =>
	parseBoard(content).columns.map((c) => [
		c.name,
		c.tasks.map((t) => (t.checked ? `[x] ${t.text}` : t.text)),
	]);

const idOf = (content: string, text: string): string => {
	for (const column of parseBoard(content).columns) {
		const task = column.tasks.find((t) => t.text === text || t.title === text);
		if (task) return task.id;
	}
	throw new Error(`no task ${text}`);
};

describe('parseBoard', () => {
	it('reads stages, tasks, labels and notes', () => {
		const board = parseBoard(sample);
		expect(columns(sample)).toEqual([
			['To do', ['Fix login #bug #frontend', 'Write docs']],
			['In progress', []],
			['Done', ['[x] Set up CI']],
		]);
		const task = board.columns[0]?.tasks[0];
		expect(task).toMatchObject({
			title: 'Fix login',
			labels: ['bug', 'frontend'],
			notes: 'Users cannot sign in.\n- check cookies',
			start: 9,
			end: 12,
		});
	});

	it('gives tasks ids that survive moves and tells duplicates apart', () => {
		const dup = '## A\n\n- [ ] Same\n- [ ] Same\n';
		const [first, second] = parseBoard(dup).columns[0]?.tasks ?? [];
		expect(first?.id).not.toBe(second?.id);
		const id = idOf(sample, 'Write docs');
		expect(idOf(moveTask(sample, id, 2), 'Write docs')).toBe(id);
	});

	it('ignores headings and checkboxes inside code blocks, and deeper headings', () => {
		const content = '## A\n\n```\n## Not a stage\n- [ ] not a task\n```\n### Sub\n- [ ] Real\n';
		expect(columns(content)).toEqual([['A', ['Real']]]);
	});

	it('keeps Windows line endings', () => {
		const content = sample.replace(/\n/g, '\r\n');
		const moved = moveTask(content, idOf(content, 'Write docs'), 1);
		expect(moved.includes('\r\n')).toBe(true);
		expect(/[^\r]\n/.test(moved)).toBe(false);
	});

	it('recognizes board frontmatter', () => {
		expect(isBoardFrontmatter({ 'noteshelf-board': true })).toBe(true);
		expect(isBoardFrontmatter({ 'noteshelf-board': 'true' })).toBe(true);
		expect(isBoardFrontmatter({})).toBe(false);
		expect(isBoardFrontmatter(undefined)).toBe(false);
	});
});

describe('editing tasks', () => {
	it('moves a task with its notes and ticks it in the last stage', () => {
		const moved = moveTask(sample, idOf(sample, 'Fix login'), 2);
		expect(columns(moved)).toEqual([
			['To do', ['Write docs']],
			['In progress', []],
			['Done', ['[x] Set up CI', '[x] Fix login #bug #frontend']],
		]);
		expect(moved).toContain(
			'- [x] Fix login #bug #frontend\n\tUsers cannot sign in.\n\t- check cookies',
		);
		expect(
			moved.startsWith('---\nnoteshelf-board: true\nowner: sam\n---\n\nIntro text stays.'),
		).toBe(true);
		const back = moveTask(moved, idOf(moved, 'Fix login'), 0);
		expect(columns(back)[0]?.[1]).toEqual(['Write docs', 'Fix login #bug #frontend']);
	});

	it('moves into an empty stage with tidy blank lines', () => {
		const moved = moveTask(sample, idOf(sample, 'Write docs'), 1);
		expect(moved).toContain('## In progress\n\n- [ ] Write docs\n\n## Done');
	});

	it('reorders within a stage', () => {
		const moved = moveTask(sample, idOf(sample, 'Write docs'), 0, {
			beforeId: idOf(sample, 'Fix login'),
		});
		expect(columns(moved)[0]?.[1]).toEqual(['Write docs', 'Fix login #bug #frontend']);
	});

	it('adds, updates, appends to and deletes tasks', () => {
		let content = addTask(sample, 1, { text: 'Review PR #web', notes: 'Line one\nLine two' });
		expect(content).toContain(
			'## In progress\n\n- [ ] Review PR #web\n\tLine one\n\tLine two\n\n## Done',
		);
		const id = idOf(content, 'Review PR');
		content = updateTask(content, id, {
			text: composeText('Review the PR', ['web', 'urgent']),
			checked: true,
		});
		expect(content).toContain('- [x] Review the PR #web #urgent\n\tLine one\n\tLine two');
		const newId = idOf(content, 'Review the PR');
		content = appendTaskNote(content, newId, 'AI · done');
		expect(content).toContain('\tLine two\n\tAI · done');
		content = updateTask(content, newId, { notes: '' });
		expect(content).toContain('- [x] Review the PR #web #urgent\n\n## Done');
		content = deleteTask(content, newId);
		expect(columns(content)).toEqual(columns(sample));
		expect(() => addTask(sample, 0, { text: '  ' })).toThrow('Enter a task.');
		expect(() => updateTask(sample, 'tmissing', { checked: true })).toThrow('not found');
	});

	it('new tasks in the last stage start ticked', () => {
		expect(addTask(sample, 2, { text: 'Ship' })).toContain('- [x] Ship');
	});
});

describe('editing stages', () => {
	it('adds, renames, reorders and removes stages', () => {
		let content = addColumn(sample, 'Review');
		expect(columns(content).map((c) => c[0])).toEqual([
			'To do',
			'In progress',
			'Done',
			'Review',
		]);
		expect(() => addColumn(content, 'review')).toThrow('already exists');
		content = renameColumn(content, 3, 'QA');
		content = moveColumn(content, 3, -1);
		expect(columns(content).map((c) => c[0])).toEqual(['To do', 'In progress', 'QA', 'Done']);
		expect(columns(content)[3]?.[1]).toEqual(['[x] Set up CI']);
		content = moveColumn(content, 0, 1);
		expect(columns(content)).toEqual([
			['In progress', []],
			['To do', ['Fix login #bug #frontend', 'Write docs']],
			['QA', []],
			['Done', ['[x] Set up CI']],
		]);
		expect(content).toContain('- [ ] Fix login #bug #frontend\n\tUsers cannot sign in.');
		content = deleteColumn(content, 2);
		expect(columns(content).map((c) => c[0])).toEqual(['In progress', 'To do', 'Done']);
		expect(() => deleteColumn(content, 1)).toThrow('still has tasks');
		expect(content).not.toMatch(/\n\n\n/);
	});

	it('creates empty boards', () => {
		const content = createBoardContent(['To do', 'Done']);
		expect(content).toBe('---\nnoteshelf-board: true\n---\n\n## To do\n\n## Done\n');
		expect(columns(content)).toEqual([
			['To do', []],
			['Done', []],
		]);
		const added = addTask(content, 0, { text: 'First' });
		expect(added).toBe(
			'---\nnoteshelf-board: true\n---\n\n## To do\n\n- [ ] First\n\n## Done\n',
		);
	});
});
