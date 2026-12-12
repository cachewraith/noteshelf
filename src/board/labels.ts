/**
 * Labels are Obsidian tags. A board can list the labels an AI may work on;
 * tasks without one of them are hidden from AI clients.
 */

export const MAX_AI_LABELS = 20;
const LABEL = /^[\p{L}\p{N}_/-]+$/u;

/** Normalizes a typed label: drops a leading `#` and surrounding spaces. */
export function normalizeLabel(input: string): string {
	return input
		.normalize('NFC')
		.trim()
		.replace(/^#+/, '')
		.replace(/^\/+|\/+$/g, '');
}

export type LabelsValidation = { ok: true; labels: string[] } | { ok: false; reason: string };

export function validateLabels(input: readonly unknown[]): LabelsValidation {
	const labels: string[] = [];
	const seen = new Set<string>();
	for (const entry of input) {
		if (typeof entry !== 'string') continue;
		const label = normalizeLabel(entry);
		if (label.length === 0) continue;
		if (!LABEL.test(label) || /^\d+$/.test(label)) {
			return {
				ok: false,
				reason: `“${label}” is not a valid tag. Use letters, numbers, _, - and /.`,
			};
		}
		const key = label.toLocaleLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		labels.push(label);
	}
	if (labels.length > MAX_AI_LABELS) {
		return { ok: false, reason: `Use at most ${MAX_AI_LABELS} labels.` };
	}
	return { ok: true, labels };
}

/** Splits a comma- or space-separated list such as `#ai, ready`. */
export function parseLabelList(text: string): LabelsValidation {
	return validateLabels(text.split(/[,\s]+/));
}

export function formatLabelList(labels: readonly string[]): string {
	return labels.map((label) => `#${label}`).join(', ');
}

/**
 * True when a task may be worked on by AI. With no labels configured every
 * task qualifies. A label also matches its nested tags, as in Obsidian's
 * search: `ai` matches `#ai` and `#ai/backend`. Matching ignores case.
 */
export function matchesLabels(tags: readonly string[], labels: readonly string[]): boolean {
	if (labels.length === 0) return true;
	const wanted = labels.map((label) => label.toLocaleLowerCase());
	return tags.some((raw) => {
		const tag = normalizeLabel(raw).toLocaleLowerCase();
		return wanted.some((label) => tag === label || tag.startsWith(`${label}/`));
	});
}
