export const VIEW_TYPE_NOTESHELF = 'noteshelf-sidebar';
export const PLUGIN_DISPLAY_NAME = 'NoteShelf';
export const NOTESHELF_ICON = 'library';
export const VIEW_TYPE_KANBAN = 'noteshelf-kanban';
export const VIEW_TYPE_AI_PANEL = 'noteshelf-ai-context';
export const BOARD_ICON = 'kanban';
export const AI_PANEL_ICON = 'bot';
/**
 * `source` NoteShelf passes when it fires Obsidian's `file-menu` event for its own menus, so
 * other plugins can add their items there and NoteShelf can skip adding its own twice.
 */
export const NOTESHELF_MENU_SOURCE = 'noteshelf';

/** Delay before persisting settings after a change. */
export const SETTINGS_SAVE_DELAY_MS = 600;
/** Delay used to coalesce bursts of vault events into one UI refresh. */
export const VAULT_REFRESH_DELAY_MS = 150;
/** Delay between the last keystroke and running a search. */
export const SEARCH_DEBOUNCE_MS = 160;

/** Number of note rows rendered per chunk in long lists. */
export const NOTE_LIST_CHUNK_SIZE = 120;
/** Maximum number of search results shown at once. */
export const SEARCH_RESULT_LIMIT = 200;
/** Maximum characters of note content kept per file in the search index. */
export const SEARCH_CONTENT_CAP = 200_000;
/** Files read per batch while building the content index. */
export const SEARCH_INDEX_BATCH_SIZE = 40;

export const PREVIEW_LENGTH = 140;
export const RECENT_LIMIT_MIN = 5;
export const RECENT_LIMIT_MAX = 100;

export const UNTITLED_NOTE_NAME = 'Untitled';
