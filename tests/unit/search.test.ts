import { describe, expect, it } from 'vitest';
import {
	buildSnippet,
	findMatchRanges,
	mergeRanges,
	parseQuery,
	scoreDocument,
	type SearchDocument,
} from '../../src/utils/search';

function doc(path: string, extra: Partial<SearchDocument> = {}): SearchDocument {
	const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');
	const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
	return {
		path,
		title: name.toLowerCase(),
		folder: folder.toLowerCase(),
		tags: [],
		content: null,
		mtime: 0,
		...extra,
	};
}

function rank(docs: SearchDocument[], query: string): string[] {
	const parsed = parseQuery(query);
	return docs
		.map((d) => ({ d, score: scoreDocument(d, parsed) }))
		.filter((r): r is { d: SearchDocument; score: number } => r.score !== null)
		.sort((a, b) => b.score - a.score)
		.map((r) => r.d.path);
}

describe('parseQuery', () => {
	it('splits terms and tags case-insensitively', () => {
		expect(parseQuery('  Meeting  #Work notes ')).toEqual({
			terms: ['meeting', 'notes'],
			tags: ['work'],
			phrase: 'meeting notes',
		});
		expect(parseQuery('#')).toEqual({ terms: [], tags: [], phrase: '' });
	});
});

describe('search matching', () => {
	it('is case-insensitive', () => {
		expect(scoreDocument(doc('Meeting Notes.md'), parseQuery('MEETING'))).not.toBeNull();
	});

	it('requires every term to match somewhere', () => {
		const d = doc('Meeting.md', { content: 'budget review' });
		expect(scoreDocument(d, parseQuery('meeting budget'))).not.toBeNull();
		expect(scoreDocument(d, parseQuery('meeting holiday'))).toBeNull();
	});

	it('matches content only once it is loaded', () => {
		expect(scoreDocument(doc('A.md'), parseQuery('budget'))).toBeNull();
		expect(
			scoreDocument(doc('A.md', { content: 'the budget' }), parseQuery('budget')),
		).not.toBeNull();
	});

	it('matches tags with # and tag prefixes', () => {
		const d = doc('A.md', { tags: ['project/alpha', 'work'] });
		expect(scoreDocument(d, parseQuery('#work'))).not.toBeNull();
		expect(scoreDocument(d, parseQuery('#project'))).not.toBeNull();
		expect(scoreDocument(d, parseQuery('#home'))).toBeNull();
		expect(scoreDocument(d, parseQuery('alpha'))).not.toBeNull();
	});

	it('matches folder names', () => {
		expect(scoreDocument(doc('Recipes/Soup.md'), parseQuery('recipes'))).not.toBeNull();
	});

	it('returns null for empty queries', () => {
		expect(scoreDocument(doc('A.md'), parseQuery('   '))).toBeNull();
	});
});

describe('search ranking', () => {
	const docs = [
		doc('Archive/Old plan.md', { content: 'plan plan plan' }),
		doc('Plan.md'),
		doc('Planning ideas.md'),
		doc('Weekly plan.md'),
		doc('Notes.md', { content: 'a plan for later' }),
	];

	it('ranks exact titles, then prefixes, then word matches, then content', () => {
		expect(rank(docs, 'plan')).toEqual([
			'Plan.md',
			'Planning ideas.md',
			'Archive/Old plan.md',
			'Weekly plan.md',
			'Notes.md',
		]);
	});

	it('prefers title phrase matches for multi-word queries', () => {
		const result = rank(
			[
				doc('Plan weekly.md', { content: 'weekly' }),
				doc('Weekly plan.md'),
				doc('X.md', { content: 'weekly plan' }),
			],
			'weekly plan',
		);
		expect(result[0]).toBe('Weekly plan.md');
	});
});

describe('highlighting', () => {
	it('finds and merges overlapping ranges', () => {
		expect(findMatchRanges('Meeting meet', ['meet', 'eeting'])).toEqual([
			{ start: 0, end: 7 },
			{ start: 8, end: 12 },
		]);
		expect(
			mergeRanges([
				{ start: 5, end: 8 },
				{ start: 0, end: 2 },
				{ start: 1, end: 3 },
			]),
		).toEqual([
			{ start: 0, end: 3 },
			{ start: 5, end: 8 },
		]);
	});

	it('treats regex characters in queries literally', () => {
		expect(findMatchRanges('cost (est.) $5', ['(est.)', '$5'])).toEqual([
			{ start: 5, end: 11 },
			{ start: 12, end: 14 },
		]);
	});

	it('builds a snippet around the first match from readable text', () => {
		const md = `# Title\n${'filler words '.repeat(20)}the **budget** review is here`;
		const snippet = buildSnippet(md, ['budget'], 60);
		expect(snippet).not.toBeNull();
		expect(snippet?.text.startsWith('…')).toBe(true);
		const range = snippet?.ranges[0];
		expect(range && snippet?.text.slice(range.start, range.end)).toBe('budget');
	});

	it('returns null when the term only appears in markup', () => {
		expect(buildSnippet('[label](https://budget.example)', ['budget'], 60)).toBeNull();
	});
});
