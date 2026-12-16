# Manual QA checklist

Automated tests run against a mocked Obsidian API. Before each release, run
through this list in the real app, in a **test vault** that has nested folders,
notes at the vault root, an empty folder, a note with an image embed, and
tagged notes.

Record the Obsidian version, operating system and theme you tested with.

## Setup and lifecycle

- [ ] Enabling the plugin opens NoteShelf in the left sidebar once.
- [ ] Ribbon icon, **NoteShelf: Open** and **Search notes** reuse the existing view; no duplicate tabs appear.
- [ ] Disabling and re-enabling the plugin leaves one view in place.
- [ ] Restarting Obsidian restores the view and the last selection.
- [ ] The developer console (Ctrl/Cmd+Shift+I) shows no NoteShelf errors.
- [ ] With the plugin disabled, uninstalling removes only `.obsidian/plugins/noteshelf/`.

## Collections

- [ ] Every top-level folder appears as a card with the right note count.
- [ ] Selecting a card highlights it and lists its notes.
- [ ] The arrow on a card with subfolders opens them; the breadcrumb and back button return.
- [ ] New collection (header and context menu) creates the folder; pressing Enter in the dialog submits it.
- [ ] Invalid names (`a/b`, `.hidden`, an existing name) show an error and create nothing.
- [ ] Rename and move update the card, the selection, pins and the accent color.
- [ ] Deleting a non-empty folder always asks; Cancel keeps it; Delete moves it to the configured trash.
- [ ] Deleting the selected folder moves the selection to its parent or All notes.
- [ ] Accent colors apply to the card and persist after restart.

## Notes and lists

- [ ] Selecting a note opens it in the editor and highlights the row; the file is not modified.
- [ ] Ctrl/Cmd+click and Ctrl/Cmd+Enter open a new tab; the "Open notes in" setting is respected.
- [ ] Previews skip frontmatter and a heading that repeats the title; empty notes show "No additional text".
- [ ] The paperclip appears for notes that embed attachments.
- [ ] Pin and unpin from the context menu; pinned notes appear first and in Pinned.
- [ ] With Shard Icons enabled, a collection's context menu shows **Change icon…**; picking an icon shows it on the card, and the menu has no duplicate **Show in NoteShelf** or **New board** items.
- [ ] Renaming or moving a pinned note keeps the pin.
- [ ] Editing a note moves it to the top of Recently edited within a second.
- [ ] Reveal in file explorer selects the note in the Files pane.
- [ ] Delete uses Obsidian's confirmation and trash settings.
- [ ] Empty states appear for an empty collection, empty Pinned, and an empty vault.

## Search

- [ ] Typing filters results; title matches rank above content matches.
- [ ] Matches are highlighted in titles and snippets.
- [ ] `#tag` queries match tags from the body and from frontmatter.
- [ ] The collection scope switch works; "Search all notes" in the empty state widens the scope.
- [ ] Down arrow moves into the results, Up arrow on the first result returns to the field, Enter opens.
- [ ] Escape clears the search.
- [ ] A note edited after the first search is found by its new text.

## Layout and appearance

- [ ] Light and dark mode both look intentional with the default theme.
- [ ] Try at least one popular community theme (for example Minimal or AnuPpuccin).
- [ ] Two columns of cards at normal width, one column below about 230 px, no horizontal scrollbar.
- [ ] Compact layout and list layout both render correctly.
- [ ] Turn on reduced motion in the OS, or choose **Reduce motion**: no animations remain.
- [ ] Hover, focus rings and selection states are visible with keyboard navigation.

## Large vault

Use a vault with several thousand notes.

- [ ] Opening All notes is quick and scrolling loads more rows smoothly.
- [ ] The first content search finishes within a few seconds; later searches feel instant.
- [ ] Obsidian stays responsive while many files are created or moved at once.

## Boards

- [ ] **NoteShelf: Create board** and **New board** (collection and File Explorer menus) create an empty _Board_ note with the default stages, even in a folder with notes, and open it as a board.
- [ ] Opening a board note from the File Explorer or NoteShelf shows the board; **Switch between board and Markdown** shows the plain text and back, and a tab switched to Markdown stays there.
- [ ] `##` headings are stages; top-level checkboxes under them are cards; indented lines show as notes; `#tags` show as labels.
- [ ] Clicking a card opens the popup; Save writes text, stage, done, labels and notes; Delete asks first; **Open in editor** opens the note at the task's line.
- [ ] With **Open tasks in** set to the editor, clicking opens the editor at the line; Ctrl/Cmd-click does the opposite.
- [ ] Dragging a card to another stage or onto another card moves only that task's lines (check in Markdown); the last stage ticks the checkbox.
- [ ] Alt+Left/Right, Space, L and Delete work on a focused card; arrow keys move between cards.
- [ ] Add, rename, move and delete stages from the board; a stage with tasks cannot be deleted.
- [ ] Editing the note in the Markdown view updates an open board at once; renaming the note keeps the board tab and its AI settings.
- [ ] The label bar filters cards, **All** clears it, new tasks get the filter's labels, and the filter survives a restart.

## AI access over MCP (desktop)

- [ ] With the setting off, nothing listens on the port (`curl http://127.0.0.1:27185/mcp` fails to connect).
- [ ] Turning it on shows “Listening on http://127.0.0.1:27185/mcp” in settings and in the AI context panel.
- [ ] A request without the token gets 401; one with an `Origin` header gets 403.
- [ ] **Connect a client** shows three setups with the current token; Claude Code connects with the command from the first one; `list_projects` shows only shared projects.
- [ ] Asking the client to move a task to the next stage moves the card on an open board and adds an entry to the panel log.
- [ ] **Undo** in the panel moves the task back to its stage and place; a task moved again in between is not undone.
- [ ] With **Ask before applying AI changes** on, a confirmation appears; Cancel leaves the note unchanged and the client gets an error.
- [ ] With **AI may work on tasks tagged** set to `#ai`, the client sees only `#ai` tasks (also `#ai/x`); moving an untagged task fails; tagged cards show the bot icon; clearing the field makes every task available again.
- [ ] Choosing a port that is in use shows the error in settings and the panel.
- [ ] Turning the setting off, disabling the plugin, or quitting Obsidian frees the port.

## Mobile (if available)

- [ ] Boards open and cards can be moved from the card menu.
- [ ] Settings show “Desktop only” for AI access, and the AI panel shows “Not available”.

- [ ] NoteShelf opens from the ribbon in the left drawer.
- [ ] Opening a note closes the drawer on phones.
- [ ] Context menus open with a long press.
