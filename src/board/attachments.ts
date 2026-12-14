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
