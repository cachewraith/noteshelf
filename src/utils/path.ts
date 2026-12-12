/**
 * Path helpers for vault-relative paths. Paths use `/` separators and never start
 * or end with a slash. The vault root is represented by an empty string.
 */

/** Normalizes a vault-relative folder path. Returns '' for the vault root. */
export function normalizeFolderPath(path: string): string {
	const cleaned = path
		.normalize('NFC')
		.replace(/\u00A0|\u202F/g, ' ')
		.replace(/\\/g, '/')
		.split('/')
		.map((segment) => segment.trim())
		.filter((segment) => segment.length > 0 && segment !== '.')
		.join('/');
	return cleaned;
}

/** Returns the parent folder path, or '' for top-level items and the root. */
export function parentPath(path: string): string {
	const index = path.lastIndexOf('/');
	return index === -1 ? '' : path.slice(0, index);
}

/** Returns the last segment of a path. */
export function lastSegment(path: string): string {
	const index = path.lastIndexOf('/');
	return index === -1 ? path : path.slice(index + 1);
}

/** Joins a folder path and a child name. */
export function joinPath(folder: string, name: string): string {
	return folder === '' ? name : `${folder}/${name}`;
}

/** Number of segments in a folder path. The root has depth 0. */
export function pathDepth(path: string): number {
	return path === '' ? 0 : path.split('/').length;
}

/** True when `path` equals `ancestor` or is nested anywhere below it. */
export function isSameOrDescendant(path: string, ancestor: string): boolean {
	if (ancestor === '') return true;
	return path === ancestor || path.startsWith(`${ancestor}/`);
}

/**
 * Rewrites `path` when it equals or lives under `oldPrefix`.
 * Returns null when the path is unaffected.
 */
export function replacePathPrefix(
	path: string,
	oldPrefix: string,
	newPrefix: string,
): string | null {
	if (path === oldPrefix) return newPrefix;
	if (oldPrefix !== '' && path.startsWith(`${oldPrefix}/`)) {
		return joinPath(newPrefix, path.slice(oldPrefix.length + 1));
	}
	return null;
}

/** Lists the ancestors of a folder path from the top down, excluding the root. */
export function ancestorPaths(path: string): string[] {
	if (path === '') return [];
	const segments = path.split('/');
	return segments.map((_, index) => segments.slice(0, index + 1).join('/'));
}

/** Returns the lowercase file extension without the dot, or '' when absent. */
export function fileExtension(path: string): string {
	const name = lastSegment(path);
	const index = name.lastIndexOf('.');
	return index <= 0 ? '' : name.slice(index + 1).toLowerCase();
}
