/**
 * Converts Markdown into a single line of readable text for previews and
 * snippets. The output is plain text and is always inserted with textContent.
 */
export function markdownToPlainText(markdown: string): string {
	let text = markdown.replace(/^\uFEFF/, '');

	// Frontmatter block at the very top.
	text = text.replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/, '');
	// Comments.
	text = text.replace(/%%[\s\S]*?%%/g, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
	// Fenced code blocks: keep their content, drop the fences.
	text = text.replace(/^(```|~~~)[^\n]*$/gm, ' ');
	// Embeds such as ![[image.png]] and ![alt](url).
	text = text.replace(/!\[\[[^\]]*\]\]/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
	// Wiki links: [[target|alias]] -> alias, [[target#heading]] -> target heading.
	text = text.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2');
	text = text.replace(/\[\[([^\]]*)\]\]/g, (_match, target: string) =>
		target.replace(/#\^?/g, ' '),
	);
	// Markdown links: [label](url) -> label.
	text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
	// HTML tags.
	text = text.replace(/<\/?[a-zA-Z][^>]*>/g, ' ');
	// Line-level markers: headings, quotes, callouts, lists, tasks, rules, tables.
	text = text.replace(/^\s{0,3}>\s?\[![^\]]*\][+-]?/gm, ' ');
	text = text.replace(/^\s{0,3}(#{1,6}\s+|>+\s?)/gm, '');
	text = text.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX/-]\]\s+)?/gm, '');
	text = text.replace(/^\s*(?:[-*_]\s*){3,}$/gm, ' ');
	text = text.replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/gm, ' ');
	text = text.replace(/\|/g, ' ');
	// Inline emphasis, highlights, strikethrough, code.
	text = text.replace(/(\*\*|__|==|~~)(.+?)\1/g, '$2');
	text = text.replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2');
	text = text.replace(/`+([^`]*)`+/g, '$1');
	// Block references and footnote markers.
	text = text.replace(/\s\^[\w-]+$/gm, '');
	text = text.replace(/\[\^[^\]]+\]/g, '');

	return text.replace(/\s+/g, ' ').trim();
}

/**
 * Builds a short preview of a note. A leading heading that repeats the note
 * title is skipped, as Apple Notes uses the first line as the title.
 */
export function extractPreview(markdown: string, title: string, maxLength: number): string {
	let text = markdownToPlainText(markdown);
	const normalizedTitle = title.trim();
	if (
		normalizedTitle.length > 0 &&
		text.toLowerCase().startsWith(normalizedTitle.toLowerCase())
	) {
		text = text.slice(normalizedTitle.length).trim();
	}
	return truncate(text, maxLength);
}

export function truncate(text: string, maxLength: number): string {
	if (text.length <= maxLength) return text;
	const cut = text.slice(0, maxLength);
	const lastSpace = cut.lastIndexOf(' ');
	const base = lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut;
	return `${base.trimEnd()}…`;
}
