# Security policy

## Supported versions

Security fixes are released for the latest version of NoteShelf. Please update
to the newest release before reporting a problem.

## What NoteShelf does and does not do

- NoteShelf makes no outgoing network requests and contains no telemetry or
  analytics.
- It reads notes through Obsidian's own APIs. Renaming, moving and deleting only
  happen when you ask for them, through Obsidian's file manager. Changing a
  board edits only the affected lines of that board's own note.
- It stores its settings, pinned notes, collection colors, boards and the MCP
  access token in `.obsidian/plugins/noteshelf/data.json` inside your vault.
- It does not run code from your notes and builds its interface without
  inserting HTML from note content.

### Optional AI access over MCP

This feature is off by default and exists only in the desktop app. When turned
on, NoteShelf runs an HTTP server inside Obsidian:

- It binds to `127.0.0.1` only and answers only on `/mcp`.
- Every request must send the per-vault bearer token. Tokens are 256-bit random
  values, compared in constant time, and can be regenerated at any time.
- Requests with an `Origin` header (web pages) or a `Host` other than
  `127.0.0.1:<port>` or `localhost:<port>` are rejected, to prevent cross-site
  requests and DNS rebinding.
- Request bodies are limited to 1 MB.
- Clients can only reach board notes the user explicitly shared, and, when the
  board has AI labels, only the tasks with those labels. No other note is
  reachable, and there is no tool that deletes tasks, rewrites their text or
  touches other files. Every change is logged in the AI context panel and can be undone;
  an optional setting asks for approval before each change.

Reports about this server are especially welcome.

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
