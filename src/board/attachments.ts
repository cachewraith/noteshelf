import type { App } from 'obsidian';

/** Characters that break wiki links or file names on some systems. */
const UNSAFE = /[\\/:*?"<>|#^[\]]/g;

function pad(value: number): string {
	return String(value).padStart(2, '0');
}

/**
 * A vault-safe file name for an attachment. Pasted images arrive as
 * `image.png`, so they get Obsidian's `Pasted image <timestamp>` name instead.
 */
export function attachmentName(file: { name: string; type: string }, now = new Date()): string {
	const dot = file.name.lastIndexOf('.');
	const typeExt = /^image\/([a-z0-9]+)/i.exec(file.type)?.[1]?.replace('jpeg', 'jpg') ?? '';
	const ext = (dot > 0 ? file.name.slice(dot + 1) : typeExt).toLowerCase() || 'bin';
	let base = (dot > 0 ? file.name.slice(0, dot) : file.name).replace(UNSAFE, '-').trim();
	if (base === '' || (base === 'image' && file.type.startsWith('image/'))) {
		const stamp =
			`${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
			`${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
		base = `Pasted image ${stamp}`;
	}
	return `${base}.${ext.replace(UNSAFE, '')}`;
}

/** True for files Obsidian shows inline when embedded. */
export function isImage(file: { name: string; type: string }): boolean {
	return (
		file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(file.name)
	);
}

/**
 * Saves files into the vault where Obsidian puts attachments for `sourcePath`
 * (respecting the user's attachment folder setting) and returns an embed
 * line for each, for example `![[Pasted image 20261214093000.png]]`.
 */
export async function saveAttachments(
	app: App,
	files: readonly File[],
	sourcePath: string,
): Promise<string[]> {
	const embeds: string[] = [];
	for (const file of files) {
		const path = await app.fileManager.getAvailablePathForAttachment(
			attachmentName(file),
			sourcePath,
		);
		const created = await app.vault.createBinary(path, await file.arrayBuffer());
		const link = app.fileManager.generateMarkdownLink(created, sourcePath);
		embeds.push(link.startsWith('!') ? link : `!${link}`);
	}
	return embeds;
}

const WIKI_EMBED = /^!\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/;
const MARKDOWN_EMBED = /^!\[[^\]]*\]\(<?([^)>]+)>?\)$/;

/** The link path of an embed line, for example `a.png` for `![[a.png|200]]`, or null. */
export function embedTarget(line: string): string | null {
	const trimmed = line.trim();
	const wiki = WIKI_EMBED.exec(trimmed);
	if (wiki) return (wiki[1] ?? '').trim();
	const markdown = MARKDOWN_EMBED.exec(trimmed);
	if (!markdown || /^[a-z][a-z0-9+.-]*:/i.test(markdown[1] ?? '')) return null;
	try {
		return decodeURI((markdown[1] ?? '').trim());
	} catch {
		return (markdown[1] ?? '').trim();
	}
}

/**
 * Splits a task's notes into its text and the lines that are only an embed,
 * so the dialog can show those as attachments. Joining `text` and `embeds`
 * with newlines gives the notes back, with the embeds at the end.
 */
export function splitEmbeds(notes: string): { text: string; embeds: string[] } {
	const text: string[] = [];
	const embeds: string[] = [];
	for (const line of notes.split('\n')) {
		if (embedTarget(line) !== null) embeds.push(line.trim());
		else text.push(line);
	}
	return { text: text.join('\n').trim(), embeds };
}

/** Notes from description text and embed lines. */
export function joinEmbeds(text: string, embeds: readonly string[]): string {
	return [text.trim(), ...embeds].filter((part) => part.length > 0).join('\n');
}
