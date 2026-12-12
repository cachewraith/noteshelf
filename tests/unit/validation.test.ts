import { describe, expect, it } from 'vitest';
import { createDefaultSettings, DEFAULT_SETTINGS } from '../../src/settings/defaults';
import { validateItemName, validateSettings } from '../../src/utils/validation';

describe('validateSettings', () => {
	it('returns defaults for missing or corrupt data', () => {
		expect(validateSettings(null)).toEqual(createDefaultSettings());
		expect(validateSettings('garbage')).toEqual(createDefaultSettings());
		expect(validateSettings([1, 2])).toEqual(createDefaultSettings());
	});

	it('keeps valid values and replaces invalid ones individually', () => {
		const result = validateSettings({
			cardLayout: 'list',
			compactMode: 'yes',
			sortOrder: 'random',
			recentLimit: 7,
			openMode: 'new-tab',
		});
		expect(result.cardLayout).toBe('list');
		expect(result.compactMode).toBe(DEFAULT_SETTINGS.compactMode);
		expect(result.sortOrder).toBe(DEFAULT_SETTINGS.sortOrder);
		expect(result.recentLimit).toBe(7);
		expect(result.openMode).toBe('new-tab');
	});

	it('clamps the recent limit', () => {
		expect(validateSettings({ recentLimit: 1 }).recentLimit).toBe(5);
		expect(validateSettings({ recentLimit: 5000 }).recentLimit).toBe(100);
		expect(validateSettings({ recentLimit: 12.6 }).recentLimit).toBe(13);
		expect(validateSettings({ recentLimit: Number.NaN }).recentLimit).toBe(
			DEFAULT_SETTINGS.recentLimit,
		);
	});

	it('cleans pinned paths and drops duplicates and non-strings', () => {
		const result = validateSettings({ pinnedPaths: ['a.md', '/a.md', 3, '', 'b/c.md'] });
		expect(result.pinnedPaths).toEqual(['a.md', 'b/c.md']);
	});

	it('keeps only known collection colors', () => {
		const result = validateSettings({
			collectionColors: { Work: 'blue', Home: 'chartreuse', '': 'red', Misc: 'default' },
		});
		expect(result.collectionColors).toEqual({ Work: 'blue' });
	});

	it('validates the remembered selection', () => {
		expect(
			validateSettings({ lastSelection: { kind: 'collection', path: '/Work/' } })
				.lastSelection,
		).toEqual({
			kind: 'collection',
			path: 'Work',
		});
		expect(
			validateSettings({ lastSelection: { kind: 'smart', id: 'nope' } }).lastSelection,
		).toEqual({
			kind: 'smart',
			id: 'all',
		});
		expect(
			validateSettings({ lastSelection: { kind: 'collection', path: '' } }).lastSelection,
		).toEqual({
			kind: 'smart',
			id: 'all',
		});
	});

	it('drops unknown keys', () => {
		const result = validateSettings({
			evil: '<script>',
			cardLayout: 'grid',
		}) as unknown as Record<string, unknown>;
		expect(result.evil).toBeUndefined();
	});
});

describe('validateItemName', () => {
	it.each(['Projects', 'Q3 plan', 'Café notes', 'a.b'])('accepts %j', (name) => {
		expect(validateItemName(name)).toEqual({ ok: true, name });
	});

	it('trims surrounding whitespace', () => {
		expect(validateItemName('  Work  ')).toEqual({ ok: true, name: 'Work' });
	});

	it.each([
		'',
		'   ',
		'.',
		'..',
		'.hidden',
		'a/b',
		'a\\b',
		'a:b',
		'what?',
		'x|y',
		'link#1',
		'a[b]',
		'x'.repeat(201),
	])('rejects %j', (name) => {
		expect(validateItemName(name).ok).toBe(false);
	});
});
