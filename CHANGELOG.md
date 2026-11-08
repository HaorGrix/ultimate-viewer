# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] - 2026-11-08 (hex view and Jupyter notebooks)

### Added
- Hex view for any file, written without a library (`hexCore.js`, `hexView.js`): windowed rows, scaled scrolling for files up to 200 MB, go to offset, search for hex bytes or text (UTF-8, ASCII, UTF-16) in 50 ms slices with progress, a data inspector, mouse and keyboard selection, copy as hex, text or a C array, 8, 16 or 32 bytes per row, and grid semantics for screen readers. It is a registry viewer with the id `hex` and kind `hex`, chosen explicitly: the **Open in hex view** button on the preview page, the new command **Ultimate Viewer: Open as Hex** (Command Palette and Explorer menu, Bengali title included), or the host's `viewer: 'hex'` init field. A new validated `viewMode` message lets the host remember the mode; a new host message `setViewer` switches a file that is already open.
- Jupyter notebook viewer for `.ipynb` (`notebookCore.js`, `notebookView.js`): nbformat 3 and 4, drawn and never run. Markdown cells use the sanitised rich renderer, code is highlighted with the notebook language, outputs cover streams, text, HTML (DOMPurify, no scripts, no remote loads), Markdown, LaTeX (KaTeX), PNG, JPEG, GIF, SVG (sanitised, shown as an image), JSON trees and errors. ANSI colours in streams and tracebacks come from an own converter and are built as text nodes; every colour is moved until it reads at 4.5:1 on the theme. JavaScript and widgets are not run and the page says so. Outline sidebar, collapse and expand of outputs, long output cut with an expand control, image size and pixel caps, notebook size cap (50 MB).
- Samples: `all-outputs.ipynb`, `legacy-v3.ipynb`, `hostile.ipynb`, `deep-nesting.ipynb` and a 16 MB `large.bin`. New tests: `hexCore`, `notebookCore`, `hexView`, `notebookView` unit tests and `hex.e2e.mjs`, `notebook.e2e.mjs` in Chrome (axe on three themes, a hostile notebook, a 64 MB file).

### Changed
- `.ipynb` is registered in `package.json` and handled by the takeover rules (text format). No new library: the ANSI converter is about 120 lines and covers SGR codes (16, 256 and truecolour, bold, italic, underline, strike, inverse); other escape sequences are dropped.

## [Unreleased] - 2026-11-08 (Markdown export and diagrams)

### Added
- Markdown Export menu (HTML, PDF, Word) replacing the single Download PDF button. HTML is one self-contained, script-free file. Word is a real `.docx` with heading styles, nested lists, tables, code, quotes, rules, pictures and diagrams. Files are saved through a host Save dialog (new validated `exportFile` message), because a webview cannot download files. The old button relied on a browser download, which a webview cannot do.
- Graphviz DOT diagrams in `dot`, `graphviz` and `gv` fenced blocks, drawn offline with the vendored WebAssembly build and sanitised. A `plantuml` block shows its source and a clear notice (PlantUML needs Java or a server).
- Slide mode for Markdown: keyboard navigation, progress, hidden speaker notes, theme colours, print one slide per page.
- Vendored docx 9.15.3 (MIT) and @hpcc-js/wasm-graphviz 1.30.0 (Apache-2.0); reviewed in `documentation/Dependency-Review.md`.
- Size budgets and a progress bar for exports; PDF is refused above about 28 pages with advice to use HTML or Word.

### Fixed
- PDF export no longer splits headings from their text, code blocks, table rows or diagrams across pages when they fit, and always uses a white page so dark themes do not produce unreadable PDFs.

## [Unreleased] - 2026-11-08

### Changed
- `viewer.js` (2,500 lines) is split into a shell of about 400 lines and one module per format behind a viewer registry (`registry.js`). A new format is one module, one script line and the usual selectors. See `documentation/Architecture.md`, "Adding a format".
- Spreadsheet undo stores small cell deltas instead of a full workbook write per edit (measured on 50,000 rows: 1.4 to 4.6 seconds and 1.6 MB per edit before, 0.03 ms and a few bytes now). Row, column and merge changes still take a snapshot, under a 64 MB budget.
- Saving an unchanged spreadsheet twice reuses the bytes.

### Added
- Chunked file transfer (`initStart`, `initChunk`, `initEnd`) that decodes straight into one preallocated array, and remembered scroll, zoom, PDF page, sheet and selection through the webview state, so the host can stop retaining hidden tabs. The single `init` message still works.
- Hidden tabs no longer keep their page alive (`retainContextWhenHidden` is off). The host caches edited bytes (debounced 500 ms) and the view state (scroll, zoom, page, selection, 64 KB cap) and restores them when the tab is shown again. Backups and saves of a hidden tab use the cache.
- Files over 4 MiB reach the viewer as `initStart`, 4 MiB `initChunk` messages and `initEnd` instead of one huge base64 string.
- PDFs and images stream only above 32 MiB; below that they are sent as bytes, so the document's folder is no longer exposed. Media still always streams.
- "Save As Copy" and cancelling the lossy-save prompt no longer show an error toast.

### Added
- PDF annotation and form filling, saved into the PDF. Highlight selected text (five colours with 7:1 contrast against black text), add text boxes, draw, add a PNG, JPEG, WebP or GIF image, delete annotations, undo and redo. AcroForm fields (text, checkbox, radio, dropdown, list) can be filled. Existing highlights, text boxes, drawings and stamps in a file can be edited too. Links in PDFs now work (web and mail links open through the host).
- Saving a PDF is an incremental update that appends to the original bytes. The webview checks that the result begins with every original byte before it hands the file to the host, so pages, outline and annotations cannot be dropped. For that reason PDF is not a lossy format and no confirmation is asked.
- PDFs over 100 MB (or over `maxFileSizeMB` when that is lower) open read-only with a message. Editing PDFs are sent as bytes so hot exit can restore unsaved annotations.
- Form and hostile (JavaScript actions) PDF samples in `scripts/make-samples.mjs`; `test/e2e/pdf-annotate.e2e.mjs`.
- `scripts/make-pdf-annotation-css.mjs` derives the annotation layer stylesheet from pdfjs-dist 6.5.438 for Chromium 102.

### Changed
- PDF pages now redraw when a layer changes even if their size did not.
- A shim for `AbortSignal.any` (Chromium 116) in `pdfPolyfills.js`.

### Security
- pdf.js upgraded from 3.4.120 to 6.5.438 (legacy build). 3.4.120 allowed a crafted PDF to run script (CVE-2024-4367). PDFs now open with eval and XFA forms off and without `unsafe-eval`; the page allows only `wasm-unsafe-eval` for the JPEG 2000 and JBIG2 decoders.
- ExcelJS 4.4.0 replaced by exceljs-hardened 5.1.0, which fixes zip-bomb, huge-range and forged-sheet-id denial of service. A spreadsheet with a merge over every cell used to crash the page and now opens.
- Spreadsheets are also checked for zip bombs before they are read (512 MB expanded limit).
- Upgraded vendored libraries: html2pdf.js 0.14.0 (jsPDF 4), jszip 3.10.2, docx-preview 0.4.1, marked 18.1.3.
- Development dependencies pinned to patched versions of serialize-javascript, image-size and minimatch, so `pnpm audit` is clean.
- CI now looks every vendored library up in OSV (`pnpm run libs:audit`). The SheetJS 0.20.3 entries are accepted after review (OSV only knows the stale npm package).

### Fixed
- PDF search highlighted the wrong text after a character whose lower-case form has a different length (the dotted capital I).
- Heading links (`#heading`) did not reach headings that contain a link, emphasis or code, because the id was made from the Markdown source. It now follows the rendered text, as GitHub does.
- Images, audio and video made a new object URL on every reload and never released it; the image was not refitted on reload; load handlers stacked up. PowerPoint kept the URLs of a deck that failed. Everything is released when a viewer is replaced or fails.
- A file named `.csv` that was really a spreadsheet was saved as spreadsheet bytes under the `.csv` name. It is now saved as CSV text (one sheet), or refused with a message when text would drop sheets.
- Two quick spreadsheet edits could record their undo snapshots in the wrong order. Edits, undo, redo and save now run one at a time.
- Mermaid diagram renders could overlap after a theme change. They run one at a time.
- The Markdown and Word editors' Ctrl+Z and Ctrl+Y shortcuts were only active after a spreadsheet had been opened in the same tab.
- Saving a `.tsv` wrote UTF-16 text with NUL bytes. It now writes tab-separated text.
- Saving a CSV or TSV added an empty column to every row.
- Opening a date, rich-text or link cell and leaving it replaced the value with quoted JSON and marked the file changed. An untouched cell now stays exactly as it was, and typed text keeps its type (`007` stays text, a link keeps its link).
- A Markdown file or CSV that mentioned `%PDF-` near the top opened on the preview page instead of rendering.
- Delete and Backspace no longer empty cells in a read-only spreadsheet.
- The Markdown formatting buttons now mark the document as changed.
- CSV, TSV and Markdown keep their byte order mark, UTF-16 encoding and Windows line endings when saved.
- Zip previews read only the start of a large entry. Tar previews use the same path.
- Reloading a PDF releases the old viewer. Undo history is cleared on reload.
- Colours that depend on `color-mix()` now have fallbacks for VS Code 1.75.
- Markdown Markdown PDF export works for `.markdown` files and reports failures.
- The `pageAppearance` setting is now registered in `package.json`.

### Changed
- README byline no longer links a personal site.

## [0.3.0] - 2026-11-06

### Security
- Markdown is sanitised with DOMPurify before display. Scripts, event handlers, frames, forms and inline styles are removed.
- Archive entry names are shown as text. A crafted name could previously inject markup.
- The webview can no longer read files next to the open document, except for streamed audio, video and images.
- `unsafe-eval` is now allowed only for PDF and spreadsheet files.
- Messages from the webview are validated for shape and size.
- SheetJS upgraded from 0.18.5 to 0.20.3, which fixes known prototype-pollution and denial-of-service advisories.
- Added `SECURITY.md`, a library manifest with SHA-256 hashes, and a CI check that fails on unrecorded changes.

### Fixed
- In-page Markdown links (`[text](#heading)`) now jump to the heading. Duplicate headings get `-1`, `-2` suffixes.
- `.markdown` files can now be edited, like `.md`.
- Spreadsheet edits no longer rewrite the file on every keystroke. They mark the file as changed, and it is written on Save.
- Two quick saves no longer cause a 15-second hang.
- Unsaved edits now survive a crash or window close (hot exit backup).
- Saves no longer copy the file through a JavaScript array.

### Added
- Settings: `maxFileSizeMB`, `allowEditing`, `confirmLossySave`.
- Commands: Open With Ultimate Viewer, Open as Text, Show Log; Explorer context menu entry.
- A "Ultimate Viewer" output channel replaces console logging.
- A clear message when a document is larger than the size limit.
- A confirmation before overwriting Word and Excel files, because saving rebuilds them.
- Read-only mode hides every editing control.
- Unit tests, a jsdom test that runs the real viewer against hostile files, and CI that type-checks, lints, tests, audits and packages.
- Release workflow that checks the tag against `package.json` and the changelog, then attaches the `.vsix` to a GitHub release.

### Added (since the first 0.3.0 draft)
- PDF viewer rewritten: continuous scrolling with lazy rendering, selectable text, search with highlights and Ctrl/Cmd+F, page thumbnails, zoom, fit to width, page-number box.
- Spreadsheet: sort, filter and freeze the header row (view only, never changes the file); rows load in pages of 500 with a "show more" button instead of silently stopping at 500.
- Interface follows the VS Code theme (light, dark, high contrast) with the HaorGrix palette as accent; Markdown no longer renders as a white page in dark themes.
- Accessibility: names for every icon button, landmark and grid roles, live regions for status, visible focus, reduced-motion and forced-colors support.
- Bengali interface (viewer, settings, commands and messages).
- Word editing is off by default (`ultimateViewer.editWordDocuments`).
- Files are sent to the viewer as binary instead of base64.
- End-to-end tests in Chrome (`pnpm run e2e`).

### Fixed (since the first 0.3.0 draft)
- The selected spreadsheet cell no longer repaints its fill, so white-on-dark header text stays readable.
- The font-size box showed 8 for cells without an explicit size; it now shows the real size and adds fonts the list lacked.
- Toolbar no longer clips on narrow windows; it wraps.
- Library versions recorded in the manifest: pdf.js 3.4.120, ExcelJS 4.4.0.
- Publisher changed to `haorgrix`.

### Added (compatibility)
- Runs on editors from VS Code 1.75 up to the current release. Editors older than 1.85 show a one-time, dismissible notice suggesting an update.
- Web build for vscode.dev and github.dev (`dist/web/extension.js`), tested in a real browser-based VS Code: all four tested formats open and render from a virtual file system.
- PDFs stream from their URL, so large PDFs are no longer copied through the extension host.
- Local and remote files stream; files on virtual file systems are sent as bytes.

### Added (any file, any editor)
- Files opened from chat panels and AI agents (Claude Code, Antigravity's agent, Copilot Chat and others) open in the viewer even when the panel asks for a plain text editor. A binary file forced into a text tab, or Markdown opened through the text API, is handed to the viewer in the same tab. Your own `workbench.editorAssociations` always win, "Open as Text" is respected, and `ultimateViewer.openFromChatsAndAgents` turns it off.
- "Ultimate Viewer (any file)" appears under "Reopen With" for every file type.
- The viewer chooses by content, not by name. A renamed, damaged, empty or unknown file shows a preview (text, JSON or a hex dump) with buttons to open it as text, in another app or in its folder. No file ends in a "Failed to load" page.
- New formats: PowerPoint (`.pptx`), legacy Excel (`.xls`), OpenDocument (`.odt`, `.ods`, `.odp`), RTF, EPUB, email (`.eml`), `.tar`, `.tgz` and `.gz`, and `.ico` and `.avif` images.
- Markdown: syntax-highlighted code, maths (KaTeX), diagrams (Mermaid), a contents sidebar, front matter, safe external links. All offline, all sanitised, all following the editor theme. These libraries load only for Markdown files.
- Image viewer: zoom, pan, fit, keyboard control and photo details (EXIF).
- PDF: outline navigation and page rotation.

### Changed (colour system)
- Full colour redesign. Every colour is now a token taken from the editor's own theme, from the document header and footer to table cells, code blocks, search highlights and PDF thumbnails. Any theme in any VS Code based editor works, and the viewer follows live theme changes with no reload.
- Accessibility guard: the important colour pairs are measured against WCAG 2.2 AA (4.5:1 for text, 3:1 for interface parts) and any pair a theme leaves too weak is corrected automatically, by the smallest shift toward black or white.
- Spreadsheet text colours adapt to the theme: an author's black text no longer disappears on a dark theme, and a filled cell with no text colour gets black or white to suit the fill.
- New setting `ultimateViewer.pageAppearance` and a toolbar button to recolour PDF and Word pages to suit a dark theme.
- Tested against 13 palettes (Dark+, Light+, Monokai, Solarized Light and Dark, Dracula, Nord, GitHub Light, Tokyo Night, High Contrast, High Contrast Light, an unreadable stress theme, and no theme) with an automated axe-core contrast audit on every format.

### Changed
- `.xls` files are read-only (they were saved as XLSX content under an `.xls` name).
- Minimum VS Code version is 1.75.
- Switched to pnpm; TypeScript 5.9, current esbuild and ESLint configuration.
- Webview markup moved to `src/webview/body.html`.
- Removed unused code.

## [0.2.0] - 2026-06-27

### Fixed
- **PDF files now open.** The custom editor was never registered for `*.pdf`, so the (already-implemented) PDF.js viewer was unreachable. Added the `.pdf` selector.
- **Save no longer blanks CSV/TSV files.** The global Save button serialized every spreadsheet type with `xlsx.writeBuffer()`, writing XLSX binary into `.csv`/`.tsv` files and corrupting them. All save paths now route through a single per-type serializer (CSV/TSV as text, XLSX as binary).

### Added
- Standalone image viewer: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.svg`.
- `.markdown` extension now recognized alongside `.md`.
- Editable custom editor: native VS Code dirty indicator, `Ctrl+S`, Save As, and Revert now work for spreadsheet/Word/Markdown views.

### Changed
- Editor `priority` is now `default`, so supported files open in the viewer on double-click.
- Media and images are **streamed via a webview resource URL** instead of being base64-loaded into memory, fixing slowdowns/crashes on large files.
- `retainContextWhenHidden` enabled — switching tabs no longer re-decodes the document.

### Security
- Hardened Content-Security-Policy: nonce-gated inline scripts (removed script `'unsafe-inline'`), explicit `worker-src`/`media-src`/`font-src`.

## [0.1.0] - 2026-06-18

### Added
- Initial release.
- Support for viewing `.xlsx`, `.csv`, `.tsv`, `.docx`, `.pdf`, `.zip`, `.md`, and various media formats.
- Basic editing support for spreadsheets.
- Enterprise-grade codebase improvements including strict linting, CSP security, and modularized dependencies.
