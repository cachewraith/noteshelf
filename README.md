# NoteShelf

NoteShelf is a sidebar for Obsidian that shows your folders as collection cards,
in a style inspired by Apple Notes. Pick a collection to see its notes, search
across your vault, and keep important notes pinned at the top.

NoteShelf only changes how you get around. Your notes stay ordinary Markdown
files in your vault, Obsidian's editor does all the editing, and the File
Explorer keeps working next to it.

## Features

- **Collections.** Every folder in your vault appears as a card with its note
  count. Folders inside folders open with one click and a breadcrumb leads back.
- **Library lists.** All notes, Pinned, Recently edited and Recently created,
  all built from your actual files.
- **Note list.** Titles, the first line of each note, the date, and markers for
  pinned notes and notes with attachments. Notes are grouped into Today,
  Yesterday, Previous 7 days and so on, like Apple Notes.
- **Search.** Finds notes by title, contents, tag (`#tag`) or folder name, ranks
  the best matches first, and highlights what matched. Search the whole vault or
  just the selected collection.
- **Pinning.** Pinned notes stay at the top of their collection and in the
  Pinned list. Pins follow notes when you rename or move them.
- **Folder and note actions.** Create, rename, move and delete from right-click
  menus. Give each collection its own accent color.
- **Keyboard friendly.** Move through cards, lists and search results with the
  arrow keys.
- **Fits your setup.** Uses your theme's colors and fonts in light and dark mode,
  with card or list layouts, a compact mode for narrow sidebars, and reduced
  motion support.

## Screenshots

These were taken in Obsidian 1.15 with the default theme and a sample vault.

| Collections (light)                                                    | Search (dark)                                                  |
| ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| ![Collection cards and a note list](screenshots/collections-light.png) | ![Search results with highlights](screenshots/search-dark.png) |

## Installation

NoteShelf requires Obsidian 1.7.2 or later.

### From Community plugins

1. Open **Settings → Community plugins** and turn off Restricted mode if needed.
2. Select **Browse**, search for **NoteShelf**, and select **Install**.
3. Select **Enable**.

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release
   on the NoteShelf GitHub page.
2. Create the folder `<your vault>/.obsidian/plugins/noteshelf/` and put the three
   files in it.
3. Restart Obsidian, then enable **NoteShelf** under **Settings → Community
   plugins**.

## Opening NoteShelf

NoteShelf opens in the left sidebar the first time you enable it. To open it
again later, do any of the following:

- Select the NoteShelf icon (a row of books) in the ribbon.
- Run **NoteShelf: Open** from the command palette.
- Right-click a folder in the File Explorer and choose **Show in NoteShelf**.

NoteShelf never opens a second copy of itself. If it is already open, these
bring it to the front.

### Using NoteShelf instead of the File Explorer

NoteShelf does not hide anything by itself. If you want it to be your main way
to navigate:

- Drag the NoteShelf tab to the first position in the left sidebar, or
- Close the Files tab in the sidebar. Run **Files: Show file explorer** from the
  command palette whenever you want it back.

Keep the Files core plugin turned on if you use **Reveal in file explorer**.

## Collections

The **Collections** section shows the folders at the current level.

- **Select** a card to list its notes below.
- **Open subfolders** with the arrow on a card that has them (it shows
  "2 folders", for example). The breadcrumb above the cards takes you back.
- **Create** a collection with the folder button in the header. Inside a
  collection, it creates a subfolder.
- **Right-click** a card for more: new note, new subfolder, rename, move, change
  accent color, refresh and delete.

Collections are your real folders. Renaming or moving one renames or moves the
folder in your vault, and Obsidian updates links according to your **Files and
links** settings.

Deleting a collection always asks first when the folder contains anything. The
folder goes to the trash you chose in **Settings → Files and links**, so you can
restore it.

The number on a card counts the Markdown notes directly in that folder. Turn on
**Include notes from subfolders** to count and list nested notes too.

## Navigating notes

- **Select a note** to open it in the editor. Hold Ctrl (Cmd on macOS) to open
  it in a new tab.
- **Right-click a note** to open it in a new tab, pin or unpin it, rename it,
  move it, reveal it in the File Explorer, or delete it.
- The note open in the editor is highlighted in the list.
- **Library** lists:
  - **All notes**: every Markdown note in the vault, including notes at the top
    level of the vault.
  - **Pinned**: the notes you pinned.
  - **Recently edited** and **Recently created**: your most recent notes, 20 by
    default.

Use the sort button above the list to sort by date edited, date created or
title. Notes created with the new note button start as `Untitled.md` in the
selected collection.

## Search

Type in the search field at the top. Results update as you type.

- Plain words match note titles, contents, tags and folder names. Every word
  must appear somewhere in the note.
- Start a word with `#` to match tags, for example `#recipes soup`.
- Title matches rank above content matches, and exact titles rank first.
- When a collection is selected, choose **All notes** or **In "collection name"**
  below the field to set the scope.
- Press Escape to clear the search.

The first search reads your notes once to build the search index, and later
searches use it. If you turn off **Search note contents**, only titles, tags and
folder names are searched.

## Settings

Open **Settings → NoteShelf**.

**Appearance**

| Setting             | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| Collection layout   | Cards, or a simple list.                             |
| Compact layout      | Smaller cards and tighter rows for narrow sidebars.  |
| Show counts         | Note counts on cards and lists.                      |
| Show note previews  | A line of text under each note title.                |
| Show icons          | Icons on cards, lists and notes.                     |
| Group notes by date | Today, Yesterday, Previous 7 days and so on.         |
| Accent color        | NoteShelf yellow, or your theme's accent color.      |
| Animations          | Follow your system setting, or always reduce motion. |

**Navigation**

| Setting                       | What it does                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Default section               | What to show at startup: the last used place, a list, or a default collection. |
| Recent notes limit            | How many notes the Recently lists show (5–100).                                |
| Sort notes by                 | Date edited, date created or title.                                            |
| Include notes from subfolders | Show nested notes when a collection is selected.                               |

**Behavior**

| Setting                               | What it does                                              |
| ------------------------------------- | --------------------------------------------------------- |
| Open notes in                         | The current tab, or a new tab.                            |
| Confirm before deleting empty folders | Folders with content always ask, whatever this is set to. |
| Show pinned                           | The Pinned list, and pinned notes first in collections.   |
| Show recently edited / created        | Show or hide those lists.                                 |

**Search**: turn content search on or off, and choose the default scope.

**Maintenance**: refresh navigation, rebuild the search index, or reset all
settings. Resetting keeps your pinned notes and collection colors.

The view options button (sliders icon) in the NoteShelf header changes the most
common display settings without opening Settings.

## Keyboard commands

These commands appear in the command palette. Assign hotkeys to them under
**Settings → Hotkeys**. NoteShelf does not set any hotkeys by default.

| Command                                       | Action                                         |
| --------------------------------------------- | ---------------------------------------------- |
| NoteShelf: Open                               | Show the NoteShelf sidebar.                    |
| NoteShelf: Search notes                       | Show NoteShelf and focus the search field.     |
| NoteShelf: Create note in selected collection | New note in the selected collection.           |
| NoteShelf: Create collection                  | New folder at the current level.               |
| NoteShelf: Show collection of current note    | Select the folder of the note you are editing. |
| NoteShelf: Refresh navigation                 | Re-read folders and notes.                     |
| NoteShelf: Toggle compact layout              | Switch compact mode on or off.                 |

Inside the NoteShelf sidebar:

| Key                         | Action                                        |
| --------------------------- | --------------------------------------------- |
| Ctrl/Cmd + F                | Focus the search field.                       |
| Down arrow (in search)      | Move to the first result.                     |
| Enter (in search)           | Open the top result.                          |
| Up / Down arrow             | Move through notes.                           |
| Enter                       | Open the focused note.                        |
| Ctrl/Cmd + Enter            | Open the focused note in a new tab.           |
| Arrow keys, Enter or Space  | Move between collection cards and select one. |
| Shift + F10 or the Menu key | Open the context menu for the focused item.   |
| Escape (in search)          | Clear the search.                             |

## Theme compatibility

NoteShelf takes its colors, fonts, radii and spacing from your theme's CSS
variables, so it follows light and dark mode and most community themes. The
yellow accent can be swapped for your theme's accent in **Appearance**. All of
NoteShelf's styles apply only inside its own sidebar and dialogs.

If a theme makes something hard to read, please report it with the theme's
name and a screenshot.

## Data and privacy

- NoteShelf works entirely offline. It makes no network requests and has no
  telemetry, analytics or accounts.
- It never edits a note while you browse. Reading previews and building the
  search index use Obsidian's read-only file access.
- Notes are only renamed, moved, created or deleted when you choose to, using
  Obsidian's own file manager.
- Pins, collection colors and preferences are saved in
  `.obsidian/plugins/noteshelf/data.json` in your vault. Nothing is written
  into your notes.
- Uninstalling NoteShelf removes only the plugin folder. Your notes and folders
  are not touched.

## Troubleshooting

**The NoteShelf sidebar is missing.** Run **NoteShelf: Open** from the command
palette. If it still does not appear, check that the plugin is enabled under
**Settings → Community plugins**.

**Counts or lists look out of date.** This can happen after many files change
outside Obsidian, for example during a sync. Run **NoteShelf: Refresh
navigation**.

**Search misses text that is in a note.** Make sure **Search note contents** is
on, then use **Rebuild search index** under **Settings → NoteShelf →
Maintenance**. Very long notes are indexed up to their first 200,000 characters.

**A collection shows "No notes" but has content.** The notes are probably in its
subfolders. Open a subfolder, or turn on **Include notes from subfolders**.

**"Reveal in file explorer" does nothing.** That action needs the Files core
plugin. Turn it on under **Settings → Core plugins**.

## FAQ

**Does NoteShelf store my notes somewhere else?**
No. Collections are your folders and notes are your Markdown files. NoteShelf
keeps no copies.

**Can I keep using the File Explorer?**
Yes. Both work at the same time, and changes made in one appear in the other.

**Where do notes at the top level of my vault appear?**
In **All notes** and the other Library lists. Collections only represent
folders.

**What happens to a pin when I rename or move a note?**
The pin follows the note. If you delete a pinned note and restore it during the
same session, the pin comes back.

**Does it work on mobile?**
NoteShelf uses no desktop-only features, so it can run on Obsidian mobile. Most
testing has been on desktop, so please report anything that looks wrong on a
phone or tablet.

**Will it slow down a large vault?**
NoteShelf reacts to vault changes instead of scanning repeatedly, renders long
lists in chunks, and loads previews only for visible notes. Content search reads
each note once and then keeps the index current as you edit.

## Support and bug reports

Report bugs and request features in the **Issues** section of the NoteShelf
GitHub repository. Please include:

- your Obsidian and NoteShelf versions, operating system and theme,
- what you did, what you expected, and what happened,
- a screenshot if the problem is visual.

For security problems, follow [SECURITY.md](SECURITY.md) instead of opening a
public issue. To contribute code, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

NoteShelf is released under the [MIT License](LICENSE).

NoteShelf is an independent project. It is not affiliated with Obsidian or
Apple. "Apple Notes" is mentioned only to describe the design inspiration.
