# Architecture

The extension registers one Custom Editor (`ultimateViewer.preview`) for the supported file types.

## Extension host (`src/`)

- `extension.ts`: activation, commands (`openWith`, `openAsText`, `showLog`).
- `viewerProvider.ts`: the editor provider. Opens documents, sends file bytes to the webview, handles save, Save As, revert and backup.
- `html.ts`: builds the webview page. The markup is `src/webview/body.html`. The Content Security Policy is built per file type.
- `messages.ts`: validates every message coming from the webview, including `exportFile`.
- `pdfSettings.ts`: reads and validates the `ultimateViewer.pdf.*` view settings for the folder that holds the file; they travel in the `init` message as `pdfView`.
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
- Per-format viewers, each registering itself: `spreadsheetView.js` (with `cellModel.js`, `sheetIO.js`, `sheetHistory.js`, `sheetGrid.js`), `markdownView.js` (with `md.js`, `mdRich.js`, `mdToc.js`), `docxEditView.js`, `zipView.js` (zip, tar, gzip, 7z, RAR, CAB, tarballs, zstd, with `archiveCore.js` for limits, names and the backend contract and `archiveBackend.js` for the libarchive worker), `mediaView.js` (audio, video, images), and `builtinViewers.js` (PDF, PowerPoint, RTF, OpenDocument, EPUB, email, which draw through `pdfView.js`, `pptxView.js` and `docView.js`).

- Per-format viewers, each registering itself: `spreadsheetView.js` (with `cellModel.js`, `sheetIO.js`, `sheetHistory.js`, `sheetGrid.js`), `markdownView.js` (with `md.js`, `mdRich.js`, `mdToc.js`), `docxEditView.js` (with `docxModel.js` and `docxZip.js`), `zipView.js` (zip, tar, gzip), `mediaView.js` (audio, video, images), and `builtinViewers.js` (PDF, PowerPoint, RTF, OpenDocument, EPUB, email, which draw through `pdfView.js`, `pptxView.js` and `docView.js`).
- Pure logic with no DOM, tested in vitest: `cellModel.js` (cell text and parsing, column letters, range statistics), `sheetIO.js` (build a workbook, CSV and TSV encoding, what a save writes), `sheetHistory.js` (undo and redo), `textHistory.js` (undo for text editors), `session.js` (chunk assembly and remembered position), `formats.js` (type detection and parsers).

- Per-format viewers, each registering itself: `spreadsheetView.js` (with `cellModel.js`, `sheetIO.js`, `sheetHistory.js`, `sheetWindow.js`, `sheetText.js`, `sheetGrid.js`, `sheetToolsUi.js`), `markdownView.js` (with `md.js`, `mdRich.js`, `mdToc.js`), `docxEditView.js`, `zipView.js` (zip, tar, gzip), `mediaView.js` (audio, video, images), and `builtinViewers.js` (PDF, PowerPoint, RTF, OpenDocument, EPUB, email, which draw through `pdfView.js`, `pptxView.js` and `docView.js`).
- Pure logic with no DOM, tested in vitest: `sheetWindow.js` (windowing maths: axes with prefix sums, scaled scrolling, visible range, hit testing, merges in a window), `sheetText.js` (large CSV and TSV held as text with a row index, time slicing, cooperative sort), `cellModel.js` (cell text and parsing, column letters, range statistics, sort keys, clipboard text), `sheetIO.js` (build a workbook, CSV and TSV encoding, what a save writes), `sheetTools.js` (what each conversion loses, JSON rows, literal find and replace, auto-fit width), `sheetHistory.js` (undo and redo), `textHistory.js` (undo for text editors), `session.js` (chunk assembly and remembered position), `formats.js` (type detection and parsers).
- `md.js`: Markdown rendering. Adds GitHub-style heading ids from the rendered text, sanitises the output, resolves `#anchor` clicks.
- `mdRich.js`: the rich Markdown renderer (highlighting, KaTeX, Mermaid, Graphviz, PlantUML notice).
- `mdGraphviz.js`: lazy loader for the vendored Graphviz WebAssembly build, DOT size budget and SVG sanitiser.
- `mdExport.js`: pure export logic (HTML document, colour flattening, rendered HTML to block model, block model to Word with `docx`). Loads in Node for tests.
- `mdPdf.js`: the page-by-page PDF composer. `planPages` (pure) assigns blocks, or rows, list items and code lines of a tall block, to fixed-size pages; `composePdf` rasterises one page at a time. Loads in Node for tests.
- `mdExportUi.js`: the Export menu, progress status, the three export pipelines and the Slides button.
- `mdSlides.js`: slide splitting and the presentation dialog.
- SQLite viewer: `sqliteView.js` (shell, sidebar, tabs, schema, SQL box, detail panel, worker client; registers with a `detect` hook on the 16-byte header), `sqliteGrid.js` (windowed ARIA grid), `sqliteCore.js` (pure: statement classifier, browse and count queries, paging, value and BLOB preview, CSV), `sqliteWorker.js` (runs inside the worker), `sqliteView.css`. See "SQLite viewer" below.
- `rasterView.js` (TIFF, PSD and ICNS, with pure logic in `imgFormats.js`): draws into the image pane and reuses `imageView.js` for zoom and pan. TIFF and PSD decode in a blob Worker that loads `libs/utif2.min.js` or `libs/ag-psd.min.js` with `importScripts` on demand (`window.__uvLibBase` gives the libs folder); without Worker support the same `runOp` function runs on the page thread.
- `fontView.js` (with pure logic in `fontCore.js`): the font viewer. The browser draws through `FontFace` from a blob; opentype.js is loaded on first use for metadata and glyph outlines. The glyph grid and character map are windowed (`fontCore.windowRange`).
- `drawioView.js` (with pure logic in `drawioCore.js`): the draw.io viewer. `drawioCore.js` decodes (plain and compressed, fflate loaded on demand), builds a cell model and renders a page to an SVG string; the view sanitises it with DOMPurify. Export posts `exportFile` with format `svg`, which `messages.ts` and `exportFile.ts` accept. XML text formats register a `detectText(ctx)` hook that the shell asks for plain text files (this is how `.drawio.xml` is found).
- `formatsExtra.css`: styles for these three viewers (tokens only).
- `libs/`: vendored browser libraries, recorded in `MANIFEST.json`. `docx.iife.js` and `graphviz.esm.js` are injected on first use, not at page load. So are `utif2.min.js`, `ag-psd.min.js`, `opentype.min.js` and `fflate.min.js`.

- `dataView.js` (columnar data viewer for Parquet, Arrow, Feather and Avro, with `dataView.css`): schema panel, windowed grid with scaled scrolling, row detail tree, export. `dataFormat.js` is pure logic (limits, hostile-file checks, value formatting, window maths, row-group planning, block cache, CSV and JSON text, sort order). `dataSources.js` opens each format behind one interface (`numRows`, `columns`, `schemaRows`, `read(start, end, columns)`). `avroReader.js` is the Avro container reader. The Parquet and Arrow libraries load on first use.

- `hexCore.js` (pure: row formatting, windowing and scaled-scroll maths, offset parsing, chunked byte search, data inspector, copy formats) and `hexView.js` (the viewer, registry id `hex`, kind `hex`, no extensions). It is never selected by content: the preview page's **Open in hex view** button calls `renderAs('hex')`, the host's `viewer: 'hex'` init field and `setViewer` message call it for the page, and the **Open as Hex** command (`UltimateViewerProvider.openAsHex`) sets the document's `hexMode`, which `sendInit` replays after every rebuild. The viewer reports its mode with the validated `viewMode` message.
- `notebookCore.js` (pure: nbformat 3 and 4 parsing and normalisation, representation choice, image data URL checks, ANSI converter) and `notebookView.js` (the viewer, id `notebook`, kind `ipynb`). `html.ts` loads highlight.js, KaTeX, `mdToc.js`, `mdRich.js` and `mdGraphviz.js` for `.ipynb` pages, without Mermaid or the export code. `viewer.js` maps the `.ipynb` extension to kind `ipynb` when the content is text.
- `libs/`: vendored browser libraries, recorded in `MANIFEST.json`. `docx.iife.js` and `graphviz.esm.js` are injected on first use, not at page load.

### Adding a format

A new format needs:

1. Its own module (a viewer with a heavy engine, such as the SQLite one, loads it lazily on first render and keeps pure logic in a separate file for unit tests), for example `src/webview/fooView.js`, in the UMD pattern of the others. When loaded in a page that has `UVRegistry` it calls `UVRegistry.register({ id, extensions, kinds, paneId, render(ctx), save?(ctx), destroy?(), ... })`. A read-only viewer needs only `id`, `extensions`, `kinds`, `paneId` and `render`.
2. The pane element in `src/webview/body.html` (`paneId`) and its strings through `UVI18n.t` (English).
3. One script line in `src/html.ts` and one in `test/e2e/harness.html`, plus the name in `SCRIPTS` in `test/bootViewer.js`. `test/viewers.test.js` fails when the three lists differ.
4. One entry in the `selectors` of `package.json` (`customEditors`), and the extension in `src/formats.ts` (streaming, editable, lossy) and `src/takeoverRules.ts`.
5. If `UVFormats.sniff` does not recognise the content, a `detect(ctx)` hook on the entry that returns one of its `kinds`. Without it the file shows the preview page.
6. The rest of `Engineering-Standard.md`: tests, a hostile sample, an axe pass.

Rules for `render(ctx)`: show the pane with `ctx.showPane(paneId)`; throw to fall back to the preview page; keep object URLs, observers, listeners and workers so `destroy()` can release them (the shell calls it before every render, on re-init and when a render fails). Post `{ type: 'contentChanged' }` on every edit and produce bytes only in `save(ctx)`. `save` must be cheap and safe to call repeatedly, because the host asks again for hot exit and Save As; the spreadsheet answers an unchanged document from the bytes it produced last time. Optional `captureState()` and `restoreState(state)` remember zoom, page or selection across a hidden tab; scroll positions of elements with an `id` are remembered by the shell.

## Word reading tools, slide bar, hex extras and SQLite info

Each is a new classic script with a pure part that Node tests load, and a small DOM part. They are listed in `scripts.json` and used through a skew guard (`UVSkew.need`).

- `docxTools.js` (`UVDocxTools`): outline, search, zoom and the comment and change switches. `docxEditView.js` creates it after the first draw, passes `paragraphElements`, a `setReview` function that redraws with docx-preview's `renderComments` and `renderChanges`, and a `canReview` check, and calls `refresh()` after every draw. Search marks use `CSS.highlights`, so no element is added to the text the edit model maps.
- `pptxNav.js` (`UVPptxNav`): the slide bar. `builtinViewers.js` attaches it after the slides are drawn and destroys it with the viewer.
- `hexExtra.js` (`UVHexExtra`): copy formats and extra inspector rows. `hexView.js` calls `inspectExtra` and `copyAs`.
- `sqliteInfo.js` (`UVSqliteInfo`): the pragma list, info rows, integrity summary and JSON formatting. The Info tab runs read-only pragmas through the existing `sql` worker call.
- `diagramFile.js` (`UVDiagramFile`): `.mmd` and `.mermaid` become one Mermaid block for the Markdown viewer; `pageKindOf` gives them the Markdown page libraries.
- `src/typeOptOut.ts` (pure: families and the associations plan) and `src/typeOptOutCommand.ts` (picker, confirmation, write, first-run message). `typeOptOut.test.ts` checks the families cover package.json exactly once.

## Archives behind a backend

`archiveCore.js` holds the limits, name cleaning, entry normalisation, the zip-like adapter the tree consumes and the backend contract (`open`, `read`, `close`). `archiveBackend.js` implements it on libarchive.js: it fetches the vendored worker text, puts `pdfPolyfills.js` in front (for `Promise.withResolvers` on Chromium below 119), rewrites the wasm location to the extension file, starts a module worker from a blob URL and talks to the worker's raw client. Every call goes through `withDeadline`, which terminates the worker on timeout. libarchive.js has had no release since January 2024; to replace it, write another backend with the same three methods and change `createLibarchiveBackend` in `zipView.js`. zstd is decompressed with fzstd on the page thread in 16 KB slices that yield between slices and stop at 64 MiB of output.

## Archive extraction, JSON Lines, profile and CSV format (package W3-gap-a)

Extraction is split in three so each part can be tested alone. `archiveExtractCore.js` (pure) turns a selection into the files to send and reads them under the limits; `archiveExtractUi.js` owns the search box, the checkboxes and the buttons and posts one `extractArchive` message; the host validates it in `messages.ts`, re-checks every name in `archivePaths.ts` (pure, quoted limits `EXTRACT_LIMITS`) and writes in `archiveExtract.ts`, behind an `ExtractUi` seam (Save dialog, folder picker, merge or replace) that the real-editor tests replace through `testing.setExtractUi`. The host always answers with `extractResult`, also for a refused request, so the page never waits forever. A write never follows a symbolic link: each folder on the way and the target are stat-ed first.

JSON Lines is a data source (`jsonlSource.js`) with the same interface as the Parquet reader, so the data viewer, its sorting, filtering, export and row details work unchanged. `dataProfile.js` is the pure profiler (bounded rows, cells and distinct values) and `profileView.js` draws it; both viewers use them. `csvDialect.js` is the pure dialect logic. `sheetToolsUi.js` builds the Profile and Format strip into the spreadsheet pane; `spreadsheetView.js` re-reads the file with the remembered dialect by converting it to plain comma text in memory and then using the normal loaders, and turns editing and saving off while a non-default dialect is active.

## Spreadsheet grid (windowing)

`sheetGrid.js` draws a sheet through a window. Only the rows and columns that are visible, plus 6 rows and 2 columns of overscan, exist in the page, so the page holds well under 2,000 cells whatever the sheet size.

- **Structure.** `#spreadsheet-grid-container` is the scroller. Inside it a `.sg-sizer` sets the scroll area and `#spreadsheet-table` (role `grid`) is `position: sticky`, as large as the visible part. It holds three `rowgroup` layers: the column letters, the frozen first row, and the visible rows. A row is a `role="row"` with a row number and cells positioned by script. `aria-rowcount` and `aria-colcount` give the full size and every row and cell has `aria-rowindex` and `aria-colindex`. Focus stays on the grid element, which points at the active cell with `aria-activedescendant`; the active row is always kept in the page, even when scrolled out of view.
- **Maths** (`sheetWindow.js`). An axis is a fixed item size with optional per-item sizes (a prefix-sum array, binary search for the item under a position). The sizer is never taller than 16 million pixels (Chromium stops near 33.5 million, Firefox near 17.9 million). A taller sheet gets scaled scrolling: the scrollbar is stretched over the whole sheet and `toVirtual` and `toPhysical` map between the two, so the last row is always reachable.
- **Sources.** The grid draws a *source*: `sheetSource(worksheet)` reads an ExcelJS worksheet without creating empty cells, `tableSource(table)` reads a large text table. Both give `text`, `editText`, `statValue`, `style`, `searchRow`, `measure` (extent, merges, sizes) and size setters.
- **Display and source rows.** Selection and the DOM use the row numbers the user sees. Sort and filter produce a `Uint32Array` of source rows; `srcRow(display)` maps back. Small sheets (up to 20,000 rows) sort and filter in one go; larger ones run in slices with a progress message through `sheetText.js` (`createSlicer`, `sortRows`).
- **Large CSV and TSV.** Files over 1 MiB open as a text table (`sheetText.js`): decoded in 4 MiB slices, scanned in 1 MiB slices (30 ms budget between yields) into one 32-bit offset per row, with the widest row and the line ending counted on the way. A cell is cut out of its row when it is drawn. Edits sit in an overlay; undo uses the same `recordChanges` history entries. Saving writes every untouched row byte for byte, re-quotes only edited rows, and keeps the byte order mark, line ending and final line break. Formatting and row or column changes are off for these files. Beyond 1,048,576 rows the table is cut and read-only.
- **Merged cells** are drawn once at their first cell, from their true position, and clipped by the window edge. A merge whose first row is above the window keeps that row in the page. Merges are ignored while a sort or filter is active.
- **Not in this design.** No worker: slicing keeps every task near 30 ms and needs no extra policy. ExcelJS reads an xlsx on the main thread in one go.

## Spreadsheet tools

`sheetToolsUi.js` wires the toolbar controls added for conversion, find and replace, auto-fit and Edit in VS Code; `sheetTools.js` holds the logic and runs in Node tests. The viewer (`spreadsheetView.js`) owns the workbook and the undo history and hands the tools a small host object (state, selection, `showCell`, `applyReplacements`), so the tools never touch the undo history themselves.

- **Save a copy as.** The page builds the bytes (CSV and TSV through `sheetIO.js`, XLSX from the workbook or, for a large text table, a new ExcelJS workbook, JSON through `sheetTools.rowsToJson`) and sends them as the existing `exportFile` message. The host validates the name and format in `messages.ts` (`tsv` and `xlsx` joined the list of export formats) and `exportFile.ts` shows the Save dialog and writes the file. The original file is not read or written by this path, so the lossy-XLSX save confirmation (which guards saving over the original) is not involved; the loss warning is shown in the page before the dialog opens. `ExportPicker` is the seam the real-editor test replaces, offered only when `ULTIMATE_VIEWER_TESTING=1`.
- **Find and replace** walks cells with a generator that visits each cell once, starting after the active cell and wrapping, and pauses through the shared time slicer every 20,000 cells. Matching is a literal, escaped expression (no user-supplied pattern is ever compiled), so search text cannot cause catastrophic backtracking. Replace all is recorded as one history entry whose changes carry their own sheet index, so one undo restores every sheet. Sort and filter map display rows to source rows, which find does not use, so the panel asks to clear them first.
- **Auto-fit** estimates widths from text (`textUnits`), and `sheetGrid.setColumnWidths` applies them to the axis, the source (saved for XLSX, session-only for a text table) and the layout.

## Session protocol

Large files and hidden tabs are handled by `session.js`:

- Chunked init: `{ type: 'initStart', id, total, chunks, fileName, fileExtension, readOnly, language, pageAppearance, state? }`, then `{ type: 'initChunk', id, index, base64 }` in order, then `{ type: 'initEnd', id }`. Each chunk is decoded into one preallocated `Uint8Array` as it arrives, so there is no giant string and no double peak. A new `initStart` abandons an unfinished transfer, and late chunks of the old one are ignored. A protocol error shows the preview page with the reason. The single `init` message still works.
- Reload: `init` and `initStart` may carry `reload: true` and `onDisk: false` (untitled, no Refresh button); see Live refresh.
- Remembered position: the webview saves scroll, zoom, PDF page, sheet and selection through `acquireVsCodeApi().setState` (debounced, and at once when the tab is hidden), and restores it after the file is drawn. `state` in `init` wins over the webview's own copy. State for another file name is ignored, and everything restored is sanitised (plain numbers, short strings).
- `requestSave` may arrive at any time and any number of times.

## Live refresh

Files open in the viewer change under it (agents rewrite them), so the host follows each open document.

- `src/documentWatcher.ts` creates one `FileSystemWatcher` per panel with a `RelativePattern` whose base is the file's folder and whose pattern is the exact file name (a name with glob characters is matched by listening to the folder and keeping only the exact URI). It is disposed with the panel. `statStamp` reads size and mtime through `vscode.workspace.fs`, so remote files work.
- `src/liveRefresh.ts` holds the logic that has no `vscode` import, so it is unit-tested: `RefreshScheduler` (300 ms debounce, two stats 150 ms apart must agree, 1 s minimum between starts, one pending follow-up while busy), `decideAutoRefresh` (mode and dirty state to reload, notify or ignore), `sameStamp`, `watchPatternFor`, `parseAutoRefreshMode`.
- `viewerProvider.ts` wires them in: `onDiskChanged` compares the settled stamp with `document.diskStamp` (taken before every read from disk and after every save, so our own save never triggers a reload), asks `decideAutoRefresh`, and either calls `reloadFromDisk` or posts `diskStatus: 'changed'`. `onDiskMissing` posts `diskStatus: 'deleted'`. `reloadFromDisk` calls `sendInit` with `{ reload: true }` (the same single or chunked init as a first open, with `reload: true` in the header) and waits for the page's `rendered` message (15 s cap) before the scheduler may run again. A read error or an over-limit file is sent as `reloadFailed` and the page keeps its content. A streamed file gets a `uv=<mtime>-<size>` query on its resource URI so the webview fetches it again.
- Dirty state has one owner, the host: `PendingBytes.dirty` or a restored backup. The page does not track it. The page's `refresh` message carries `discard: true` only from the banner's "Reload from disk" button; every other refresh asks first with a modal. When VS Code shows the tab as dirty, the confirmed path runs `workbench.action.files.revert`, which clears the dirty mark and reloads through `revertCustomDocument` (that now also sends `reload: true`).
- Save guard: `writeFromWebview` stats the target before an in-place save and, if its stamp differs from `document.diskStamp`, asks before overwriting. A hidden tab rebuilt from its cached edits compares the disk with `diskStamp` and shows the banner if the file moved on meanwhile.
- Page side (`viewer.js`): a message with `reload: true` makes `beginDocument` capture the live place first (`captureSnapshot`: each viewer's `captureState` plus scroll offsets), release the old viewer exactly as for a new document, and open the new content with that snapshot as its remembered state, so every viewer's existing `restoreState` does the rest. `diskStatus` shows or hides the banner (`#uv-disk-banner`); `reloadFailed` shows the reason in the same banner; `announceUpdate` writes the status line.
- Settings and keys: `ultimateViewer.autoRefresh` is read at event time, so changes apply live. Command `ultimateViewer.refresh`, editor title button and keybinding (`ctrl+alt+r`, `cmd+alt+r`) are active when `activeCustomEditorId =~ /^ultimateViewer\./`.

## Review changes

`src/review/` holds the host side, none of it importing `vscode` except the controller, the Git reader and the extraction bridge.

- `BaselineStore` keeps per-document slots (current, previous, saved, undo, git) under one cap (`review.maxBaselineMB`), a buffer shared by two slots counted once, one document limited to half the cap, eviction oldest first.
- `viewerProvider.ts` feeds it: `sendInit` calls `noteLoaded` after every real read of the file, `writeFromWebview` calls `noteSaved`, and after a live or manual reload `publishReviewAfterReload` asks the controller for a summary against Previous. A `ready` from a new page publishes the baseline list.
- `compare.ts` chooses the engine from the file name and header (`kindOf.ts`). Documents go through the `ExtractPort` (`port.ts`); `extractBridge.ts` loads the worker service from `dist/extract` at run time so the web bundle holds no Node code (a guard test checks it).
- Every engine is pure, iterative and bounded; results are `ChangeSummary` structures capped by `capSummary` before posting.
- Revert goes through `ReviewController.revert`: refuse while dirty, modal naming the file, keep the current bytes in the undo slot, write only if the disk stamp still equals the one the viewer loaded, reload the viewer.
- Page: `reviewCore.js` (headline text, pixel diff, cell mark CSS, Node-testable), `reviewView.js` (button, chip, panel, canvas views). Cell marks are a generated style of `#cell-<row>-<col>` selectors, so they survive the sheet's virtual scrolling. Messages: `reviewState` and `reviewImageData` to the page; `reviewCompare`, `reviewAccept`, `reviewRevert`, `reviewUndoRevert`, `reviewImage` to the host.

## Ask AI

A selection in any viewer can be handed to an AI agent. The pieces:

- `src/webview/aiContext.js` (UMD, no DOM): the context object `{ text, kind, location, originalChars? }`, the fixed prompt format, truncation at a boundary, marker defusing, location labels per viewer kind and `validateContext`. The page and the host both use it (the host imports it through `aiContext.d.ts`), so the preview the person sees and the prompt that is sent come from one function.
- `src/webview/aiViewers.js`: the `getAiSelection(ctx, { explicit })` hook of the viewer registry (documented in `registry.js`, optional per viewer) for the DOM viewers (PDF, Word and other documents, Markdown, the preview page, PowerPoint, archives, SQLite, columnar data, notebooks, images, diagrams), attached once at start-up to every registered viewer that has none. The hex and spreadsheet viewers define the hook themselves because their selection lives in their own model.
- `src/webview/aiToolbar.js` and `aiToolbar.css`: the floating bar, target menu, preview dialog and notice. It reads the selection on `selectionchange`, mouse up and key up (debounced), asks the active viewer entry, and positions itself from the selection's last client rectangle (or the viewer's `anchorEl`). It posts `aiTargets` and `askAi` and listens for `aiTargets`, `askAiResult` and `askAiOpen` itself, so the shell only creates it (one guarded block in `viewer.js`).
- Host, in `src/ai/`: `targets.json` (the data-driven registry, version 1) and `targets.ts` (types, validation, `{prompt}` style argument templates, custom targets from the setting); `detect.ts` (editor, extension and command detection against an injected environment); `transports.ts` (command, staging and clipboard, tried in order with automatic fallback, against an injected environment); `staging.ts` (the `ultimateviewer-context` content provider and preview tab); `paths.ts` (workspace relative path from the document URI); `aiSettings.ts`; `bridge.ts` (orchestration, never throws to the page, logs metadata only).
- Messages (validated in `src/messages.ts`): page to host `aiTargets` and `askAi { action, prompt?, targetId, context }` where `context` is `{ text, kind, location, originalChars? }` and `location` holds only strings and numbers; host to page `aiTargets { targets, defaultId, lastAction, enabled, confirmBeforeSend, maxChars, relativePath }` and `askAiResult { ok, targetId, transport, message }`. The host recomputes the relative path, the task text, the prompt and the limit; the page's own path, if it sent one, is ignored.
- Adding an agent needs no code: add an entry to `src/ai/targets.json` (id, label, `extensionId` or `appNames`, `detectCommands`, ordered `transport`, `testedVersions`, `notes`, `verified`). The unit test validates the shipped file.
- Tests: unit (`aiContext`, `aiTargets` for loading, detection and paths, `aiTransports`, `aiMessages`, `aiI18n`), browser (`ask-ai.e2e.mjs` with the host simulated by the harness and the host's own message validator), and a real-editor suite (`test/integration/askAi.ts`) that loads a fake agent extension (`test/integration/fixtures/fake-agent`) registering the same command ids as the shipped targets and records the arguments and, for staging, the active editor's scheme and selected text.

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

## Columnar data

The viewer holds the file bytes (up to `maxFileSizeMB`) and reads from them lazily: Parquet reads only the footer at open and then the row groups and pages that cover the rows on screen (hyparquet with an offset index when the file has one), Arrow keeps zero-copy views over the bytes, Avro scans block headers only. The grid asks for a window of rows, `createBlockCache` fetches 256-row blocks (32 kept), and the DOM holds only the visible rows. Above 10 million pixels of scroll height the scroll position is scaled to the row count, so any row count works; keyboard navigation and Go to row reach exact rows. Sorting and filtering read every row, so they are offered only up to 100,000 rows and 4 million cells (`LIMITS.SORT_ROWS`, `SORT_CELLS`). Streaming data files by byte range was not needed and is not enabled (`formats.ts` is unchanged), so the folder is not exposed to the webview. Export posts `exportFile` with format `csv` or `json`.

## Content font

`src/webview/libs/fonts/NotoSerifBengali-subset.woff2` (OFL 1.1, source and hashes in `NOTICE-NotoSerifBengali.md` and `MANIFEST.json`) is declared in `src/webview/contentFont.css` as the family `UV Content Font` with `unicode-range: U+0980-09FF, U+0964-0965, U+200C-200D, U+25CC` and `font-display: swap`. The stylesheet defines `--uv-content-family` on `:root`; every font stack that can show text (`--font-family` of the page, code and preformatted stacks, print and export stacks) starts with `var(--uv-content-family)`. The webview policy already allows `font-src` for the extension origin, so the policy did not change.

`src/webview/contentFont.js` (`UVContentFont`) covers what CSS cannot: it sets `data-uv-content-font` on the document (`notoSerif` or `editor`; `editor` points the variable at a family that does not exist, so the editor's fonts apply), prefixes the inline or style-sheet font stack of elements that hold Bengali text in documents that name their own fonts (Word, ODT, RTF, EPUB, email, slides, cells; remembered in `data-uv-cf-orig` and undone in `editor` mode; never inside editable surfaces), watches for new content with a debounced `MutationObserver`, and `embeddedFontFace()` returns the `@font-face` rule with the file as a `data:` URI. The host sends the setting in the init header (`contentFont`) and a `{ type: 'contentFont', value }` message when the configuration changes (`viewerProvider.broadcastContentFont`).

Page images (print, PDF export) are separate documents. `pageRaster.rasterize` appends the embedded face to the page's style block only when the page text holds Bengali characters, and `mdExportUi` passes the same rule to `buildHtmlDocument` for HTML export, so a document without Bengali carries nothing extra.

## Exporting Markdown

The Export menu builds the file in the webview and posts `exportFile` (name, format, bytes). `viewerProvider.ts` hands it to `exportFile.ts`, which shows a Save dialog (suggesting the source folder), writes with `workspace.fs` and replies `exportSaved` or `exportCancelled`. Nothing is written without the user choosing a location.

## Printing

Printing was investigated first, with evidence, because it decides the design. `window.print()` is a no-op in a VS Code webview. Results (2026-11-08):

| Environment | `window.print()` | Evidence |
|---|---|---|
| Real VS Code 1.145.2 on macOS (Electron 43.8.3, Chrome 150), a viewer tab | Returns without an error, shows nothing, and `beforeprint` never fires. A print from a hidden iframe inside the webview also does nothing. | `test:integration`-style run with a temporary probe in the page: `{"printReturned":true,"iframePrint":"returned","events":[]}` |
| Chrome, a page in an iframe with the sandbox VS Code gives webviews (`allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-downloads`, no `allow-modals`) | Blocked: the console says "Ignored call to 'print()'. The document is sandboxed, and the 'allow-modals' keyword is not set." No `beforeprint`. | Playwright probe against a local page |
| The same iframe with `allow-modals` added | Works (`beforeprint` fires). Not available to an extension, because the editor owns the iframe's sandbox. | Same probe |
| Chrome, top-level page | Works (`beforeprint` fires). | Same probe |
| Browser build (vscode.dev, github.dev) | Not run against the real site. The webview there is the same kind of sandboxed iframe, so it is expected to be blocked in the same way. | Sandbox probe above (proxy, not the real site) |

So Print never calls `window.print()`. It builds a print-ready PDF in the webview and the host gets it:

1. **Source.** Each viewer gives a print source (`print(ctx)` or `printData(ctx, limits)` on its registry entry, or `printProviders.js` for the formats that need only what is on the page). A PDF prints its own bytes (the annotated bytes when it can be annotated). Everything else is a layout: `flow` (blocks that continue over pages: Markdown, documents, a sheet, text) or `pages` (ready-made pages: Word pages, one image).
2. **Pages.** `printCore.paginate` splits a flow into A4 pages by measured block heights. A block that fits a page is never split, a heading stays with the block after it, a table continues with its header row repeated, a block taller than a page (a long code block) is cut on line boundaries. Each page is drawn by `pageRaster.js` (see "Page drawing" below) one at a time, becomes a JPEG, and `printCore.buildPdf` writes the PDF. Memory is bounded by one page canvas at a time plus the JPEGs.
3. **Delivery.** The webview posts `printFile` (name, bytes), validated in `src/messages.ts` (safe name ending `.pdf`, `%PDF-` header in the first 1024 bytes, size cap). `printFile.ts` writes the bytes to `os.tmpdir()/uv-print-<random>/<sanitised name>-<random>.pdf` (desktop, local window only, file mode 600) and opens it with `vscode.env.openExternal`, where the system's PDF app shows its native print dialog. The host answers `printOpened`. In the browser build, in a remote window, or if no app opens the file, the host shows the Save dialog through the same code as `exportFile` and answers `printSaved` or `printCancelled`. A failure answers `printFailed`.
4. **Cleanup.** `printTemp.ts` tracks every copy it writes. The oldest is deleted when more than 20 exist, and `deactivate()` deletes the rest (one file and one empty folder at a time, never a recursive delete). Verified in the real editor: the temporary folder was gone after the window closed.
5. **Entry points.** The Print button in the toolbar, `Ctrl+P` / `Cmd+P` while the viewer has focus (a keybinding in `package.json` for `activeCustomEditorId =~ /^ultimateViewer\./`, plus a key handler in the page for the browser build), and the command **Ultimate Viewer: Print** (`ultimateViewer.print`), which posts `print` to the webview.

Budgets (`printCore.LIMITS`): 250 pages per print copy, 20,000 sheet rows by 60 columns, 2,000,000 characters of text, a canvas scale of 1.5 and JPEG quality 0.92. Past a budget the copy is cut and the status says "Printing stopped after N pages." Drawing costs about 1 to 2 seconds per page of text on a laptop (html2canvas); progress is shown and announced. Print copies are always on white paper (the `--uv-*` colours are redefined on the print page), and every clone goes through `UVPrintUi.makeInert` (no scripts, frames, event attributes, javascript links, remote images) before it is drawn, so a hostile document prints the same inert content the viewer shows. The Markdown PDF export uses the same pipeline, so it no longer has a page limit other than the 250-page budget.

PDF output does not go through html2pdf's whole-document path, which drew everything on one canvas and stopped at about 28 pages (Chromium caps a canvas at 32,767 pixels). `mdPdf.js` lays the document out once at the width of a page's text area (A4 or Letter by locale, 12 mm sides, 14 mm top and bottom), measures each top-level block, plans the pages with `planPages`, and then builds a small DOM for one page, draws it with `pageRaster.js` (html2canvas, reached through html2pdf's worker because the bundle keeps html2canvas and jsPDF private), adds the JPEG to a jsPDF document and releases the canvas before starting the next page. The measuring layout is removed from the document before the first page is drawn, because html2canvas clones the whole document for each page. A heading stays with the start of the next block; a table is split between rows with its header repeated; a list between items; a code block between lines; a picture or diagram is capped to one page height; only a block with none of these (one very tall paragraph) is cut by height. The page yields to the event loop after every page, shows `Page n of m`, and the status has a Cancel button that stops before the next page. Work cap: 2,000 pages or 150 MB of page images (the raster scale and JPEG quality fall in steps as the page count grows), with a message naming the limit. Pages are pictures, so text is not selectable: an invisible text layer would need jsPDF's built-in fonts, which cannot draw Bengali or most non-Latin scripts. The front matter block is left out of HTML, PDF and Word bodies; its `title` and `author` become the document title and author of each output (plain text, control characters removed, 200 characters at most), and the file name is the title when there is none.

### Page drawing

html2canvas re-implements text layout and measures with its own font metrics, so printed pages showed lost inline-code text, table cells overprinting their neighbours, words overprinting at line starts, and theme colours on paper. `pageRaster.js` draws pages with the browser's own layout instead: the page element is serialised (XMLSerializer) into an SVG `foreignObject`, loaded as an `Image` from a `data:` URL, and drawn to a canvas at the page scale, then encoded as JPEG for the PDF writer. Rules it follows:

- The image is a separate document: the page's style sheets do not apply, so each page carries its CSS in a style block (`printCore.pageCss`, the Markdown export palette, a Word file's own styles). Nothing theme-derived reaches the paper; colours come from `printCore.PALETTE` (white paper, `#1f2328` text) and the content's own inline styles. Contrast is tested (`test/print.test.js`: every palette pair and every Markdown export token is at least 4.5:1 on its background).
- Everything it needs travels inside: pictures become `data:` URIs, canvases are read back as PNG, `blob:` URLs and embedded fonts are read into `data:` URIs, and any other reference (remote image, CSS `url()`) is removed. No network, and the webview policy (`img-src data: blob:`) is enough.
- The image must be a `data:` URL, not a `blob:` URL: measured in Chromium and in VS Code 1.145.2, a canvas that drew a `blob:` SVG with a foreignObject is tainted and cannot be read or encoded; a `data:` SVG is clean.
- `drawPage` reads one pixel back to prove the canvas is clean. If drawing or reading fails it falls back to html2canvas through html2pdf (the previous route) and writes one console warning with the error name only, so a page is never lost.

Measured (VS Code 1.145.2, strict policy, one small page): 14 ms with this route against 1049 ms with html2canvas. A 10-page Markdown print took about 0.5 s against about 2 s per page before.

## PDF annotation

`pdfAnnotate.js` (with pure helpers in `pdfAnnotateCore.js`) adds pdf.js's annotation layer, draw layer and annotation editor layer to each rendered page and owns the toolbar. `pdfView.js` calls it at five points (render options, attach and detach a page, scale, rotation, current page). Edits live in pdf.js's annotation storage. Save asks pdf.js for an incremental update and refuses to return it unless it starts with every original byte. Scripting stays off. An existing annotation that has an editor (highlight, free text, ink, stamp) is drawn by pdf.js on the page canvas until it is changed or edit mode is on; from then on the editor draws it and the canvas must skip it. pdf.js decides that from `annotationStorage.modifiedIds`, which it caches and never clears, so `renderOptions` calls `resetModifiedIds()` before every `page.render` (the cache key includes the ids, so the operator list is rebuilt). Render passes `annotationMode: ENABLE_FORMS`, `isEditing` while a mode is on, and the per-page `annotationCanvasMap` that holds stamps drawn on their own canvas. The editor layer gets a `structTreeLayer` stub that answers "no alt text", because `StampEditor.deserialize` calls it. `libs/pdfjs/pdf-annotations.css` is derived by `scripts/make-pdf-annotation-css.mjs`. Editing PDFs are sent as bytes (not streamed) up to 100 MB; larger ones stream read-only.

## SQLite viewer

The page never opens the database itself. On the first database, `sqliteView.js` fetches `libs/sql-wasm-browser.js`, `sqliteCore.js`, `sqliteWorker.js` and `libs/sqljs/sql-wasm-browser.wasm` from the extension folder, joins the three scripts into one Blob and starts a Web Worker from it (a webview cannot start a worker from a cross-origin file; `worker-src` allows `blob:`). The wasm bytes are passed in, so the worker does no fetching. The worker owns the database: `open`, `schema`, `objectInfo`, `page`, `count`, `sql` and `exportCsv` requests, one at a time, answered with plain data.

Time limits are enforced by the page: a request that runs too long, or is cancelled, ends the worker (SQLite on a single thread cannot be interrupted from outside, and sql.js has no interrupt), the pending request fails with a timeout, and the next request starts a new worker that opens the database again from the page's copy of the bytes. Row counts run in the background one at a time and wait while the user is doing something. Nothing in the worker keeps state beyond the open database, so a restart is invisible apart from the delay.

Messages to the host: a CSV export uses the existing `exportFile` message with format `csv` (validated in `src/messages.ts`, saved by `src/exportFile.ts`).

## Saving rebuilds some formats

Workbooks are rewritten by ExcelJS, which can drop features the viewer cannot show, so the first save asks for confirmation (`ultimateViewer.confirmLossySave`). `.xls` is read-only.

## Word editing in place

Word is not rebuilt. `docxEditView.js` draws the pages with docx-preview and keeps `word/document.xml` as a string with a paragraph model (`docxModel.js`, pure, tested in vitest):

- A tokenizer finds every top level paragraph and records its span, its text and whether it is editable. A paragraph is editable only when it holds plain runs (text, tabs, line breaks), bookmarks and spell-check marks; anything else (fields, tracked changes, comments, footnote references, hyperlinks, content controls, equations, drawings, section breaks) makes it read-only.
- After drawing, `alignRendered` matches each drawn paragraph to a model paragraph by text, then the page tags it (`data-uv-p`), marks the read-only ones (`data-uv-lock`, `contenteditable="false"`, striped edge, tooltip) and marks tab spans. A paragraph whose drawn text differs from its XML text becomes read-only, so an edit can never land in the wrong paragraph.
- Typing stays in the browser. The page is read back into the model after 800 ms of quiet, before and after structural edits (Enter, delete, paste, selection replace), and before save, undo and formatting. `applyDomState` turns the page's paragraph list into splices: it patches text inside the runs it overlaps (the first affected run keeps its properties), splits and joins paragraphs while keeping each run's formatting, and drops removed paragraphs, never leaving a table cell without one. Deleting a read-only paragraph, splitting one or reordering paragraphs is refused and the page is redrawn from the model (the whole change is undone).
- Toolbar commands act on the model, not the page (`formatRanges`, `alignParagraphs`): run properties are written in schema order (bold also sets bCs, size also szCs, and so on); the page is then redrawn from the new XML. Undo and redo move through snapshots of the XML string (`textHistory.js`).
- `docxZip.js` writes the file: it reads the zip central directory, compresses only the new `word/document.xml` (same method as the original) and copies every other entry, the central directory records and the end record byte for byte, with new offsets. A save with no edit returns the original bytes. Zip64, split and encrypted files are refused.
- Safety: part up to 50 MB, 100,000 paragraphs, depth 200, 5,000 entries; no DOCTYPE, entity declaration or unknown entity; no network; the finished part must parse with `DOMParser` before it is written.

## Password-protected files

`protection.js` recognises a lock (family `office`, `opendocument`, `zip`, `database`). For the first three, `viewer.js` calls `passwordFlow.js`, which picks the decryptor, shows the shared `passwordPrompt.js` dialog and loops until the password is right, the person cancels or the file turns out to be unsupported. Each decryptor has the same shape: `open(...)` reads and validates the descriptor and throws a `CryptoError` for unsupported or damaged files before any password is asked for, and `unlock(password, { onProgress })` returns the plain package or throws `wrong-password`.

- `cryptoCore.js`: hashing, HMAC, PBKDF2 and AES-CBC through WebCrypto; AES without padding (an extra block that decrypts to valid PKCS#7 padding is appended), AES-ECB (CBC with a zero IV, XORed with the previous cipher block), an own AES block encryptor for the WinZip little-endian counter, capped raw inflate (DecompressionStream, or JSZip on Chromium 102), the limits and `CryptoError`.
- `cryptoOffice.js`: a hardened compound-file reader (sector chains are loop-checked), EncryptionInfo parsing for Agile (4.4) and Standard (x.2), the spin loop in awaitable slices, the Agile HMAC check, segment decryption.
- `cryptoOdf.js`: manifest parsing (no DOM), per-part PBKDF2 and AES-CBC, the checksum of the first 1,024 decrypted bytes, inflate, and a rebuilt plain zip with the encryption elements removed.
- `cryptoZip.js`: central directory reader, ZipCrypto and WinZip AES, and a writer that wraps the same compressed data in a plain zip so the normal archive viewer opens it.

After a successful unlock the shell calls `markDecrypted`: `fileData.decrypted` and `fileData.readOnly` are set, `body.read-only` is added, and `ctx.postMessage`, `ctx.postSave`, `performSave` and the toolbar Save drop every write. The flag is cleared in `beginDocument`, so the next file starts clean. Viewers need no change except that Word edit mode checks `ctx.readOnly`.

## Updates while a window is open

Cause. An editor window keeps running the extension host code it loaded at startup (`dist/extension.js` in memory). The webview pages are different: their scripts, styles and `body.html` are fetched from disk each time a page opens. If the extension is installed over itself (same version with `--force`), auto-updated before a restart, or replaced on a remote host while a window is open, the old host builds pages that load the new files. In the field this showed up as "Print failed. Cannot read properties of undefined (reading 'drawPage')": the old host's hard-coded script list lacked `pageRaster.js`, while the new `printUi.js` called it.

What prevents it.

1. The script list is data. `src/webview/scripts.json` holds the ordered styles and scripts, the Markdown and notebook groups, and the libraries. `src/html.ts` reads it from disk every time a page opens, exactly like `body.html`, so the page always matches the files next to it, even with an old host. `test/bootViewer.js` reads the same file, and the browser test harness fills its script block from it (`test/e2e/harnessHtml.mjs`). Nothing else lists scripts.
2. A build id detects the rest. `src/buildId.ts` hashes the name and content of every file in `scripts.json`, plus `scripts.json` and `body.html` (sha256, first 12 hex characters). `src/updateGuard.ts` takes it at activation (the startup build) and again whenever a page opens (the current build). When they differ, the files changed after this host started: the host shows one non-modal notification per window with a Reload Window button, and sends the page an `updatedOnDisk` message after it reports ready. The page shows a slim banner with the same text and a Reload button that posts `reloadWindow`, which the host turns into `workbench.action.reloadWindow`. Normal use is never blocked.
3. Scripts fail in plain words. `src/webview/skewGuard.js` (`UVSkew`) provides `need(scope, names)`. Print (`printUi.js`), PDF export (`mdPdf.js`) and the Markdown export menu (`mdExportUi.js`) call it before using a global that another script creates. A missing one raises a `SkewError`, shown as "Ultimate Viewer was updated and this window still has the old version. Reload the window and try again." with a Reload button, in English and Bengali. A unit test scans every listed script and checks that each `UV*` global it names is defined by a listed script.

How it is tested. Unit tests cover the manifest, the build id, the messages, the skew path (a window without `pageRaster.js` shows the sentence and the button) and the harness parity. The real-editor suite (`pnpm run test:integration`) opens a Markdown file and a PDF, runs `ultimateViewer.print` and fails on `printFailed`. When `ULTIMATE_VIEWER_TESTING=1`, the host skips opening a PDF app and reports the temporary copy through `testing.onDidPrint`; production behaviour is unchanged.

## Headless extraction

`src/extract/` reads documents without a webview. It is Node-only and sits beside the viewers, not inside them: no file in `src/webview/` imports it and the web bundle does not include it (a test builds the web entry and checks). The programming interface is in [Extract-API.md](Extract-API.md); this section is the design.

Layers, each replaceable on its own:

1. **Entry points.** `index.ts` (`extract`, `describe`, `readPart`, in the calling thread) and `service.ts` (`ExtractService`, a pool of one or two `worker_threads` workers with a FIFO queue, per-call cancellation, a hard timeout that terminates a stuck worker and per-call limits read from settings). `worker.ts` is the worker script; `protocol.ts` defines the messages and validates them on both sides. `scripts/extract-cli.mjs` is a thin developer front end over the compiled `dist/extract/index.js`.
2. **Runner.** `runner.ts` validates the selector, checks the size, detects the kind (`detect.ts`: extension first, content bytes win on a mismatch), builds a `Ctx` (limits, text sink, deadline, signal, warnings, coverage) and calls one extractor. It turns every failure into a typed `{ code, message }` and turns a deadline with text already read into a partial success.
3. **Extractors.** One module per family in `src/extract/extractors/`, all implementing `{ describe(ctx), read(ctx) }` and registered in `registry.ts`. They write text through `ctx.sink` (a capped collector) and report coverage with `ctx.cover(...)`.
4. **Shared safe primitives.** `zip.ts` (central directory reader, ZIP64, declared-size, ratio and entry-count guards, inflate with a hard output cap, never extracts to disk), `xml.ts` (iterative reader with depth and node limits that refuses entity declarations), `bytes.ts` (encoding detection), `input.ts` (file loading with `O_NOFOLLOW`), `limits.ts` (defaults, ceilings, settings conversion), `untrusted.ts` (marking of text for models).
5. **Vendored libraries.** The same hash-pinned files as the webview, loaded by `libs.ts` from `src/webview/libs`: pdf.js (run in the worker thread with its fake worker, no canvas), SheetJS for spreadsheets, sql.js with its WebAssembly file for SQLite, hyparquet and Arrow for columnar data, plus the viewer's own `dataFormat.js` and `avroReader.js` guards. Word, PowerPoint, OpenDocument, EPUB, email, RTF, HTML, archives, images and fonts are read by code in this folder; no library that executes anything is used.

Design decisions and limits worth knowing:

- **Bounded, not streamed.** A file is read into memory (at most 100 MB by default) and parsed; memory is bounded by the file cap, the per-entry and per-part caps and the character cap, not by streaming. PDF is read page by page and released. CSV text is decoded up to 64 MiB.
- **Deadlines.** Every loop calls `ctx.check()`. Calls into a library that cannot be interrupted (SheetJS parsing, `JSON.parse`, sql.js) are covered by the service, which terminates the worker at the deadline plus a grace period. An in-process `extract()` call can overrun in those cases, which is why tools use the service.
- **Excel.** SheetJS reads all spreadsheet formats here (the viewer also uses ExcelJS for `.xlsx` editing). The package is inflated once by `zip.ts` with hard caps before SheetJS sees it, because SheetJS has its own unbounded inflater.
- **Web build.** `worker_threads`, `node:zlib` and the file system do not exist in the web extension host, so tools built on this register on desktop only. The module is built by `esbuild.js` as two extra Node targets (`dist/extract/worker.js`, `dist/extract/index.js`) and is not reachable from `src/extension.ts`.

## Links to a place in a file

One grammar, two ends. `src/webview/location.js` (UMD, tested in Node) parses and formats the fragment syntax and validates a Location object; `src/location.ts` re-exports it with types for the host (`src/webview/location.d.ts`), so the page and the host cannot drift. A Location is a plain object whose keys give its kind (`page`, `sheet`+`cell`, `line`, `heading`, `slide`, `offset`, `row`+`column`, `entry`, `table`, `paragraph`).

Webview side.
- The viewer contract (`registry.js`) gained `locations` (the kinds a viewer accepts), `goTo(ctx, location)` and `currentLocation()`. `register` refuses a `goTo` without `locations`, so the shell can reject a kind a viewer cannot use before calling it. `ctx.say(message)` shows a calm status line.
- `navigation.js` (`UVNavigation`) is the shell side: it validates the location, waits for the first render, calls `goTo`, reports `{ type: 'navigated', ok, id, place }` to the host (`place` is where the viewer says it is now), switches to the hex view for an offset link, and builds the Copy link request from `currentLocation`. `viewer.js` only wires it (`goTo`, `copyLinkRequest` and `linkCopied` messages, the toolbar button, `markLoading` and `markReady` around each render).
- Each viewer implements its own movement next to its own state: `pdfView.js` (`goToLocation`), `spreadsheetView.js`, `markdownView.js` (with `mdLocate.js`, pure line and heading helpers), `docxEditView.js`, `pptxView.js`, `hexView.js`, `zipView.js`, `sqliteView.js`, and `fallbackView.js` for the text preview. Images accept any place.

Host side.
- `viewerProvider.ts` keys every open document by `documentKey(uri)` (`src/uriKey.ts`): the URI without its fragment. VS Code keeps the fragment in the tab's URI (`report.pdf#page%3D3`) and gives it to `openCustomDocument`, so the same file with another fragment is the same document here. `openCustomDocument` reads the fragment and holds the place in `GoToCoordinator` (`src/goToCoordinator.ts`) until the page reports `rendered`; then `goTo` is posted. Every request is answered by `navigated` or fails after 30 s. If a second tab is opened for a file that already has a panel, the new tab is closed after the existing one is moved.
- `provider.openAt(uri, location, open)` reuses an open viewer (reveal and `goTo`; a hidden one waits for its rebuild), or opens the file with `vscode.openWith`, beside any other editor that shows the same file.
- `src/citations.ts` (`CitationService`) holds everything that turns a click into `openAt`: the command, the URI handler, the document link provider (Markdown, plain text, `log`) and the terminal link provider. Document links carry a `command:` URI with `{ uri, location }`; the command validates it again. `src/linkPaths.ts` (pure, tested with a fake workspace) decides inside, outside or invalid; `src/linkTargets.ts` finds the file that exists; `src/linkScan.ts` finds references in a line without regular-expression backtracking (tokens are cut by a fixed delimiter set and checked with string operations; lines are cut at 4,000 characters, tokens at 600); `src/linkUri.ts` reads and builds the open link; `src/copyLink.ts` writes the clipboard text.
- Messages from the page (`copyLink`, `navigated`) are validated in `src/messages.ts` like every other message.
- The extension now activates on `onStartupFinished` and `onUri` so links work before any viewer is open. Activation does nothing heavy.

Tests. Unit: `location`, `links`, `messages`, `registry`, `navigation`, `mdLocate`. Browser: `test/e2e/citations.e2e.mjs` sends `goTo` to each viewer. Real editor: `test/integration/citations.ts` goes through the open link handler, `vscode.open` with fragments, the command, the link providers and the clipboard. The link handler is called through `testing.citations` (only with `ULTIMATE_VIEWER_TESTING=1`) because a `vscode://` URL sent to the operating system would reach whatever editor the machine has registered.

## Hidden-content inspector

Pure scanners in `src/webview/hidden/` (each a UMD module, so Node tests load them directly), a registry, a pure model, and one UI file.

- `core.js`: the finding shape `{ id, scanner, severity, category, where, location, summary, excerpt, detail? }`, the category names, `visible()` (makes control characters visible, 300 characters), and the run (`createRun`): the findings list capped at 500 where a more serious finding replaces a less serious one, `tick()` that hands the thread back every 12 ms and throws on cancel, and `cover()` for the coverage notes.
- `textScan.js` and `instructionPatterns.js`: the checks that apply to any text; large text is cut into 128 KB pieces with a tick between them. The pattern list is data.
- `xmlLite.js`: a tolerant tokenizer for XML and HTML (no `DOMParser`, so it runs in Node). It moves forward with `indexOf`, caps nodes and depth, never expands entities or DOCTYPE, and has an async form that ticks. `mdLinks.js` finds Markdown links in linear time (one regular expression per link costs starts times address length on hostile input).
- Format scanners: `markupScan.js`, `wordScan.js`, `excelScan.js` (sheets are streamed tag by tag, not parsed into a tree), `pptxScan.js`, `pdfScan.js` (its own object, object-stream and content-stream reader: no pdf.js, so it works in Node and does not depend on the PDF viewer), `archiveScan.js` (names only), `imageScan.js`, `sqliteScan.js` (reads the schema table's b-tree). `ooxmlShared.js` holds what the three Office scanners share.
- `index.js` (`UVHidden`): `detect()` chooses the family from content first and extension second, `scan(input, options)` runs the scanner, merges, drops duplicates (including a visible-text note that repeats wording already rated in a hidden carrier), sorts, counts and returns the coverage. A scanner that throws becomes a coverage note; only cancellation stops the scan. `scanSnippet(text, { hidden })` is the entry point for text without a file.
- `report.js` builds the Markdown report and escapes everything that came from the file; `model.js` holds the pure panel logic (grouping, badge, accessible name, the automatic-scan decision, the report file name).
- `hiddenUi.js` (`UVHiddenUi`) and `hiddenView.css`: the button, banner and panel. `viewer.js` creates it once and calls `documentStarted` when a document arrives (the panel then copies the bytes, up to 64 MB, because a viewer can take the original buffer away) and `documentReady` after the file is drawn. The scan yields through a `MessageChannel`, because `setTimeout` is slowed to one second in a background tab. The report is saved through the existing `exportFile` message with format `md` (validated in `src/messages.ts`, written by `src/exportFile.ts`).
- Host: `ultimateViewer.hiddenContent.autoScan` is read in `src/settings.ts` (parsed in `src/hiddenContent.ts`) and sent in the init message as `hiddenAutoScan`. The host does nothing else; no scanning happens in the extension host.
- `Go to` calls `UVRegistry.goTo(ctx, location)` when it exists, else the active viewer's `goTo(ctx, location)`. A finding's `location` uses the citation keys (`page`, `sheet` and `cell`, `line`, `slide`, `paragraph`, `entry`, `offset`).

Security: the scanners read bytes only. They run no code from the file, never use the network, decompress only with a cap (4 KB input slices, output limited), read zip central directories without expanding entries, and treat every parse as untrusted: depth, node, object and finding limits everywhere, with tests that feed truncated, overwritten and random bytes to each scanner.

### Agent tools

`src/agent/` and `src/mcp/` put the extraction core in front of agents. Layers: `agent/toolSpecs.ts` (one definition of the tools, strict input parsing, descriptions for both surfaces), `agent/pathPolicy.ts` (realpath-based root check, no vscode import), `agent/toolRunner.ts` (validate, apply the policy, call `ExtractService`, wrap with `untrusted()`, shape errors and the JSON info part; no vscode import), `agent/mcpConfig.ts` (client snippets). Two front ends: `agent/vscode/*` (language model tools, MCP definition provider, the two commands; bundled to `dist/agent/register.js` and loaded at run time by `src/agentLoader.ts` on desktop only, so the web bundle never contains it) and `mcp/*` (`protocol.ts` is a transport-free JSON-RPC server, `lines.ts` a size-capped line splitter, `args.ts`, `main.ts` the stdio entry bundled to `dist/mcp/server.js`). `package.json` `languageModelTools` is generated from `toolSpecs.ts` and a test compares them. See [Agent-Tools.md](Agent-Tools.md).

## Security

See `SECURITY.md`.

## Tests

`pnpm run test` runs Vitest: Markdown rendering, message validation, the save coordinator, the pure webview modules, and the real `viewer.js` booted in jsdom (`test/bootViewer.js`) against hostile Markdown and archive names, chunked init, remembered position and spreadsheet editing and saving. `pnpm run e2e` drives the same page in Chrome.

## Release pipeline

`brand.config.json` is the source of identity. `apply-brand.mjs` rewrites an explicit allow-list of files (`scripts/data/brand-files.json`); `verify-brand.mjs` gates the build; `build-release.mjs` runs one minified compile, stages the files `vsce ls` lists, overrides the publisher (and README image URLs for the Marketplace) and runs `vsce package` twice into `release-out/` with `SHA256SUMS` and a manifest; `make-sbom.mjs` adds a CycloneDX SBOM. `release.yml` repeats the checks on a `v*` tag, drafts a GitHub Release, and publishes to Open VSX (`ovsx`) and the Marketplace (`vsce publish --oidc`) only after manual approval of the `openvsx` and `marketplace` environments. Steps for the owner: `Release-Runbook.md`.

## PDF view, markup and page tools (2026-11-10)

- `pdfViewModes.js` (settings parsing, spread grouping, scroll and spread layout by moving the existing page elements into `.pdf-spread` containers, hand tool), `pdfPresent.js`, `pdfDocInfo.js`, `pdfDialog.js` (shared modal) and `pdfTools.css`. `pdfView.js` builds the view bar and keeps the render, search and zoom logic; it asks `pdfViewModes` where to scroll and which page is under the eye.
- `pdfMarkupCore.js` (pure): writes Underline and StrikeOut annotations as a PDF incremental update. pdf-lib only reads the structure; the new objects, the changed page or annotation list and a new cross-reference table (or stream, when the file uses one) are appended after the original bytes. `pdfMarkup.js` turns the text selection into quads, draws the pending markup and keeps its undo list; `pdfAnnotate.js` appends the markups to pdf.js's own save and still checks that the original bytes are intact.
- `pdfPagesCore.js` (pure, pdf-lib injected) and `pdfPagesUi.js`: the page tools. Delete, extract and merge copy pages into a new document after cutting references to other pages (`detachPages`); rotate and reorder change the loaded document. The result is sent with the existing `exportFile` message (format `pdf`), so the host's Save dialog decides where it goes and asks before replacing.
- pdf-lib is loaded for every file type (it is in the shared `libs` list in `scripts.json`), 525 KB.
