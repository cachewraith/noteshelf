import { describe, expect, it } from 'vitest';
import { $, $$, card, click, key, noteTitles, openView, settle, setup, typeInto } from './harness';

const vault = {
	'Work/Budget review.md': '# Budget review\nNumbers for Q3',
	'Work/Planning.md': 'We discussed the budget in detail',
	'Home/Garden.md': 'Plant tomatoes',
	'Recipes/Soup.md': { content: '---\ntags: [cooking]\n---\nLeek soup' },
};

async function search(view: Awaited<ReturnType<typeof openView>>, query: string): Promise<void> {
	typeInto($(view, 'input.noteshelf-search-input') as HTMLInputElement, query);
	await settle(260);
	await settle(20);
}

describe('search', () => {
	it('finds notes by title and content, ranking title matches first', async () => {
		const view = await openView(await setup(vault));
		await search(view, 'budget');
		expect(view.contentEl.hasClass('is-searching')).toBe(true);
		expect(noteTitles(view)).toEqual(['Budget review', 'Planning']);
		expect($(view, '.noteshelf-notes-count').textContent).toBe('2 results');
	});

	it('highlights matches in titles and content snippets', async () => {
		const view = await openView(await setup(vault));
		await search(view, 'budget');
		const marks = $$(view, '.noteshelf-note mark.noteshelf-highlight').map((el) =>
			el.textContent?.toLowerCase(),
		);
		expect(marks).toContain('budget');
		const snippet = $(
			view,
			'.noteshelf-note[data-path="Work/Planning.md"] .noteshelf-note-preview',
		);
		expect(snippet.querySelector('mark')?.textContent).toBe('budget');
	});

	it('matches tags', async () => {
		const harness = await setup(vault);
		const soup = harness.app.vault.getFileByPath('Recipes/Soup.md');
		if (soup)
			harness.app.metadataCache.setCacheSilently(soup.path, {
				frontmatter: { tags: ['cooking'] },
			});
		harness.plugin.search.rebuild();
		const view = await openView(harness);
		await search(view, '#cooking');
		expect(noteTitles(view)).toEqual(['Soup']);
	});

	it('can search only the selected collection', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		click(card(view, 'Home'));
		await search(view, 'budget');
		const chips = $$(view, '.noteshelf-chip');
		expect(chips.map((chip) => chip.textContent)).toEqual(['All notes', 'In “Home”']);
		click(chips[1] as Element);
		await settle(40);
		expect(noteTitles(view)).toEqual([]);
		expect($(view, '.noteshelf-notes .noteshelf-empty-title').textContent).toBe('No results');
		click($(view, '.noteshelf-notes .noteshelf-empty-action'));
		await settle(40);
		expect(noteTitles(view)).toEqual(['Budget review', 'Planning']);
	});

	it('clears search with Escape and returns to the selection', async () => {
		const view = await openView(await setup(vault));
		await search(view, 'soup');
		expect(noteTitles(view)).toEqual(['Soup']);
		key($(view, 'input.noteshelf-search-input'), 'Escape');
		await settle(20);
		expect(view.contentEl.hasClass('is-searching')).toBe(false);
		expect(noteTitles(view)).toHaveLength(4);
	});

	it('supports keyboard navigation from the search field', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		await search(view, 'budget');
		const input = $(view, 'input.noteshelf-search-input');
		key(input, 'ArrowDown');
		expect(document.activeElement?.getAttribute('data-path')).toBe('Work/Budget review.md');
		key(document.activeElement as Element, 'ArrowDown');
		expect(document.activeElement?.getAttribute('data-path')).toBe('Work/Planning.md');
		key(document.activeElement as Element, 'Enter');
		await settle(20);
		expect(harness.app.workspace.getLeaf(false).openedFiles.map((f) => f.path)).toEqual([
			'Work/Planning.md',
		]);
		key(document.activeElement as Element, 'ArrowUp');
		key(document.activeElement as Element, 'ArrowUp');
		expect(document.activeElement).toBe(input);
	});

	it('opens the top result with Enter', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		await search(view, 'garden');
		key($(view, 'input.noteshelf-search-input'), 'Enter');
		await settle(20);
		expect(harness.app.workspace.getLeaf(false).openedFiles.map((f) => f.path)).toEqual([
			'Home/Garden.md',
		]);
	});

	it('reads note contents once and not on every keystroke', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		await search(view, 'tomato');
		const reads = harness.app.vault.readCount;
		await search(view, 'tomatoes');
		await search(view, 'plant');
		// Only previews for newly shown rows may be read; the index itself is not rebuilt.
		expect(harness.app.vault.readCount - reads).toBeLessThanOrEqual(2);
	});

	it('keeps the index current when notes change', async () => {
		const harness = await setup(vault);
		const view = await openView(harness);
		await search(view, 'zucchini');
		expect(noteTitles(view)).toEqual([]);
		const garden = harness.app.vault.getFileByPath('Home/Garden.md');
		if (garden) harness.app.metadataCache.setCache(garden, {}, 'Plant zucchini');
		await settle();
		await settle(20);
		expect(noteTitles(view)).toEqual(['Garden']);
	});

	it('ignores results from searches that were superseded', async () => {
		const harness = await setup(vault);
		const first = harness.plugin.search.search('budget', { folder: null });
		const second = harness.plugin.search.search('soup', { folder: null });
		expect(await first).toBeNull();
		expect((await second)?.results.map((r) => r.path)).toEqual(['Recipes/Soup.md']);
	});
});
