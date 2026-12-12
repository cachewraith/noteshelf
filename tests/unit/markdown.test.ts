import { describe, expect, it } from 'vitest';
import { extractPreview, markdownToPlainText, truncate } from '../../src/utils/markdown';

describe('markdownToPlainText', () => {
	it('removes frontmatter, headings and list markers', () => {
		const md = '---\ntags: [a]\ntitle: X\n---\n# Heading\n- item one\n- [ ] task\n1. first';
		expect(markdownToPlainText(md)).toBe('Heading item one task first');
	});

	it('keeps link labels and drops embeds', () => {
		const md =
			'See [[Other note|the other]] and [[Plain]] and [site](https://x.y) ![[img.png]] ![alt](a.png)';
		expect(markdownToPlainText(md)).toBe('See the other and Plain and site');
	});

	it('strips emphasis, code, comments and HTML', () => {
		const md = '**bold** _it_ `code` ==mark== ~~gone~~ %%secret%% <b>tag</b> <!-- c -->';
		expect(markdownToPlainText(md)).toBe('bold it code mark gone tag');
	});

	it('drops callout markers and block ids', () => {
		expect(markdownToPlainText('> [!note] Title\n> body ^abc123')).toBe('Title body');
	});
});

describe('extractPreview', () => {
	it('skips a heading that repeats the title', () => {
		expect(extractPreview('# Groceries\nMilk and eggs', 'Groceries', 100)).toBe(
			'Milk and eggs',
		);
	});

	it('returns an empty preview for empty notes', () => {
		expect(extractPreview('', 'Empty', 100)).toBe('');
		expect(extractPreview('---\na: 1\n---\n', 'Empty', 100)).toBe('');
	});

	it('truncates at a word boundary with an ellipsis', () => {
		expect(truncate('one two three four five', 16)).toBe('one two three…');
		expect(truncate('short', 12)).toBe('short');
	});

	it('cuts inside a word rather than dropping most of the text', () => {
		expect(truncate('one two three four five', 12)).toBe('one two thre…');
		expect(truncate('abcdefghijklmnop', 8)).toBe('abcdefgh…');
	});
});
