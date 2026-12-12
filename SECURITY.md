# Security policy

## Supported versions

Security fixes are released for the latest version of NoteShelf. Please update
to the newest release before reporting a problem.

## What NoteShelf does and does not do

- NoteShelf makes no network requests and contains no telemetry or analytics.
- It reads notes through Obsidian's own APIs and never changes a note's
  contents. Renaming, moving and deleting only happen when you ask for them,
  through Obsidian's file manager.
- It stores its settings, pinned notes and collection colors in
  `.obsidian/plugins/noteshelf/data.json` inside your vault.
- It does not run code from your notes and builds its interface without
  inserting HTML from note content.

## Reporting a vulnerability

Please report security problems privately rather than in a public issue:

1. Open the NoteShelf repository on GitHub.
2. Go to the **Security** tab and choose **Report a vulnerability**.
3. Describe the problem, the steps to reproduce it, and the NoteShelf and
   Obsidian versions you use.

You should get a first response within seven days. Once a fix is released, the
report is credited in the changelog unless you prefer otherwise.

Maintainers: private vulnerability reporting must be turned on under
**Settings → Code security** for the option above to appear.
