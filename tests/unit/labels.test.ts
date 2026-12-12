import { describe, expect, it } from 'vitest';
import {
	formatLabelList,
	matchesLabels,
	normalizeLabel,
	parseLabelList,
	validateLabels,
} from '../../src/board/labels';

describe('AI labels', () => {
	it('normalizes typed labels', () => {
		expect(normalizeLabel(' #ai ')).toBe('ai');
		expect(normalizeLabel('##ready/')).toBe('ready');
		expect(parseLabelList('#ai, ready  #AI,, team/backend')).toEqual({
			ok: true,
			labels: ['ai', 'ready', 'team/backend'],
		});
		expect(parseLabelList('')).toEqual({ ok: true, labels: [] });
		expect(formatLabelList(['ai', 'ready'])).toBe('#ai, #ready');
	});

	it('rejects values that are not tags', () => {
		expect(parseLabelList('no:good').ok).toBe(false);
		expect(parseLabelList('#123').ok).toBe(false);
		expect(validateLabels(Array.from({ length: 21 }, (_, i) => `t${i}`)).ok).toBe(false);
	});

	it('allows every task when no labels are set', () => {
		expect(matchesLabels([], [])).toBe(true);
		expect(matchesLabels(['anything'], [])).toBe(true);
	});

	it('matches any label, ignoring case and including nested tags', () => {
		expect(matchesLabels(['AI'], ['ai'])).toBe(true);
		expect(matchesLabels(['#ai/backend'], ['ai'])).toBe(true);
		expect(matchesLabels(['ready'], ['ai', 'ready'])).toBe(true);
		expect(matchesLabels(['aide'], ['ai'])).toBe(false);
		expect(matchesLabels(['ai'], ['ai/backend'])).toBe(false);
		expect(matchesLabels([], ['ai'])).toBe(false);
	});
});
