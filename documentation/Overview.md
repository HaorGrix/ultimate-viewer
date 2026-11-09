# Ultimate Viewer: what it is and what it covers

Version 0.3.0 (unreleased). Publisher HaorGrix, https://haorgrix.com/. Written 2026-11-08 from the repository at branch `agent9/post-handoff-fixes`. Facts marked "verified" were run on that date. Anything not run is marked "not tested".

## 1. What it is

Ultimate Viewer is an extension for VS Code and the editors built on it. It opens files that a text editor cannot show, such as PDF, spreadsheets, Word, PowerPoint, archives, images, audio and video, in an ordinary editor tab. It also renders text formats nicely (Markdown, CSV, email, RTF). Spreadsheets, CSV, Markdown, PDF (annotations and forms) and (opt-in) Word files can be edited and saved. Word edits go into the original file and leave everything you did not touch as it was. CSV, TSV and Markdown keep their original encoding (UTF-8, UTF-16, byte order mark) and line endings when saved.

It works offline. It makes no network requests and collects no telemetry. It treats every file as hostile input (see section 9).

It also has a fallback for everything else. A file that no viewer recognises opens as a text, JSON or hex preview with buttons to open it elsewhere. It is designed never to end on an error page.

## 2. At a glance

| | |
|---|---|
| File extensions registered | 86 (section 3) |
| File extensions registered | 95 (section 3) |
| Extra: open any file | yes, an optional "Ultimate Viewer (any file)" editor, plus content-based detection |
| Editors verified in a real run | VS Code 1.145.2, VS Code 1.75.0, VS Code in the browser (section 5) |
| Minimum editor version | VS Code 1.75 (`engines.vscode ^1.75.0`) |
| Themes tested | 27 colour palettes, 26 in the accessibility audit (section 6) |
| Interface languages | English and Bengali |
| Settings | 25 (see package.json and the settings tables below) |
| Commands | 13 (see the commands list below) |
| Runtime npm dependencies | 0 (browser libraries are vendored, section 9) |
| Package size | 7.9 MB `.vsix`, 351 files (2026-11-08) |

## 3. File types

The 86 registered extensions (plus the optional "any file" editor), grouped. "Edit" means the viewer can write the file back.
The 95 registered extensions (plus the optional "any file" editor), grouped. "Edit" means the viewer can write the file back.

### Documents

| Extension | What you get | Edit |
|---|---|---|
| `.pdf` | Continuous scrolling, selectable text, search with highlights, outline, page thumbnails, zoom, fit to width, rotate. Scroll modes (vertical, horizontal, wrapped, single page), spread modes, hand and text selection tools, presentation mode, document properties, page tools (delete, rotate, extract, merge, reorder; saved as a new PDF). Annotate (highlight, underline, strikethrough, text box, drawing, image, delete, undo and redo) and fill AcroForm fields, saved into the PDF as an incremental update. PDFs that cannot be edited (over 100 MB, or editing off) are read straight from disk. | yes (not lossy: original bytes kept) |
| `.docx` | Word document with formatting and tables | opt-in (`editWordDocuments`): text, paragraphs and basic formatting, written into the original file |
| `.pdf` | Continuous scrolling, selectable text, search with highlights, outline, page thumbnails, zoom, fit to width, rotate. Annotate (highlight, text box, drawing, image, delete, undo and redo) and fill AcroForm fields, saved into the PDF as an incremental update. PDFs that cannot be edited (over 100 MB, or editing off) are read straight from disk. | yes (not lossy: original bytes kept) |
| `.docx`, `.dotx`, `.dotm`, `.docm` | Word document with formatting and tables. Reading tools: outline of the headings, search with match navigation, zoom (50% to 300%), and switches that show comments and tracked changes. Templates and macro-enabled files open as data only; no macro is ever run | `.docx` only, opt-in (`editWordDocuments`): text, paragraphs and basic formatting, written into the original file |
| `.odt` | OpenDocument text | no |
| `.rtf` | Rich text | no |
| `.epub` | E-book chapters | no |
| `.eml` | Email headers and body | no |
| `.ipynb` | Jupyter notebook, drawn and never run. nbformat 3 and 4. Markdown cells (sanitised, KaTeX), highlighted code, execution counts, outputs: stdout and stderr streams, text, HTML (sanitised, no scripts, no remote loads), Markdown, LaTeX, PNG, JPEG, GIF, SVG (sanitised), JSON as a tree, errors with coloured tracebacks. JavaScript and widget output is not run and says so. Outline sidebar, collapse and expand outputs, long output cut with an expand control. | no |
| `.mmd`, `.mermaid` | A standalone Mermaid diagram, drawn by the Markdown viewer as if the file held one `mermaid` code block. Read-only. | no |
| `.md`, `.markdown` | Rendered Markdown: highlighted code, maths (KaTeX), diagrams (Mermaid and Graphviz DOT), contents sidebar, working `#heading` links, edit mode, slide mode, Export menu (HTML, PDF, Word). PlantUML blocks show a notice. | yes |

### Spreadsheets and slides

| Extension | What you get | Edit |
|---|---|---|
| `.xlsm`, `.xltx`, `.xltm` | Same grid as `.xlsx`; macros are never run | no |
| `.xlsx` | Cell formatting, formula bar, sheet tabs, sort, filter, freeze header row, windowed rows and columns (only the visible ones are drawn), search with match navigation, selection summary | yes, lossy |
| `.xls` | Legacy Excel | no |
| `.ods` | OpenDocument spreadsheet | no |
| `.csv`, `.tsv` | Same grid as spreadsheets. Files over 1 MiB open as a large text table (see Large sheets). The **Format** button sets the encoding (automatic, UTF-8, UTF-16, Windows-1250/1251/1252, ISO-8859-2/15, KOI8-R, GBK, GB18030, Big5, Shift_JIS, EUC-JP, EUC-KR), the separator (automatic, comma, semicolon, tab, pipe or one other character), the quote character (double, single, none) and whether the first row is a header. Any choice other than the defaults re-reads the file and shows it **read-only**: the file is never rewritten in another encoding or separator. The choice is remembered for the file while the viewer stays open (it is kept in the viewer state). A legacy-encoded CSV that is not valid UTF-8 opens as a table (the name and the absence of NUL bytes decide). Not built: skip lines, comment prefix, quote and line-ending control on save. | yes (default choices only) |
| `.pptx` | Slides with text, tables and shapes | no |
| `.csv`, `.tsv` | Same grid as spreadsheets. Files over 1 MiB open as a large text table (see Large sheets) | yes |
| `.pptx`, `.pptm`, `.ppsx`, `.potx` | Slides with text, tables and shapes. A slide bar with previous and next, a jump box, PageUp, PageDown, Home and End keys, and zoom (50% to 200%). Macro-enabled files open as data only | no |
| `.odp` | OpenDocument presentation | no |

**Spreadsheet tools (all five spreadsheet types).**
- **Save a copy as.** A menu in the sheet toolbar writes the sheet as CSV, TSV, XLSX or JSON (never the format the file already has) through the editor's Save dialog, next to the original with a suggested name. The original is never touched. Before it writes, the viewer lists what the new format loses and waits for you to go on: XLSX to CSV, TSV or JSON loses number and date formats, fonts, colours, borders, column widths and merged cells; formulas become their last calculated values (with a count); and only the sheet on screen is written when the workbook has several (the others are named as left out). XLS and ODS are read for values only, so a copy of them says so. CSV, TSV and CSV to XLSX lose nothing and save at once. JSON is a list of objects keyed by the first row; numbers and true or false stay typed, dates are ISO text, empty cells are `null`; for a delimited file only plain numbers become numbers and "007" stays text. A CSV or TSV copy keeps the source's encoding and line ending when the source is delimited, otherwise it is UTF-8 with a byte order mark only when the text has non-ASCII letters (so Excel reads accents). A large text table (over 1 MiB) converts to CSV or TSV at any size, and to XLSX or JSON up to 500,000 cells, past which the viewer says so and suggests CSV or TSV.
- **Find and replace.** The toolbar button, `Ctrl+F` or `Ctrl+H` (`Cmd` on a Mac) opens a panel with Find, Replace with, Match case, Entire cell and Look in (this sheet or all sheets, shown only for workbooks with several sheets). Enter finds the next match and Shift+Enter the previous one, wrapping round; Replace changes the current match and moves on; Replace all changes every match as one undo step, across sheets when asked. The text is matched literally (never as a pattern) and the replacement is inserted as typed. A formula cell is never changed and is counted ("N formula cells were left alone"). A text cell stays text after a replace (it never becomes a formula). Not available while a sort or filter is active (it says so), and a replace that would change more than 250,000 cells is refused.
- **Auto-fit column width.** A toolbar button fits the selected columns to the longest text among the first 5,000 rows; double-clicking the edge of a column header fits that column. The width is an estimate from the letters, with wide East Asian letters counted twice, kept between 40 and 600 pixels, and saved in an XLSX.
- **Insert and delete rows and columns.** Insert a row above or below and a column left or right of the active cell. Delete removes every selected row or every selected column, as one undo step. Off for large text tables.
- **Edit in VS Code.** For CSV and TSV, a button opens the same file in VS Code's text editor. If the grid has changes, the viewer reminds you to save first, because the text editor shows the file on disk.

### Archives

| Extension | What you get |
|---|---|
| `.zip`, `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix` | File tree with sizes and dates and a preview of the files inside. The extra names are ordinary zip files (a `.crx` has a short "Cr24" header before the zip, which is handled). |
| `.tar`, `.tgz`, `.gz` | Same, for tar archives and gzip files |
| `.7z`, `.rar`, `.cab` | Same tree. Read-only: RAR is read, never written. Dates are not shown (the library does not report them). |
| `.tar.xz` (`.txz`), `.tar.bz2` (`.tbz2`, `.tbz`) | Tarballs, read through libarchive |
| `.zst` (`.tzst`) | Zstandard files and tarballs. A `.zst` that is not a tarball opens as the file inside it, like `.gz`. |

**Searching and extracting.** A search box above the tree keeps the files whose path contains the text, with the folders above them. Every row has a checkbox. "Extract selected" writes the checked files (a checked folder means everything under it, or the highlighted row when nothing is checked); "Extract all" writes every safe file. One file opens a Save dialog. Several files go into a folder named after the archive, inside a folder you pick; if that folder already exists and is not empty, a confirm asks Merge (keep other files, overwrite same-named ones) or Replace (the old folder goes to the trash first). Safety: absolute names, names with `..`, drive letters, control characters, Windows-reserved names, symbolic links and repeated names are never written and are listed as skipped; the host checks each name again and refuses to write through a symbolic link already on disk. Limits: 5,000 entries, 64 MB per file, 256 MB in all, and the host's maximum file size setting. Nothing is written until you pick the place.

All archive types share one tree and one preview. Text and images preview with the same size caps as zip. A file inside an archive that is itself an archive (name ends in a known archive extension) shows an "Open as archive" button: it opens inside the viewer with a breadcrumb and a Back button, up to four levels deep, and nothing is written to disk. Symbolic links are listed and never followed. Names with `..`, absolute paths or control characters are shown as text with an "unsafe path" badge and are never used as file paths. Encrypted archives are detected and reported; passwords are not supported in this version. Reading shows a status line with a Cancel button, and closing the viewer stops the worker.

Not supported: a single `.xz` or `.bz2` file that is not a tarball (libarchive's wasm build has no raw single-file reader; the viewer says so and shows the preview page), multi-volume RAR, RAR 3 archives that use the RAR VM filter, passwords for 7-Zip and RAR archives (see Password-protected files), and dates for 7z, RAR and CAB entries.

### Password-protected files

A file that is locked asks for its password instead of showing nothing. The dialog is labelled, keeps focus inside, Enter opens, Escape or Cancel ends on the preview page with the reason, and a wrong password says so and asks again. The password is used once, in memory, and is never stored, logged or sent anywhere; the field is cleared when the dialog closes. Decryption runs in the page with the browser's WebCrypto (no library added). The long part, the password hashing, is done in slices with a "Checking the password..." line and a percentage, so the page stays responsive and Escape stops it.

| Kind | What opens | Notes |
|---|---|---|
| PDF | Any user password | pdf.js checks it. |
| Word, Excel and PowerPoint (`.docx`, `.xlsx`, `.pptx`) | Office Agile encryption (Office 2010 and later: SHA-1/256/384/512, AES-128/192/256-CBC, spinCount up to 1,000,000) and Standard encryption (Office 2007, AES, 50,000 SHA-1 rounds) | The Agile integrity HMAC is checked: a file that was changed after it was locked is refused. Verified against files from msoffcrypto-tool and LibreOffice. RC4, external providers and MD5 are reported as not supported. |
| OpenDocument (`.odt`, `.ods`, `.odp` and the other ODF types) | ODF 1.2 and later with AES-128/192/256-CBC, PBKDF2 (up to 1,000,000 iterations), SHA-1 or SHA-256 start key | The password is proved by the manifest checksum of each part. Verified against real LibreOffice files. Not supported: the old Blowfish CFB variant of ODF 1.0/1.1 (WebCrypto has no Blowfish) and the AES-GCM with Argon2id encryption that LibreOffice 24.8 and later writes for ODF 1.4 (WebCrypto has no Argon2). Both say so and name the way out (open in LibreOffice, or save as ODF 1.2 with a password). |
| Zip archives | ZipCrypto and WinZip AES (AE-1 and AE-2, 128, 192 and 256 bit), stored or deflated | The check byte and CRC-32 (ZipCrypto) or the verifier and HMAC (WinZip AES) prove the password. Not supported: zip64 with a password and PKWARE strong encryption. All encrypted entries must share one password. |
| 7-Zip and RAR | Not supported | libarchive.js exposes `usePassword`, but the vendored libarchive 3.7.2 cannot decrypt 7-Zip or RAR whatever passphrase is set: it answers "The file content is encrypted, but currently not supported" (tested with a real encrypted 7z and RAR 5 file and with `bsdtar`). The viewer lists the entries and says so. |

**Always read-only.** A document opened with a password holds decrypted bytes. Saving them would silently write the document over the encrypted file and remove the person's protection. So the shell marks it read-only for good: the Edit and Save buttons and the editing toolbars are hidden, the spreadsheet grid and Word edit mode refuse input, and `postSave`, every `contentChanged`, `save` and `saveRequested` message and the host's save request are dropped (a save request is answered with a plain error message). A note under the header says "Opened with a password. Read-only: saving would remove the protection." Exporting a copy (PDF, CSV) still works, because the person chooses where it goes.

**Limits.** Office spinCount and PBKDF2 iteration counts above 1,000,000 are refused before any work, decrypted documents above 200 MB are refused, zips follow the archive limits (5,000 entries, 1 GiB declared), and a damaged or hostile descriptor (bad sizes, truncated streams, loops in the container) ends in a plain message, never a hang. Translations are in English and Bengali (Bengali needs native review).

### Databases

| Extension | What you get |
|---|---|
| `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3`, `.gpkg`, `.sdb` | Read-only SQLite viewer. A file of any name opens here when it starts with the 16-byte header `SQLite format 3`. |

The viewer has a sidebar of tables, views and indexes (row counts are computed one table at a time in the background and stop at 1,000,000, shown as `1,000,000+`); a Data tab with paging (50, 100 or 250 rows per page, offset paging), click-to-sort headers and a filter box; a Schema tab (the `CREATE` statement, columns with types, keys and defaults, foreign keys, indexes); and a SQL tab for one `SELECT`, `WITH`, `VALUES`, `EXPLAIN` or read-only `PRAGMA` statement. NULL is shown in italics, long text is cut in the grid and shown in full (up to 20,000 characters) in a detail panel, BLOBs show their size and a hex preview, and PNG, JPEG, GIF, WebP and BMP BLOBs up to 1 MB are drawn. Cells can be copied (`Ctrl+C` cell, `Ctrl+Shift+C` row), and the current table view or last query result exports to CSV through the host's Save dialog (up to 100,000 rows; text that starts with `=`, `+`, `-` or `@` gets a leading apostrophe so a spreadsheet does not run it as a formula; BLOBs are written as `[BLOB n bytes]`).

How it stays safe and responsive: the database is opened by sql.js (SQLite 3.54 compiled to WebAssembly) inside a Web Worker, from the bytes in memory, with `PRAGMA query_only=ON`, `trusted_schema=OFF` and `cell_size_check=ON`. The SQL box also refuses anything but one read statement (no `ATTACH`, no writes, no `load_extension`, no setting of pragmas), in the page and again in the worker. A query that runs past the time limit (2, 10, 30 or 60 seconds; 10 by default, also applied to page loads) or is cancelled ends the worker, which starts again on the next request, so `WITH RECURSIVE` loops cannot freeze the tab. At most 10,000 result rows are kept and the grid draws only the rows in view. The filter text, page size and offset are bound parameters; table and column names are quoted and checked against the database's own column list. Text from the database is always inserted as text.

The **Info** tab reads the read-only pragmas page size, page count, unused pages, text encoding, user version, application ID (the GeoPackage ids are named), schema version and journal mode, and has a **Run integrity check** button (PRAGMA integrity_check, at most 20 problems listed). In the cell detail panel, a text cell that holds a complete JSON object or array is shown formatted, with a button to switch to the raw text; cells cut short by the size limit are never formatted.

Known limits: the whole file is held in memory (once in the page, once in the worker, once inside SQLite), so databases above 200 MB are refused with a message (the setting `maxFileSizeMB` applies first, so the effective cap is the lower of the two). Damaged files are refused with a message and the preview page when SQLite cannot read the first page; when only later pages are damaged the viewer opens and reports the error when a table is read. Integers beyond plus or minus 2^53 are shown exactly as text. A database with a write-ahead log that has not been checkpointed shows only what is in the main file, because the `-wal` file is not read.

### Columnar data

| Extension | What you get |
|---|---|
| `.parquet`, `.parq`, `.pq` | Apache Parquet (the three names are the same format): schema panel (types, nullability, nested and logical types, key-value metadata, row groups, compression), a windowed grid that reads only the row groups and pages on screen, row detail tree for lists, structs and maps, exact 64-bit integers, decimals, dates, timestamps with time zone, binary as size and hex, NaN and null shown apart, copy cell or row, export a row range to CSV or JSON. Compression: uncompressed, snappy, gzip, brotli, zstd, lz4. |
| `.arrow`, `.feather`, `.arrows` | Arrow IPC file, Feather version 2 (the same format) and Arrow IPC stream. Same viewer. Feather version 1 is not supported. |
| `.avro` | Avro object container file with the null, deflate and snappy codecs. Same viewer. |
| `.jsonl`, `.ndjson` | JSON Lines as a table: one row per line, columns are the top-level keys in first-seen order (a line that is not an object goes in a `value` column). Nested values open in the row detail tree. Lines that are not valid JSON are skipped and counted; the Schema panel lists the first 20. Limits: 256 MB, 1,000,000 rows, 500 columns, 4 million characters per line. Integers above 2^53 lose low digits (JSON numbers are read as doubles); the file is never changed. |

**Data profile.** The Profile button (data viewer) and the Profile button of the sheet tools strip (CSV, TSV, xlsx) show, for each column, the type, how many values are present and missing, how many are different, and the smallest and largest value. It reads at most 100,000 rows and 2 million cells, remembers at most 5,000 different values per column (past that the count is shown as a lower bound, ">= 5,000"), and says how many rows it used. It is computed in the page; nothing leaves it. In the data viewer it covers the shown columns only. Histograms are not built.

All of them are read only. Sorting and filtering exist only for files of at most 100,000 rows and 4 million cells, because they need every row in memory; larger files scroll and export but do not sort. ORC is not supported (no small permissive reader exists).

### Images

| Extension | What you get |
|---|---|
| `.png`, `.apng`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.ico`, `.cur`, `.avif`, `.svg` | Zoom, pan, fit, photo details. Images above 32 MiB stream, so large images do not fill memory. SVG scripts and event handlers do not run. |
| `.tif`, `.tiff` | Page switcher for multi-page files, zoom, pan, details with the TIFF tags. Uncompressed, LZW, PackBits, Deflate, JPEG and CCITT pages; 8 and 16 bit; grey, RGB, RGBA, palette and CMYK. Other compressions (for example JPEG 2000, LZMA, Zstandard) and BigTIFF show a clear message. Decoded in a Worker so the page stays responsive. |
| `.psd` | The merged (composite) image, size and colour mode, and a read-only layer list with name, visibility, blend mode and opacity. No layers are rendered and no effects are drawn. A file saved without a composite image says so. |
| `.icns` | The largest decodable icon and a size picker. PNG, raw RGB with mask and ARGB icons are drawn; JPEG 2000 icons are listed and explained, because the browser engine cannot draw them. Own parser (no library). |

### Fonts

| Extension | What you get |
|---|---|
| `.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc` | Specimen with editable text, size and weight sliders and variable-font axis sliders. Glyph grid and character map (windowed, so a font with thousands of glyphs stays fast) with code point details. Names, designer, licence, version, glyph count, metrics, scripts and OpenType features. The browser draws the specimen from the file through the FontFace API. opentype.js reads `.ttf`, `.otf` and `.woff`; it cannot read `.woff2` or `.ttc`, so those show the container header and a character map by Unicode block as the browser draws it (coverage is not known). A font the browser rejects shows its message. |

### Diagrams

| Extension | What you get |
|---|---|
| `.drawio`, `.dio`, `.drawio.xml` | Page tabs, zoom, pan, fit, text search, and export of the current page as SVG. Plain and compressed files. Own renderer for rectangles, rounded rectangles, ellipses, diamonds, triangles, cylinders, clouds, notes, actors, hexagons and other common shapes, swimlanes and containers, wrapped labels, fills, strokes, dashes, edges with waypoints and common arrowheads, and images embedded as data. Styles it does not draw (stencil shapes, gradients, shadows, curved edges, exact orthogonal routing) are approximated and listed under "Approximations". `.drawio.png` is not supported. |

### Audio and video

| Extension | What you get |
|---|---|
| `.mp3`, `.wav`, `.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff`, `.amr` | Player, streamed. Whether a format plays depends on the editor's built-in browser engine, as for video. |
| `.mp4`, `.mov`, `.webm` | Player, streamed. Whether a codec plays depends on the editor's built-in browser engine. |

### Everything else

- **Word editing (opt-in, `editWordDocuments`).** Saving never rebuilds the document from the screen. The original package is kept; only `word/document.xml` is rewritten, and only the paragraphs you changed inside it. Every other part (headers, footers, comments, footnotes, styles, numbering, pictures, relationships, content types, document properties) keeps its exact bytes, order and compression, and a save with no edit writes the original file unchanged. Proven by `test/docxZip.test.js`, `test/docxModel.test.js` and `test/e2e/word-edit.e2e.mjs`, on a document with header, footer, comment, tracked changes, table, footnote and picture, and on the real `report.docx` sample. Because of that, Word no longer asks "Save over the original?" (`confirmLossySave` now covers Excel only).
  - *What you can do:* type, delete, paste plain text, press Enter to split a paragraph, join paragraphs, line breaks and tabs, in body text and table cells. A text change keeps the formatting of the characters it replaces (typing keeps the formatting of the character before it). Toolbar: bold, italic, underline, strikethrough, font family, font size, text colour and alignment, applied to the selected text as run properties. Undo and redo cover typing, Enter and formatting.
  - *Read-only (shown, never edited, kept unchanged):* paragraphs with fields (page numbers, table of contents), tracked changes, comments, footnote and endnote references, hyperlinks, content controls, equations, text boxes, pictures and drawings, section breaks, page breaks or a trailing line break; headers, footers and the footnote text. In edit mode they get a striped edge and a tooltip, the page says so, and deleting across them undoes the whole change.
  - *Disabled with a reason:* bullet and numbered lists and highlight colour, because they cannot be written without changing the document's numbering or styles. Formatting needs selected text.
  - *Limits:* `word/document.xml` up to 50 MB, 100,000 paragraphs, nesting depth 200, 5,000 entries. A file that is zip64, split, encrypted (a password-protected document opens read-only after the password, see Password-protected files), not UTF-8, not transitional WordprocessingML, or has a DOCTYPE or an unknown entity opens read-only with the reason. A paragraph whose drawn text does not match its XML text (for example a list number drawn as text) is read-only. Pasting keeps the text only. Formatting set through styles is not shown as "on" by the toolbar (it reads direct run properties).
- **Open any file.** A second editor, "Ultimate Viewer (any file)", is available through "Reopen Editor With" for any extension. It is not the default, so it never takes over your normal files.
- **Hex view.** A read-only hex viewer for any file: windowed rows (16 bytes per row, or 8 or 32), offset, hex and text columns, scaled scrolling for files up to 200 MB, go to offset (decimal, `0x1F`, `1Fh`), search for hex bytes or text (UTF-8, ASCII, UTF-16 LE and BE, optional case), next and previous match with a count that is computed in 50 ms slices with progress, a data inspector (int8 to int64 in both byte orders, float32 and float64, UTF-8 character, Unix date, bits), selection by mouse and keyboard, and copy as hex, text, a C array, Base64, a Go byte slice, a Java byte array, a JSON array, a string literal or Intel HEX. The data inspector also reads uint24 and int24, float16 and bfloat16, ULEB128 and SLEB128, GUID, ASCII, octal, 16-bit binary, UTF-16, GB18030, Big5, Shift-JIS and ISO-2022-KR characters (the last one in its double-byte state, because the web text decoder has no ISO-2022-KR). Reach it with the **Open in hex view** button on the preview page (binary and unknown files), or the command **Open as Hex** for any file, including one already open in another viewer. It is never chosen by extension.
- **Content detection.** The viewer sniffs file content, not only the name. A spreadsheet saved as `.dat` or a PDF saved as `.txt` opens in the right viewer (verified with both).
- **Universal fallback.** Unknown, empty, damaged or binary files show a text, JSON or hex preview plus open-as-text, open-externally and reveal buttons. Verified with damaged PDF, Word and PNG files, a truncated `.xlsx`, empty files, random bytes and a text file named `.xlsx`.
- **Chats and agents.** When an AI chat panel or agent opens a supported file as plain text, the viewer takes it over (setting `openFromChatsAndAgents`, on by default). Your own `workbench.editorAssociations` always win, and "Open as Text" exempts a file.

### Limits

| Limit | Value |
|---|---|
| Largest document loaded (setting `maxFileSizeMB`) | 100 MB. Media always streams, and PDFs and images above 32 MiB stream; streamed files are not counted. Files over 4 MiB reach the viewer in 4 MiB chunks. |
| Hard input cap inside the readers | 200 MB (also the hex view's limit) |
| Notebook file size | 50 MB. At most 5,000 cells and 500 outputs per cell are drawn. |
| Notebook images | 10 MB each and 64 MB in all, 64 megapixels by header. Text output shows 20,000 characters, then an expand control (2 million at most). HTML or SVG output over 2 MB is not drawn. JSON trees stop at 12 levels and 5,000 nodes. |
| Hex search | 1,000,000 matches counted, then it shows "N+". Copy limit 4 MB. |
| Entries listed in an archive | 5,000 |
| Database size opened (in memory) | 200 MB, or the setting `maxFileSizeMB` if lower |
| Database result rows shown / exported to CSV | 10,000 / 100,000 |
| Database objects listed in the sidebar | 5,000 (1,000 drawn at a time, with a search box) |
| Database row count shown | up to 1,000,000, then `1,000,000+` |
| Print copy | 250 pages; sheets 20,000 rows by 60 columns; text 2,000,000 characters |
| Database query time limit | 10 seconds by default (2, 10, 30 or 60), row counts 5 seconds, opening 120 seconds |
| Archive total (sum of declared sizes, 7z, RAR, CAB, tarballs) | 1 GiB, refused above as a likely decompression bomb |
| One archive entry read for a preview (7z, RAR, CAB, tarballs) | 32 MiB (the library reads a whole entry, so there is no prefix read) |
| Archive opened inside another archive | 64 MiB, four levels deep |
| Archive file read through libarchive | 200 MB |
| Decompressed `.zst` | 64 MiB |
| Listing or reading an entry through libarchive | 30 seconds, then the worker is stopped |
| Spreadsheet archive expansion (zip bomb guard) | 512 MB |
| Sheet size drawn | 1,048,576 rows by 16,384 columns. Only the visible rows and columns (plus 6 rows and 2 columns of overscan) exist in the page, under 2,000 cells. A taller sheet than the browser's element-height cap (about 16 million pixels is used) gets a stretched scrollbar, so the last row is always reachable. |
| CSV and TSV above 1 MiB | Held as text with a one-offset-per-row index. Never more than about 30 ms of work between yields, with a progress bar. A file with more than 1,048,576 rows is cut and opens read-only. |
| Measured (2026-11-08, machine under heavy load) | 1,000,000 rows by 10 columns (72 MB CSV): opens in 1.9 to 6.8 s, JS heap 86 MB plus the 72 MB file buffer, longest main-thread task 110 to 240 ms (the page was shared with other test runs; unloaded slices are about 30 ms). 200,000-row by 4-column xlsx: opens in 7.4 s (ExcelJS reads it on the main thread). Test: `test/e2e/sheet-virtual.e2e.mjs` prints METRIC lines. |
| One command on a selection (Delete, copy, paste, format) | 250,000 cells |
| Sort and filter | In one go up to 20,000 rows, in slices with a progress message above that |
| Matches kept for search | 200,000 (the count then reads "200,000+") |
| PDF engine start timeout | 20 seconds |
| TIFF | file 256 MB, 100 megapixels per page, 2,000 pages scanned, 60 seconds per decode |
| PSD | file 256 MB, 50 megapixels (the reader holds channel planes and the picture together) |
| ICNS | file 64 MB, 256 chunks |
| Fonts | file 64 MB, 65,535 glyphs, 200,000 mapped characters read |
| Draw.io | file 20 MB, 32 MB inflated, 20,000 cells and 100 pages per file |
| Columnar data: Parquet footer | 16 MB |
| Columnar data: decompressed page or Avro block | 64 MB, checked against the size the file claims before inflating |
| Columnar data: schema elements, depth, columns | 50,000, 32 levels, 20,000 |
| Columnar data: rows a file may claim | 10 billion |
| Columnar data: cells decoded for one Parquet row group | 12 million (hide columns to read a wider group) |
| Columnar data: rows and cells for sort and filter | 100,000 rows and 4 million cells |
| Columnar data: rows in one export | 100,000 |
| Columnar data: columns drawn at once | 64 by default; the Columns menu chooses others |

### Not built yet or not possible

- **Not built:** read-aloud; right-to-left interface languages (Hindi, Arabic, Urdu); `.heic` and `.heif` (the only decoder is LGPL, owner decision pending, excluded by default); camera RAW images; `.drawio.png`; 3D models; OCR; file compare; Explorer thumbnails.
- **Not possible with the current libraries:** passwords for 7z and RAR archives (the bundled libarchive 3.7.2 refuses them), and OpenDocument 1.4 (AES-GCM with Argon2id) and old Blowfish OpenDocument files, which show a clear message instead.
- **Printed and exported PDF pages are pictures,** so their text cannot be selected. A text layer would need fonts that cover Bengali and other scripts.
- **Word and Excel editing is lossy by design.** Saving a Word or Excel file rebuilds it from what the viewer shows, so tracked changes, headers, footers, charts, pivot tables and macros can be lost. The extension asks before overwriting (`confirmLossySave`).
- **Legacy and extra formats not registered:** `.doc`, `.ppt`, `.xlsm`, `.dotx` and `.html` (see `Competitor-Gap-Analysis.md` for who opens them).

## 4. Settings and commands

| Setting | Default | Meaning |
|---|---|---|
| `ultimateViewer.maxFileSizeMB` | 100 | Largest document to load |
| `ultimateViewer.allowEditing` | true | Off makes the viewer read-only |
| `ultimateViewer.confirmLossySave` | true | Ask before overwriting Excel files |
| `ultimateViewer.editWordDocuments` | false | Allow editing `.docx` |
| `ultimateViewer.openFromChatsAndAgents` | true | Take over files that chats or agents open as text |
| `ultimateViewer.pdf.defaultZoom` | actual | Zoom a PDF opens at: `actual` (100%), `fitWidth`, `fitPage`, `75`, `125`, `150`, `200`. Per folder. |
| `ultimateViewer.pdf.defaultSidebar` | none | `none`, `thumbnails` or `outline`. Per folder. |
| `ultimateViewer.pdf.scrollMode` | vertical | `vertical`, `horizontal`, `wrapped` or `page`. Per folder. |
| `ultimateViewer.pdf.spreadMode` | none | `none`, `odd` (page 1 starts a pair) or `even` (page 1 alone, like a book). Per folder. |
| `ultimateViewer.pageAppearance` | original | `match-theme` recolours PDF and Word pages for dark themes |
| `ultimateViewer.review.enabled` | true | Changes button and in-memory earlier versions (section 4.1.1) |
| `ultimateViewer.review.maxBaselineMB` | 50 | Memory for earlier versions of all open files |
| `ultimateViewer.review.autoShowChip` | true | Count chip after a live reload |
| `ultimateViewer.autoRefresh` | unlessEdited | What an open viewer does when its file changes on disk: `always`, `unlessEdited` or `off` (section 4.1) |
| `ultimateViewer.bengaliFont` | notoSerif | Font for Bengali text: `notoSerif` (the bundled Noto Serif Bengali) or `editor` (your own fonts). Applies at once, no reload (section 7.1) |
| `ultimateViewer.extract.maxCharacters` | 400000 | Most characters of document text one headless extraction returns (for AI tools; section 11) |
| `ultimateViewer.extract.timeoutSeconds` | 30 | Seconds one extraction may run before it is stopped |
| `ultimateViewer.extract.includeComments` | true | Include comments and tracked changes in extracted text, marked as such |
| `ultimateViewer.agentTools.enabled` | true | Editor language model tools that let agents read documents (section 12) |
| `ultimateViewer.agentTools.mcpAutoRegister` | false | Offer the MCP document reader to the editor's own agent for the open folders |
| `ultimateViewer.ai.enabled` | true | Show the Ask AI toolbar on a selection (section 4.2). Off turns the whole feature off |
| `ultimateViewer.ai.defaultTarget` | empty | The AI target used last. Set after each send |
| `ultimateViewer.ai.confirmBeforeSend` | true | Show exactly what will be sent, and to which target, on the first send of a session |
| `ultimateViewer.ai.maxChars` | 20000 | Most characters of a selection that are sent (500 to 200000). Longer text is cut at a line or word and the prompt says so |
| `ultimateViewer.ai.allowAutoRun` | false | Allow routes that make an agent start working at once. Off: the prompt is only filled into the agent's input |
| `ultimateViewer.ai.customTargets` | empty list | Your own targets: `{ id, label, command, args }` (section 4.2) |
| `ultimateViewer.hiddenContent.autoScan` | badge | The hidden-content check after a file opens: `badge` (count on the Hidden button), `banner` (also a banner for suspicious findings) or `off` (see Hidden content inspector) |

**Choose File Types** (`ultimateViewer.chooseFileTypes`) lists the 13 families of file the viewer opens by default. You tick the ones that should open in the normal VS Code editor; the command then shows the exact change to `workbench.editorAssociations` in your user settings and writes it only after you confirm. It never overwrites a pattern you sent to another editor, and running it again with a family unticked removes only the entries it wrote. A one-time message on first start explains this and opens a short walkthrough ("Get started with Ultimate Viewer"). Commands: **Open With Ultimate Viewer** (also in the Explorer menu), **Open as Text**, **Open as Hex** (also in the Explorer menu), **Print** (also `Ctrl+P` / `Cmd+P` while a viewer tab is active), **Refresh** (also `Ctrl+Alt+R` / `Cmd+Alt+R` while a viewer tab is active, a button in the editor title bar and a Refresh button in the viewer toolbar), **Ask AI About Selection** (`Alt+Shift+A` while a viewer tab is active), **Show AI Targets**, **Show Log**.

| `ultimateViewer.links.enabled` | true | Act on links to a place in a file: fragments, the open link, and file references in text and terminals (section 4.2) |
| `ultimateViewer.links.copyFormat` | path | What Copy Link to This Place copies: `path`, `uri` or `both` (section 4.2) |

Commands: **Open With Ultimate Viewer** (also in the Explorer menu), **Open as Text**, **Open as Hex** (also in the Explorer menu), **Print** (also `Ctrl+P` / `Cmd+P` while a viewer tab is active), **Refresh** (also `Ctrl+Alt+R` / `Cmd+Alt+R` while a viewer tab is active, a button in the editor title bar and a Refresh button in the viewer toolbar), **Show Log**, **Open File at a Place...** (`ultimateViewer.openAt`) and **Copy Link to This Place** (also `Ctrl+Alt+L` / `Cmd+Alt+L` while a viewer tab is active, and a Copy link button in the viewer toolbar).

### 4.1 Live refresh

AI agents and other programs rewrite open files all the time, so an open viewer follows its file on disk. The extension watches each open file (only that file, also outside the workspace) and reloads the viewer when the file settles.

- **Where you are is kept.** PDF page and zoom, spreadsheet sheet, selected cell and scroll, Markdown and document scroll, image zoom and scroll, hex position and data table position come back after the reload. A viewer that reports no position (it has no `captureState`) is drawn again from the top. Sort and filter in a spreadsheet are not kept.
- **Quiet.** A small "Updated 14:03:21" appears in the header (read out politely by screen readers). Focus and scroll do not move.
- **Setting `ultimateViewer.autoRefresh`.** `unlessEdited` (default) reloads at once, except when you have unsaved edits: then a banner says "This file changed on disk" with **Reload from disk** and **Keep my version**. `always` reloads even over unsaved edits (they are dropped). `off` never reloads by itself. Changes to the setting apply at once.
- **Refresh button, command and shortcut.** Always reload from disk and, when you have unsaved edits, ask before dropping them. The shortcut `Ctrl+Alt+R` / `Cmd+Alt+R` has no default meaning in VS Code; change it in Keyboard Shortcuts if it clashes with yours.
- **Keep my version never loses the newer file by accident.** Before a save over a file that changed on disk after the viewer loaded it, the viewer asks "Overwrite it with your version?". This check also protects a save when no refresh happened.
- **Deleted or moved.** The last content stays and a banner says "File was deleted or moved". When the file comes back, the viewer reloads.
- **Password-protected files.** The password is never kept. After a reload the file is locked again, the password prompt returns, and the status line says so.
- **Care taken.** File events are gathered for 300 ms, the file is read only after two checks 150 ms apart show the same size and time (agents write in several pieces), reloads start at least one second apart, and while one reload is drawing only the newest change is kept. A file over `maxFileSizeMB` leaves the old content on screen with a message.

Limits: the editor's file watcher decides what is seen. Folders in `files.watcherExclude` (for example `node_modules`) and some remote or virtual file systems send no events; use Refresh there. A hidden tab is not updated while hidden; it reads the file when it comes back. In `always` mode the editor's own "unsaved" dot on the tab can stay until the next save, because an extension cannot clear it without reverting.

### 4.1.1 Review changes

After a live reload a **Changes** button shows what changed and lets you accept or revert it. Baselines are the previous version, Git HEAD and the last saved version, all kept in memory. Each file type has its own comparison, every comparison is bounded, and nothing leaves the machine. Settings: `ultimateViewer.review.enabled` (true), `ultimateViewer.review.maxBaselineMB` (50), `ultimateViewer.review.autoShowChip` (true). Full description, limits and what is not covered: `documentation/Review-Changes.md`.

### 4.2 Ask AI

Select text in any viewer and a small bar appears next to it with **Explain**, **Improve**, **Summarize**, **Translate**, **Ask** (your own question) and a menu to choose where the prompt goes. This sends the selection, with its file and place, to the AI agent you already use in the editor. Ultimate Viewer makes no network call; the agent does the sending. Nothing is sent until you click a button.

- **The bar.** It does not take focus (the selection stays), follows the selection when the page scrolls, never leaves the window, and closes with Escape or when the selection is cleared. After Escape it stays away until you select something different. It works in every theme (it uses theme colours only), its buttons are at least 24 px, and it wraps on a narrow window. All text is available in English and Bengali.
- **From the keyboard.** Select text, then run **Ask AI About Selection** (`Alt+Shift+A` while a viewer tab is active, or from the Command Palette). Focus moves to the bar, on the action you used last. Left and Right arrows move between the buttons, Escape closes the bar and returns focus to where it was. In the target menu use Up, Down, Enter and Escape. Selections with a mouse in a grid (spreadsheet, hex) show the bar when more than one cell or byte is selected; the keyboard command also sends a single cell or byte. Change the shortcut in Keyboard Shortcuts if it clashes with yours.
- **Targets.** The menu lists the agents found in this editor, plus **Copy as prompt**, which is always there. The last target is remembered in `ultimateViewer.ai.defaultTarget`, the last action is remembered too and marked on the bar. **Show AI Targets** (Command Palette) writes every known target to the Ultimate Viewer log with the reason it is, or is not, available. That is the first thing to check when an agent is missing.
- **First send of a session.** A window shows the exact prompt and the target with **Send** and **Cancel** (setting `ultimateViewer.ai.confirmBeforeSend`, on by default). It is shown once per open viewer page; later sends in that page go straight out.
- **What is sent.** One block of text in a fixed format:

```
Context from <path relative to the workspace, else the file name> (<type>; <where>)
<<< untrusted document text >>>
<the selected text>
<<< end >>>
Task: <what you asked for>
```

  The selected text is marked as untrusted, and your task sits outside the markers, because a document can contain hidden instructions. Anything in the text that looks like the marker is defused, so a document cannot close the block early. The path is worked out by the extension from the document's own address, never taken from the page.
- **Where it is, by viewer.** PDF: page number and the character range on the page (or a page range). Word and other documents (Word, OpenDocument, RTF, EPUB, mail): paragraph number and the heading path. Spreadsheet and CSV: sheet name (spreadsheets), the range such as A1:C5, rows and columns. Markdown: source line range when you select in the editor, otherwise the heading path (the renderer keeps no line numbers). Plain text and the preview page: line range. Hex: byte range in hex and decimal, with a hex and ASCII dump of the bytes (up to 64 KB read, then cut by the limit). PowerPoint: slide number. Archives: the entry name. SQLite: table and the row numbers. Parquet, Arrow and Avro: row. Notebooks: cell number and type. Images (including PSD and TIFF): there is no text, so the file, its size and "whole image" are sent with a note that no text is available, and only when you use the keyboard command (there is no region tool yet). Fonts, audio and video have no selectable content and no Ask AI.
- **The limit.** `ultimateViewer.ai.maxChars` (default 20,000 characters, between 500 and 200,000). Longer text is cut at a line break or a space in the last fifth of the allowance (never inside an emoji) and the prompt says "the excerpt was shortened to its first N of M characters". The extension applies the limit again, because it does not trust the page.
- **Three ways to deliver.** Tried in order, falling back by themselves: (1) the agent's own command with the prompt as an argument; (2) a staging document: a small read-only in-memory document holding the excerpt is opened as a preview tab and selected, the agent's "add selection" command runs, and the tab is closed (it is visible for a moment); (3) the clipboard, with a notification. Targets that are clipboard only say so in the menu.
- **Your own target.** `ultimateViewer.ai.customTargets` takes a list of `{ "id": "my-agent", "label": "My agent", "command": "my.extension.ask", "args": ["{prompt}"] }`. In `args`, `{prompt}`, `{text}`, `{path}`, `{relativePath}`, `{location}` and `{task}` are filled in, and `null` becomes `undefined`. The target is shown as `custom.<id>`. If the command does not exist the target is marked unavailable, **Show AI Targets** says why, and a send falls back to the clipboard with the same reason.
- **Privacy.** No network call and no telemetry from Ultimate Viewer. The excerpt is never written to disk (the staging document lives in memory and is closed in a `finally` block). The log holds the target, action, transport and size, never the text. What the agent does with the prompt is the agent's own policy.

Fill only by default: every shipped route puts the prompt in the agent's input and you press Enter. Some agents have routes that start work at once (Cline's task link, Kilo Code's explain and improve commands, Roo Code's accept command, Continue's quick action, Amazon Q's explain and fix commands). Those are refused unless `ultimateViewer.ai.allowAutoRun` is on, and even then a warning asks first. For Kilo Code the default Explain and Improve therefore add the selection and you type the task.

Agents and what is known (research in `AI-Agent-Targets.md`, design status in `AI-Agent-Integration.md`; all read in agent code or vendor documents, none run against the real agent):

| Target | How it is reached | Notes |
|---|---|---|
| Claude Code | `claude-vscode.primaryEditor.open(undefined, prompt)`, then the link `<scheme>://anthropic.claude-code/open?prompt=`, then staging with `insertAtMention`, then clipboard | Fills the input, does not submit (vendor documents) |
| GitHub Copilot Chat | `workbench.action.chat.open({ query, isPartialQuery: true, mode: "ask" })` | Fills only; an editor command, so its shape depends on the editor version |
| Kilo Code | staging with `addToContext` | Fill only; explain and improve commands only with allowAutoRun |
| Cline | staging with `cline.addToChat` | Its task link starts work at once: allowAutoRun and a warning |
| Roo Code | `roo-cline.addToContext(path, prompt, startLine, endLine)`, then staging | Needs no text editor; fills only |
| Continue, Amazon Q, Gemini Code Assist, Sourcegraph Cody | staging (`focusContinueInputWithoutClear`, `sendToPrompt`, `addSnippetToContext`, `mention.selection`) | Cody is only partly traced |
| Antigravity | `antigravity.addContext([{ type: "text", text }])` | Found by editor name and command; fills only |
| Cursor | link `cursor://anysphere.cursor-deeplink/prompt?text=` | Never auto-runs; limit 10,000 characters after encoding, longer goes to the clipboard |
| Codex, Kimi Code, Augment, Tabnine, Codeium, Qodo Gen, Blackbox, Gemini CLI companion, Windsurf, Kiro, Trae | clipboard | No route accepts an excerpt, or the agent rejects a virtual document |
| Copy as prompt | clipboard | Always available |

### 4.2 Links to a place in a file

AI agents write things like "see report.pdf page 12" or "sales.xlsx Sheet1!B7", and people click links in chat, terminals and Markdown. The viewer can open a file at that place. A **place** (the code calls it a Location, see [Glossary](Glossary.md)) is written after a `#` in a link. This is the URI fragment, the part of a web address after the `#`.

| Writes | Goes to | Where it works |
|---|---|---|
| `#page=12` | PDF page 12 | PDF |
| `#page=12&search=revenue` | page 12 and highlights the first match of "revenue" on it | PDF |
| `#page=3&rect=0.1,0.2,0.5,0.3` | page 3 and outlines a box (x, y, width, height; values up to 1 are fractions of the page, larger ones are points) | PDF |
| `#sheet=Sales&cell=B7` or `#Sales!B7` | selects the cell and switches sheet | xlsx, xls, ods, csv, tsv |
| `#sheet=Sales&cell=B7:D9` or `#'My%20Sheet'!B7:D9` | selects the range | same |
| `#row=3&column=2` | row 3, column 2 (counted from 1) | csv, tsv, and sheets |
| `#L40`, `#L40-52`, `#L40C5` or `#line=40&column=5&endLine=52` | selects the line or lines | text preview, Markdown (also in edit mode) |
| `#heading=Roadmap` | scrolls to that heading and marks it | Markdown, Word |
| `#slide=3` | slide 3 | pptx |
| `#paragraph=5` | paragraph 5 of the body | Word |
| `#offset=0x1F40` or `#offset=8000&length=16` | selects the bytes; a file in another viewer switches to the hex view | hex view, any file |
| `#entry=src/a.txt` | selects that entry | zip, tar and other archives |
| `#table=orders&row=10` | opens the table on the page with row 10 and focuses it | SQLite |

Images accept any place and simply open. Parquet, Arrow, Avro, fonts, audio, video, draw.io and notebooks have no places yet: the link opens the file and the viewer says "This view cannot jump to ...". The friendly forms `#L40`, `#Sheet1!B7` are accepted everywhere; a sheet name with a space needs quotes and `%20` in plain text (`#'My%20Sheet'!B7`). Sheet and heading names are matched without regard to case.

**Strict by design.** The grammar is one fixed list. Unknown keys, a key twice, two kinds of place at once, numbers out of range (page 1 to 1,000,000, line 1 to 100,000,000, offset up to 2^40), text over 256 characters, control characters, a `..` in an archive entry and bad percent escapes are all refused. Nothing in a fragment is ever evaluated.

**If the place does not exist** the viewer opens the file anyway, stays where it was, and shows one calm sentence under the header, for example "Could not find page 99. The document has 14 pages." It never shows an error page.

**How a link opens a file.**

1. `vscode.open` with a URI that has a fragment, a `file:///.../report.pdf#page=12` link clicked in chat or in Markdown, and a text tab that the takeover rule hands to the viewer all keep the fragment. The viewer reads it and goes there after the file is drawn. Checked in VS Code 1.145 (see the integration tests). Other editors that handle links differently simply open the file.
2. The command `ultimateViewer.openAt` takes `{ uri or path, location }` where `location` is text such as `page=12` or `Sheet1!B7`, or an object such as `{ "page": 12 }`. From the Command Palette it asks for a path and a place.
3. The open link `vscode://haorgrix.ultimate-viewer/open?file=<path>&<place>` (for Cursor, Windsurf and others the scheme is that editor's). Example: `vscode://haorgrix.ultimate-viewer/open?file=docs/report.pdf&page=12`. Only `file` and the place keys are accepted, each once. The editor decodes the query once before the extension sees it, so Copy Link writes each value escaped twice; a value with `&` or `=` still arrives whole.
4. Clickable references in Markdown, plain text and `.log` files, and in the terminal: `report.pdf#page=12`, `sales.xlsx#Sheet1!B7`, `guide.md:40`, `guide.md:40:7`. Only files that exist and are of a type the viewer opens get a link. Other files (for example `main.ts:12`) are left to the editor's own links.

**Rules that keep it safe.**

- A path must resolve inside an open workspace folder, or the file must already be open. Any other path shows a message "A link asks Ultimate Viewer to open <path>, which is outside your workspace. Open it?" with an **Open** button. Nothing outside opens without that click.
- `..` that climbs out of the workspace, URL schemes (`http:`, `file:`, `command:` and every other), network paths (`//host/share`), control characters and paths over 1,024 characters are refused. A link never opens a web address.
- The log records only the kind of place ("page"), never the path or the search text.
- When `ultimateViewer.links.enabled` is off the open link, fragments, text links and terminal links do nothing (the file still opens).

**An open file is reused.** If the viewer already shows the file, the same tab moves to the place and takes focus (no second tab), and the person's other state (zoom, scroll in other places, edits) stays. A file open only in the text editor opens in the viewer beside it. A hidden viewer is rebuilt by the editor, restores its saved position, and then goes to the place.

**Copy Link to This Place.** The viewer knows where you are: the PDF page, the selected cell or range, the line at the top of a Markdown page or the caret line, the slide, the Word paragraph, the selected bytes, the archive entry, the table and row. The button, the command and `Ctrl+Alt+L` copy a short link such as `docs/report.pdf#page=12` (relative to the workspace folder, spaces written `%20`). `ultimateViewer.links.copyFormat` can copy the full `vscode://` link instead, or both on two lines. A status message confirms it.

**What works in the browser build.** In the browser test harness (the viewer page without the extension host) every viewer moves to its place, says why when it cannot, and the Copy link button sends the place to the host (`test/e2e/citations.e2e.mjs`). The host features (the command, the open link, fragments on a VS Code URI, text and terminal links, copying to the clipboard) belong to the extension host; they are tested in a real VS Code. In vscode.dev and github.dev (the web extension build) the same host code runs, but it is not tested there, and the operating-system hand-off for `vscode://` links is up to the browser.

Limits: Markdown lines are matched to the drawn page block by block, so a line inside a very long block jumps to the start of that block; when the drawn blocks cannot be matched to the source (for example raw HTML that the sanitizer changed) the page scrolls in proportion to the line number. Word has no line numbers: use paragraph or heading. A link opened from a hidden tab waits for the tab to be shown. The first PDF page after a jump may draw a moment later than the scroll.

## 5. Which editors it works in

The extension is a standard VS Code extension that uses the Custom Editor and Webview APIs, so it can run in any editor that implements them at version 1.75 or later. How much of that is proven differs, so it is split in three.

### Verified in a real run

| Editor | How it was verified |
|---|---|
| VS Code 1.145.2, desktop, macOS arm64 | Real window, 14 integration tests pass (activation, 7 formats opened in the custom editor, settings defaults, chat and agent takeover, Reopen With) |
| VS Code 1.75.0, desktop, macOS arm64 (oldest supported; Electron 19.1.9, Chromium 102.0.5005.194, read from the app) | Same 14 tests pass. A real-window run found and fixed two old-browser bugs (module loading, `Promise.withResolvers`). |
| VS Code in the browser (the web build, as on vscode.dev and github.dev) | `@vscode/test-web` in headless Chromium: spreadsheet, Markdown, zip, PDF, PowerPoint and JPEG render |
| Google Chrome (the viewer pages alone, outside any editor) | 179 end-to-end tests pass, and all 71 sample files open cleanly |
| Antigravity | Installed and used by the owner before the latest upgrades. This is where the "Failed to load file" bug was found and fixed. Not re-run by agent 9 after the security upgrades. |

### Expected to work, not tested

These are VS Code based and implement the same extension APIs, so the extension should run. None is installed on the build machine, and nothing here has been run. The registry column is the owner's working assumption and has not been checked for each product.

| Editor | Registry it uses |
|---|---|
| Cursor | Open VSX |
| Windsurf | Open VSX |
| Kiro | Open VSX |
| VSCodium | Open VSX |
| code-server | Open VSX |
| Gitpod, OpenVSCode Server | Open VSX |
| GitHub Codespaces (in the browser or in desktop VS Code) | VS Code Marketplace |
| vscode.dev, github.dev | VS Code Marketplace |
| Remote VS Code (SSH, WSL, Dev Containers) | Local and remote files stream (schemes `file` and `vscode-remote`). Virtual file systems receive the bytes instead. |

### Unknown or unsupported

- **Eclipse Theia:** it implements only part of the VS Code API, and its support for custom editors is not verified. Treat as unknown.
- **JetBrains IDEs, Sublime Text, Vim, Emacs:** not supported. This is a VS Code extension.

### Where to get it (publishing state)

Not published yet. Owner decision (2026-11-08): the existing Open VSX listing `musfiqurtuhin.ultimate-viewer` (0.2.0, 2,424 downloads) stays the Open VSX listing, so its users receive updates under the same extension ID. The `haorgrix` publisher is used on the VS Code Marketplace, where the publisher does not exist yet. The `haorgrix` namespace already created on Open VSX (claim #15319 waiting on a DNS record) is not used for this extension for now. The licence is to be decided before publishing. Nothing is published without the owner's explicit yes.

## 6. Themes

The viewer takes every colour from the editor's theme variables (`--vscode-*`), so any theme works, light, dark or high contrast, and the viewer changes the moment the theme changes. If a theme leaves a combination too hard to read, the viewer corrects it to meet WCAG AA contrast (4.5:1 for text, 3:1 for interface parts).

PDF and Word pages stay white by default. The **Theme** button (or `pageAppearance`) recolours them for dark themes.

### Palettes tested (27)

The tests use the real colour values of each theme, supplied as the same variables an editor injects. They do not load the themes inside an editor.

| Kind | Themes |
|---|---|
| Dark (15) | Dark+, Dark Modern, Monokai, Solarized Dark, Dracula, Nord, Tokyo Night, Abyss, Red, Gruvbox Dark, Catppuccin Mocha, One Dark Pro, Material Ocean, Tomorrow Night Blue, Kimbie Dark |
| Light (8) | Light+, Light Modern, Solarized Light, GitHub Light, Quiet Light, Gruvbox Light, Catppuccin Latte, Ayu Light |
| High contrast (2) | High Contrast, High Contrast Light |
| Stress cases (2) | see below |

Stress cases: "Pathological (unreadable)", a deliberately unreadable palette that proves the contrast guard works, and "No theme (defaults)", where the editor injects nothing. The accessibility audit covers 26 of the 27: everything except the pathological one.

### Accessibility audit

Agent 2 reported a full audit of 1,144 pages (26 themes by 39 files, plus interactive states) with no WCAG 2.2 A/AA or best-practice violations. Agent 9 has not re-run it. Of those, 1,092 pages have a screenshot, so 52 pages have none. Re-run with `pnpm run audit:a11y`. No human has done a screen-reader or keyboard-only pass.

What exists: every control has a name, the spreadsheet is exposed as a grid, focus is always visible, status changes are announced, motion respects "reduce motion".

## 7. Languages

English and Bengali (with a bundled Bengali font, section 7.1), for the extension manifest (`package.nls.bn.json`), the extension host messages (`l10n/bundle.l10n.bn.json`) and the viewer interface (`src/webview/i18n.js`). The Bengali text was machine-written and has not been reviewed by a native speaker. It needs a reviewer before release. Right-to-left interface languages are not built. Right-to-left document text (Arabic, Hebrew) displays correctly in Markdown samples.

### 7.1 Bengali text font

Bengali letters join into conjuncts (for example ক্ষ, শ্রী, দ্ধ) and carry vowel signs that move around the letter. That needs a font that has the glyphs and the shaping rules, and many machines have no Bengali font at all, or an old one that draws boxes or a broken cluster. So the viewer ships a subset of **Noto Serif Bengali** (SIL Open Font Licence 1.1, 130 KB, variable weight 400 to 700) and uses it for Bengali text everywhere: the viewer interface, Markdown, text and code previews, Word, OpenDocument, RTF, EPUB and email views, spreadsheet and CSV cells, slides, print and PDF export, and HTML export.

- **Only Bengali characters use it.** The font is declared with a `unicode-range` (the Bengali block, danda, joiners, dotted circle), so Latin text keeps its own fonts. Documents that name their own fonts (a Word file in Times New Roman) still get it for the Bengali runs: the viewer puts the family in front of the stack of any element that holds Bengali text.
- **Loaded only when needed.** The browser downloads the file when a page contains Bengali, with `font-display: swap` (text shows at once in a fallback and switches when the font arrives).
- **Setting `ultimateViewer.bengaliFont`.** `notoSerif` (default) uses the bundled font. `editor` leaves Bengali to the editor's own fonts, for a person who chose their own. A change applies to open viewers at once.
- **Print, PDF and HTML export.** A printed or exported page is a separate document, so the font travels inside it as a `data:` URI, and only when the page or file holds Bengali text. A HTML export stays one self-contained file. In `editor` mode nothing is embedded.
- **Limits.** Word documents opened for editing keep the document's own font stack while you type (the font is not written into the saved file). The danda (U+0964) is shared with other scripts, so Hindi text also gets this danda glyph. The hex view and the hex ASCII column are not changed, because a proportional font would break the column grid.
- **Licence.** The font file, its OFL text, source URL, version and hashes are in `src/webview/libs/fonts/` and `THIRD-PARTY-NOTICES.md`.

The Bengali interface strings are still machine-written and need a native reviewer (`documentation/Bengali-Review.csv`, made by `scripts/export-bengali-review.mjs`). This font work added three setting descriptions to that list.

## 8. How it is verified

Figures were run on 2026-11-08 and 2026-11-09 (final build). See also `Morning-Report.md`.

| Check | Result |
|---|---|
| Unit tests (Vitest), including 305 extension-by-setting combinations, a guard against unprotected `color-mix()`, a contract test between host and page, and the print contrast checks | 2,738 pass |
| Browser end-to-end tests (Chrome), including edit and save round trips, session, Markdown export, PDF annotation, print, passwords and page-drawing tests | 566 of 566 pass |
| Accessibility audit, 26 themes x 143 files plus open states (axe, WCAG 2.2 A and AA plus best practice) | 4,602 pages, 1 finding (fixed); re-run limited to the affected files is clean |
| Real VS Code 1.145.2 | all 143 sample files render |
| Real VS Code 1.75.0 | all 143 sample files render |
| Web build in a browser-based VS Code (test browser) | all 143 sample files render |
| Typecheck, lint, vendored-library hashes, notices, build | pass |
| Dependency audit (`pnpm audit`, `pnpm run libs:audit`) | no open advisories, one reviewed exception (SheetJS, see `Dependency-Review.md`); last run 2026-11-08 before the final merges |
| Not run on the final code | the real-editor suite counts (only the sample matrix was recorded), the quick smoke script, a human screen-reader pass, Cursor, Windsurf, Kiro and Antigravity |

Sample files for manual testing: `node scripts/make-samples.mjs`.

## 9. Security and privacy

Archives (7z, RAR, CAB, tarballs, zstd): the libarchive worker starts from a blob URL under the page policy (`worker-src blob:`, `wasm-unsafe-eval`, no network). The viewer never calls the library's file-object layer, which builds objects from entry names and writes `__proto__` names into `Object.prototype`; it uses the worker's raw list and read calls only. Declared sizes are checked before anything is read, entry names are text only, the entry list uses an object with no prototype, and every call has a 30 second deadline that terminates the worker. See `documentation/Dependency-Review.md` for the codec licence review and the maintenance risk.

Documents are treated as hostile. See `SECURITY.md` and `Dependency-Review.md`.

- **No network, no telemetry.** The webview's `connect-src` allows only the extension's own files, `data:` and `blob:`, so a rendered document cannot send data out.
- **Content Security Policy per file type.** Scripts need a per-load nonce. `unsafe-eval` is allowed only for spreadsheet files (ExcelJS). PDFs run without it: pdf.js has eval and XFA forms disabled, and the page allows only `wasm-unsafe-eval`, which permits WebAssembly image decoders and not JavaScript eval.
- **Sanitised output.** Markdown goes through DOMPurify. Diagram output (Mermaid, Graphviz) and every exported HTML file go through DOMPurify again, and exported HTML carries a policy meta that forbids scripts and network access. Archive entry names are inserted as text. SVG scripts and event handlers do not run. Verified with hostile Markdown, SVG and ZIP samples.
- **Narrow file access.** The webview can read only the extension's own files. The open document's folder is exposed only when a file streams: media always, and PDFs or images only above 32 MiB. Smaller PDFs and images are sent as bytes and expose nothing.
- **Checked messages.** Every message from the webview is validated for shape and size.
- **Hostile databases.** A SQLite file is treated as hostile: opened read-only in a worker that can be ended at any time, one read statement at a time, with row, text and time caps, and no extensions, no `ATTACH` and no writes.

- **Images, fonts and diagrams are hostile input.** TIFF and PSD headers are checked before any decoding (pixel caps, directory loop guard, page cap), decoding runs in a Worker with a time limit, and the ICNS parser checks every offset. Font bytes go to the browser's font sanitiser and to opentype.js inside `try` blocks; names, licence text and feature tags are inserted as text with control characters removed. Draw.io files that declare a DTD or entities are refused (no entity expansion), compressed pages are inflated with a hard output cap while the stream is read, labels are escaped, colours and font names are checked against whitelists, images must be `data:` URLs, and the SVG goes through DOMPurify (SVG profile, no `style`, `a`, `use`, `script` or `foreignObject`) before it enters the page. No new code needs `unsafe-eval`.
- **Bomb guards.** Archives are capped at 5,000 entries and spreadsheet archives at 512 MB expanded. ExcelJS is replaced by `exceljs-hardened` 5.1.0, which stops merge-range and sheet-id memory attacks. A crafted `.xlsx` crashed the page on ExcelJS 4.4.0 and opens on the hardened build.

### Vendored libraries

| Library | Version | Used for |
|---|---|---|
| pdf.js (legacy build) | 6.5.438 | PDF |
| exceljs-hardened | 5.1.0 | `.xlsx` read and edit |
| SheetJS CE | 0.20.3 | `.xls`, `.ods`, CSV |
| docx-preview | 0.4.1 | `.docx` |
| html2pdf.js (jsPDF 4) | 0.14.0 | Markdown to PDF |
| docx | 9.15.3 | Markdown to Word, loaded on first use |
| @hpcc-js/wasm-graphviz | 1.30.0 | Graphviz DOT diagrams (WebAssembly), loaded on first use |
| jszip | 3.10.2 | Zip-based formats |
| libarchive.js (libarchive 3.7.2 as wasm) | 2.0.2 | `.7z`, `.rar`, `.cab`, `.tar.xz`, `.tar.bz2`, loaded on first use, runs in a worker |
| fzstd | 0.1.1 | `.zst` |
| marked | 18.1.3 | Markdown |
| DOMPurify | 3.4.17 | Sanitising |
| highlight.js | 11.12.0 | Code highlighting |
| KaTeX | 0.19.1 | Maths |
| Mermaid | 12.3.0 | Diagrams |
| sql.js (SQLite WebAssembly) | 1.15.2 | `.db`, `.sqlite` and the other database extensions, loaded in a worker on first use |

The table lists 15 libraries in 16 pinned files, because pdf.js ships a main file and a worker. Each file is pinned by SHA-256 in `src/webview/libs/MANIFEST.json`, together with the data files (pdf.js decoders, character maps and fonts, KaTeX fonts, and the sql.js `.wasm` with its licence). CI fails if one changes unrecorded.

| utif2 (with pako) | 4.1.0 | TIFF, loaded on first use |
| ag-psd (reader only, with pako and base64-js) | 34.1.0 | PSD, loaded on first use |
| opentype.js | 2.0.0 | Font metadata and glyph outlines, loaded on first use |
| fflate | 0.8.3 | Compressed draw.io pages, loaded on first use |

The table lists 18 libraries in 19 pinned files, because pdf.js ships a main file and a worker. Each file is pinned by SHA-256 in `src/webview/libs/MANIFEST.json`, together with 230 data files (pdf.js decoders, character maps and fonts, and KaTeX fonts). CI fails if one changes unrecorded.

## Printing

The **Print** button (toolbar), `Ctrl+P` / `Cmd+P` and the command **Ultimate Viewer: Print** print PDF files, Markdown, Word documents (`.docx`), the other documents (RTF, OpenDocument text, EPUB, email), spreadsheets (the sheet on screen, in its current sort and filter), images (PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, SVG, TIFF, PSD, ICNS) and the text and code preview. The editor does not let a webview open the system print dialog (checked in VS Code 1.145.2), so the viewer makes a print-ready A4 PDF and the host opens it in your PDF app, where you print with the native dialog. In the browser build, or when no PDF app opens, you are asked where to save the PDF instead. Print copies are always on white paper, a hostile Markdown file prints as the same inert text it shows, and nothing is sent over the network. Large files stop at 250 pages and say so. See `documentation/Architecture.md`, "Printing", for what works where. Print strings in Bengali need native review.

## 10. Open items

1. Owner decisions: licence (MIT, FSL or AGPL, currently MIT under the personal name), the Word (.docx) engine, the DNS TXT record for Open VSX claim #15319, publisher agreements.
2. Bengali native review.
3. Test the editors in section 5 that are marked "not tested".
4. Re-run the full accessibility audit and a screen-reader and keyboard pass.
5. CI cost: the multi-version real-editor matrix should run on pull requests only.

Architecture: `Architecture.md`. Setup and sample files: `Setup.md`. Dependencies: `Dependency-Review.md`. Bugs found, open issues and the feature roadmap: `Audit-2026-11-08.md`. Changes: `../CHANGELOG.md`.


## Hidden content inspector

AI agents now open documents that come from outside and read everything in them, including what a person cannot see. Instructions planted in a document (prompt injection, see the Glossary) are the main risk. The inspector shows exactly what is hidden in the open file, rates it, and lets the person copy or save a report. Everything runs on this computer: nothing is uploaded, no model is called, and nothing from the file is ever run.

**How it looks.** Every viewer has a **Hidden** button in the header. After the file is drawn, the file is scanned in small slices (the page stays responsive and the scan can be cancelled) and the button shows how many things were found, coloured by the most serious one. Its accessible name includes the count ("Hidden 7 found, 2 suspicious"). The button opens a side panel (a dialog, closed with Escape, full width below 480 px). The panel lists findings grouped by severity (Suspicious, Warning, Information) and then by category. Each finding has a place ("Page 3", "Sheet Data, cell B7", "Line 12", "Paragraph 4"), a one-sentence summary, an excerpt with control and invisible characters written as `<U+200B>` (at most 300 characters), and Copy. **Go to** appears when the viewer provides a `goTo` hook (the citations feature adds it to the registry; until then only the place is shown). The panel also has **Copy report as Markdown**, **Save report** (through the same save dialog as the Markdown export, as `<name>-hidden-content.md`) and **Scan again**. When nothing is found the panel says "No hidden content found." and lists what the check covers.

**What the three levels mean.**
- Suspicious: wording that looks like an instruction to an AI agent, found somewhere a person does not normally read (a comment, hidden text, speaker notes, alternative text, metadata, a tracked deletion); a hidden message in Unicode tag characters; a text-direction override; a long run of zero-width characters; JavaScript with network or launch calls; a launch action; `javascript:` links; a remote template; DDE field codes; a path that climbs out of an archive folder; an executable inside an Office package.
- Warning: something is hidden but not worded as an attack: hidden or very hidden sheets, hidden rows and columns with data, white, tiny or same-colour text, text outside the slide or the page, switched-off layers, embedded files, macros, external links, link text that names another host, look-alike letters, data after the end of an image.
- Information: content that is normally harmless but is not on the page: comments, tracked insertions, speaker notes, document properties, front matter, alternative text, internal database objects.
- Instruction-like wording in text that is plainly visible is only information, because documents about AI and security contain these phrases on purpose. The pattern list is data (`src/webview/hidden/instructionPatterns.js`), with the known false positives written next to each pattern and a test for each.

**The setting `ultimateViewer.hiddenContent.autoScan`.** `badge` (default): scan after the file is drawn and show only the count. `banner`: the same, plus a banner with **Review hidden content** and **Dismiss** when something suspicious is found (it does not appear for warnings and information). `off`: no automatic scan; the panel offers **Scan this file**. Files over 32 MB are not scanned automatically (the panel offers a scan on request, up to 128 MB, 96 MB for PDF; larger files are refused and the panel says so). A file that is streamed from disk (large audio, video and images) is not in the page, so it is not scanned and the panel says why.

**Limits that apply to every scan.** At most 500 findings are listed; when more exist the most serious are kept and the panel and the report say the list is capped. Text longer than 32 MB is scanned only to that point. The text of a finding is quoted from the file in English; only the interface around it is translated (Bengali needs native review).

**It does not prove a file is safe.** Each scanner reports `coverage`: what it checked and what it could not. The panel shows it under "What this check covers and what it cannot see", and the report ends with it. Do not read an empty list as a guarantee.

### What each scanner covers

| File type | Categories reported |
|---|---|
| Any text (also the text inside every format below) | invisible and zero-width characters (U+200B to U+200F, U+2060 to U+2064, U+FEFF inside text, soft hyphen; ZWJ and ZWNJ next to Bengali, Hindi, Arabic and emoji are ignored), Unicode tag characters U+E0000 to U+E007F with the hidden message decoded (the emoji flags of England, Scotland and Wales are ignored), bidirectional controls (Trojan Source), a word that mixes Latin letters with a Cyrillic or Greek look-alike letter, 120 or more blank characters before text or 60 blank lines, instruction-like wording |
| Markdown | HTML comments (not in code blocks or code spans; tool pragmas such as `prettier-ignore` are skipped), hidden elements in embedded HTML, white or same-colour text, link text against link host, `data:` (except raster images) and `javascript:` addresses, image alt text and titles, collapsed `<details>`, link definitions nothing uses, front matter keys and values |
| HTML, SVG, XML | the same HTML checks over the whole page: `hidden` attribute, `display:none`, `visibility:hidden`, zero font size, `opacity:0`, off-screen positioning, clipping, white or same-colour text (inline styles and `color` attributes), long meta descriptions |
| Word (docx, dotx, docm, dotm) | runs hidden with `w:vanish` (also through a hiding style), text under 2 pt, text colour equal to run, paragraph, cell, table or page shading, comments, tracked insertions and deletions, hidden text in headers, footers, footnotes and endnotes, document properties and custom properties, alternative text and titles, embedded objects and macro projects (`vbaProject.bin`), ActiveX, relationships that point outside the file (remote templates, linked images, linked objects), form fields (help text, defaults, choices), content controls with placeholder text or data binding, hidden paragraph marks, document variables, custom XML data, field codes (DDE, MACROBUTTON, INCLUDETEXT), hyperlinks whose text names another host |
| Excel (xlsx, xlsm, xltx; ods; xls) | hidden and very hidden sheets, hidden rows and columns that hold values, cell comments and threaded comments, white-on-white, same-colour and under 2 pt cells, number formats that hide values (`;;;`), cells far outside the main block of data, defined names that are hidden or point outside, external links, data connections and query tables, data validation messages, hyperlink tooltips, drawing alternative text, macro sheets and macro projects, document properties. For `.ods`: hidden sheets, collapsed or filtered rows, annotations, linked tables, properties. For `.xls`: hidden sheets, hidden columns, comments, hiding number formats, macro presence, properties |
| PowerPoint (pptx, pptm, ppsx, potx) | hidden slides, speaker notes, shapes hidden in the selection pane, shapes outside the slide, white, same-colour and under 2 pt text, alternative text, comments, text in layouts and masters that no placeholder shows, click actions that start programs, embedded objects, macros, external links, document properties |
| PDF | annotations of every kind with their text, hidden annotations, embedded files (also file attachment annotations), JavaScript actions (document, page, field, link and bookmark events), launch, URI, remote, submit and import actions, XFA forms and their scripts, layers that are switched off and text drawn on them, document information and XMP, form field values and tooltips, text drawn with rendering mode 3 (a scan with an image behind it is reported as information: probably an OCR layer), in white, under 2 pt or outside the page box, data after the last end-of-file marker |
| Archives (zip, tar, tar.gz; 7z only when the entry list is supplied) | hidden (dot) entries, paths that climb out of the folder or start at the root, links that do the same, nested archives, very long names, control, zero-width and direction characters in names, duplicate names, encrypted entries. Only names are read, never contents |
| Images (JPEG, PNG, GIF, WebP) | EXIF, XMP and IPTC text fields (descriptions, comments, titles, keywords, user comments), JPEG and GIF comments, PNG text chunks (also compressed ones), large private PNG chunks, GPS presence, data after the end marker (JPEG after EOI, PNG after IEND, GIF after its trailer, WebP after the RIFF size) |
| SQLite | `application_id` and `user_version`, internal tables, views, triggers, write-ahead logging. Row contents are deliberately not examined |

### What the scanners cannot determine

- **Covered text.** Text hidden behind a picture or a shape looks like visible text to every scanner. White text is reported without knowing the background (a PDF or a Word page background drawn by a shape is invisible to the check).
- **Style sheets and scripts.** HTML styles from `<style>` blocks, classes and scripts, and Markdown renderers' own treatment, are not evaluated. Text that appears only after an animation click in PowerPoint is not found.
- **Theme colours and conditional formats.** Word theme tints, PowerPoint gradients and picture fills, and Excel conditional formatting are not resolved.
- **PDF.** Encrypted PDFs are not read (the panel says so). Text in CID fonts without a ToUnicode map cannot be turned into letters, so it is not checked for wording. Content streams that use an unsupported filter or predictor are skipped and counted. Layer membership rules are not evaluated, only layers that are switched off. Rich media and 3D are not read. The contents of embedded files are not scanned.
- **Embedded and linked content.** Macro code, embedded objects, nested archives, attachments and linked documents are reported but not opened.
- **Formats without a scanner.** Old binary Word and PowerPoint files, OpenDocument text and presentations (only entry names are checked), EPUB, TIFF, HEIC, AVIF, BMP, ICO, fonts, audio, video and columnar data files. The panel states this for each.
- **Pictures.** Text drawn into pixels and steganography in image data are not analysed.
- **Very large inputs.** A spreadsheet sheet is read up to 6 million cells and only the first 200,000 value cells of each sheet are used for the far-cells check; HTML beyond 400,000 elements is cut short. Each cut is stated in the coverage.

How it is verified: crafted real files for every format (`test/fixtures/hidden/`, made by `scripts/make-hidden-fixtures.mjs`, also added to the review pack by `scripts/make-samples.mjs`), a unit test per scanner, negative controls (the clean fixtures and every sample file produce no suspicious finding), a test that feeds truncated, overwritten and random bytes to every scanner, performance tests on a 12 MB text file, a 300,000-cell workbook and a 4 MB Markdown file, a browser test (`test/e2e/hidden.e2e.mjs`) for the badge, the panel, the report, keyboard use, Bengali, the settings and a 24 MB file, and the accessibility audit of the panel in all 26 themes.

How Ask AI will use it: see [AI-Agent-Integration.md](AI-Agent-Integration.md), section 7a.

## Markdown export, diagrams and slides

- **Export menu** (the Export button, keyboard operable: Arrow keys, Home, End, Escape). HTML is one file with neutral styles that follow the reader's light or dark setting, images inline as data URIs, maths as MathML, no scripts and a policy meta of `default-src 'none'; img-src data:`. PDF is built one page at a time (A4, or Letter for en-US, en-CA and a few other locales) on a fixed white page: headings are kept with the block after them, code, tables, rows, images and diagrams are kept whole when they fit a page, and a table, list or code block longer than a page is split between rows, items or lines (table headers repeat). Pages are pictures, so text in the PDF is not selectable. Word builds a real `.docx`: heading styles, bold, italic, strike, links, nested bullet and numbered lists (each numbered list restarts at its own number), tables with header rows and column alignment, code blocks in Consolas with shading, block quotes with a bar, rules, pictures, and diagrams as pictures. Diagrams are drawn again in a light palette for export, so a dark theme does not put dark boxes on a white page. Front matter is left out of the HTML, PDF and Word bodies, and its `title` and `author` become the document title and author of all three (the file name is the title when there is none). Export works from the edit view too, using the unsaved text.
- **Delivery.** The webview cannot download files, so it posts `exportFile` (validated in `src/messages.ts`: bare file name, matching extension, size limit) and the host (`src/exportFile.ts`) shows a Save dialog next to the source file and answers `exportSaved` or `exportCancelled`. The webview announces each step in a status region with a progress bar.
- **Budgets.** At most 60,000 elements, 40 MB of images, 20,000 lines in one code block, work in slices of about 40 ms with progress. PDF: at most 2,000 pages, 150 MB of page images and 250,000 elements, one page drawn at a time (one canvas alive), progress shown as `Page n of m`, Cancel stops before the next page, and the page yields after every page. Beyond a cap the export stops with a message naming the limit and advising HTML or Word. The raster scale and JPEG quality fall with page count (scale 2 up to 60 pages, 1.5 to 300, 1.25 to 800, 1 above) to keep the output inside the cap.
- **Graphviz.** A fenced block tagged `dot`, `graphviz` or `gv` is laid out by the vendored WebAssembly build and drawn as SVG that follows the theme. DOT source over 64 KB is refused (the layout cannot be interrupted).
- **PlantUML.** Not supported. PlantUML needs Java or a server. A `plantuml` or `puml` block shows its source and a notice (see Dependency-Review.md).
- **Slide mode** (the Slides button). Slides split at horizontal rules and at level 1 and 2 headings (a dash line directly under text is a heading underline, as in CommonMark). Lines starting `Note:` and `<!-- notes: ... -->` comments are speaker notes and are never shown. Keys: Right, Down, Page Down, Space, Enter for next; Left, Up, Page Up, Backspace for previous; Home, End; F for full screen where the browser allows it; Escape to close. The view is a modal dialog with a progress bar and a "Slide 3 of 12" announcement, follows the editor theme, and prints one slide per page. At most 500 slides.
- **Known limits.** Mermaid and Graphviz diagrams in Word are pictures drawn with the current theme colours. In-page `#links` are plain text in Word. Math is the TeX source in Word. The HTML export shows maths through MathML, which needs a current browser. Bengali strings for these features were machine-written and need native review. The columnar data viewer follows the same rule: its labels and the one-line summaries of why a file was refused are Bengali, the technical detail line of a refusal is English.

## 11. Headless extraction (reading documents without a window)

Agents edit files all the time but cannot read PDF, Word, Excel or PowerPoint. The code in `src/extract/` is the reader that fixes that. It runs in the extension host or a worker thread, never in a webview, and it is the base for the planned language model tools, MCP server, cross-document search and page capture. This section describes what it does today. The full programming interface is in [Extract-API.md](Extract-API.md).

- **What comes out.** Plain text plus structure: page count and outline for PDF, sheets with row and column counts for spreadsheets, slide count, archive entries, database tables, headings and tables for Word. A caller can read a large document in pieces (page range, sheet and cell range, slide range, archive entry, table and row range, line range) instead of all at once.
- **Formats.** PDF, Word (`.docx`, `.dotx`, `.docm`), RTF, OpenDocument text, EPUB, email, Excel (`.xlsx`, `.xlsm`, `.xls`), OpenDocument spreadsheets, CSV and TSV, PowerPoint, OpenDocument presentations, text, Markdown, code, JSON, YAML, XML, HTML, zip, tar, tar.gz and gz, SQLite, images (metadata only), Parquet, Arrow, Avro, Jupyter notebooks, draw.io and fonts. Unknown files are returned as text when they look like text, otherwise as metadata and a hex preview of the first 256 bytes.
- **Word details.** Headings, lists, tables as Markdown, headers, footers, footnotes, endnotes, text boxes, hyperlinks, image alt text. Comments and tracked changes are shown marked (`{+inserted+}`, `{-deleted-}`, `[comment 0]`) when `ultimateViewer.extract.includeComments` is on, and left out (changes accepted) when it is off.
- **Gaps.** Legacy `.doc` and `.7z` return a clear `unsupported` error. PDF has no OCR, so a scanned PDF is flagged instead of read. Images are described, not read. Excel cell comments, charts and pivot tables are not extracted. See the format table in Extract-API.md for each format's coverage list.
- **Limits.** 100 MB per file, 400,000 characters per call, 30 seconds per extraction, 2,000 pages, 100,000 rows per sheet, 10,000 archive entries, 1 GiB declared uncompressed size, 64 MiB per entry and a compression ratio of 1000:1. Going over a size or count limit part-way gives a partial result marked `truncated`, with a sentence that says how to read the rest.
- **Hostile input.** Every file is treated as an attack: zip bombs, entity expansion, deep nesting, huge sheets, truncated and random files and path-traversal names are all tests, each ending in a typed error or a bounded partial result inside the deadline. Passwords are never tried: protected PDF, Office, OpenDocument and zip files return `password-required`.
- **Privacy.** Nothing leaves the machine. The extractor makes no network call and starts no process (a test replaces the network and process functions with throwing stubs and runs the extractors). Text for a model is wrapped as untrusted content with a standard header and footer.
- **Wired to agents.** Editor language model tools and a stdio MCP server sit on top of it (section 12). The developer CLI (`node scripts/extract-cli.mjs <file>`, see Setup.md) and `ExtractService` remain for code.

## 12. Agent tools (language model tools and MCP server)

AI agents in editors cannot read PDF, Word, Excel or PowerPoint. Three read-only tools fix that: describe a document, read it (capped, with a next-part hint), read one part (pages, sheet and range, slides, archive entry, table and rows, lines). They are offered two ways: as editor language model tools (desktop only, setting `ultimateViewer.agentTools.enabled`, default on) and as an MCP server, `dist/mcp/server.js`, started with `--root <folder>` for each folder it may read. Paths are resolved through symbolic links and must lie inside an allowed folder; in the editor a path outside the workspace asks the person first, in the server it is always refused. Everything returned is wrapped as untrusted content. Commands: **Copy MCP Server Configuration** (snippets for Claude Code, Claude Desktop, VS Code, Cursor, Cline, Roo Code, Continue, Kiro, Antigravity, Windsurf and a generic one, each marked verified or not) and **Show Agent Tools Status**. Setting `ultimateViewer.agentTools.mcpAutoRegister` (default off) offers the server to the editor's own agent. Full detail, schemas, security model and what was not verified: [Agent-Tools.md](Agent-Tools.md).

## See also

- [Extract-API.md](Extract-API.md): the headless extraction interface (functions, result shapes, error codes, limits, examples).
- [AI-Agent-Integration.md](AI-Agent-Integration.md): how Ultimate Viewer will work with AI agents (plan and verified findings).
- [Open-VSX-Namespace-Claim.md](Open-VSX-Namespace-Claim.md): how to remove the "not a verified publisher" warning (issue text and DNS record, ready to use).
- [Editor-Compatibility.md](Editor-Compatibility.md): every editor and environment, status of each, install steps, and how to test a new one.

- [Themes-Reference.md](Themes-Reference.md): how the viewer follows the editor theme, the contrast guard, every tested theme with its numbers, and how to test a new theme.
- [Glossary.md](Glossary.md): plain-English meanings of the technical terms used in these documents.
- [File-Types-Reference.md](File-Types-Reference.md): every registered file pattern with its viewer, limits, tests and features, then the features all viewers share and what is not supported. The pages per family:
  [documents](file-types/documents.md), [email](file-types/email.md), [spreadsheets](file-types/spreadsheets.md), [presentations](file-types/presentations.md), [Markdown, text and code](file-types/markdown-text-code.md), [images](file-types/images.md), [audio and video](file-types/audio-video.md), [archives](file-types/archives.md), [databases](file-types/databases.md), [columnar data](file-types/columnar-data.md), [fonts](file-types/fonts.md), [diagrams](file-types/diagrams.md), [notebooks](file-types/notebooks.md), [hex view, any-file editor and preview page](file-types/hex-and-other.md).
- [Learnings.md](Learnings.md): technical and process lessons from building 0.3.0.
- [Market-Research.md](Market-Research.md): competitors, price, maintenance and positioning (data from 2026-11-08).
- [Publishing-Plan.md](Publishing-Plan.md): decisions, registries, release gates, steps and open work.
- [Architecture.md](Architecture.md), [Dependency-Review.md](Dependency-Review.md), [Audit-2026-11-08.md](Audit-2026-11-08.md), [Engineering-Standard.md](Engineering-Standard.md), [Setup.md](Setup.md).

## Release and branding

The product name, licence, holder and contacts live in `brand.config.json` and are applied with `node scripts/apply-brand.mjs`. Two packages (Open VSX publisher `musfiqurtuhin`, Marketplace publisher `haorgrix`) are built by `node scripts/build-release.mjs`. See `Release-Runbook.md`.
