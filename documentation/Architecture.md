# Architecture

The extension registers one Custom Editor (`ultimateViewer.preview`) for the supported file types.

## Extension host (`src/`)

- `extension.ts`: activation, commands (`openWith`, `openAsText`, `showLog`).
- `viewerProvider.ts`: the editor provider. Opens documents, sends file bytes to the webview, handles save, Save As, revert and backup.
- `html.ts`: builds the webview page. The markup is `src/webview/body.html`. The Content Security Policy is built per file type.
- `messages.ts`: validates every message coming from the webview.
- `saveCoordinator.ts`: asks the webview for the document bytes. Requests for one document run one at a time and time out after 15 seconds.
- `formats.ts`: which extensions stream, which are editable, which saves rebuild the file.
- `settings.ts`, `logger.ts`: configuration and the "Ultimate Viewer" output channel.

## Webview (`src/webview/`)

- `viewer.js`: the viewers (spreadsheet, PDF, Word, Markdown, archive, media, image). Plain script.
- `md.js`: Markdown rendering. Adds GitHub-style heading ids, sanitises the output, resolves `#anchor` clicks.
- `libs/`: vendored browser libraries, recorded in `MANIFEST.json`.

## Data flow

1. The webview posts `ready`. The host replies with `init`: base64 bytes (or a streaming URL for media and images), `readOnly`, and the file type.
2. Edits post `contentChanged`, which marks the document dirty in VS Code. Nothing is written yet.
3. On Save, VS Code calls `saveCustomDocument`. The host posts `requestSave`, the webview answers with `save` and an `ArrayBuffer`, and the host writes it.
4. For hot exit, `backupCustomDocument` runs the same request and writes the bytes to the backup file. On restart the backup is loaded and the document opens dirty.

## PDF annotation

`pdfAnnotate.js` (with pure helpers in `pdfAnnotateCore.js`) adds pdf.js's annotation layer, draw layer and annotation editor layer to each rendered page and owns the toolbar. `pdfView.js` calls it at five points (render options, attach and detach a page, scale, rotation, current page). Edits live in pdf.js's annotation storage. Save asks pdf.js for an incremental update and refuses to return it unless it starts with every original byte. Scripting stays off. `libs/pdfjs/pdf-annotations.css` is derived by `scripts/make-pdf-annotation-css.mjs`. Editing PDFs are sent as bytes (not streamed) up to 100 MB; larger ones stream read-only.

## Saving rebuilds some formats

Word documents are rebuilt from the visible HTML, and workbooks are rewritten by ExcelJS. Both can drop features the viewer cannot show, so the first save asks for confirmation (`ultimateViewer.confirmLossySave`). `.xls` is read-only.

## Security

See `SECURITY.md`.

## Tests

`pnpm run test` runs Vitest: Markdown rendering, message validation, the save coordinator, and the real `viewer.js` booted in jsdom against hostile Markdown and archive names.
