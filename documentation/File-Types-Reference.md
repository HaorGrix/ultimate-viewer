# File Types Reference

**Status:** written 2026-11-09 from the source code of the extension (version in package.json). Every statement was read in the code and is followed by the file it came from, for example (see src/webview/pdfView.js), so you can check it. Where a statement could not be confirmed from code it is marked "not verified". The last section, "Verification of this document", lists how the numbers were counted.

**Who this is for.** Anyone who needs to know exactly what Ultimate Viewer does with a given kind of file, without reading code. Technical words are explained when they first appear and are collected in the [Glossary](Glossary.md). The shorter overview is in [Overview.md](Overview.md); this document goes to the level of single buttons, keys and messages.

## How to read this document

1. Section 1 explains how a file reaches a viewer.
2. Section 2 is a table of every registered file pattern.
3. Section 3 links to one page per family of files, with every feature of every viewer.
4. Section 4 describes the features that every viewer shares.
5. Section 5 lists what is not supported and exactly what happens instead.
6. Section 6 shows how the numbers in this document were checked.

The family pages:

| Family | Page |
|---|---|
| Documents: PDF, Word, OpenDocument text, RTF, EPUB | [file-types/documents.md](file-types/documents.md) |
| Email: EML | [file-types/email.md](file-types/email.md) |
| Spreadsheets: XLSX, XLS, ODS, CSV, TSV | [file-types/spreadsheets.md](file-types/spreadsheets.md) |
| Presentations: PPTX, ODP | [file-types/presentations.md](file-types/presentations.md) |
| Markdown, plain text, code and the preview page | [file-types/markdown-text-code.md](file-types/markdown-text-code.md) |
| Images: PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, SVG, TIFF, PSD, ICNS | [file-types/images.md](file-types/images.md) |
| Audio and video: MP3, WAV, MP4, MOV, WebM | [file-types/audio-video.md](file-types/audio-video.md) |
| Archives: ZIP and relatives, TAR, GZ, ZST, XZ, BZ2, 7Z, RAR, CAB | [file-types/archives.md](file-types/archives.md) |
| Databases: SQLite | [file-types/databases.md](file-types/databases.md) |
| Columnar data: Parquet, Arrow, Feather, Avro | [file-types/columnar-data.md](file-types/columnar-data.md) |
| Fonts: TTF, OTF, WOFF, WOFF2, TTC | [file-types/fonts.md](file-types/fonts.md) |
| Diagrams: draw.io | [file-types/diagrams.md](file-types/diagrams.md) |
| Notebooks: Jupyter | [file-types/notebooks.md](file-types/notebooks.md) |
| The hex view, the any-file editor and the preview page | [file-types/hex-and-other.md](file-types/hex-and-other.md) |

## 1. How a file reaches a viewer

**Two editors.** The extension adds two custom editors to VS Code (a custom editor is a way for an extension to draw its own view of a file in an editor tab). The main one, "Ultimate Document Viewer" (id `ultimateViewer.preview`, priority `default`), is registered for the 86 file patterns in the table below, so those files open in it when you double-click them. The second, "Ultimate Viewer (any file)" (id `ultimateViewer.any`, priority `option`, pattern `*`), is never chosen automatically: it appears under "Open With..." for any file (see package.json).

**Host and page.** The extension has two halves. The **host** runs inside the editor and does what only the editor can do: read and write files, show dialogs, copy to the clipboard, open links. The **page** (a webview, a small web page inside the tab) draws the file. The host sends the file to the page; the page works out what the file really is and chooses a viewer. Messages from the page are checked again by the host before it acts on them (see src/messages.ts). The page is allowed no network (a strict content security policy lets it load only files shipped with the extension, plus `data:` and `blob:` addresses), and scripts are allowed only with a one-time nonce (see src/html.ts).

**The content decides, not the name.** The page looks at the first bytes of the file (the "magic bytes") and, for text, at the first 64 KB. A PNG saved as `photo.jpg` opens as a PNG; a renamed database opens as a database. The name is used only to separate kinds of text (SVG, HTML, JSON, email, Markdown, CSV and TSV, notebooks) and to name the expected type in a message. If a file's name says one type and its binary content says nothing the viewer knows, the preview page explains: "The contents do not look like a {type} file. It may be damaged, or have the wrong extension. Here is a preview instead." (see src/webview/formats.js, src/webview/viewer.js).

**Nothing ends in an error page.** If a viewer cannot open a file, the page shows the **preview page** instead: what the file is, why it could not be opened, a text or hex preview, and buttons to open the file another way (see [file-types/hex-and-other.md](file-types/hex-and-other.md)).

**How the file is delivered.** Audio, video and (above 32 MB) images and PDF are streamed: the page reads them from their address, so the file never passes through memory. Everything else is sent as bytes in the first message, or in chunks for large files. A non-streamed file larger than `ultimateViewer.maxFileSizeMB` (default 100 MB) is not loaded; the page then says "{name} is {size} MB, above the {limit} MB limit. Raise \"ultimateViewer.maxFileSizeMB\" to open it." (see src/formats.ts, src/viewerProvider.ts, src/chunking.ts).

**Words used in the tables.**

- **View or edit.** "View" means read only. "Edit" means the viewer can write the file back. The only editable types are `.xlsx`, `.csv`, `.tsv`, `.md`, `.markdown`, `.pdf` (annotations) and `.docx` (only when `ultimateViewer.editWordDocuments` is on); all need `ultimateViewer.allowEditing` (on by default). This list is enforced and tested (see src/formats.ts, test/matrix.test.ts).
- **Byte-preserving.** A save that leaves every part of the original file that you did not change identical, byte for byte. PDF (incremental update) and Word (only the main text part is replaced) are byte-preserving; Markdown and CSV are saved as the text you see; XLSX is rewritten from scratch, so it is **lossy**.
- **Hostile file.** Every file is treated as if someone built it to harm the viewer. That is why every viewer has size, time, entry and nesting limits, no file ever runs code, and failures end in a message rather than a crash (see the Glossary).

## 2. Every registered file pattern

The 86 patterns of the main editor, in the order of package.json (see package.json, `contributes.customEditors`), grouped by family. The columns are:
The 95 patterns of the main editor, in the order of package.json (see package.json, `contributes.customEditors`), grouped by family. The columns are:

- **Viewer**: the viewer id and its family page.
- **View/edit**: whether the viewer can save the file, in the default settings.
- **What you see**: one line.
- **Size limit**: the limit that applies first. "Host cap" means `ultimateViewer.maxFileSizeMB` (default 100 MB). "Streamed" means files that stream are not limited by that setting. "Per type" limits are given as well.
- **Features**: the number of feature rows (table rows of controls, keys and features) documented for the viewer on its family page, counted by script (see section 6).
- **Tested**: test files that name this extension or its kind, plus `matrix.test.ts`, which tests the host rules (editing, streaming, takeover, script permissions) for every one of the 86 patterns. A path starting with `e2e/` is a browser test; others are unit tests (see test/). Files under `extract/`, `hidden/` and `review/` test the headless reader, the hidden-content scan and the change comparison for that type, not the viewer itself. `e2e/audit-all.mjs` is the accessibility audit, which opens every file of a sample folder that is not in the repository. A kind-level hit is marked "by its kind".
- **Tested**: test files that name this extension or its kind, plus `matrix.test.ts`, which tests the host rules (editing, streaming, takeover, script permissions) for every one of the 95 patterns. A path starting with `e2e/` is a browser test; others are unit tests (see test/). Files under `extract/`, `hidden/` and `review/` test the headless reader, the hidden-content scan and the change comparison for that type, not the viewer itself. `e2e/audit-all.mjs` is the accessibility audit, which opens every file of a sample folder that is not in the repository. A kind-level hit is marked "by its kind".

| Pattern | Viewer | View / edit | What you see | Size limit | Features | Tested |
|---|---|---|---|---|---|---|
| `*.pdf` | pdf ([page](file-types/documents.md)) | Edit (annotations, form fill; incremental save) | Scrolling pages, search, outline, thumbnails, zoom, annotate | Host cap; streamed above 32 MB; edit up to 100 MB | 30 | `e2e/pdf-annotate.e2e.mjs`, `e2e/pdf-annotate-existing.e2e.mjs`, `e2e/formats.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.xlsx` | spreadsheet ([page](file-types/spreadsheets.md)) | Edit (lossy save, asks first) | Grid with formatting, formula bar, sheet tabs, sort, filter, search | Host cap; 512 MB inflated | 42 | `e2e/edit.e2e.mjs`, `e2e/formats.e2e.mjs`, `sheetIO.test.js`; host rules in `matrix.test.ts` |
| `*.xls` | spreadsheet ([page](file-types/spreadsheets.md)) | View | Values of each sheet in the grid, no formatting | Host cap | 42 | `sheetIO.test.js`, `hidden/office.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.csv` | spreadsheet ([page](file-types/spreadsheets.md)) | Edit (text, keeps BOM and line ending) | Grid; over 1 MiB as a large text table | Host cap; 1,048,576 rows, 16,384 columns | 42 | `e2e/edit.e2e.mjs`, `e2e/sheet-virtual.e2e.mjs`, `sheetText.test.js`; host rules in `matrix.test.ts` |
| `*.tsv` | spreadsheet ([page](file-types/spreadsheets.md)) | Edit (text, keeps BOM and line ending) | Same as CSV with tabs | Host cap; 1,048,576 rows, 16,384 columns | 42 | `e2e/edit.e2e.mjs`, `sheetText.test.js`, `review/compare.test.ts`; host rules in `matrix.test.ts` |
| `*.md` | markdown ([page](file-types/markdown-text-code.md)) | Edit (text) | Rendered Markdown, contents sidebar, source editor, export, slides | Host cap | 44 | `e2e/mdrich.e2e.mjs`, `e2e/md-export.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.markdown` | markdown ([page](file-types/markdown-text-code.md)) | Edit (text) | Same as .md | Host cap | 44 | `webview.test.js`, `scriptManifest.test.ts`, `extract/extractors.test.ts`, and by its kind: `hidden/hostile.test.js`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.docx` | docx ([page](file-types/documents.md)) | View; Edit only if editWordDocuments is on (original bytes kept) | Pages with formatting, tables, images; optional editing | Host cap; 200 MB editable | 10 | `e2e/word-edit.e2e.mjs`, `docxZip.test.js`, `e2e/formats.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.zip` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `cryptoZip.test.js`; host rules in `matrix.test.ts` |
| `*.mp3` | media ([page](file-types/audio-video.md)) | View | Audio player | Streamed, not limited by the cap | 7 | `viewers.test.js`, `formats.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.wav` | media ([page](file-types/audio-video.md)) | View | Audio player | Streamed, not limited by the cap | 7 | `formats.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.mp4` | media ([page](file-types/audio-video.md)) | View | Video player | Streamed, not limited by the cap | 7 | `viewers.test.js`, `formats.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.mov` | media ([page](file-types/audio-video.md)) | View | Video player | Streamed, not limited by the cap | 7 | `formats.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.webm` | media ([page](file-types/audio-video.md)) | View | Video player | Streamed, not limited by the cap | 7 | `viewers.test.js`, `formats.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.png` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `formats.test.js`, `e2e/formats.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.jpg` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details and photo data | Streamed above 32 MB; else host cap | 17 | `e2e/viewer.e2e.mjs`, `image.test.js`, `extract/extractors.test.ts`, and by its kind: `formats.test.js`; host rules in `matrix.test.ts` |
| `*.jpeg` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details and photo data | Streamed above 32 MB; else host cap | 17 | `formats.test.js`, `extract/extractors.test.ts`, and by its kind: `e2e/viewer.e2e.mjs`, `image.test.js`; host rules in `matrix.test.ts` |
| `*.gif` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `formats.test.js`, `extract/extractors.test.ts`, `hidden/hostile.test.js`; host rules in `matrix.test.ts` |
| `*.webp` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `formats.test.js`, `extract/extractors.test.ts`, `hidden/hostile.test.js`; host rules in `matrix.test.ts` |
| `*.bmp` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `formats.test.js`; host rules in `matrix.test.ts` |
| `*.svg` | image ([page](file-types/images.md)) | View | Picture drawn safely (no scripts) | Streamed above 32 MB; else host cap | 17 | `formats.test.js`; host rules in `matrix.test.ts` |
| `*.pptx` | pptx ([page](file-types/presentations.md)) | View | Slides as scrolling cards with notes | Host cap | 9 | `e2e/pptx.e2e.mjs`, `e2e/formats.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.odt` | documents ([page](file-types/documents.md)) | View | Paragraphs of text, no layout | Host cap; 200 MB parser input | 0 | `e2e/formats.e2e.mjs`, `formats.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.ods` | spreadsheet ([page](file-types/spreadsheets.md)) | View | Cell values of each table, no formatting | Host cap; 256 sheets | 42 | `e2e/formats.e2e.mjs`, `sheetIO.test.js`, `hidden/office.test.js`; host rules in `matrix.test.ts` |
| `*.odp` | documents ([page](file-types/presentations.md)) | View | Slide titles and paragraphs, no shapes | Host cap; 5,000 slides | 0 | `extract/extractors.test.ts`, `formats.test.js`; host rules in `matrix.test.ts` |
| `*.rtf` | documents ([page](file-types/documents.md)) | View | Paragraphs of text, no layout | Host cap; 200 MB parser input | 0 | `e2e/formats.e2e.mjs`, `formats.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.epub` | documents ([page](file-types/documents.md)) | View | Title, author and chapters as sanitised text | Host cap; 5,000 chapters, 100 MB text | 0 | `e2e/formats.e2e.mjs`, `formats.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.eml` | documents ([page](file-types/email.md)) | View | Headers, body text, attachment list | Host cap; 5,000 parts | 4 | `e2e/formats.e2e.mjs`, `formats.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.tar` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `e2e/formats.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.gz` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 100 MB unpacked | 12 | `e2e/formats.e2e.mjs`, `extract/extractors.test.ts`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.tgz` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 100 MB unpacked | 12 | `e2e/formats.e2e.mjs`, `extract/extractors.test.ts`, and by its kind: `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.7z` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.rar` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.cab` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.xz` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.txz` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.bz2` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.tbz2` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.tbz` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 200 MB input, 5,000 entries, 1 GB declared | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.zst` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 64 MB unpacked | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.tzst` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; 64 MB unpacked | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.jar` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.war` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.apk` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.vsix` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | `archives.test.js`, and by its kind: `e2e/archives.e2e.mjs`, `cryptoZip.test.js`; host rules in `matrix.test.ts` |
| `*.whl` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | `archives.test.js`, and by its kind: `e2e/archives.e2e.mjs`, `cryptoZip.test.js`; host rules in `matrix.test.ts` |
| `*.nupkg` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.xpi` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image | 12 | by its kind (not this exact extension): `e2e/archives.e2e.mjs`, `archives.test.js`; host rules in `matrix.test.ts` |
| `*.ear` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.aar` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.crx` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.cbz` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.kmz` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.ipa` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.appx` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.msix` | archive ([page](file-types/archives.md)) | View | File tree and entry preview | Host cap; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all | 12 | `e2e/archives.e2e.mjs`, `archives.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.ico` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `formats.test.js`; host rules in `matrix.test.ts` |
| `*.avif` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `formats.test.js`; host rules in `matrix.test.ts` |
| `*.db` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema and a read-only SQL box | Host cap; 200 MB | 14 | `e2e/sqlite.e2e.mjs`, `sqlite.test.js`, `hidden/hostile.test.js`, and by its kind: `extract/extractors.test.ts`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.sqlite` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema and a read-only SQL box | Host cap; 200 MB | 14 | `e2e/sqlite.e2e.mjs`, `sqlite.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.sqlite3` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema and a read-only SQL box | Host cap; 200 MB | 14 | `sqlite.test.js`, and by its kind: `e2e/sqlite.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.db3` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema and a read-only SQL box | Host cap; 200 MB | 14 | `sqlite.test.js`, and by its kind: `e2e/sqlite.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.s3db` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema and a read-only SQL box | Host cap; 200 MB | 14 | `sqlite.test.js`, and by its kind: `e2e/sqlite.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.sl3` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema and a read-only SQL box | Host cap; 200 MB | 14 | `sqlite.test.js`, and by its kind: `e2e/sqlite.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.tif` | tiff ([page](file-types/images.md)) | View | Pages of the TIFF as pictures | Host cap; 256 MB, 100 megapixels | 17 | `e2e/images-fonts.e2e.mjs`, and by its kind: `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.tiff` | tiff ([page](file-types/images.md)) | View | Pages of the TIFF as pictures | Host cap; 256 MB, 100 megapixels | 17 | `e2e/images-fonts.e2e.mjs`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.psd` | psd ([page](file-types/images.md)) | View | Merged image and layer list | Host cap; 256 MB, 50 megapixels | 17 | `e2e/images-fonts.e2e.mjs`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.icns` | icns ([page](file-types/images.md)) | View | Each icon size as a picture | Host cap; 64 MB | 17 | `e2e/images-fonts.e2e.mjs`, `imgformats.test.js`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.ttf` | font ([page](file-types/fonts.md)) | View | Specimen, glyphs, characters, details | Host cap; 64 MB | 4 | `e2e/images-fonts.e2e.mjs`, `fontcore.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.otf` | font ([page](file-types/fonts.md)) | View | Specimen, glyphs, characters, details | Host cap; 64 MB | 4 | `e2e/images-fonts.e2e.mjs`, `fontcore.test.js`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.woff` | font ([page](file-types/fonts.md)) | View | Specimen, glyphs, characters, details | Host cap; 64 MB | 4 | `e2e/images-fonts.e2e.mjs`, `fontcore.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.woff2` | font ([page](file-types/fonts.md)) | View | Specimen, glyphs, characters, details | Host cap; 64 MB | 4 | `e2e/images-fonts.e2e.mjs`, `fontcore.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.ttc` | font ([page](file-types/fonts.md)) | View | Specimen, glyphs, characters, details | Host cap; 64 MB | 4 | `fontcore.test.js`, and by its kind: `e2e/images-fonts.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.drawio` | drawio ([page](file-types/diagrams.md)) | View | Pages of the diagram with zoom and search | Host cap; 20 MB, 20,000 cells per page | 18 | `e2e/drawio.e2e.mjs`, `extract/extractors.test.ts`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.dio` | drawio ([page](file-types/diagrams.md)) | View | Pages of the diagram with zoom and search | Host cap; 20 MB, 20,000 cells per page | 18 | `e2e/drawio.e2e.mjs`, `extract/extractors.test.ts`, and by its kind: `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.drawio.xml` | drawio ([page](file-types/diagrams.md)) | View | Pages of the diagram with zoom and search | Host cap; 20 MB, 20,000 cells per page | 18 | `e2e/drawio.e2e.mjs`, and by its kind: `extract/extractors.test.ts`, `e2e/audit-all.mjs`; host rules in `matrix.test.ts` |
| `*.parquet` | data ([page](file-types/columnar-data.md)) | View | Windowed table, schema, row details, export | Host cap; footer 16 MB, page 64 MB | 16 | `e2e/data.e2e.mjs`, `data.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.parq` | data ([page](file-types/columnar-data.md)) | View | Windowed table, schema, row details, export | Host cap; footer 16 MB, page 64 MB | 16 | `e2e/data.e2e.mjs`, `data.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.pq` | data ([page](file-types/columnar-data.md)) | View | Windowed table, schema, row details, export | Host cap; footer 16 MB, page 64 MB | 16 | `e2e/data.e2e.mjs`, `data.test.js`, `gapA.test.js`, `e2e/gap-a.e2e.mjs`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.arrow` | data ([page](file-types/columnar-data.md)) | View | Windowed table, schema, row details, export | Host cap; footer 16 MB, page 64 MB | 16 | `e2e/data.e2e.mjs`, `data.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.feather` | data ([page](file-types/columnar-data.md)) | View | Windowed table, schema, row details, export | Host cap; footer 16 MB, page 64 MB | 16 | `e2e/data.e2e.mjs`, `data.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.arrows` | data ([page](file-types/columnar-data.md)) | View | Windowed table, schema, row details, export | Host cap; footer 16 MB, page 64 MB | 16 | `e2e/data.e2e.mjs`, `data.test.js`, and by its kind: `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.avro` | data ([page](file-types/columnar-data.md)) | View | Windowed table, schema, row details, export | Host cap; footer 16 MB, page 64 MB | 16 | `e2e/data.e2e.mjs`, `data.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.ipynb` | notebook ([page](file-types/notebooks.md)) | View | Cells and outputs, never run | Host cap; 50 MB, 5,000 cells | 14 | `e2e/notebook.e2e.mjs`, `notebookView.test.js`, `extract/extractors.test.ts`; host rules in `matrix.test.ts` |
| `*.jsonl` | data ([page](file-types/columnar-data.md)) | View | JSON Lines as a table: columns are the keys, one row per line, skipped lines counted | Host cap; 256 MB, 1,000,000 rows, 500 columns, 4M characters per line | 16 | `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.ndjson` | data ([page](file-types/columnar-data.md)) | View | JSON Lines as a table: columns are the keys, one row per line, skipped lines counted | Host cap; 256 MB, 1,000,000 rows, 500 columns, 4M characters per line | 16 | `gapA.test.js`, `e2e/gap-a.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.dotx` | docx ([page](file-types/documents.md)) | View (macros are never run) | Pages with formatting, tables, images; outline, search, zoom, comments, tracked changes | Host cap | 16 | `e2e/word-view.e2e.mjs`, `docxTools.test.js`; host rules in `matrix.test.ts` |
| `*.dotm` | docx ([page](file-types/documents.md)) | View (macros are never run) | Pages with formatting, tables, images; outline, search, zoom, comments, tracked changes | Host cap | 16 | `e2e/word-view.e2e.mjs`, `docxTools.test.js`; host rules in `matrix.test.ts` |
| `*.docm` | docx ([page](file-types/documents.md)) | View (macros are never run) | Pages with formatting, tables, images; outline, search, zoom, comments, tracked changes | Host cap | 16 | `e2e/word-view.e2e.mjs`, `docxTools.test.js`; host rules in `matrix.test.ts` |
| `*.xlsm` | spreadsheet ([page](file-types/spreadsheets.md)) | View (macros are never run) | Grid with formatting, formula bar, sheet tabs, sort, filter, search | Host cap; 512 MB inflated | 42 | `e2e/formats.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.xltx` | spreadsheet ([page](file-types/spreadsheets.md)) | View (macros are never run) | Grid with formatting, formula bar, sheet tabs, sort, filter, search | Host cap; 512 MB inflated | 42 | `e2e/formats.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.xltm` | spreadsheet ([page](file-types/spreadsheets.md)) | View (macros are never run) | Grid with formatting, formula bar, sheet tabs, sort, filter, search | Host cap; 512 MB inflated | 42 | `e2e/formats.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.pptm` | pptx ([page](file-types/presentations.md)) | View (macros are never run) | Slides as scrolling cards with notes; slide bar, jump, keys, zoom | Host cap | 12 | `e2e/pptx.e2e.mjs`, `pptxNav.test.js`; host rules in `matrix.test.ts` |
| `*.ppsx` | pptx ([page](file-types/presentations.md)) | View (macros are never run) | Slides as scrolling cards with notes; slide bar, jump, keys, zoom | Host cap | 12 | `e2e/pptx.e2e.mjs`, `pptxNav.test.js`; host rules in `matrix.test.ts` |
| `*.potx` | pptx ([page](file-types/presentations.md)) | View (macros are never run) | Slides as scrolling cards with notes; slide bar, jump, keys, zoom | Host cap | 12 | `e2e/pptx.e2e.mjs`, `pptxNav.test.js`; host rules in `matrix.test.ts` |
| `*.mmd` | markdown ([page](file-types/markdown-text-code.md)) | View | The whole file drawn as one Mermaid diagram by the Markdown viewer | Host cap | 44 | `diagramFile.test.js`, `integration/suite.ts`; host rules in `matrix.test.ts` |
| `*.mermaid` | markdown ([page](file-types/markdown-text-code.md)) | View | The whole file drawn as one Mermaid diagram by the Markdown viewer | Host cap | 44 | `diagramFile.test.js`, `integration/suite.ts`; host rules in `matrix.test.ts` |
| `*.cur` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `viewers.test.js`; host rules in `matrix.test.ts` |
| `*.apng` | image ([page](file-types/images.md)) | View | Picture with zoom, pan, details | Streamed above 32 MB; else host cap | 17 | `viewers.test.js`; host rules in `matrix.test.ts` |
| `*.ogg` | media ([page](file-types/audio-video.md)) | View | Audio player (playback depends on the editor's browser engine) | Streamed, not limited by the cap | 7 | `viewers.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.flac` | media ([page](file-types/audio-video.md)) | View | Audio player (playback depends on the editor's browser engine) | Streamed, not limited by the cap | 7 | `viewers.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.m4a` | media ([page](file-types/audio-video.md)) | View | Audio player (playback depends on the editor's browser engine) | Streamed, not limited by the cap | 7 | `viewers.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.aac` | media ([page](file-types/audio-video.md)) | View | Audio player (playback depends on the editor's browser engine) | Streamed, not limited by the cap | 7 | `viewers.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.aiff` | media ([page](file-types/audio-video.md)) | View | Audio player (playback depends on the editor's browser engine) | Streamed, not limited by the cap | 7 | `viewers.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.amr` | media ([page](file-types/audio-video.md)) | View | Audio player (playback depends on the editor's browser engine) | Streamed, not limited by the cap | 7 | `viewers.test.js`, `host.test.ts`; host rules in `matrix.test.ts` |
| `*.gpkg` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema, read-only SQL box and an Info tab | Host cap; 200 MB | 16 | `e2e/sqlite-info.e2e.mjs`; host rules in `matrix.test.ts` |
| `*.sdb` | sqlite ([page](file-types/databases.md)) | View (read-only SQL) | Tables, schema, read-only SQL box and an Info tab | Host cap; 200 MB | 16 | `e2e/sqlite-info.e2e.mjs`; host rules in `matrix.test.ts` |

The pattern `*` of the any-file editor has no extension of its own. Files that reach it are shown by whichever viewer their content selects, or by the preview page.

## 3. Features of each family

Open the family page for the full detail: each toolbar button by name and id, each keyboard shortcut, panels, status texts, zoom levels, search, sort and filter, selection, accessibility roles and announcements, editing and saving, limits and messages, print and export, Ask AI, go to a place, live refresh, hidden-content scan coverage, review-changes comparison, headless extraction coverage, languages and known limits. The links are in the table at the top.

## 4. Features every viewer shares

### 4.1 The header (every file)

Every tab has a header with the file name and a toolbar of buttons. A button appears only when it applies (see src/webview/body.html, src/webview/viewer.js).

| Control | Id | When it shows | What it does |
|---|---|---|---|
| Changes | global-tb-review | When Review changes is on (`ultimateViewer.review.enabled`); placed first | Opens the change panel (section 4.9). A count chip appears after a live reload. |
| Copy link | global-tb-copylink | When the viewer can say where you are: PDF, Word, PowerPoint, Markdown, spreadsheets, SQLite, archives, hex view and the text preview | "Copy link to this place (Ctrl+Alt+L)". |
| Refresh | global-tb-refresh | When the file is on disk (not for an unsaved new file) | "Refresh from disk (Ctrl+Alt+R)". Reloads the file. |
| Edit | global-tb-edit | Word and Markdown, when editable | Switches between viewing and editing. The label changes to "Preview" while editing. |
| Save | global-tb-save | Spreadsheets, Word, Markdown, when editable | "Save Document". Goes through the editor so the unsaved-changes marker, backups and Save As stay in step. |
| Theme | global-tb-appearance | PDF and Word | "Match theme colours" / "Original colours" (aria-pressed). See 4.2. |
| Export | global-tb-pdf | Markdown | A menu: HTML, PDF, Word. |
| Slides | global-tb-slides | Markdown | "Present as slides". |
| Print | global-tb-print | Types that can print (4.4) | "Print (Ctrl+P)". |
| Hidden | global-tb-hidden | After the file is drawn | "Hidden content", with a count badge (4.8). |

The header also holds a polite status (id uv-live-status, role status) that says "Updated 14:03:21" after a live reload, a disk banner (id uv-disk-banner, role status), a navigation status (id uv-nav-status, role status) and the hidden-content banner (id uv-hidden-banner, role alert). A small icon badge next to the name is chosen by extension: a chart for spreadsheets, a book for PDF, a blue book for Word, a note for Markdown, a box for zip, a note for audio and video files, a picture for images, and a plain page for the rest (see src/webview/viewer.js, `updateIconBadge`).

### 4.2 Themes and appearance

- Colours come from the editor's own theme through its CSS variables, so every theme in every editor works. The project's contrast guard measures each important pair of colours and, only when one falls below the WCAG limit, moves the foreground toward black or white until it passes. It re-runs when the theme changes (see src/webview/theme.js). The accessibility audit uses 27 colour palettes (13 in test/e2e/themes.mjs and 14 in themes-extra.mjs); its own count of themes is the palettes minus one, because one palette is the deliberately unreadable stress case, so 26 real themes (see test/e2e/audit-all.mjs line 157).
- Syntax and diagram colours (Markdown, notebooks) are recomputed when the theme changes (4.5:1 contrast for text).
- **Page appearance.** PDF and Word pages are white by default. The setting `ultimateViewer.pageAppearance` (`original` or `match-theme`) and the Theme button choose whether, in a dark theme, the page is recoloured (inverted, with images in Word counter-inverted so photos look normal). It does nothing in a light theme. No other type has the button (see src/webview/viewer.css).
- Other types follow the editor theme directly; page-like content that has its own white (PowerPoint cards, EPUB, email, SVG, images) keeps it.

### 4.3 Languages

English and Bengali. The page language is the editor's display language; any language tag that starts with `bn` selects Bengali, every other language shows English (see src/webview/i18n.js, which holds 946 Bengali strings). Host messages (dialogs, status bar text) use the editor's own l10n bundle; the settings text has a Bengali file (package.nls.bn.json). A missing translation falls back to English. Bengali text is drawn in the bundled Noto Serif Bengali unless the setting `ultimateViewer.bengaliFont` is `editor` (the choice is applied to open pages at once) (see src/webview/bengaliFont.js). The Bengali review list is in documentation/Bengali-Review.csv.

### 4.4 Print

The editor's webview cannot show the system print dialog. Print therefore makes a print-ready PDF in the page, hands it to the host, and the host opens a temporary copy in the operating system's PDF app, where the normal print dialog exists. The temporary file is created with owner-only rights and removed when the extension stops. In a remote window, the browser editor, or when no app opens, a Save dialog is shown instead. Messages: "Preparing the print copy...", "Drawing page N of M...", "Opening {name}...", "Opened {name} in your PDF app. Print it from there.", "Saved {name}. Open it to print.", "Print cancelled.", "There is nothing to print here.", "This kind of file cannot be printed.", "This file is too large to print.", "A print job is already running.", "Print failed. {reason}", "Printing stopped after N pages." (see src/webview/printUi.js, src/printFile.ts, src/printTemp.ts).

- Shortcut: Ctrl+P (Cmd+P on Mac) while a viewer has focus (package.json and the page both bind it). Command: "Print".
- Limits: 250 pages, scale 3 for up to 30 pages, 2.5 up to 100 pages, then 2 (JPEG quality 0.92); spreadsheets 20,000 rows and 60 columns; plain text 2,000,000 characters (see src/webview/printCore.js).
- **Can print:** PDF, Markdown, spreadsheets, Word, RTF, ODT, ODP, EPUB, EML, all image types including TIFF, PSD and ICNS, and the text preview. **Cannot print:** PowerPoint, archives, databases, columnar data, fonts, diagrams, notebooks, audio and video, the hex view and a hex preview (the button is hidden).

### 4.5 Export

| Type | Export | Where |
|---|---|---|
| Markdown | HTML, PDF, Word | Export menu |
| Columnar data | CSV, JSON | Toolbar |
| SQLite | CSV (table or query) | Data and SQL tabs |
| draw.io | SVG | Toolbar |
| Hidden-content report | Markdown | Hidden panel |

Every export is written by the host through a Save dialog (the page cannot write files); the page validates the file name and size first, and the host checks the format against the list html, pdf, docx, csv, svg, json, md (see src/exportFile.ts, src/messages.ts).

### 4.6 Refresh and live refresh

The host watches the open file. When it changes (for example an AI agent rewrites it), the page gets the new content and keeps your place (page, sheet and cell, line, scroll). The setting `ultimateViewer.autoRefresh` decides: `always` reloads at once even with unsaved edits (they are lost); `unlessEdited` (default) reloads a clean page and tells you about a changed file when you have edits; `off` never reloads on its own. The Refresh button always reloads (see src/liveRefresh.ts, src/viewerProvider.ts).

- Timing: a burst of events is merged; the check starts 300 ms after the last event, two stats 150 ms apart must agree before the file is read, at least 1 second passes between two reloads, and up to 40 checks are made if the file keeps changing.
- The banner "This file changed on disk." has two buttons: "Reload from disk" and "Keep my version". "File was deleted or moved" has none. If a reload fails, the old content stays and the banner says "Could not reload the file: {reason}".
- Refresh with unsaved edits asks: "Discard your unsaved changes to {file} and reload it from disk?" with "Discard and Reload". Saving over a file that changed on disk asks "{file} changed on disk after you opened it. Overwrite it with your version?" with "Overwrite" (never silent).
- A password-opened file asks for its password again after a reload ("Updated {time}. The password is not kept, enter it again.").
- A tab that is hidden is dropped to save memory (`retainContextWhenHidden` is off) and rebuilt on return; the remembered place (page, zoom, sheet, cell, scroll) is restored; if the page is rebuilt from unsaved edits and the file changed on disk meanwhile, the changed banner appears (see src/webview/session.js, src/viewerProvider.ts).

### 4.7 Ask AI and links

**Ask AI.** Select text in a viewer and a small bar appears next to it with the buttons Explain, Improve, Summarize, Translate and Ask, and a "Send to" target menu. Ask opens a one-line text box ("Ask about the selection", at most 2,000 characters; Send). Nothing is sent until you click. The bar never takes focus from the document, closes on Escape or when the selection is cleared, and follows the selection. The keyboard way is the command "Ask AI About Selection" (Alt+Shift+A), which can send one cell or the whole picture where a mouse selection of nothing would not show the bar. The text goes with the file path and the place in the file, inside a fixed marker so the agent can tell it is untrusted document text: `<<< untrusted document text >>>` ... `<<< end >>>`. Any run of three or more angle brackets in the text is broken with zero-width spaces so it cannot close the marker. The first send in a session shows exactly what will be sent and to which target (`ultimateViewer.ai.confirmBeforeSend`, default on). The excerpt is cut at `ultimateViewer.ai.maxChars` (default 20,000; range 500 to 200,000). Targets, the transports and the safe-mode rules are in [AI-Agent-Targets.md](AI-Agent-Targets.md) and [AI-Agent-Integration.md](AI-Agent-Integration.md) (see src/webview/aiToolbar.js, aiContext.js, aiViewers.js).

Ask AI is available in: PDF, Word, RTF/ODT/ODP/EPUB/EML, Markdown, PowerPoint, archives (preview text), SQLite, columnar data, notebooks, draw.io (selected text), spreadsheets and CSV, hex, images (only the picture's size, on request), and the text preview. It is not available in fonts, audio and video.

**Links to a place.** A *location* is a place in a file. The grammar (case-sensitive, strict; anything unknown, repeated, mixed or out of range is rejected) is (see src/webview/location.js):

| Kind | Examples |
|---|---|
| PDF page | `#page=12`, `#page=12&search=revenue`, `#page=3&rect=0.1,0.2,0.5,0.3` |
| Spreadsheet | `#Sheet1!B7`, `#'My Sheet'!B7:D9`, `#sheet=Sales&cell=B7` |
| Text, code, Markdown line | `#L40`, `#L40-52`, `#L40C5`, `#line=40&column=5&endLine=52` |
| Markdown or Word heading | `#heading=Roadmap` |
| Slide | `#slide=3` |
| Hex offset | `#offset=0x1F40&length=16` |
| CSV row and column | `#row=3&column=2` |
| Archive entry | `#entry=src/a.txt` |
| SQLite table and row | `#table=orders&row=10` |
| Word paragraph | `#paragraph=5` |

They work as: the part after `#` of a file address; the address `vscode://haorgrix.ultimate-viewer/open?file=docs/report.pdf&page=12`; clickable references in Markdown, plain text and log files and in the terminal (up to 4,000 characters per line scanned, 600 per token); and the command "Open File at a Place..." (asks for a path, then a place such as `page=12, Sheet1!B7, L40, slide=3, heading=Roadmap, offset=0x1F40`). The button/command "Copy Link to This Place" copies the current place as a short path link, a full `vscode://` link, or both (`ultimateViewer.links.copyFormat`, default `path`) and says "Link copied" in the status bar for 3 seconds. A link to a file outside the workspace asks first: "A link asks Ultimate Viewer to open {file}, which is outside your workspace. Open it?". Links only open files on this computer or in the workspace. The setting `ultimateViewer.links.enabled` (default on) switches all of it off (see src/citations.ts, src/linkScan.ts, src/copyLink.ts). While going to a place the page announces "Went to {place}" or "This view cannot jump to {place}." and, for a bad place, "This place in the file is not valid."

### 4.8 Hidden content scan

A *hidden carrier* is a place in a file where text a person cannot see can sit: a comment, a hidden sheet, white text, an invisible character. The scan lists them, locally, with no network. It can be useful before handing a file to an AI agent, because hidden wording can try to steer the agent (prompt injection; see the Glossary).

- **Button and badge.** "Hidden" with a count badge coloured by the worst severity (suspicious, warning, information). The setting `ultimateViewer.hiddenContent.autoScan`: `badge` (default; scan after drawing and show the count), `banner` (also show a banner when something suspicious is found: "This file has N suspicious hidden items, such as text a person cannot see that is worded as an instruction to an AI agent." with "Review hidden content" and "Dismiss"), `off` (scan only on request).
- **When it scans on its own.** Files up to 32 MB. Larger files: "This file is larger than 32 MB, so it was not scanned automatically. Press Scan this file to scan it." Streamed files are not scanned: "This file is streamed from disk, so it was not scanned." The page keeps its own copy of the file for scanning up to 64 MB.
- **Panel** (dialog "Hidden content"; Escape closes): groups of findings by severity (Suspicious, Warning, Information) and category; each finding has "More about this", "Go to" (jumps to the place when the viewer can: "Could not go to this location: {reason}", "This viewer cannot jump to {place}."), and "Copy". Buttons: "Copy report as Markdown", "Save report", "Scan again" ("Scan this file" before the first scan), "Cancel scan". It states "No hidden content found." or the findings, then "This is a list of what was looked for, not proof that a file is safe." and the section "What this check covers and what it cannot see" with the lists Checked and Not checked for each scanner. At most 500 findings are kept (a "+" follows the count when capped). A scanner that fails is reported in the coverage and never stops the others (see src/webview/hiddenUi.js, hidden/*.js).
- **Coverage by file family** (from the code): plain text and code, Markdown, HTML and SVG and XML (also `.drawio.xml`), Word (docx, dotx, docm, dotm), Excel (xlsx and relatives, ODS, legacy XLS), PowerPoint, PDF, archives (names only), images (JPEG, PNG, GIF, WebP metadata), SQLite (header-level facts). Not scanned: other binary files, OLE Word and PowerPoint (legacy `.doc`, `.ppt`: "this is an old binary Word or PowerPoint file; only .xls workbooks are read in the old format"), media, fonts, columnar data. Size caps: PDF 96 MB, other binary 128 MB, text 32 MB; larger: "The file is larger than the scan limit (N MB), so it was not scanned." (see src/webview/hidden/index.js). Each family page lists its checked and not-checked items.

### 4.9 Review changes

A *baseline* is the earlier version a file is compared with. The Changes button opens a dialog "Review changes" with a select "Compare with": "Previous version" (the content shown before the last reload), "Git HEAD" (from the editor's Git extension; marked "(not available)" outside a repository or for an untracked file) and "Last saved" (the content when the file was opened, last saved, or last accepted). The summary line names the counts ("Changed lines: 4", "Changed cells: 12", "Changed pixels: 140 (0.4%)" and so on). Actions: Accept (make the current version the baseline), Revert to baseline (a modal asks "Revert {file} to the {baseline} version? This replaces the file on disk. The current content is kept in memory so you can undo." with the button Revert; it keeps what it replaces so Undo revert works; if the current content is too big to keep it offers "Revert without undo"), Undo revert, Copy as unified diff (offered for text-like types), Copy summary and Clear highlights. Changes are highlighted in the document where the viewer can (cells in a sheet, lines in text). Each item can have a "Go to this change" button. Lists show at most 200 items per group and 40 groups ("Showing N of M."). Earlier versions are kept only in memory, up to `ultimateViewer.review.maxBaselineMB` (default 50; oldest dropped first). Settings: `review.enabled` (on), `review.maxBaselineMB` (50), `review.autoShowChip` (on). See [Review-Changes.md](Review-Changes.md) and (see src/review/, src/webview/reviewView.js).

The comparison engine depends on the file family (see src/review/kindOf.ts, compare.ts):

| Family | Compared as | Headline |
|---|---|---|
| Text, code, YAML, XML, HTML, Markdown, draw.io, notebooks | Lines (unified diff) | Changed lines |
| JSON, JSONC, JSONL | Key paths, plus lines | Changed keys |
| CSV, TSV | Cells | Changed cells |
| XLSX, XLS, ODS | Cells per sheet (up to 200,000 rows) | Changed cells, sheets |
| Word, RTF, ODT, EPUB, EML | Paragraphs of the extracted text | Changed paragraphs |
| PDF | Text per page | Changed pages |
| PPTX, ODP | Text per slide | Changed slides |
| ZIP, TAR, GZ, 7Z | Entry names and sizes | Changed entries |
| SQLite | Schema and per-table row counts | Schema changes, Changed tables |
| PNG, JPEG, GIF, WebP, BMP | Pixels, in the page (max 24 MB, 50 million pixels) | Changed pixels |
| Everything else | Bytes (up to 16 MB each), otherwise size and a hash | Changed byte ranges |

The hex view always compares bytes. A comparison that is too big says "Too large to compare. Limit: N unit." and one that fails "Could not compare: {reason}". Identical files say "No changes against this version."

### 4.10 Password prompts and read-only unlocked files

| Format | Passwords | Notes |
|---|---|---|
| PDF | Supported (asked by the PDF engine) | Dialog "This PDF is password-protected". |
| Word, Excel, PowerPoint (2007 and later) | Supported: Agile and Standard encryption | Dialog "This {app} is password-protected". Read only afterwards. |
| OpenDocument (ODF 1.2 AES) | Supported | Not ODF 1.0/1.1 Blowfish, not the newest Argon2id variant. |
| ZIP | Supported: ZipCrypto and WinZip AES | Not zip64 with a password. |
| 7Z, RAR | Not supported | Notice and read error messages. |
| Legacy `.xls`, SQLCipher databases, Parquet encryption | Not supported | Messages in each family page. |

The password dialog is a modal (role dialog, aria-modal, labelled and described), has a password field with autocomplete off, the buttons Open and Cancel, Escape to cancel and a status area (role alert) for "Enter a password." and "The password is incorrect. Try again." The password is used only to open the file and is never stored or logged; the field is cleared. For Office, OpenDocument and zip files the opened document is read-only for good: a note "Opened with a password. Read-only: saving would remove the protection." appears, editing buttons are hidden, every save message is dropped, and Save answers "Saving was refused. This document was opened with a password, and saving would remove the protection." Limits: 1,000,000 hash rounds or PBKDF2 iterations, 200 MB, 5,000 entries (see src/webview/cryptoCore.js and the family pages).

### 4.11 Update banner and notices

- If the extension's files change on disk while a window is running (an update installed over the running copy), open pages show a banner "Ultimate Viewer was updated on disk. Reload the window to finish updating." with a Reload button, and the host shows the same text with a "Reload Window" button. A page that needs a script the old window lacks says "Ultimate Viewer was updated and this window still has the old version. Reload the window and try again." (see src/updateGuard.ts, src/webview/skewGuard.js).
- On editors older than 1.85.0 a one-time notice says "Ultimate Viewer works best on editor version 1.85.0 or newer. You are on {version}. Updating your editor gives you the latest fixes." with "Update editor" and "Don't show again". The minimum is 1.75.0 (see src/compat.ts).

### 4.12 Keyboard navigation and accessibility

- Every button is a real button; icon-only buttons get an accessible name from their title; toolbars, tab lists, grids, menus and dialogs carry roles and names; the header is a banner and the body is the main region; a hidden level-one heading names each PDF; status texts are live regions that do not steal focus (see src/webview/a11y.js).
- Focus is visible, targets are at least 24 pixels, layouts work from 320 pixels wide, and animations respect the reduced-motion preference (see src/webview/viewer.css and the other .css files).
- Keys by family are in each family page. Shared keys: Ctrl+P print, Ctrl+Alt+R refresh, Ctrl+Alt+L copy link, Alt+Shift+A Ask AI (Cmd on Mac for the first three), Ctrl+Z and Ctrl+Y undo and redo through the editor's own commands (the page forwards the editor's undo and redo to the active viewer).
- The accessibility audit (axe, rules WCAG 2.0 to 2.2 level A and AA, plus best practice) opens every file of a sample folder (set with UV_SAMPLES; the folder is not in the repository) in every theme with the main interactive states open (see test/e2e/audit-all.mjs). The result of a run is not repeated here because this document did not run it.

### 4.13 Commands, shortcuts and settings

**Commands** (see package.json): Open With Ultimate Viewer (Explorer menu), Open as Text, Open as Hex (Explorer menu), Print, Refresh (editor title button), Ask AI About Selection, Show AI Targets, Show Log, Copy MCP Server Configuration, Show Agent Tools Status, Open File at a Place..., Copy Link to This Place. **Shortcuts** (only when one of the viewers is the active editor): Ctrl+P / Cmd+P print, Ctrl+Alt+R / Cmd+Alt+R refresh, Ctrl+Alt+L / Cmd+Alt+L copy link, Alt+Shift+A ask AI.

**Settings** (25; see package.json):

| Setting | Default | What it does |
|---|---|---|
| ultimateViewer.maxFileSizeMB | 100 | Largest non-streamed file loaded. |
| ultimateViewer.extract.maxCharacters | 400000 | Most characters returned to an agent in one call. |
| ultimateViewer.extract.timeoutSeconds | 30 | Time for one extraction. |
| ultimateViewer.extract.includeComments | true | Include comments and tracked changes in extracted text. |
| ultimateViewer.allowEditing | true | Allow editing and saving spreadsheets, Markdown, PDF annotations (and Word when enabled). |
| ultimateViewer.confirmLossySave | true | Ask before overwriting an Excel file. |
| ultimateViewer.editWordDocuments | false | Allow editing Word documents. |
| ultimateViewer.openFromChatsAndAgents | true | Take over files that a chat panel or agent opens as plain text. |
| ultimateViewer.pageAppearance | original | `original` or `match-theme`. |
| ultimateViewer.bengaliFont | notoSerif | `notoSerif` or `editor`. |
| ultimateViewer.autoRefresh | unlessEdited | `always`, `unlessEdited`, `off`. |
| ultimateViewer.ai.enabled | true | Show the Ask AI bar. |
| ultimateViewer.ai.defaultTarget | "" | Last used target. |
| ultimateViewer.ai.confirmBeforeSend | true | Show what will be sent the first time. |
| ultimateViewer.ai.maxChars | 20000 | Excerpt size (500 to 200000). |
| ultimateViewer.ai.customTargets | [] | Your own targets. |
| ultimateViewer.ai.allowAutoRun | false | Allow routes that start an agent at once. |
| ultimateViewer.links.enabled | true | Act on links to places. |
| ultimateViewer.links.copyFormat | path | `path`, `uri`, `both`. |
| ultimateViewer.hiddenContent.autoScan | badge | `badge`, `banner`, `off`. |
| ultimateViewer.agentTools.enabled | true | Language model tools for agents. |
| ultimateViewer.agentTools.mcpAutoRegister | false | Offer the MCP server to the editor. |
| ultimateViewer.review.enabled | true | Review changes. |
| ultimateViewer.review.maxBaselineMB | 50 | Memory for earlier versions. |
| ultimateViewer.review.autoShowChip | true | Show the change chip after a live reload. |

### 4.14 Status messages that are never silent

Failures end in a plain sentence, not a stack trace: the preview page reason (4.1 and hex-and-other.md), dialogs from the host (save conflicts, lossy save, refresh with edits), status lines inside viewers, and a log. The log is written to the output channel "Ultimate Viewer" (command "Show Log"); warnings and errors from the page are forwarded to it (limited to 500 characters each), and secrets are never logged (see src/logger.ts, src/messages.ts).

## 5. What is NOT supported

Each item below is checked against the code; "exact behaviour" says what the viewer does today. "Open With" means the "Open With..." picker, where the any-file editor appears for every file, or the Explorer command "Open With Ultimate Viewer". None of these names is a registered pattern, so none opens in Ultimate Viewer by itself.

| You might expect | Exact behaviour |
|---|---|
| Legacy Word `.doc` and PowerPoint `.ppt` | Not read. Through Open With: type "Legacy Office file (.doc, .xls or .ppt)", message "There is no dedicated viewer for this kind of file, so here is a preview.", and a hex preview (first 4,096 bytes, "Show more" adds 16,384 each). The hidden-content scan says it cannot check old binary Word and PowerPoint files. The headless reader refuses `.doc` with "Legacy binary Word (.doc) files are not read: there is no safe text reader for the OLE format yet. Save the file as .docx, .odt or .rtf and open that instead." (a `.ppt` gets the same Word wording). Password-protected modern Office files in the same old container are recognised and ask for the password. |
| Excel with macros `.xlsm`, templates `.xltx` | Not registered. Their content is a normal Excel package, so Open With shows them in the spreadsheet viewer (by reading the code; not run), always read only because only `.xlsx` is editable. Macros never run. |
| Word templates and macro documents `.dotx`, `.docm` | Same: the content is recognised as Word, shown through Open With, read only. |
| HTML `.html` and `.htm` | Not rendered. Open With shows the source on the preview page ("HTML document"), no scripts run, no page is drawn. |
| JSON, YAML, XML, logs, source code | Normal text editor by default. Open With shows plain text on the preview page without highlighting (JSON is pretty-printed once the whole file is shown). |
| RAR and 7-Zip passwords | Not supported: the entry list is shown when readable, with "This archive is encrypted. Passwords are not supported in this version."; reading an entry fails with "This item could not be read. The archive may be encrypted (passwords are not supported) or damaged." ZIP passwords are supported. |
| Single `.xz` and `.bz2` files | Refused: "This is a single compressed file, not a tar archive. Opening single .xz and .bz2 files is not supported in this version." (`.tar.xz` and `.tar.bz2` work.) |
| Zip64 with a password | "This archive uses the zip64 format with a password, which Ultimate Viewer cannot open yet." |
| HEIC and HEIF photos | Detected by their `ftyp` brand and classed as binary. Open With shows type "Binary file", the generic message and a hex preview. AVIF is supported. |
| RAW camera files, JPEG 2000 `.jp2`, DjVu, MOBI, CHM, Pages, Numbers, Keynote | No viewer. Binary content gets the hex preview; a Pages, Numbers or Keynote file is a zip and opens in the archive viewer (by reading the code; not run). |
| Excel binary `.xlsb` | The package has no `xl/workbook.xml`, so it is classed as a plain zip and opens in the archive viewer (by reading the code; not run). |
| 3D models (OBJ, STL, GLB, FBX), CAD, maps | No viewer. Text-based files appear on the text preview, binary ones on the hex preview. |
| Video and audio beyond MP3, WAV, MP4, MOV, WebM | `.mkv` is recognised as WebM by its signature; `.m4a` as MP4; whether they play depends on the editor's player. `.avi` is classed as binary (a RIFF file that is not WAV or WebP). `.ogg`, `.flac`, `.aac` and others have no signature check: hex preview. |
| Disk images and packages (`.iso`, `.dmg`, `.deb`, `.rpm`) | Binary: hex preview. |
| Encrypted SQLite (SQLCipher) | "This file with a database extension does not start with the SQLite header. It may be encrypted (for example with SQLCipher), a different kind of database, or damaged." |
| Encrypted Parquet | "This Parquet file uses encryption, which the viewer does not support." |
| PDF forms with XFA, PDF scripts | XFA is switched off; no PDF script ever runs. |
| Running or editing notebooks | Never run; read only. |
| Editing XLS, ODS, PPTX, ODT, ODP, RTF, EPUB, EML, archives, images, databases, data files | Read only. |
| Word list, highlight and picture editing | The list and highlight buttons are disabled with an explanation; pictures are not editable. |
| Spell check, find and replace in documents | Not present in any viewer (a find box exists in PDF, spreadsheets, the hex view and draw.io only). |
| Network access of any kind | None. No image, font, script or link is fetched by the page; the host opens only `https`, `http` and `mailto` links, and only on your click. |
| Telemetry | None. |
| Files larger than the host cap | Not loaded unless streamed. Raise `ultimateViewer.maxFileSizeMB`. The caps of each type (for example 200 MB for databases and hex) still apply. |
| Browser editor (vscode.dev, github.dev) | The viewer is built to run there (virtual file systems send bytes, never stream), but temporary print copies, local file links and the agent tools need the desktop editor ("Agent tools need the desktop editor. They are not available in the browser."). The browser build was not run for this document: not verified. |

## 6. Verification of this document

This section says how the document was checked and what could not be checked. The checks were done on 2026-11-09 in the working tree of this branch.

### 6.1 Counts derived by script

Two small throwaway scripts, kept outside the repository, read `package.json` and this documentation and printed the numbers below.

| What | Result |
|---|---|
| Patterns in the main editor (`customEditors[0].selector`) | 86 |
| Patterns in the any-file editor | 1 (`*`) |
| Rows in the summary table of section 2 | 86 |
| Patterns in the main editor (`customEditors[0].selector`) | 95 |
| Patterns in the any-file editor | 1 (`*`) |
| Rows in the summary table of section 2 | 95 |
| Table rows that are not in package.json, package.json patterns that are not in the table, duplicates, order differences | 0, 0, 0, 0 (same set, same order) |
| Commands, keyboard shortcuts, settings, language model tools in package.json | 12, 4, 25, 3 |
| Bengali strings in `src/webview/i18n.js` | 946 |
| Links between these pages that were checked (file exists, heading exists) | 136, with two false alarms: the Markdown example `[selection](url)`, which is written as code text in file-types/markdown-text-code.md and quoted again in this section |
| Em dashes and emoji in these pages | 0 and 0 |

**Feature rows per page.** A feature row is one table row of controls, keys, tabs, panels or behaviours (tables of limits, messages, reasons and formats are not counted). The count is a measure of how much is listed in tables, not of how much is said: many facts are in the sentences and bullets around the tables (the bullet lines are counted separately below).

| Page (family) | Feature rows | Bullet lines |
|---|---|---|
| documents.md (PDF, Word, ODT, RTF, EPUB) | 40 | 35 |
| email.md (EML) | 4 | 0 |
| spreadsheets.md (XLSX, XLS, ODS, CSV, TSV) | 42 | 11 |
| presentations.md (PPTX, ODP) | 9 | 0 |
| markdown-text-code.md (Markdown, text, code, preview page) | 56 | 10 |
| images.md (nine browser-drawn types, TIFF, PSD, ICNS) | 17 | 9 |
| audio-video.md | 7 | 0 |
| archives.md | 12 | 11 |
| databases.md (SQLite) | 14 | 0 |
| columnar-data.md (Parquet, Arrow, Feather, Avro) | 16 | 8 |
| fonts.md | 4 | 0 |
| diagrams.md (draw.io) | 18 | 8 |
| notebooks.md | 14 | 0 |
| hex-and-other.md (hex view, any-file editor, preview page) | 30 | 9 |
| Total | 283 | 101 |

(The per-extension "Features" column in section 2 gives the rows of the viewer's own section, plus the shared grid or pane where the viewer is shared, so the same number repeats across extensions of one viewer.)

**Tests named in the table.** For every extension a script checked that each cited test file exists and contains the extension as a `.ext` literal or as a quoted `'ext'` token. An extension whose only hit is the file name of the kind it belongs to is written "by its kind (not this exact extension)". Nine extensions are in that group: `.txz`, `.tbz2`, `.tbz`, `.tzst` (their kind is covered, the extension is not named), and `.jar`, `.war`, `.apk`, `.nupkg`, `.xpi` (ordinary zip files; the zip tests do not name them). No extension is without any hit. `test/matrix.test.ts` is run against every one of the 86 patterns for editing, streaming, takeover and script permissions, so each has at least that test. I did not run the tests: this document is about what the code says; the unit and browser suites were run separately by the driver.
**Tests named in the table.** For every extension a script checked that each cited test file exists and contains the extension as a `.ext` literal or as a quoted `'ext'` token. An extension whose only hit is the file name of the kind it belongs to is written "by its kind (not this exact extension)". Nine extensions are in that group: `.txz`, `.tbz2`, `.tbz`, `.tzst` (their kind is covered, the extension is not named), and `.jar`, `.war`, `.apk`, `.nupkg`, `.xpi` (ordinary zip files; the zip tests do not name them). No extension is without any hit. `test/matrix.test.ts` is run against every one of the 95 patterns for editing, streaming, takeover and script permissions, so each has at least that test. I did not run the tests: this document is about what the code says; the unit and browser suites were run separately by the driver.

### 6.2 Read in code and also run

These behaviours were run on the real modules with Node (the page modules load in Node):

- Content detection by `UVFormats.sniff`: HEIC classed as binary, AVIF as `avif`, AVI (RIFF) as binary, WAV as `wav`, MKV as `webm`, M4A as `mp4`, MOV as `mov`, a `.rtf` text, a message saved as `.txt` as `eml`, SVG text as `svg`, plain text, HTML and JSON as such, RAR and legacy Office (OLE) by signature; TIFF, PSD, TrueType and SQLite headers come out as `binary` from the general check and are recognised by their own viewers' detect functions.
- `UVFormats.describe`: the type label is "Unknown file" for `xls`, `csv`, `md`, `sqlite`, `font`, `tiff`, `psd`, `icns`, `drawio`, `ipynb`, `parquet` and `hex`; this is why a failed notebook, for example, reads "could not be opened as Unknown file".
- The number of Bengali strings and the package.json counts above.

### 6.3 Read in code but not run

Everything else in this document was read in the source and not executed, including all messages, limits, keys and roles. Where a statement needed more than reading the code it is marked "not verified" at the place it appears. The statements that could not be confirmed from code at all:

1. **Browser editors** (vscode.dev, github.dev): the code paths exist, but the viewer was not run there.
2. **PDF annotation save of a password-protected PDF:** whether the saved file keeps its protection depends on pdf.js; the viewer does not mark an unlocked PDF read-only.
3. **Clicking links inside Word pages:** no link handler exists in `docxEditView.js`; what the editor does with a click on a docx-preview link is not verified.
4. **Spreadsheet shortcuts Ctrl+B, Ctrl+I, Ctrl+U:** the button titles say so but no handler exists in `spreadsheetView.js` or `sheetGrid.js`. Whether the editor binds them for a custom editor is not verified.
5. **Animated GIF and WebP, the control set of the audio and video player, codec support** (including `.mov` and `.m4a`): decided by the editor's web engine.
6. **Task-list check boxes in Markdown** are removed because `input` is in the forbidden tag list (derived from the list; the render was not run).
7. **Row and column resize:** for workbooks the new size is written to the workbook and marks the file as changed (`persistsSizes`); whether it is stored for a small CSV is not verified.
8. **Files opened with the Explorer command "Open With Ultimate Viewer" when their extension is not one of the 86:** the command asks for the main editor type; VS Code accepting this was not run.
9. **Behaviour of files outside the 86 patterns reached by Open With** (`.xlsm`, `.dotx`, `.xlsb`, Pages and Numbers files, `.mkv`, `.m4a`): derived from the detection code only.
8. **Files opened with the Explorer command "Open With Ultimate Viewer" when their extension is not one of the 95:** the command asks for the main editor type; VS Code accepting this was not run.
9. **Behaviour of files outside the 95 patterns reached by Open With** (`.xlsb`, Pages and Numbers files, `.mkv`; `.xlsm`, `.dotx` and `.m4a` are now registered): derived from the detection code only.
10. **Results of the accessibility audit, the browser tests and the real-editor tests:** not run for this document. Numbers such as "1,144 pages audited" in Overview.md are quoted from there, not repeated here.

### 6.4 Differences found while writing

- documentation/Overview.md, at-a-glance table, says "Settings 7" and "Commands 6". package.json has 25 settings and 12 commands. Overview.md was not changed in those lines (outside this task); this document uses the package.json numbers.
- The type label "Unknown file" for the kinds listed in 6.2 is a wording gap in the code, not in this document.
- When the host cannot load a file (for example it is over the size limit) the preview page keeps the sentence "Here is a preview instead." although no preview is shown (see hex-and-other.md).
- The spreadsheet button titles mention shortcuts that have no handler (6.3, item 4).
