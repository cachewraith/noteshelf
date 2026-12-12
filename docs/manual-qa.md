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

## Mobile (if available)

- [ ] NoteShelf opens from the ribbon in the left drawer.
- [ ] Opening a note closes the drawer on phones.
- [ ] Context menus open with a long press.
