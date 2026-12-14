import { describe, expect, it } from 'vitest';
import { attachmentName, embedTarget, joinEmbeds, splitEmbeds } from '../../src/board/attachments';

describe('attachments', () => {
	it('names pasted images like Obsidian and makes names link-safe', () => {
		const now = new Date(2026, 11, 14, 9, 5, 7);
		expect(attachmentName({ name: 'image.png', type: 'image/png' }, now)).toBe(
			'Pasted image 20261214090507.png',
		);
		expect(attachmentName({ name: 'a#b[1].PDF', type: '' }, now)).toBe('a-b-1-.pdf');
	});

	it('finds whole-line embeds only', () => {
		expect(embedTarget('![[Pasted image 1.png]]')).toBe('Pasted image 1.png');
		expect(embedTarget('  ![[folder/a.png|200]] ')).toBe('folder/a.png');
		expect(embedTarget('![alt](img/my%20shot.png)')).toBe('img/my shot.png');
		expect(embedTarget('![x](https://example.com/a.png)')).toBeNull();
		expect(embedTarget('see ![[a.png]] here')).toBeNull();
		expect(embedTarget('[[a.png]]')).toBeNull();
	});

	it('splits embeds out of notes and joins them back', () => {
		const notes = 'First\n![[a.png]]\n\nSecond\n![[b.pdf]]';
		const { text, embeds } = splitEmbeds(notes);
		expect(text).toBe('First\n\nSecond');
		expect(embeds).toEqual(['![[a.png]]', '![[b.pdf]]']);
		expect(joinEmbeds(text, embeds)).toBe('First\n\nSecond\n![[a.png]]\n![[b.pdf]]');
		expect(joinEmbeds('', ['![[a.png]]'])).toBe('![[a.png]]');
	});
});
