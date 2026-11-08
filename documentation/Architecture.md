# Architecture

The extension registers one Custom Editor (`ultimateViewer.preview`) for the supported file types.

## Extension host (`src/`)

- `extension.ts`: activation, commands (`openWith`, `openAsText`, `showLog`).
- `viewerProvider.ts`: the editor provider. Opens documents, sends file bytes to the webview, handles save, Save As, revert and backup.
- `html.ts`: builds the webview page. The markup is `src/webview/body.html`. The Content Security Policy is built per file type.
- `messages.ts`: validates every message coming from the webview, including `exportFile`.
- `exportFile.ts`: Save dialog and write for exported Markdown files (HTML, PDF, Word).
- `saveCoordinator.ts`: asks the webview for the document bytes. Requests for one document run one at a time and time out after 15 seconds.
- `formats.ts`: which extensions stream, which are editable, which saves rebuild the file.
- `settings.ts`, `logger.ts`: configuration and the "Ultimate Viewer" output channel.

## Webview (`src/webview/`)

- `viewer.js`: the viewers (spreadsheet, PDF, Word, Markdown, archive, media, image). Plain script.
- `md.js`: Markdown rendering. Adds GitHub-style heading ids, sanitises the output, resolves `#anchor` clicks.
- `mdRich.js`: the rich Markdown renderer (highlighting, KaTeX, Mermaid, Graphviz, PlantUML notice).
- `mdGraphviz.js`: lazy loader for the vendored Graphviz WebAssembly build, DOT size budget and SVG sanitiser.
- `mdExport.js`: pure export logic (HTML document, PDF page rules, rendered HTML to block model, block model to Word with `docx`). Loads in Node for tests.
- `mdExportUi.js`: the Export menu, progress status, the three export pipelines and the Slides button.
- `mdSlides.js`: slide splitting and the presentation dialog.
- `libs/`: vendored browser libraries, recorded in `MANIFEST.json`. `docx.iife.js` and `graphviz.esm.js` are injected on first use, not at page load.

## Data flow

1. The webview posts `ready`. The host replies with `init`: base64 bytes (or a streaming URL for media and images), `readOnly`, and the file type.
2. Edits post `contentChanged`, which marks the document dirty in VS Code. Nothing is written yet.
3. On Save, VS Code calls `saveCustomDocument`. The host posts `requestSave`, the webview answers with `save` and an `ArrayBuffer`, and the host writes it.
4. For hot exit, `backupCustomDocument` runs the same request and writes the bytes to the backup file. On restart the backup is loaded and the document opens dirty.

## Exporting Markdown

The Export menu builds the file in the webview and posts `exportFile` (name, format, bytes). `viewerProvider.ts` hands it to `exportFile.ts`, which shows a Save dialog (suggesting the source folder), writes with `workspace.fs` and replies `exportSaved` or `exportCancelled`. Nothing is written without the user choosing a location.

## Saving rebuilds some formats

Word documents are rebuilt from the visible HTML, and workbooks are rewritten by ExcelJS. Both can drop features the viewer cannot show, so the first save asks for confirmation (`ultimateViewer.confirmLossySave`). `.xls` is read-only.

## Security

See `SECURITY.md`.

## Tests

`pnpm run test` runs Vitest: Markdown rendering, message validation, the save coordinator, and the real `viewer.js` booted in jsdom against hostile Markdown and archive names.
