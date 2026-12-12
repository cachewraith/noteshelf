import { validateLabels } from '../board/labels';
import { isValidPropertyName, validateColumns } from '../board/stages';
import { RECENT_LIMIT_MAX, RECENT_LIMIT_MIN } from '../constants';
import { createDefaultSettings, DEFAULT_BOARD_COLUMNS } from '../settings/defaults';
import { SMART_SECTION_IDS, type NavigationSelection } from '../types/Navigation';
import {
	ACCENT_COLORS,
	ACCENT_SOURCES,
	CARD_LAYOUTS,
	COLLAPSIBLE_SECTIONS,
	DEFAULT_SECTIONS,
	MOTION_PREFERENCES,
	OPEN_MODES,
	SEARCH_SCOPES,
	SORT_ORDERS,
	type AccentColor,
	type BoardConfig,
	type NoteShelfSettings,
} from '../types/Settings';
import { normalizeFolderPath } from './path';

export const MCP_PORT_MIN = 1024;
export const MCP_PORT_MAX = 65535;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
	return typeof value === 'string' && (allowed as readonly string[]).includes(value)
		? (value as T)
		: fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
	return Math.min(max, Math.max(min, Math.round(value)));
}

function folderPath(value: unknown, fallback: string): string {
	return typeof value === 'string' ? normalizeFolderPath(value) : fallback;
}

function notePath(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const normalized = normalizeFolderPath(value);
	return normalized.length > 0 ? normalized : null;
}

function validatePinnedPaths(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const seen = new Set<string>();
	for (const entry of value) {
		const path = notePath(entry);
		if (path !== null) seen.add(path);
	}
	return [...seen];
}

function validateColors(value: unknown): Record<string, AccentColor> {
	const result: Record<string, AccentColor> = {};
	if (!isRecord(value)) return result;
	for (const [key, color] of Object.entries(value)) {
		const path = notePath(key);
		const accent = oneOf(ACCENT_COLORS, color, 'default');
		if (path !== null && accent !== 'default') result[path] = accent;
	}
	return result;
}

export function validateSelection(value: unknown): NavigationSelection {
	if (isRecord(value)) {
		if (value.kind === 'smart') {
			return { kind: 'smart', id: oneOf(SMART_SECTION_IDS, value.id, 'all') };
		}
		if (value.kind === 'collection') {
			const path = notePath(value.path);
			if (path !== null) return { kind: 'collection', path };
		}
	}
	return { kind: 'smart', id: 'all' };
}

function validateCollapsed(value: unknown): NoteShelfSettings['collapsedSections'] {
	if (!Array.isArray(value)) return [];
	const valid = value.filter((entry): entry is NoteShelfSettings['collapsedSections'][number] =>
		(COLLAPSIBLE_SECTIONS as readonly unknown[]).includes(entry),
	);
	return [...new Set(valid)];
}

function validateColumnSetting(value: unknown, fallback: readonly string[]): string[] {
	if (!Array.isArray(value)) return [...fallback];
	const result = validateColumns(value);
	return result.ok ? result.columns : [...fallback];
}

function validateLabelSetting(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const result = validateLabels(value);
	return result.ok ? result.labels : [];
}

function validateBoards(value: unknown): Record<string, BoardConfig> {
	const result: Record<string, BoardConfig> = {};
	if (!isRecord(value)) return result;
	for (const [key, board] of Object.entries(value)) {
		const path = notePath(key);
		if (path === null || !isRecord(board)) continue;
		result[path] = {
			columns: validateColumnSetting(board.columns, DEFAULT_BOARD_COLUMNS),
			shareWithAi: bool(board.shareWithAi, false),
			aiLabels: validateLabelSetting(board.aiLabels),
		};
	}
	return result;
}

function propertyName(value: unknown, fallback: string): string {
	return typeof value === 'string' && isValidPropertyName(value) ? value.trim() : fallback;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/** A missing or malformed token becomes '', and a new one is generated when MCP starts. */
function token(value: unknown): string {
	return typeof value === 'string' && TOKEN_PATTERN.test(value) ? value : '';
}

/**
 * Turns anything loaded from disk into a complete, valid settings object.
 * Unknown keys are dropped and invalid values fall back to defaults.
 */
export function validateSettings(raw: unknown): NoteShelfSettings {
	const defaults = createDefaultSettings();
	if (!isRecord(raw)) return defaults;

	return {
		cardLayout: oneOf(CARD_LAYOUTS, raw.cardLayout, defaults.cardLayout),
		compactMode: bool(raw.compactMode, defaults.compactMode),
		showFolderCounts: bool(raw.showFolderCounts, defaults.showFolderCounts),
		showNotePreviews: bool(raw.showNotePreviews, defaults.showNotePreviews),
		showIcons: bool(raw.showIcons, defaults.showIcons),
		motion: oneOf(MOTION_PREFERENCES, raw.motion, defaults.motion),
		accentSource: oneOf(ACCENT_SOURCES, raw.accentSource, defaults.accentSource),
		groupByDate: bool(raw.groupByDate, defaults.groupByDate),

		defaultSection: oneOf(DEFAULT_SECTIONS, raw.defaultSection, defaults.defaultSection),
		defaultCollection: folderPath(raw.defaultCollection, defaults.defaultCollection),
		recentLimit: clampInt(
			raw.recentLimit,
			RECENT_LIMIT_MIN,
			RECENT_LIMIT_MAX,
			defaults.recentLimit,
		),
		sortOrder: oneOf(SORT_ORDERS, raw.sortOrder, defaults.sortOrder),
		includeSubfolderNotes: bool(raw.includeSubfolderNotes, defaults.includeSubfolderNotes),

		openMode: oneOf(OPEN_MODES, raw.openMode, defaults.openMode),
		confirmFolderDelete: bool(raw.confirmFolderDelete, defaults.confirmFolderDelete),
		showPinnedSection: bool(raw.showPinnedSection, defaults.showPinnedSection),
		showRecentlyEdited: bool(raw.showRecentlyEdited, defaults.showRecentlyEdited),
		showRecentlyCreated: bool(raw.showRecentlyCreated, defaults.showRecentlyCreated),

		searchContent: bool(raw.searchContent, defaults.searchContent),
		searchScope: oneOf(SEARCH_SCOPES, raw.searchScope, defaults.searchScope),

		pinnedPaths: validatePinnedPaths(raw.pinnedPaths),
		collectionColors: validateColors(raw.collectionColors),
		lastSelection: validateSelection(raw.lastSelection),
		lastBrowsePath: folderPath(raw.lastBrowsePath, defaults.lastBrowsePath),
		collapsedSections: validateCollapsed(raw.collapsedSections),

		statusProperty: propertyName(raw.statusProperty, defaults.statusProperty),
		defaultColumns: validateColumnSetting(raw.defaultColumns, defaults.defaultColumns),
		mcpEnabled: bool(raw.mcpEnabled, defaults.mcpEnabled),
		mcpPort: clampInt(raw.mcpPort, MCP_PORT_MIN, MCP_PORT_MAX, defaults.mcpPort),
		mcpToken: token(raw.mcpToken),
		mcpRequireApproval: bool(raw.mcpRequireApproval, defaults.mcpRequireApproval),
		boards: validateBoards(raw.boards),
	};
}

// Characters Obsidian rejects in file and folder names on at least one platform.
const FORBIDDEN_NAME_CHARS = /[\\/:*?"<>|]/;
// Characters that break wiki links; Obsidian warns about them.
const LINK_BREAKING_CHARS = /[#^[\]]/;

export type NameValidation = { ok: true; name: string } | { ok: false; reason: string };

/** Validates a single file or folder name typed by the user. */
export function validateItemName(input: string): NameValidation {
	const name = input.normalize('NFC').trim();
	if (name.length === 0) return { ok: false, reason: 'Enter a name.' };
	if (name === '.' || name === '..') return { ok: false, reason: 'This name is reserved.' };
	if (name.startsWith('.')) return { ok: false, reason: 'Names cannot start with a period.' };
	if (FORBIDDEN_NAME_CHARS.test(name)) {
		return { ok: false, reason: 'Names cannot contain \\ / : * ? " < > |' };
	}
	if (LINK_BREAKING_CHARS.test(name)) {
		return { ok: false, reason: 'Names cannot contain # ^ [ ] because they break links.' };
	}
	if (name.length > 200) return { ok: false, reason: 'This name is too long.' };
	return { ok: true, name };
}
