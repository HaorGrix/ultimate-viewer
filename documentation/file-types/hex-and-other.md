# The hex view, the any-file editor and the preview page

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

Three things serve files that have no viewer of their own, and files whose viewer failed: the **any-file editor** (how such files reach Ultimate Viewer), the **preview page** (what is shown first) and the **hex view** (a byte-level look at any file). The text half of the preview page is described in [markdown-text-code.md](markdown-text-code.md#preview).

## The any-file editor {#any}

Besides the main editor `ultimateViewer.preview` ("Ultimate Document Viewer", priority default, 74 file patterns), the extension registers a second custom editor `ultimateViewer.any` named "Ultimate Viewer (any file)" with the pattern `*` and priority `option` (see package.json). "Option" means it is never chosen on its own: it appears in "Open With..." for every file, and the command "Open as Hex" opens a file with it. The Explorer command "Open With Ultimate Viewer" asks the editor to open the file with the main editor type (`ultimateViewer.preview`) whatever its extension (src/extension.ts; VS Code accepting that for a file outside the 74 patterns was not run here). The same page, scripts and rules serve both editors; the difference is only which files open there by default (see src/viewerProvider.ts).

Files opened as plain text tabs by chat panels and AI agents are taken over by the viewer when their extension is one of the registered ones and the setting `ultimateViewer.openFromChatsAndAgents` is on (default). Your own `workbench.editorAssociations` always win, the command "Open as Text" is respected for about ten seconds, and only schemes `file`, `vscode-remote`, `vscode-vfs`, `vscode-test-web` and `vscode-userdata` are taken over (see src/takeover.ts, src/takeoverRules.ts).

## The preview page {#preview}

Shown when a file has no viewer, when its viewer throws, when its contents do not match its name, when it is locked and cannot be unlocked, and when the host could not load it. It never shows an error title.

| Part | Id | What it has |
|---|---|---|
| Title | fallback-title | The file name. |
| Message | fallback-message (role status) | The reason (below). |
| Facts | fallback-facts | "Type" (label from the table in src/webview/formats.js) and "Size". |
| Preview | fallback-preview | A text preview (labelled "Text preview") for text, a hex dump (labelled "Hex preview") for everything else, or nothing (when there is no content). |
| Show more | fallback-more | Text: +200 KB each press. Hex: the first 4,096 bytes, then +16,384 bytes each press. |
| Open as Text | fb-open-text | The normal text editor. |
| Open in hex view | fb-open-hex | The hex view; hidden when the file has no content here. |
| Open with another app | fb-open-external | The operating system's default app. |
| Show in folder | fb-reveal | Reveal in the file manager. |

The action group is labelled "Open this file another way".

### Reasons shown {#reasons}

| Situation | Message |
|---|---|
| No viewer for the type | "There is no dedicated viewer for this kind of file, so here is a preview." |
| The viewer failed | "This file could not be opened as {type}: {reason} Here is a preview instead." |
| The contents do not match a registered extension (the bytes are binary) | "The contents do not look like a {type} file. It may be damaged, or have the wrong extension. Here is a preview instead." |
| A password-protected file the viewer cannot open (for example a legacy `.xls` with a password) | "This file is password-protected. Ultimate Viewer cannot open it. Open it with the app that made it, or save an unprotected copy to view it here." |
| A locked Office or OpenDocument file, or encrypted zip, after Cancel | The messages in [documents.md](documents.md#office-password) and [archives.md](archives.md#passwords) (no preview shown). |
| A database extension without the SQLite header | See [databases.md](databases.md). |
| The host could not load the file (too large for the setting, unreadable) | The reason in the same wording as "The viewer failed", with type "Binary file" and no preview. Example: "This file could not be opened as Binary file: report.docx is 150.0 MB, above the 100 MB limit. Raise \"ultimateViewer.maxFileSizeMB\" to open it. Here is a preview instead." The sentence "Here is a preview instead." stays even though no preview is shown (this is how the code behaves). |

### Type labels

The label comes from a fixed table (PDF document, Zip archive, Excel workbook, Word document, PowerPoint presentation, OpenDocument text, OpenDocument spreadsheet, OpenDocument presentation, EPUB book, "Legacy Office file (.doc, .xls or .ppt)", Rich Text Format document, Email message, Tar archive, Gzip compressed file, 7-Zip archive, RAR archive, Cabinet archive, XZ compressed file, Bzip2 compressed file, Zstandard compressed file, PNG, JPEG, GIF, WebP, BMP, Icon, AVIF images, MP3, WAV, MP4, QuickTime, WebM, SVG image, HTML document, JSON data, Text file, Binary file). Kinds without an entry in that table are labelled "Unknown file": spreadsheets read as `xls`, CSV, TSV, Markdown, SQLite, fonts, TIFF, PSD, ICNS, draw.io, notebooks, Parquet, Arrow, Avro and the hex view. When one of those viewers throws, the reason therefore reads "This file could not be opened as Unknown file: ...". This is verified in code (UVFormats.describe) and is a known wording gap.

## The hex view {#hex}

A hex dump of any file, read only. Only the visible rows are in the page, and scrolling is scaled so a file of hundreds of megabytes stays reachable (see src/webview/hexView.js, hexCore.js). The hex view is never chosen by extension or content. It is chosen by the command "Open as Hex" (Explorer right-click menu, or the Command Palette), by the "Open in hex view" button, by a link to a byte offset, or by a remembered choice for the tab. The file keeps its own extension: hex is a way of looking at it, not a conversion.

### Controls (toolbar named "Hex view controls")

| Control | Id | What it does |
|---|---|---|
| Go to offset | hex-goto, hex-goto-btn | A text box (placeholder "0x1F or 31") and the button Go, or Enter. Accepts decimal or `0x` hex. A wrong value: "Enter an offset from 0 to N, for example 0x1F or 31." (aria-invalid). |
| Search for | hex-search-mode | Hex bytes, Text (UTF-8), Text (ASCII), Text (UTF-16 LE), Text (UTF-16 BE). |
| Search | hex-search | Search value (label "Search value", placeholder "Search"). Starts 250 ms after you stop typing, or on Enter. |
| Match case | hex-case | For the text modes. |
| Previous match, Next match | hex-search-prev, hex-search-next | Move among matches. Shift+Enter in the box goes to the previous one. |
| Search status | hex-search-status (role status) | "Match 3 of 20", "(scanning 40%)", "Scanning 40%, 12 found", "N matches", "No matches". |
| Bytes per row | hex-bpr | 8, 16 (default) or 32. |
| Copy as hex | hex-copy-hex | The selection as hex bytes. "Copied N bytes as hex." |
| Copy as text | hex-copy-text | The selection as text. "Copied N bytes as text." |
| Copy as C array | hex-copy-c | The selection as a C byte array named after the file. "Copied N bytes as a C array." |
| Normal view | hex-normal | Returns to the viewer that matches the file. |

Search errors: "Hex bytes use the digits 0 to 9 and A to F.", "Enter whole bytes: two hex digits each.", "ASCII search cannot hold that character. Use a UTF-8 or UTF-16 search." The search scans in slices of about 50 ms with progress, up to 1,000,000 matches.

### The grid

A grid named "File bytes" (aria-rowcount, aria-colcount, aria-selected on selected bytes, aria-activedescendant on the cursor) with a header row (Offset, byte columns, Text), one row per 8, 16 or 32 bytes, and a text column. A status line (id hex-status, role status) reads "Offset 0x0000001F, N selected, value 0xNN", or "This file is empty."

| Key or gesture | What it does |
|---|---|
| Arrow keys | Move the cursor one byte or one row. |
| Page Up, Page Down | One screen. |
| Home, End | Start and end of the row. With Ctrl or Cmd: start and end of the file. |
| Shift + movement | Extends the selection. |
| Click, Shift+click, drag | Select one byte, extend, or a range. |
| Ctrl+A | Select the whole file. |
| Ctrl+C | Copy the selection as hex. |
| Ctrl+G | Focus the go to offset box. |
| Ctrl+F | Focus the search box. |
| F3, Shift+F3 | Next, previous match. |

### The data inspector

A table "Type / Little endian / Big endian" for the byte at the cursor: int8, uint8, Bits, UTF-8 character, int16, uint16, int32, uint32, int64, uint64, float32, float64, and "Unix time (UTC)" (shown only for dates between 1970 and 2200).

### Limits

| Limit | Value | Message |
|---|---|---|
| File size | 200 MB; for a non-streamed file also `maxFileSizeMB` | "This file is larger than 200 MB, the limit of the hex view." |
| Copy | 4 MB | "The selection is larger than 4 MB. Select less to copy it." |
| Search matches | 1,000,000 | |
| Blocked clipboard | | "Copying was blocked by the editor." |

### Other behaviour

- **Go to a place and Copy link.** `#offset=0x1F40` and `#offset=0x1F40&length=16`. A link to an offset opens the hex view by itself if another viewer is showing. A missing offset: "Could not find offset 0xN. The file has N bytes." Copy link gives the offset (and length when more than one byte is selected).
- **Ask AI.** The selected bytes as hex and ASCII with their offsets; a single byte only with Alt+Shift+A.
- **Remembered place.** Top row, selection anchor, cursor and bytes per row.
- **Print, Export.** Not available.
- **Hidden-content scan.** The scanner runs on the file's real kind, as for the normal view.
- **Review changes.** While the hex view is open, the comparison is done on bytes whatever the type is ("Changed byte ranges").
- **Headless extraction.** Not applicable. Unknown binary files return metadata and a hex preview of the first 256 bytes (see src/extract/extractors/binary.ts).
- **Languages.** English and Bengali for every label.
- **Known limits.** Read only; no editing of bytes; no structure templates; no diff of two files.

## Hex view: more copy formats and a wider inspector (added 2026-11-10)

Next to Copy as hex, text and C array there is a format list and a Copy in this format button: Base64, Go byte slice, Java byte array (a cast for values above 0x7F), JSON array, String literal (printable ASCII kept, other bytes as `\xNN`) and Intel HEX (16 bytes per record placed at the selection's file offset, extended address records above 64 KiB, error above 4 GiB). The same 4 MB copy limit applies. The inspector is wider (380 px) and gains uint24, int24, float16, bfloat16, ULEB128, SLEB128, GUID (Windows byte order), ASCII, octal, 16-bit binary, UTF-16, GB18030, Big5, Shift-JIS and ISO-2022-KR rows. The inspector is a focusable scroll region.

