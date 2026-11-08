# Architecture

The extension registers one Custom Editor (`ultimateViewer.preview`) for the supported file types.

## Extension host (`src/`)

- `extension.ts`: activation, commands (`openWith`, `openAsText`, `showLog`).
- `viewerProvider.ts`: the editor provider. Opens documents, sends file bytes to the webview, handles save, Save As, revert and backup.
- `html.ts`: builds the webview page. The markup is `src/webview/body.html`. The Content Security Policy is built per file type.
- `messages.ts`: validates every message coming from the webview, including `exportFile`.
- `exportFile.ts`: Save dialog and write for exported Markdown files (HTML, PDF, Word).
- `saveCoordinator.ts`: asks the webview for the document bytes. Requests for one document run one at a time and time out after 15 seconds.
- `chunking.ts`: splits large files into 4 MiB init chunks, each encoded to base64 on its own.
- `pendingBytes.ts`: per-document cache of the latest edited bytes (debounced 500 ms, one request at a time).
- `formats.ts`: which extensions stream, which are editable, which saves rebuild the file.
- `settings.ts`, `logger.ts`: configuration and the "Ultimate Viewer" output channel.

## Webview (`src/webview/`)

The webview has no bundler. Every file is a plain script loaded by `src/html.ts` (and by `test/e2e/harness.html`, and by the unit-test boot in `test/bootViewer.js`) in the same order. Each uses the same UMD wrapper, so the browser gets a global (`UVRegistry`, `UVCells` and so on) and vitest can `require` it.

- `viewer.js`: the shell, about 400 lines. It takes the file from the host (one `init` message, or `initStart`, `initChunk`, `initEnd`), works out what the file really is, hands it to the viewer registered for that kind, and routes saving, undo, the global toolbar and theme changes to it. It knows no format.
- `registry.js` (`UVRegistry`): viewers register here. The entry shape and the `ctx` object are documented at the top of the file.
- Per-format viewers, each registering itself: `spreadsheetView.js` (with `cellModel.js`, `sheetIO.js`, `sheetHistory.js`, `sheetWindow.js`, `sheetText.js`, `sheetGrid.js`), `markdownView.js` (with `md.js`, `mdRich.js`, `mdToc.js`), `docxEditView.js`, `zipView.js` (zip, tar, gzip), `mediaView.js` (audio, video, images), and `builtinViewers.js` (PDF, PowerPoint, RTF, OpenDocument, EPUB, email, which draw through `pdfView.js`, `pptxView.js` and `docView.js`).
- Pure logic with no DOM, tested in vitest: `sheetWindow.js` (windowing maths: axes with prefix sums, scaled scrolling, visible range, hit testing, merges in a window), `sheetText.js` (large CSV and TSV held as text with a row index, time slicing, cooperative sort), `cellModel.js` (cell text and parsing, column letters, range statistics, sort keys, clipboard text), `sheetIO.js` (build a workbook, CSV and TSV encoding, what a save writes), `sheetHistory.js` (undo and redo), `textHistory.js` (undo for text editors), `session.js` (chunk assembly and remembered position), `formats.js` (type detection and parsers).
- `md.js`: Markdown rendering. Adds GitHub-style heading ids from the rendered text, sanitises the output, resolves `#anchor` clicks.
- `mdRich.js`: the rich Markdown renderer (highlighting, KaTeX, Mermaid, Graphviz, PlantUML notice).
- `mdGraphviz.js`: lazy loader for the vendored Graphviz WebAssembly build, DOT size budget and SVG sanitiser.
- `mdExport.js`: pure export logic (HTML document, PDF page rules, rendered HTML to block model, block model to Word with `docx`). Loads in Node for tests.
- `mdExportUi.js`: the Export menu, progress status, the three export pipelines and the Slides button.
- `mdSlides.js`: slide splitting and the presentation dialog.
- `libs/`: vendored browser libraries, recorded in `MANIFEST.json`. `docx.iife.js` and `graphviz.esm.js` are injected on first use, not at page load.

### Adding a format

A new format needs:

1. Its own module, for example `src/webview/fooView.js`, in the UMD pattern of the others. When loaded in a page that has `UVRegistry` it calls `UVRegistry.register({ id, extensions, kinds, paneId, render(ctx), save?(ctx), destroy?(), ... })`. A read-only viewer needs only `id`, `extensions`, `kinds`, `paneId` and `render`.
2. The pane element in `src/webview/body.html` (`paneId`) and its strings in `i18n.js` with Bengali entries.
3. One script line in `src/html.ts` and one in `test/e2e/harness.html`, plus the name in `SCRIPTS` in `test/bootViewer.js`. `test/viewers.test.js` fails when the three lists differ.
4. One entry in the `selectors` of `package.json` (`customEditors`), and the extension in `src/formats.ts` (streaming, editable, lossy) and `src/takeoverRules.ts`.
5. If `UVFormats.sniff` does not recognise the content, a `detect(ctx)` hook on the entry that returns one of its `kinds`. Without it the file shows the preview page.
6. The rest of `Engineering-Standard.md`: tests, a hostile sample, an axe pass.

Rules for `render(ctx)`: show the pane with `ctx.showPane(paneId)`; throw to fall back to the preview page; keep object URLs, observers, listeners and workers so `destroy()` can release them (the shell calls it before every render, on re-init and when a render fails). Post `{ type: 'contentChanged' }` on every edit and produce bytes only in `save(ctx)`. `save` must be cheap and safe to call repeatedly, because the host asks again for hot exit and Save As; the spreadsheet answers an unchanged document from the bytes it produced last time. Optional `captureState()` and `restoreState(state)` remember zoom, page or selection across a hidden tab; scroll positions of elements with an `id` are remembered by the shell.

## Spreadsheet grid (windowing)

`sheetGrid.js` draws a sheet through a window. Only the rows and columns that are visible, plus 6 rows and 2 columns of overscan, exist in the page, so the page holds well under 2,000 cells whatever the sheet size.

- **Structure.** `#spreadsheet-grid-container` is the scroller. Inside it a `.sg-sizer` sets the scroll area and `#spreadsheet-table` (role `grid`) is `position: sticky`, as large as the visible part. It holds three `rowgroup` layers: the column letters, the frozen first row, and the visible rows. A row is a `role="row"` with a row number and cells positioned by script. `aria-rowcount` and `aria-colcount` give the full size and every row and cell has `aria-rowindex` and `aria-colindex`. Focus stays on the grid element, which points at the active cell with `aria-activedescendant`; the active row is always kept in the page, even when scrolled out of view.
- **Maths** (`sheetWindow.js`). An axis is a fixed item size with optional per-item sizes (a prefix-sum array, binary search for the item under a position). The sizer is never taller than 16 million pixels (Chromium stops near 33.5 million, Firefox near 17.9 million). A taller sheet gets scaled scrolling: the scrollbar is stretched over the whole sheet and `toVirtual` and `toPhysical` map between the two, so the last row is always reachable.
- **Sources.** The grid draws a *source*: `sheetSource(worksheet)` reads an ExcelJS worksheet without creating empty cells, `tableSource(table)` reads a large text table. Both give `text`, `editText`, `statValue`, `style`, `searchRow`, `measure` (extent, merges, sizes) and size setters.
- **Display and source rows.** Selection and the DOM use the row numbers the user sees. Sort and filter produce a `Uint32Array` of source rows; `srcRow(display)` maps back. Small sheets (up to 20,000 rows) sort and filter in one go; larger ones run in slices with a progress message through `sheetText.js` (`createSlicer`, `sortRows`).
- **Large CSV and TSV.** Files over 1 MiB open as a text table (`sheetText.js`): decoded in 4 MiB slices, scanned in 1 MiB slices (30 ms budget between yields) into one 32-bit offset per row, with the widest row and the line ending counted on the way. A cell is cut out of its row when it is drawn. Edits sit in an overlay; undo uses the same `recordChanges` history entries. Saving writes every untouched row byte for byte, re-quotes only edited rows, and keeps the byte order mark, line ending and final line break. Formatting and row or column changes are off for these files. Beyond 1,048,576 rows the table is cut and read-only.
- **Merged cells** are drawn once at their first cell, from their true position, and clipped by the window edge. A merge whose first row is above the window keeps that row in the page. Merges are ignored while a sort or filter is active.
- **Not in this design.** No worker: slicing keeps every task near 30 ms and needs no extra policy. ExcelJS reads an xlsx on the main thread in one go.

## Session protocol

Large files and hidden tabs are handled by `session.js`:

- Chunked init: `{ type: 'initStart', id, total, chunks, fileName, fileExtension, readOnly, language, pageAppearance, state? }`, then `{ type: 'initChunk', id, index, base64 }` in order, then `{ type: 'initEnd', id }`. Each chunk is decoded into one preallocated `Uint8Array` as it arrives, so there is no giant string and no double peak. A new `initStart` abandons an unfinished transfer, and late chunks of the old one are ignored. A protocol error shows the preview page with the reason. The single `init` message still works.
- Remembered position: the webview saves scroll, zoom, PDF page, sheet and selection through `acquireVsCodeApi().setState` (debounced, and at once when the tab is hidden), and restores it after the file is drawn. `state` in `init` wins over the webview's own copy. State for another file name is ignored, and everything restored is sanitised (plain numbers, short strings).
- `requestSave` may arrive at any time and any number of times.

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

## Exporting Markdown

The Export menu builds the file in the webview and posts `exportFile` (name, format, bytes). `viewerProvider.ts` hands it to `exportFile.ts`, which shows a Save dialog (suggesting the source folder), writes with `workspace.fs` and replies `exportSaved` or `exportCancelled`. Nothing is written without the user choosing a location.

## PDF annotation

`pdfAnnotate.js` (with pure helpers in `pdfAnnotateCore.js`) adds pdf.js's annotation layer, draw layer and annotation editor layer to each rendered page and owns the toolbar. `pdfView.js` calls it at five points (render options, attach and detach a page, scale, rotation, current page). Edits live in pdf.js's annotation storage. Save asks pdf.js for an incremental update and refuses to return it unless it starts with every original byte. Scripting stays off. `libs/pdfjs/pdf-annotations.css` is derived by `scripts/make-pdf-annotation-css.mjs`. Editing PDFs are sent as bytes (not streamed) up to 100 MB; larger ones stream read-only.

## Saving rebuilds some formats

Word documents are rebuilt from the visible HTML, and workbooks are rewritten by ExcelJS. Both can drop features the viewer cannot show, so the first save asks for confirmation (`ultimateViewer.confirmLossySave`). `.xls` is read-only.

## Security

See `SECURITY.md`.

## Tests

`pnpm run test` runs Vitest: Markdown rendering, message validation, the save coordinator, the pure webview modules, and the real `viewer.js` booted in jsdom (`test/bootViewer.js`) against hostile Markdown and archive names, chunked init, remembered position and spreadsheet editing and saving. `pnpm run e2e` drives the same page in Chrome.
