import { Menu, TFile, TFolder, type App, type TAbstractFile } from 'obsidian';
import { NOTESHELF_MENU_SOURCE } from '../constants';
import type { NoteShelfActions } from '../controllers/NoteShelfActions';
import type { SettingsStore } from '../state/SettingsState';
import type { Collection } from '../types/Collection';
import type { SortOrder } from '../types/Settings';

export const SORT_LABELS: Record<SortOrder, string> = {
	'modified-desc': 'Date edited (newest first)',
	'modified-asc': 'Date edited (oldest first)',
	'created-desc': 'Date created (newest first)',
	'created-asc': 'Date created (oldest first)',
	'title-asc': 'Title (A to Z)',
	'title-desc': 'Title (Z to A)',
};

/** Opens a menu at the pointer, or below the focused element for keyboard events. */
export function showMenu(menu: Menu, event: MouseEvent | KeyboardEvent): void {
	if (event instanceof MouseEvent) {
		menu.showAtMouseEvent(event);
		return;
	}
	// Keyboard-invoked menus open below the focused row or card.
	const rect = activeDocument.activeElement?.getBoundingClientRect();
	menu.showAtPosition({ x: rect ? rect.left + 12 : 0, y: rect ? rect.bottom : 0 });
}

/**
 * Lets other plugins add their items, the way the file explorer does: Obsidian's `file-menu`
 * event, fired for NoteShelf's own menu. Shard Icons' "Change icon…" arrives this way, and so
 * does anything else a plugin adds to folder and note menus.
 */
export function addPluginItems(menu: Menu, app: App, file: TAbstractFile | null): void {
	if (!(file instanceof TFolder || file instanceof TFile)) return;
	app.workspace.trigger('file-menu', menu, file, NOTESHELF_MENU_SOURCE);
}

export function showCollectionMenu(
	event: MouseEvent | KeyboardEvent,
	collection: Collection,
	actions: NoteShelfActions,
	app: App,
): void {
	const { path } = collection;
	const menu = new Menu();
	menu.addItem((item) =>
		item
			.setTitle('Open collection')
			.setIcon('folder-open')
			.onClick(() => actions.openCollection(path)),
	);
	menu.addItem((item) =>
		item
			.setTitle('New board')
			.setIcon('kanban')
			.onClick(() => void actions.createBoard(path)),
	);
	menu.addItem((item) =>
		item
			.setTitle('New note in collection')
			.setIcon('square-pen')
			.onClick(() => void actions.createNote(path)),
	);
	menu.addItem((item) =>
		item
			.setTitle('New subfolder')
			.setIcon('folder-plus')
			.onClick(() => void actions.createCollection(path)),
	);
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Rename…')
			.setIcon('pencil')
			.onClick(() => void actions.renameCollection(path)),
	);
	menu.addItem((item) =>
		item
			.setTitle('Move to…')
			.setIcon('folder-input')
			.onClick(() => void actions.moveCollection(path)),
	);
	menu.addItem((item) =>
		item
			.setTitle('Change accent color…')
			.setIcon('palette')
			.onClick(() => void actions.changeCollectionColor(path)),
	);
	menu.addItem((item) =>
		item
			.setTitle('Refresh')
			.setIcon('refresh-cw')
			.onClick(() => actions.refreshCollection(path)),
	);
	addPluginItems(menu, app, app.vault.getAbstractFileByPath(path));
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Delete…')
			.setIcon('trash-2')
			.setWarning(true)
			.onClick(() => void actions.deleteCollection(path)),
	);
	showMenu(menu, event);
}

export function showNoteMenu(
	event: MouseEvent | KeyboardEvent,
	file: TFile,
	pinned: boolean,
	actions: NoteShelfActions,
	app: App,
): void {
	const menu = new Menu();
	menu.addItem((item) =>
		item
			.setTitle('Open in new tab')
			.setIcon('file-plus')
			.onClick(() => void actions.openNoteInNewTab(file)),
	);
	menu.addItem((item) =>
		item
			.setTitle(pinned ? 'Unpin' : 'Pin')
			.setIcon(pinned ? 'pin-off' : 'pin')
			.onClick(() => actions.togglePin(file)),
	);
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Rename…')
			.setIcon('pencil')
			.onClick(() => void actions.renameNote(file)),
	);
	menu.addItem((item) =>
		item
			.setTitle('Move to…')
			.setIcon('folder-input')
			.onClick(() => void actions.moveNote(file)),
	);
	menu.addItem((item) =>
		item
			.setTitle('Reveal in file explorer')
			.setIcon('folder-search')
			.onClick(() => void actions.revealNote(file)),
	);
	addPluginItems(menu, app, file);
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Delete…')
			.setIcon('trash-2')
			.setWarning(true)
			.onClick(() => void actions.deleteNote(file)),
	);
	showMenu(menu, event);
}

export function addSortItems(menu: Menu, settings: SettingsStore): void {
	for (const [order, label] of Object.entries(SORT_LABELS) as [SortOrder, string][]) {
		menu.addItem((item) =>
			item
				.setTitle(label)
				.setChecked(settings.value.sortOrder === order)
				.onClick(() => settings.update({ sortOrder: order })),
		);
	}
}

export function showSortMenu(event: MouseEvent, settings: SettingsStore): void {
	const menu = new Menu();
	addSortItems(menu, settings);
	menu.showAtMouseEvent(event);
}

/** Display options reachable from the header. Every item changes a real setting. */
export function showViewOptionsMenu(event: MouseEvent, settings: SettingsStore): void {
	const value = settings.value;
	const menu = new Menu();
	menu.addItem((item) =>
		item
			.setTitle('Show collections as cards')
			.setIcon('layout-grid')
			.setChecked(value.cardLayout === 'grid')
			.onClick(() => settings.update({ cardLayout: 'grid' })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Show collections as a list')
			.setIcon('list')
			.setChecked(value.cardLayout === 'list')
			.onClick(() => settings.update({ cardLayout: 'list' })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Compact layout')
			.setIcon('minimize-2')
			.setChecked(value.compactMode)
			.onClick(() => settings.update({ compactMode: !value.compactMode })),
	);
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Show note previews')
			.setChecked(value.showNotePreviews)
			.onClick(() => settings.update({ showNotePreviews: !value.showNotePreviews })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Group notes by date')
			.setChecked(value.groupByDate)
			.onClick(() => settings.update({ groupByDate: !value.groupByDate })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Include notes from subfolders')
			.setChecked(value.includeSubfolderNotes)
			.onClick(() =>
				settings.update({ includeSubfolderNotes: !value.includeSubfolderNotes }),
			),
	);
	menu.addSeparator();
	addSortItems(menu, settings);
	menu.showAtMouseEvent(event);
}
