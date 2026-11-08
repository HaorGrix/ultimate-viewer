# Architecture

The extension registers one Custom Editor (`ultimateViewer.preview`) for the supported file types.

## Extension host (`src/`)

- `extension.ts`: activation, commands (`openWith`, `openAsText`, `showLog`).
- `viewerProvider.ts`: the editor provider. Opens documents, sends file bytes to the webview, handles save, Save As, revert and backup.
- `html.ts`: builds the webview page. The markup is `src/webview/body.html`. The Content Security Policy is built per file type.
- `messages.ts`: validates every message coming from the webview.
- `saveCoordinator.ts`: asks the webview for the document bytes. Requests for one document run one at a time and time out after 15 seconds.
- `chunking.ts`: splits large files into 4 MiB init chunks, each encoded to base64 on its own.
- `pendingBytes.ts`: per-document cache of the latest edited bytes (debounced 500 ms, one request at a time).
- `formats.ts`: which extensions stream, which are editable, which saves rebuild the file.
- `settings.ts`, `logger.ts`: configuration and the "Ultimate Viewer" output channel.

## Webview (`src/webview/`)

- `viewer.js`: the viewers (spreadsheet, PDF, Word, Markdown, archive, media, image). Plain script.
- `md.js`: Markdown rendering. Adds GitHub-style heading ids, sanitises the output, resolves `#anchor` clicks.
- `libs/`: vendored browser libraries, recorded in `MANIFEST.json`.

## Data flow

1. The webview posts `ready`. The host replies with the document and the last view state:
   - Small files (up to 4 MiB) and streamed files: one `init` message with base64 bytes or a `resourceUri`.
   - Larger files: `initStart` (`id`, `total`, `chunks`, file fields, `state`), one `initChunk` (`id`, `index`, `base64`) per 4 MiB of raw bytes, then `initEnd`. The `id` lets the webview drop a stale transfer.
   - If the host holds cached edits (`pendingBytes`), those bytes are sent instead of re-reading the file.
2. Media always streams. PDFs and images stream only above 32 MiB; below that they are sent as bytes so the document's folder is not exposed to the webview.
3. Edits post `contentChanged`. The host marks the document dirty in VS Code and, after 500 ms without further edits, asks the webview for the bytes (`requestSave`, answered by `save`) and keeps them as `pendingBytes`. The webview also posts `state` (scroll, zoom, page, selection; at most 64 KB) which the host stores per document.
4. Hidden tabs are not retained. When a tab is hidden VS Code destroys its webview; the host flushes the cache first. When the tab is shown again the new webview posts `ready` and receives the cached bytes and state.
5. On Save, VS Code calls `saveCustomDocument`. A visible viewer is asked for its bytes; a hidden one uses `pendingBytes` (or the file when there are no edits). The host writes the bytes and clears the cache unless new edits arrived meanwhile. Revert clears the cache and re-reads the file.
6. Choosing "Save As Copy" or cancelling the lossy-save prompt throws `vscode.CancellationError`, which VS Code treats as a quiet cancel (no error toast).
7. For hot exit, `backupCustomDocument` uses the same bytes source and writes them to the backup file. On restart the backup is loaded and the document opens dirty.

Known limit: edits made in the last 500 ms before a tab is hidden are captured only if the webview still answers the flush; otherwise they are lost. Undo history inside the page does not survive a rebuild.

## Saving rebuilds some formats

Word documents are rebuilt from the visible HTML, and workbooks are rewritten by ExcelJS. Both can drop features the viewer cannot show, so the first save asks for confirmation (`ultimateViewer.confirmLossySave`). `.xls` is read-only.

## Security

See `SECURITY.md`.

## Tests

`pnpm run test` runs Vitest: Markdown rendering, message validation, the save coordinator, and the real `viewer.js` booted in jsdom against hostile Markdown and archive names.
