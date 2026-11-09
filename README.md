# Ultimate Viewer

By [HaorGrix](https://haorgrix.com/), developed by Musfiqur Tuhin.

Open PDF, spreadsheet, Word, PowerPoint, Markdown, archive, audio, video and image files, and more, in an editor tab in VS Code, Antigravity, Cursor and VSCodium. Works on VS Code 1.75 and newer, in forks that use Open VSX, and in the browser on vscode.dev and github.dev. Everything runs offline: no network requests, no telemetry. The interface follows your theme, works with the keyboard and screen readers, and is available in English and Bengali.

![PDF search with thumbnails](https://assets.haorgrix.com/ultimate-viewer/pdf-search.png)

## What you get

- **Opens anything.** The viewer picks a viewer from the file's content. If a file cannot be shown, you get a preview and ways to open it elsewhere, never an error page. It also takes over when a chat panel or AI agent opens a file as plain text.
- **PDF:** continuous scrolling, selectable text, search with highlights (Ctrl/Cmd+F), outline, page thumbnails, zoom, fit to width, rotate. Scroll and spread modes, hand tool, presentation mode, document properties, underline and strikethrough, and page tools (delete, rotate, extract, merge, reorder) that save a new PDF.
- **Review changes:** after an AI agent rewrites an open file, a Changes button shows what changed against the previous version, the Git version or the last saved version: lines, JSON keys, spreadsheet cells, document paragraphs, slides, PDF pages, archive entries, SQLite schema, byte ranges or a pixel difference for pictures. Accept it or revert the file after a confirmation, with Undo revert. Everything stays in memory on your machine. See `documentation/Review-Changes.md`.
- **Ask AI:** select text in any viewer and a small bar offers Explain, Improve, Summarize, Translate and Ask, sending the selection with its file and place (PDF page, sheet and cell range, Markdown line, byte range and more) to Claude Code, GitHub Copilot Chat, Kilo Code or the clipboard. Nothing is sent until you click, and Ultimate Viewer makes no network call. See `documentation/Overview.md` section 4.2.
- **Print:** PDF, Markdown, Word and other documents, the visible sheet of a spreadsheet, images and text, from the Print button, `Ctrl+P` / `Cmd+P` or **Ultimate Viewer: Print**. The editor blocks the system print dialog inside a webview, so Print makes a PDF and opens it in your PDF app to print from there (in the browser build it asks where to save it).
- **Spreadsheets** (`.xlsx`, `.xls`, `.ods`, `.csv`, `.tsv`): formatting, formula bar, sheet tabs, sort, filter, freeze the header row, search with match navigation, selection summary (count, sum, average, minimum, maximum), find and replace, auto-fit column width, insert and delete rows and columns, and Save a copy as CSV, TSV, XLSX or JSON with a warning about what the new format loses. Sheets of any size are windowed: only the visible rows and columns are drawn, so a 1,000,000-row CSV opens in about two seconds and stays smooth.
- **Word** (`.docx`), **PowerPoint** (`.pptx`), **OpenDocument** (`.odt`, `.odp`), **RTF**, **EPUB**, **email** (`.eml`).
- **Password-protected files:** PDF, Word, Excel and PowerPoint (Office 2007 and later, Standard and Agile encryption), OpenDocument (ODF 1.2 AES) and zip (ZipCrypto and WinZip AES) ask for the password and open read-only, so saving can never remove the protection. The password stays in memory and is never stored. 7-Zip and RAR passwords are not supported.
- **Markdown:** syntax-highlighted code, maths, Mermaid and Graphviz (DOT) diagrams, contents sidebar, working `#heading` links, edit mode, slide mode, and export to HTML, PDF and Word (`.docx`). PlantUML blocks are shown as text with a notice, because PlantUML needs Java or a server.

- **Markdown:** syntax-highlighted code, maths, Mermaid and Graphviz (DOT) diagrams, contents sidebar, working `#heading` links, edit mode, slide mode, and export to HTML, PDF and Word (`.docx`). PDF export has no 28-page limit: it draws one page at a time, up to 2,000 pages or 150 MB, with progress and Cancel, and takes the title and author from the front matter. PlantUML blocks are shown as text with a notice, because PlantUML needs Java or a server.
- **Hidden content check** (a **Hidden** button in every viewer): finds what a reader cannot see and what AI agents would read, such as hidden or white text, comments, tracked changes, speaker notes, hidden sheets and slides, PDF layers, annotations and scripts, invisible and look-alike characters, hidden messages in Unicode tag characters, and wording aimed at AI agents. It rates each finding, says what it could not check, and exports a Markdown report. It runs on your computer and uploads nothing. See the Overview.
- **Archives:** ZIP, TAR, TGZ and GZ, with a preview of the files inside.
- **SQLite databases** (`.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3`, or any file with the SQLite header): read-only. Tables, views and indexes with row counts, schema, a paged and sortable grid with a filter, a SQL box for one read statement with a time limit, BLOB and image preview, copy, and CSV export. Opened in memory (up to 200 MB), never modified.

- **Archives:** ZIP (and JAR, APK, VSIX, WHL, NUPKG), TAR, TGZ, GZ, 7Z, RAR (read-only), CAB, TAR.XZ, TAR.BZ2 and ZST, with sizes and a preview of the files inside. Archives inside archives open in the viewer. Encrypted 7Z and RAR archives are reported (libarchive cannot decrypt them). Nothing is extracted to disk.
- **Images** (PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, SVG): zoom, pan, photo details. **Audio and video:** streamed, so large files do not fill memory.

- **Images** (PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, SVG, TIFF, PSD, ICNS): zoom, pan, photo details. TIFF has a page switcher, PSD shows the merged image and a layer list, ICNS has a size picker. **Audio and video:** streamed, so large files do not fill memory.
- **Links to a place.** Open a file at a page, cell, line, slide, heading, byte offset, archive entry or table row from a link such as `report.pdf#page=12`, `sales.xlsx#Sheet1!B7` or `guide.md:40` (in chat, Markdown, logs and the terminal), the `vscode://haorgrix.ultimate-viewer/open` link or the **Open File at a Place** command. **Copy Link to This Place** (`Ctrl+Alt+L`) makes one. Files outside the workspace always ask first. See [documentation/Overview.md](documentation/Overview.md) section 4.2.
- **Fonts** (TTF, OTF, WOFF, WOFF2, TTC): specimen with editable text, size, weight and variable axes, glyph grid, character map, names, licence, metrics, scripts and OpenType features.
- **Readable by AI agents.** A headless reader (`src/extract/`) turns PDF, Word, Excel, PowerPoint and about 30 other formats into text and structure, in pieces, offline, with hostile-file limits. Editor language model tools and a stdio MCP server (`dist/mcp/server.js`) give agents three read-only tools (describe, read, read part), limited to folders you allow and marked as untrusted data. Desktop only. See `documentation/Agent-Tools.md`.
- **Draw.io diagrams** (`.drawio`, `.dio`, `.drawio.xml`): pages, zoom, pan, search and export of the current page as SVG, drawn offline by the viewer's own renderer.

![Spreadsheet](https://assets.haorgrix.com/ultimate-viewer/spreadsheet.png)

## Formats

| Format | Open | Edit and save |
|---|---|---|
| `.xlsx`, `.csv`, `.tsv` | yes | yes |
| `.xls` | yes | no, read-only |
| `.docx` | yes | opt-in (`ultimateViewer.editWordDocuments`): text, paragraphs and basic formatting are written into the original file; headers, footers, comments, tracked changes, fields and footnotes are kept and not editable |
| `.md`, `.markdown` | yes | yes |
| `.ipynb` | yes, drawn and never run (nbformat 3 and 4) | no |
| Word reading tools, slide bar, Mermaid files, extra audio and Office types, SQLite info tab | yes: see the file type pages | no |
| Any file, as bytes | yes: hex view (button on the preview page, or **Open as Hex**) | no |
| `.pdf` | yes | yes: highlight, text, drawing, images, form fields (saved as an incremental update) |
| `.zip` | yes | no |
| `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3` | yes, read-only (up to 200 MB) | no |
| `.zip`, `.jar`, `.apk`, `.vsix`, `.whl`, `.nupkg` | yes | no |
| `.7z`, `.rar`, `.cab`, `.tar.xz`, `.tar.bz2`, `.zst` | yes | no |
| `.parquet`, `.arrow`, `.feather`, `.arrows`, `.avro` | yes: schema, windowed grid, row detail, CSV and JSON export | no, read-only |
| `.mp3`, `.wav`, `.mp4`, `.mov`, `.webm` | yes, streamed | no |
| `.png`, `.jpg`, `.gif`, `.webp`, `.bmp`, `.svg` | yes, streamed | no |
| `.tif`, `.tiff`, `.psd`, `.icns` | yes | no |
| `.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc` | yes | no |
| `.drawio`, `.dio`, `.drawio.xml` | yes, export page as SVG | no |

Saving a Word or Excel file rebuilds it from what the viewer shows. Features it cannot display (tracked changes, headers and footers, charts, pivot tables, macros) can be lost, so the extension asks before overwriting. Use Save As for important originals.

| Light and dark | Bengali |
|---|---|
| ![Markdown, light theme](https://assets.haorgrix.com/ultimate-viewer/markdown-light.png) | ![Bengali interface](https://assets.haorgrix.com/ultimate-viewer/bengali.png) |

## Settings

| Setting | Default | |
|---|---|---|
| `ultimateViewer.maxFileSizeMB` | 100 | Largest document to load. Media and images are streamed. |
| `ultimateViewer.allowEditing` | true | Turn off for a read-only viewer. |
| `ultimateViewer.confirmLossySave` | true | Ask before overwriting Excel files. |
| `ultimateViewer.editWordDocuments` | false | Allow editing Word documents. |
| `ultimateViewer.pageAppearance` | original | `match-theme` recolours PDF and Word pages for dark themes. |
| `ultimateViewer.bengaliFont` | notoSerif | Font for Bengali text: `notoSerif` (bundled Noto Serif Bengali, so conjuncts and vowel signs render correctly on every machine) or `editor` (your own fonts). |
| `ultimateViewer.extract.maxCharacters` | 400000 | Most characters one headless extraction returns. |
| `ultimateViewer.extract.timeoutSeconds` | 30 | Seconds one extraction may run. |
| `ultimateViewer.agentTools.enabled` | true | Let AI agents read documents through editor language model tools. |
| `ultimateViewer.agentTools.mcpAutoRegister` | false | Offer the MCP document reader to the editor's agent. |
| `ultimateViewer.extract.includeComments` | true | Include comments and tracked changes in extracted text, marked as such. |
| `ultimateViewer.hiddenContent.autoScan` | badge | The hidden-content check after a file opens: `badge` (count on the Hidden button), `banner` (also a banner for suspicious findings) or `off`. |
| `ultimateViewer.autoRefresh` | unlessEdited | What an open viewer does when its file changes on disk (an agent rewrote it): `always`, `unlessEdited` or `off`. |
| `ultimateViewer.review.enabled` | true | The Changes button and in-memory earlier versions. |
| `ultimateViewer.review.maxBaselineMB` | 50 | Memory for earlier versions of open files. |
| `ultimateViewer.review.autoShowChip` | true | Count chip after a live reload. |
| `ultimateViewer.ai.enabled` | true | The Ask AI toolbar on a selection. |
| `ultimateViewer.ai.defaultTarget` | empty | The AI target used last. |
| `ultimateViewer.ai.confirmBeforeSend` | true | Show what will be sent before the first send of a session. |
| `ultimateViewer.ai.maxChars` | 20000 | Most characters of a selection that are sent. |
| `ultimateViewer.ai.allowAutoRun` | false | Allow AI routes that start the agent working at once. |
| `ultimateViewer.ai.customTargets` | empty | Your own AI targets (a command and arguments). |

## Commands

**Open With Ultimate Viewer** (also in the Explorer menu), **Open as Text**, **Open as Hex** (also in the Explorer menu), **Refresh** (`Ctrl+Alt+R` / `Cmd+Alt+R`, the title bar button or the toolbar), **Ask AI About Selection** (`Alt+Shift+A`), **Show AI Targets**, **Show Log**.

| `ultimateViewer.links.enabled` | true | Act on links to a place in a file (fragments, the open link, text and terminal links). |
| `ultimateViewer.links.copyFormat` | path | What Copy Link to This Place copies: `path`, `uri` or `both`. |

## Commands

**Open With Ultimate Viewer** (also in the Explorer menu), **Open as Text**, **Open as Hex** (also in the Explorer menu), **Refresh** (`Ctrl+Alt+R` / `Cmd+Alt+R`, the title bar button or the toolbar), **Open File at a Place...**, **Copy Link to This Place** (`Ctrl+Alt+L` / `Cmd+Alt+L`), **Show Log**.

## Themes

Colours come from your editor's theme, so every theme works, light, dark or high contrast, and the viewer changes with it the moment you switch. The document header and footer, spreadsheet cells, Markdown, code blocks, search highlights and thumbnails all follow it. If a theme leaves a combination too hard to read, the viewer corrects it to meet WCAG AA contrast. PDF and Word pages stay white by default; the **Theme** button (or `ultimateViewer.pageAppearance`) recolours them to suit a dark theme.

## Accessibility

Every control has a name, the spreadsheet is exposed as a grid, focus is always visible, status changes are announced, motion respects "reduce motion", and colours follow your theme including high contrast. Text on the accent colour meets WCAG AA contrast. Report problems in the issue tracker.

## Security

Documents are treated as hostile. See [SECURITY.md](SECURITY.md).

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) and [documentation/Architecture.md](documentation/Architecture.md).

## Licence

MIT (set in `brand.config.json`). Third-party libraries and their licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) (generated from `src/webview/libs/MANIFEST.json`).
