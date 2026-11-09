# Store listing: VS Code Marketplace and Open VSX

Written 2026-11-10. Text to paste when publishing 0.3.0. Every statement is listed in [Marketing-Claims.md](Marketing-Claims.md). The values in sections 1 to 3 come from `brand.config.json` and `package.json`; if they change, run `node scripts/apply-brand.mjs` and keep this file in step. The store page itself is `README.md`.

## 1. Identity

| Field | Value |
|---|---|
| Display name | FileGrix: PDF, Word, Excel Viewer, Editor & Converter |
| Product name | FileGrix |
| Extension id (unchanged) | `ultimate-viewer` |
| Publisher, VS Code Marketplace | `haorgrix` (so `haorgrix.ultimate-viewer`) |
| Publisher, Open VSX | `musfiqurtuhin` (so `musfiqurtuhin.ultimate-viewer`) |
| Version | 0.3.0, published as a pre-release first (see [Release-Runbook.md](Release-Runbook.md)) |
| Minimum editor | VS Code 1.75.0 |
| Licence | MIT |
| Homepage | https://haorgrix.com/ |
| Repository | https://github.com/MusfiqurTuhin/ultimate-viewer |
| Issues | https://github.com/MusfiqurTuhin/ultimate-viewer/issues |

Unverified: that the account which publishes owns the Marketplace publisher `haorgrix` and the Open VSX namespace `musfiqurtuhin` (see [Open-VSX-Namespace-Claim.md](Open-VSX-Namespace-Claim.md)).

## 2. Short description

Taken from `brand.config.json` (`description`), 280 characters:

> View, search, edit and export PDF, Word, Excel, PowerPoint, CSV, Markdown, EPUB, archives, SQLite, Parquet and notebooks in your editor. Send any selection to the AI agent you already use, and give agents safe tools and an MCP server to read your documents. Offline, no telemetry.

The word "safe" here is the one soft spot: it means read-only, limited to folders you allow, and marked as untrusted data. If a store reviewer objects, use "read-only tools".

## 3. Categories and tags

Categories (from `brand.config.json`): Visualization, Other.

Tags (the 30 keywords in `brand.config.json`): pdf viewer, pdf reader, pdf annotate, docx viewer, word editor, excel viewer, xlsx viewer, csv viewer, csv editor, markdown viewer, markdown to pdf, markdown to word, markdown to html, pptx viewer, epub reader, zip viewer, sqlite viewer, parquet viewer, jupyter, mcp, ai agent, converter, document viewer, document editor, office viewer, file preview, file converter, custom editor, bengali, accessible.

Unverified: the Marketplace allows at most 30 keywords; the list is exactly 30. "bengali" and "accessible" are keywords, not claims in the text; consider dropping them if the Bengali review and a human accessibility pass are not done by publishing day.

## 4. Long description

The store page is `README.md`; paste the short version below into any field that wants a plain-text summary (for example the GitHub repository description, the Open VSX summary or a blog post).

> FileGrix opens documents, data and media files in an editor tab, inside VS Code and editors built on it. It registers 107 file patterns, from PDF, Word, Excel and PowerPoint to CSV, Markdown, EPUB, archives, SQLite, Parquet, notebooks, images, audio and video, and it falls back to a text or hex preview for anything else.
>
> You can search a document, annotate and fill PDFs, edit spreadsheets and Markdown, edit Word documents when you switch that on, export Markdown to HTML, PDF and Word, save a spreadsheet as CSV, TSV, XLSX or JSON, and print.
>
> FileGrix contains no AI model. It sends the text you select to the AI agent you already use, with the file and the place in it, or puts it on your clipboard. For agents it also provides read-only reading tools and a stdio MCP server, limited to the folders you allow.
>
> It treats every file as hostile input, applies size and time limits, never runs code from a file, and can check a file for hidden content (hidden text, comments, tracked changes, invisible characters, wording aimed at AI agents) before you hand it to an agent. A Changes button shows what an agent changed in an open file and lets you accept or revert it. FileGrix's own code makes no network calls and has no telemetry.
>
> Tested in VS Code 1.145.2 and 1.75.0 on macOS. Other VS Code based editors are expected to work and are not yet tested. FileGrix was called Ultimate Viewer before 0.3.0. MIT licence.

## 5. What's new in 0.3.0

Taken from [CHANGELOG.md](../CHANGELOG.md): the 0.3.0 section plus the entries under "Unreleased" that ship in this version. Unverified: that every Unreleased entry is in the build that will be tagged 0.3.0; check against the tag when cutting the release.

- **New name.** Ultimate Viewer is now FileGrix. The extension id, settings and commands are unchanged.
- **Many more viewers.** PowerPoint, legacy Excel, OpenDocument, RTF, EPUB, email, archives (ZIP, TAR, 7Z, RAR and more), SQLite, Parquet, Arrow, Avro, TIFF, PSD, ICNS, fonts, draw.io, notebooks and a hex view. 107 registered patterns.
- **PDF.** Continuous scrolling, search, outline, thumbnails, scroll and spread modes, presentation mode, annotations written as real PDF annotations, and page tools (delete, rotate, extract, merge, reorder) that save a new file.
- **Spreadsheets.** Find and replace, auto-fit, insert and delete, data profile, CSV format panel (encoding, separator), and Save a copy as CSV, TSV, XLSX or JSON with a loss warning.
- **Markdown.** Maths, Mermaid and Graphviz, contents sidebar, slide mode, export to HTML, PDF and Word.
- **Password-protected files** open read-only (PDF, Office, OpenDocument, zip).
- **Print**, **links to a place** (`report.pdf#page=12`), **live refresh** when a file changes on disk.
- **Ask AI.** Send a selection, with its file and place, to the agent you choose or the clipboard. Nothing is sent until you click.
- **Agent tools.** Editor language model tools and a stdio MCP server that let agents read documents, read-only and limited to allowed folders.
- **Hidden-content check** and **Review changes** for files that an agent has rewritten.
- **Security.** Markdown is sanitised, archive entry names are shown as text, messages from the viewer are validated, SheetJS was upgraded to 0.20.3, and a library manifest with SHA-256 hashes is checked in CI.
- **Compatibility.** Runs on VS Code 1.75 and newer; a web build for vscode.dev and github.dev.
- **Themes and accessibility.** Colours come from your theme, with a contrast guard; controls have names and visible focus.

## 6. Screenshots and clips still to capture

None exist yet for FileGrix. The three files in `images/` (`spreadsheet.png`, `archive.png`, `markdown.png`) are older and may show the old name. Capture all of these from the real editor (not mock-ups), in one theme per image, 1280 by 800 or larger, with sample files that contain no personal data. Marketplace needs PNG or JPEG, no SVG.

Screenshots (15 hero shots; the first is the store's lead image):

| # | File name | What it shows |
|---|---|---|
| 1 | `01-hero-pdf-search.png` | A PDF with search results highlighted, thumbnails and outline open |
| 2 | `02-spreadsheet-formula-bar.png` | An xlsx with formatting, the formula bar, sheet tabs and a selection summary |
| 3 | `03-spreadsheet-find-replace.png` | The find and replace bar on a sheet with matches |
| 4 | `04-save-copy-warning.png` | The warning shown before Save a copy as CSV, listing what is lost |
| 5 | `05-word-outline.png` | A Word document with the outline and the comments and tracked changes switches |
| 6 | `06-markdown-diagrams.png` | Markdown with a Mermaid diagram, maths and the contents sidebar |
| 7 | `07-markdown-export-menu.png` | The Markdown export choices (HTML, PDF, Word) |
| 8 | `08-ask-ai-bar.png` | A selection with the Explain, Improve, Summarize, Translate, Ask bar |
| 9 | `09-ask-ai-targets.png` | Show AI Targets list, with the confirm-before-send preview |
| 10 | `10-hidden-content-panel.png` | The Hidden panel with findings grouped by severity, on a prepared test file |
| 11 | `11-review-changes.png` | The Changes view after a file was rewritten, with accept and revert |
| 12 | `12-archive-extract.png` | The archive viewer with search, checkboxes and Extract selected |
| 13 | `13-sqlite-grid.png` | A SQLite file with table list, schema and grid |
| 14 | `14-pdf-page-tools.png` | The PDF page reorder thumbnail grid |
| 15 | `15-themes-light-dark.png` | The same document in a light and a dark theme, side by side |

Clips (3 short screen recordings, 10 to 20 seconds, MP4 or GIF under 5 MB for the README):

| # | File name | What it shows |
|---|---|---|
| A | `clip-a-open-and-search.mp4` | Double-click a PDF and a spreadsheet in the Explorer, search in both |
| B | `clip-b-ask-ai-selection.mp4` | Select text in a PDF, press Explain, show the prompt preview and where it lands (record only an agent that was actually run) |
| C | `clip-c-agent-rewrite-review.mp4` | An agent rewrites an open file, the viewer reloads, the Changes button shows the difference, revert with Undo revert |

Before publishing, replace the three older images referenced in `README.md` and re-check the README with `node scripts/verify-brand.mjs`.
