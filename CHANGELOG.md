# Changelog

All notable changes to NoteShelf are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Release tags match these version
numbers exactly, without a `v` prefix.

## [1.4.0] - 2026-12-16

### Added

- **Other plugins' menu items in NoteShelf.** Right-clicking a collection or a note in NoteShelf now shows the items other plugins add to folder and file menus, as the File Explorer does. With Shard Icons, for example, **Change icon…** and **Reset icon to default** appear on collection cards, and the card shows the chosen icon.

## [1.3.2] - 2026-12-14

### Fixed

- Reopening a task shows its attachments as thumbnails and file tiles again, instead of raw `![[…]]` lines in the description. Click one to open the file; removing one removes the embed but keeps the file.
- The task dialog no longer shows a "Description" tooltip over the property buttons.

## [1.3.1] - 2026-12-14

### Changed

- Note list cards no longer have a border; they keep their background and soft shadow.

## [1.3.0] - 2026-12-14

### Added

- **New task dialog.** Adding a task opens a full dialog instead of a one-line prompt: a large title, a description, and buttons for stage, done state, labels and attachments. The same dialog is used to edit tasks. **Create more** keeps it open to add several tasks in a row, and Enter in the title or Ctrl/Cmd+Enter anywhere saves.
- New tasks can have a description, saved as indented lines under the checkbox.
- **Attachments on tasks.** Paste images with Ctrl/Cmd+V, drop files onto the dialog, or choose them with **Attach**. Nothing is written until the task is saved; files then go to Obsidian's attachment folder and are embedded in the task's description.

### Changed

- Notes in the note list are shown as cards with a border, background and soft shadow at all times, in the style of Apple Notes. The selected note is tinted with the accent color.

## [1.2.0] - 2026-12-12

### Changed

- **Boards are now single notes.** A board is one Markdown note: its `##` headings are the stages and the checkboxes under them are the tasks, with indented lines as notes and `#tags` as labels. Switching to the Markdown view shows exactly that text. Folders are no longer shown as boards, and notes in a folder never become tasks.
- **Create board** (command, collection menu and File Explorer folder menu) creates a new, empty board note, even in a folder that already has notes.
- Clicking a task opens it in a popup to edit its text, stage, done state, labels and notes, or in the editor at the task's line. Choose the default under **Open tasks in**; Ctrl/Cmd-click does the other, and the card menu offers both.
- Board notes open as boards. **Switch between board and Markdown** (command, and a button on the board) changes the current tab, and a tab switched to Markdown stays there.
- Stages are added, renamed, reordered and deleted on the board itself, and tasks can be reordered by dropping them onto another card. Moving a task into the last stage ticks it.
- MCP tools identify boards by the path of their note and tasks by an id from `get_board`. `create_task` adds a checkbox task, and `add_task_note` adds a dated line under the task.

### Removed

- Folder boards and the **Status property** setting. Board settings saved for folders by 1.1.0 are dropped; the notes themselves are not changed.

### Fixed

- Typing in a board's AI labels field in settings no longer loses focus after each character.

## [1.1.0] - 2026-12-12

### Changed

- **Requires Obsidian 1.13.0 or later.** On older versions of Obsidian, NoteShelf 1.0.2 stays available.
- Settings use Obsidian's declarative settings API, so every NoteShelf setting now appears in Obsidian's settings search. The default collection is picked with Obsidian's folder field, and boards are listed under **Your boards**, where deleting a board keeps its notes.
- **Connect a client** (in settings and in the AI context panel) opens a dialog with the setup for Claude Code, stdio bridge clients and HTTP clients, ready to select and copy. NoteShelf no longer uses the clipboard, so the access token never lands in clipboard history unless you copy it.

## [1.0.2] - 2026-12-12

### Fixed

- The ESLint configuration no longer imports a Node.js module, and the collection card grid no longer uses a CSS property the directory's linter reports as partially supported. No change in behavior or appearance.

## [1.0.1] - 2026-12-12

### Fixed

- Destructive buttons no longer use an Obsidian API newer than the supported minimum version (1.7.2).
- Collection cards are laid out with CSS grid instead of `display: contents`, and the stylesheet no longer uses `!important` or duplicate fallback declarations.
- The plugin no longer references Node.js modules in its type imports; the optional MCP server still loads `node:http` only in the desktop app.

### Changed

- Release assets now carry GitHub build provenance attestations. Verify them with `gh attestation verify main.js --repo cachewraith/noteshelf`.
- The README explains when NoteShelf lists vault files and when it writes to the clipboard.

## [1.0.0] - 2026-12-12

First public release.

### Added

- Sidebar view that shows vault folders as collection cards, with note counts and per-collection accent colors.
- Nested folder navigation with breadcrumbs.
- Library lists: All notes, Pinned, Recently edited and Recently created.
- Note list with previews, dates, pinned and attachment indicators, and date groups (Today, Yesterday, Previous 7 days, and so on).
- Search across titles, note contents, tags and folders, with highlighted matches, ranking and an optional collection scope.
- Context menus for collections (open, new note, new subfolder, rename, move, accent color, refresh, delete) and notes (open in new tab, pin, rename, move, reveal in file explorer, delete).
- Keyboard navigation for cards, lists and search results.
- Card and list layouts, a compact mode, light and dark styles that follow the active theme, and support for reduced motion.
- Commands: Open, Create note in selected collection, Create collection, Search notes, Refresh navigation, Toggle compact layout, Show collection of current note.
- Settings for appearance, navigation, behavior, search and maintenance.
- Project boards: open any collection as a Kanban board in the main area. Tasks are the notes in the folder, placed in columns by their `status` frontmatter property. Cards can be dragged or moved with Alt+Arrow keys, which changes only the status property. Each board has its own stages, and boards update live as notes change. (#1)
- Optional AI access over MCP (desktop only, off by default): a local Model Context Protocol server on 127.0.0.1 with a per-vault token, so clients such as Claude Code can list shared projects, read boards and tasks, move tasks to a stage or the next stage, create tasks and add notes. Only projects you share are visible, and notes cannot be deleted. (#1)
- AI context panel in the right sidebar: the active project, what is shared, the connection status, and a log of every AI change with undo. An optional setting asks before each AI change. (#1)
- Labels on boards: cards show their tags, a filter bar shows tasks with chosen labels (nested tags included), and labels can be added or removed from the card menu or with **L**. Labels are stored in the `tags` property. New tasks get the labels the board is filtered by. (#1)
- AI labels per board: choose which tasks an AI may work on by tag (for example `#ai`). Tasks without one of the labels are hidden from AI clients and cannot be changed by them; tasks the AI creates get the first label. (#1)
- Commands: Open board for selected collection, Open AI context panel.
