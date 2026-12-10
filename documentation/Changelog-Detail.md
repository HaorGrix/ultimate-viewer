# Changelog in full

The complete, detailed change history. The short version-by-version summary shown on the Marketplace page is [CHANGELOG.md](../CHANGELOG.md).

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0]

First stable release. No code change from 0.3.5 other than the version, the README LaTeX section and test helper paths that no longer contain a personal folder.

## [0.3.5] FileGrix
- LaTeX papers (desktop editors only). Saving a .tex, .ltx or .latex file builds it with the TeX program the person installed and shows the PDF in FileGrix beside the source. latexmk (TeX Live, MacTeX) is used when found, otherwise Tectonic; the setting `ultimateViewer.latex.engine` forces one. Both run with no shell, fixed arguments, a time limit and shell escape off (latexmk gets `-no-shell-escape`), and only in a trusted workspace. Both keep going after an error and still write the PDF (Tectonic with `-Z continue-on-errors`, latexmk with `-f`), so the page can be read while errors are fixed.
- Errors and warnings come from the TeX log and from Tectonic's own output, are merged, and appear in the Problems panel at their file and line. Common TeX messages are rewritten in plain words. Files are followed through the log's parentheses so a problem in an \input file points to that file.
- Multi-file papers: the main file is found from a `% !TEX root` comment, a `\documentclass`, or the document that \input or \include s the open file. Unsaved text in open files is what gets checked.
- Checks that need no TeX run: references to a missing \label, labels defined twice, citations missing from the .bib file, bibliography entries never cited, duplicate keys. An outline of sections for the Outline view, and "Count Words in the LaTeX Paper".
- SyncTeX both ways. "Show This Line in the PDF" (Cmd+Alt+J, Ctrl+Alt+J) scrolls the PDF to the line and marks it; double-click or Ctrl/Cmd+click a spot in the PDF to open the source line. A new webview message `pdfPoint` carries the click (validated for shape and range).
- Code: `src/latex/` (engine, compiler, logParser, project, analysis, synctex) and `src/latex/vscode/` (editor wiring), built as the separate bundle `dist/latex/register.js` and loaded on desktop by `src/latexLoader.ts`. Five new settings under `ultimateViewer.latex.*`. 38 new tests, including two real Tectonic builds. SECURITY.md has a new section; the test that forbids child processes now allows exactly `src/latex/compiler.ts`.
- Tested on a real IEEE conference paper with a local class file. Not yet tested on Windows.
- Stopping or timing out a LaTeX build signals the whole process group on macOS and Linux and runs `taskkill /T` on Windows, so latexmk's child programs are not left running. Build output past the cap is no longer streamed to the log.
- SyncTeX file matching needs a path-separator boundary, so `xintro.tex` no longer matches `intro.tex`. Forward search no longer spreads a large array into `Math.min`.
- DOMPurify 3.4.17 to 3.5.1 (GHSA-hrxw-jjj6-2g2j, GHSA-qm7q-q8h9-jg8q). pnpm overrides raise minimatch, cross-spawn and glob in the dev toolchain, so `pnpm audit` reports no known vulnerabilities. `libs:audit` maps the three.js bundle to the `three` package.

## [0.3.4] FileGrix
- A 5.4 MB, 43,000-line Markdown file now finishes drawing in about 10.5 seconds instead of about 17.5 (test page, busy Mac). Profiling showed two causes. The outline looked up each of 1,578 headings by searching the whole page, which took about 5 seconds; it now lists the ids once. The table fitter ran its full pass three times during one render, because the tables' own size changes and the outline's arrival each triggered another; it now measures again only for a change of width, for a new table or for a table whose text changed, and it reads every table before it changes any, so the browser lays the page out once. The headless reader also returns duration, picture size and codecs for MP4, MOV, WebM and Matroska files.
- Text, code and configuration files stay in VS Code's own editor. "FileGrix Text and Code" is now an opt-in choice under "Open With...", so FileGrix no longer takes over .py, .js, .json, .txt and similar files, and no longer switches tabs that are already open. HTML and HTM files are the exception: they have their own editor entry, "FileGrix HTML Preview", which opens by default so the preview shows.
- Word documents show "Page X of Y" in the reading bar, and it follows the scrolling. Y is the page count saved in the file by the program that wrote it, or an estimate from the length of the text.
- The first-run message now names Markdown, CSV and SVG, and says that code and text stay in the normal editor. 
- The install guide tells you to remove a `.zip` that a download added to the `.vsix` name.
- Security and conduct reports go to feedback@haorgrix.com.

## [0.3.3] FileGrix
- A PDF, spreadsheet or picture that a chat panel or agent opens as plain text now goes to the viewer even when your `workbench.editorAssociations` names an editor that is not installed for that type. Before, such an association left a screen of raw bytes. If the editor you chose is installed, the file goes to that editor instead.
- Cut video without losing quality. MP4, MOV and M4A files get a Cut video panel: trim, cut out the middle, join parts, save each part as its own file, remove the sound or keep only the sound, turn the picture with the rotation flag and remove metadata. Nothing is re-encoded: the picture and sound are copied byte for byte, so every kept frame is identical to the original. The result is a new file, written from the original in pieces so a video of any size works, with a progress bar and a cancel button. A part starts on the keyframe a decoder can start on, and the panel shows the times that will really be used.
- Cut video also joins clips from other files (MP4 and MOV made with the same settings), uses the sound of another file, saves the picture at the player time as a PNG, and cuts WebM videos. A WebM part starts on a keyframe, its new clusters and index are written for you, and the frames you keep are identical to the original (checked frame by frame against ffmpeg).
- Fixed: pressing Refresh several times in a row, or a tool rewriting a PDF while it was open, could stack the view bar again and again and leave a blank page. Documents now load one at a time, and a load that a newer one replaced takes its screen down when it ends. This applies to every file type.
- Fixed: copying text from a PDF was jumpy. Dragging a selection across lines or into the space between lines made it jump or drop text, and the text boxes did not carry the page scale. Each page now has the end-of-content guard that keeps a drag selecting through gaps, and the scale is set on every page, not only in edit mode.
- Print is now Save PDF. It opens the Save dialog in your Downloads folder, so you choose the name and the place. Before, it wrote a copy to a hidden temporary folder and opened it in another app, which could show a long `file:///private/var/...` address. Nothing is written to a temporary folder any more. This works for every file type that could be printed (PDF, Markdown, Word, spreadsheets, text, pictures and more).
- Cutting a video now works on the video itself, like a video editor. A timeline sits right under the player with a playhead, Split, Delete, Trim start, Trim end, Undo, Redo and zoom. Drag the edges of a piece to trim it, click a piece to select it, and playback skips the parts you cut out. The exact times, joining clips, sound, turning and metadata moved into a More section. Nothing is re-encoded.
- Fixed: the cutting panel could fail with "The file could not be read to its end" when the editor answered a long range with fewer bytes than asked. The panel now asks again from where the answer stopped.
- Ask AI continues the conversation you already have open in Claude Code instead of starting a new one for every Explain, Improve or Summarize click. The prompt is copied, your open conversation is brought forward, and you paste it with one keystroke. The setting `ultimateViewer.ai.conversation` set to `new` brings back a new conversation each time.
- Tables in text documents (Markdown, Word, e-books and notebooks) fit the window with no sideways scrolling. Each column gets at least its longest word and shares the rest of the width by how much text it holds, the text shrinks only as far as needed, and only very long strings wrap inside themselves. A wider window gives the table its normal size back. Data grids, hex dumps and slides are unchanged.
- Long Word, EPUB, ODT, RTF and email documents can be scrolled from the keyboard: their scrolling area can now take focus and has a name for screen readers.
- Tables with more than 1500 rows are left as they are, because fitting them to the window would cost seconds.
- Markdown tables with many columns keep every word whole. A narrow column now makes the table scroll sideways instead of breaking words letter by letter, and the text column grows with the window up to 1200 px so a wider window gives the table more room.
- The Markdown outline can be hidden with a button and shows again with one click. The choice is remembered, and a hidden outline gives a wide table the full width. Tables that scroll sideways show a scrollbar.
- The header buttons wrap onto more rows in a narrow window instead of running off the screen. A table wider than its column can be scrolled sideways with the keyboard, and a scrollbar drawn by the viewer and pinned to the bottom of the window scrolls it while the table is on screen. It is drawn by the viewer because the system hides real scrollbars until you scroll.

## [0.3.2] FileGrix
- Minimum editor is now VS Code 1.90. Older editors showed Ask AI hanging and a viewer that sometimes did not render after a quick close and reopen. The PDF reader (pdf.js 6) needs Node 20, which 1.90 is the first to ship. PDF to Markdown and the agent tools read PDFs with pdf.js 6, which does not run on Node 16 (VS Code 1.75 to 1.81). Editors on Node 18 and 20 had the same problem and are fixed: the PDF reader now loads from a data URL and a small set of missing built-ins is filled in before it starts.
- Ask AI no longer waits for the page to take its reply, which could stall while the page is hidden behind the excerpt tab.
- Saving works on editors with older Node (no global `crypto`).
- On Windows, opening a file through the agent tools no longer follows symbolic links.
- Source, issue and support links now point to the HaorGrix organisation repository.

## [0.3.1] FileGrix
- New FileGrix icon.
- The listing now shows its screenshots: the README images are hosted on haorgrix.com instead of the private repository.
- Homepage now points to the FileGrix page, https://haorgrix.com/products/filegrix.

## [0.3.0] FileGrix
FileGrix is the new name of Ultimate Viewer. It opens PDF, Word, Excel, PowerPoint, CSV, Markdown, archives, databases, images, audio, video and hundreds of other file types in an editor tab. The extension id and all settings are unchanged, so nothing needs to be set up again.
- Renamed from Ultimate Viewer to FileGrix. The id `ultimate-viewer` and every `ultimateViewer.` setting and command keep working.
- Views 527 file extensions and has an editor for 515 of them, from PDF annotations and spreadsheet cells to archives, images, subtitles and a hex editor.
- Converts files to other formats from a Convert menu: documents, spreadsheets, slides, pictures, audio, 3D models, diagrams, data tables and more.
- Ask AI: select text and send it, with the file and place included, to the AI agent you already use. FileGrix has no AI model and makes no network calls.
- Open a file at a place from a link such as `report.pdf#page=12`, and copy a link to where you are.
- Saves are safe: files are written in one step, so a crash or a full disk cannot leave a half-written file.
- The interface is English only. Document text still displays correctly in Bengali, Arabic, Hindi, Chinese, Japanese, Korean and Thai.
- Plain error messages: a file that cannot be read says why, in words, under its own name.
- Works with 26 editor themes, light, dark and high contrast, with no contrast problems found in 4,654 audited pages.
- Tested in a real editor on VS Code 1.145.3 and 1.104.0 (86 of 86 checks). Windows, Linux and VS Code 1.75 are not tested yet.

## [2026-11-12] — overnight audit closed: final verification green
- Fixed: spreadsheet tab and status chip text unreadable on Light+ (contrast 1.1); Convert failed for 3D models because the new Cancel wrapper assumed every converter returns a promise; package audit now treats THIRD-PARTY-LICENSES.txt as vendored; 13 lint errors cleaned.
- Verified on the final build: check green, browser suite 770 of 770 (after one test-order fix), real editor suite 86 of 86 on 1.145.3 and 1.104.0, package audit 0 findings, 26-theme accessibility audit 4654 pages with the last violation fixed in the harness (wait for transitions).
- Not verified: editor 1.75 floor, Windows and Linux (CI matrix written, unrun). Nothing pushed, tagged or published.

## [2026-11-11] — docs(coverage): scripts/coverage-counts.mjs derives viewer, converter and editor counts from the code and writes documentation/Coverage-Counts.md (pnpm run coverage:counts), with test/coverageCounts.test.ts.

## [2026-11-11] — fix(viewer): tab takeover and the Open in Text Editor / Open in FileGrix swap on VS Code 1.104 (Antigravity). VS Code 1.104 replaces Tab objects when an editor takes over a tab, so the captured tab was stale and closing it failed; the tab is now looked up again by what it shows (src/tabs.ts) before it is closed.

## [2026-11-11] — test(integration): ULTIMATE_VIEWER_PACKAGE_DIR runs the real-editor suite against an unpacked .vsix. The packaged openvsx build passes 83 of 83 in a real VS Code 1.145.3 window.

## [2026-11-11] — test(integration): fix state leaking between suites. Tests that open a file through the tab takeover now wait for the viewer to render before ending, so the next test's closeAll no longer interrupts a starting viewer (which stopped later viewers rendering); renamed the stale content font test title.

## [2026-11-11] — test(integration): reopen after close during startup. New regression test closes a viewer immediately after opening it, three rounds over sales.xlsx, report.pdf and people.csv, and checks each reopen renders within 20 s. No product bug found.

## [2026-11-11] — English-only interface
The interface is English only. The Bengali translation is removed: the `bn` dictionary in `src/webview/i18n.js`, `package.nls.bn.json`, `l10n/bundle.l10n.bn.json`, `documentation/Bengali-Review.csv` and its export script, and the tests that checked it. The e2e tests that asserted Bengali UI text are dropped or reduced to their English, layout and accessibility checks. The i18n mechanism stays, with an empty dictionary. The bundled Noto Serif Bengali stays as a content font for document text: `ultimateViewer.bengaliFont` is now `ultimateViewer.contentFont`, `UVBengaliFont` is `UVContentFont`, and the print, export and viewer font stacks now fall back for Arabic, Hindi, Chinese, Japanese, Korean and Thai.
## [2026-11-11] — plain error messages
A file that cannot be read now says why in plain words (moved or deleted, no permission, a folder, in use, unreachable, too big) under its own name, instead of the system text. Program errors inside a viewer show one plain sentence and keep the detail in the console. Heavy-pass fixes: the Convert menu scrolls, the hex view has a heading, the MSI viewer opens real MSI files.
## [2026-11-10] — diagram export
Mermaid, draw.io and Excalidraw files convert to SVG or PNG (1x, 2x, 3x) from the Convert menu; see documentation/engines/convert-diagrams.md.
## [2026-11-10] — office converters
The Convert menu now extracts text, Markdown, HTML, CSV and JSON from ppt, pps, pptx, pptm, ppsx, potx, odp, key, pages, numbers, doc, dot, wps, xlsb, xltx, xltm, vsdx, fb2, mobi, azw3 and msg. See documentation/engines/convert-office.md.
## [2026-11-10] — report converters
The Convert menu now exports NumPy arrays to CSV and JSON, MessagePack, protobuf and torrent files to JSON, the tree of HDF5, NetCDF, MATLAB and FITS files to JSON and text (1-D and 2-D variables to CSV), MBTiles tiles to a zip, JSON and text reports for model, database, package, executable and key files (private key material is never written), DXF drawings to SVG, 3MF and Collada models to STL, OBJ and GLB, and reports for STEP, IGES, DWG, FBX, USD and design files; see documentation/engines/convert-reports.md.
## [2026-11-10] — text and geo editors
Form editors for notebooks, Mermaid diagrams, calendars, contacts, mail, feeds, link shortcuts, G-code, font metrics, KML and GPX that save in place, and mesh tools (scale, rotate, move, centre, flip, weld) that save a new file; see documentation/engines/editors-text-geo.md.
## [2026-11-10] — binary editors
Zip-family cbz, kmz, ipa, appx, msix, egg and aab open in the archive editor and gem in the tar editor; ico, cur, icns, tif, pgm, ppm, pnm, apng, avif and psd open in the image editor (saved as PNG, JPEG, WebP or BMP); mid and midi get a note editor; the hex editor's types are listed in HEX_EDIT_EXTENSIONS. See documentation/engines/editors-binary.md.
## [2026-11-10] — data editor
Edit cells, rows and columns of parquet, arrow, avro, JSON Lines, Stata, SPSS, R and ORC tables (first 100,000 rows) and save a CSV or JSON Lines copy after a confirmation; see documentation/engines/editors-data.md.
## [2026-11-10] — media converters
The Convert menu now turns audio into WAV or AIFF (mono, sample rate and trim options), pictures into ICO, GIF, BMP, TIFF and PDF, subtitles between SRT, VTT, LRC, ASS and MicroDVD, and 3D models between glTF, GLB, OBJ, STL and PLY. See documentation/engines/convert-media.md.
## [Unreleased] - 2026-11-10 (code converters)
Convert menu: code and config files to a highlighted HTML page, Markdown with one code block and other text encodings; JSON5 and JSONC to strict JSON; JSON formatted or minified; OpenAPI between JSON and YAML; OPML, RSS, Atom, XLIFF, RESX, XSD, PO, POT, Apple strings, properties and BibTeX records to CSV, JSON or Markdown lists. See documentation/engines/convert-code.md.
## [Unreleased] - 2026-11-10 (raster converters)
New Convert menu items: TIFF, PSD, ICNS, DDS, EXR, HDR and APNG (and HEIC, JXL, JP2, AVIF when the browser decodes them) to PNG, JPEG or WebP; JSON and text reports for AVI, MKV, FLV, MP4, MOV, WebM, WMV and MIDI; MIDI notes to JSON or CSV; first frame and 3 x 3 contact sheet for MP4, MOV and WebM; FITS header cards to JSON.
## [Unreleased] - 2026-11-10 (pack converters)
New Convert menu items: archive repack (zip, jar, 7z, rar, cab, tar, tgz and more to zip, tar or tgz) and single-file decompress, text encoding and line endings, Base64, hex dump, Intel HEX and S-record, OpenSSH key to PEM and back, certificate bundle split, JWT decode, and log, HAR and pcap to CSV. See documentation/engines/convert-pack.md.
## [Unreleased] - 2026-11-10 (table converters)

- Convert menu: Parquet, Arrow, Avro, spreadsheets, JSON, JSON Lines, CSV and TSV to CSV, TSV, JSON, JSON Lines, SQL, Markdown, HTML, JSON Schema, XLSX and ODS; SQLite tables and whole-database SQL dump; GeoPackage to GeoJSON and CSV. See documentation/engines/convert-tables.md.
## [Unreleased] - 2026-11-10 (hex and tar editors)
Opt-in under `allowEditing`, both save a new file and never change the original. The hex view gains an Edit switch (overwrite by hex digit or text, insert, delete, fill, paste hex, 100-step undo, a change list, Save as a new file with the original extension, files up to 64 MB). Tar, tgz and the other tarballs gain rename, delete, add and Save as a new tar or tgz. Details in `documentation/engines/editors-hex-tar.md`.

## [2026-11-10] — text and code types open in FileGrix by default
The "Text and Code" editor now has priority default, so its 204 types open in FileGrix when double-clicked. The header button, the Always commands and the title-bar "Open in FileGrix" button cover them, and the switch rule documents it.

## [Unreleased] - 2026-11-10 (Office copy editors)
Spreadsheet cells (xlsm, xltx, xltm, xls, xlsb, ods), Word-family text (dotx, dotm, docm, odt, rtf, doc, wps, epub) and slide text (pptx, pptm, ppsx, potx) can be edited and saved as a new .xlsx, .docx or .pptx through the Save dialog, with a confirmation that lists the changes and what is lost. Off unless allowEditing is on; the opened file is never written. See documentation/engines/editors-office.md.
## [Unreleased] - 2026-11-10 (tree editing for more formats)

- The Tree value editor now also edits YAML, TOML, XML (and the XML based types), property lists, INI, .env and .properties files, with the same diff preview and confirmation. Changes are text splices, so comments, order and the rest of the file stay; what a change cannot keep is listed before it is applied. Added trees for .env, .properties and the xsd, xsl, xslt, rdf, owl, xliff, resx, opml, wsdl, bpmn and har types (see documentation/engines/trees.md).
## [Unreleased] - 2026-11-10 (media metadata editors)

- Added editors that save a copy or write the text file: audio tags and cover picture for mp3, flac, m4a, ogg, opus, wav and aiff (audio bytes unchanged); JPEG EXIF editing with GPS and all-metadata removal (pixels not re-encoded); PNG text chunk editing; WebP EXIF and XMP removal; a subtitle timing editor (shift, scale, edit, delete, renumber) for srt, vtt, ass, lrc and sub; and an SVG source editor with live preview. See documentation/engines/editors-media.md.

## [Unreleased] - 2026-11-10 (binary streams)

- Added document converters in the Convert menu: Markdown to HTML, Word, text and RTF; HTML to Markdown and text; Word, OpenDocument, RTF and EPUB to text, Markdown and HTML; notebooks to Markdown, Python and HTML; mail to text, HTML, Markdown, CSV and JSON; calendar and contact files to CSV and JSON; CSV, TSV and JSON to Markdown and HTML tables. Scripts, entities and zip bombs are refused or inert, and each conversion lists what it loses (documentation/engines/convert-docs.md).

- Added default viewers for bin, dat, dic, dump, hex, msgpack, pb, pcap, pcapng, pcm, gzip, deflate and lzma: signature, entropy and strings; Intel HEX and S-record ranges and checksums; MessagePack and Protocol Buffers trees; packet capture tables; raw PCM with changeable settings, waveform and player; gzip header and CRC check with a decompressed preview (see documentation/engines/streams.md).

## [Unreleased] - 2026-11-10 (binary and special types)

- Opens `tsbuildinfo` in the text engine with a build summary, and `cff`, `swiftmodule`, `swiftdoc`, `swiftdeps`, `rsc` and `zi` in the small-format pane (see documentation/engines/small-formats.md).

- Added default viewers for riv, binlog, ytd, nex, sna, s7dcl and udt that show header and structure only and say what is not decoded (see documentation/engines/bin6.md).
## [Unreleased] - 2026-11-10 (media converters)

### Added
- Convert menu for pictures (png, jpg, webp, bmp, gif first frame, tga, ppm, pgm, svg, svgz, ico to PNG, JPEG or WebP with a quality setting and a 50 megapixel cap), PDF pages (current page or a range as PNG or JPEG at 1x to 3x, several pages as one zip) and fonts (TTF or OTF to WOFF and back). See documentation/engines/convert.md.

## [Unreleased] - 2026-11-10 (more converters)

### Added
- Convert menu now converts 3D models (STL, OBJ, PLY, glTF, GLB), map files (GeoJSON, KML, GPX, Shapefile geometry), JSON, YAML, TOML, XML and plist files, certificates and public keys (PEM, DER, details as JSON or text; private keys refused) and statistics file previews (DTA, SAV, RDS, ORC and others) to CSV, each with the loss dialog and the Save dialog. See documentation/engines/convert.md.
## [Unreleased] - 2026-11-10 (medical images and 3D scenes)

### Added
- Default viewers for DICOM (.dcm, identifying fields hidden until asked, window and level keys, frames), NIfTI (.nii, .nii.gz, three planes), MRtrix tractography (.tck), Gaussian splats (.splat, .gsplat), Babylon.js scenes (.babylon) and Blockbench models (.bbmodel). See documentation/engines/medical-3d.md.
## [Unreleased] - 2026-11-10 (archive and image editors)

### Added
- Archive editor for zip, jar, war, apk, vsix, whl, nupkg, xpi, ear and aar (rename, delete, add a file, Reset, Save as new zip after a confirmation that lists the changes) and a basic image editor for png, jpg, jpeg, webp, bmp and gif (rotate, flip, crop, resize, brightness, contrast, 20-step undo, Reset, Save as a new file); both opt in under `allowEditing` and never overwrite the original. See documentation/engines/editors2.md.
## [Unreleased] - 2026-11-10 (tree and SQLite editors)

### Added
- Editing in Tree mode for JSON, JSON with comments and JSON5 (edit a value, add or delete a key or item, with a diff before it is applied; only the changed text is rewritten so comments and layout stay) and a row editor in the SQLite viewer (edit a cell, insert and delete rows in tables with a row id or primary key, one transaction after a statement review); both need `ultimateViewer.allowEditing` and are written only when the file is saved. See documentation/engines/editors-tree-sql.md.

## [Unreleased] - 2026-11-10 (tree views)

### Added
- Tree mode in the text and code viewer (Code | Tree toggle): a read-only, searchable, collapsible outline with type badges, expand and collapse all, path copy and windowed rows for JSON, JSONC, JSON5, JSON Lines, YAML, TOML, XML, INI, property lists, GeoJSON and TopoJSON, plus a source map summary and package lists for package-lock.json, pnpm-lock.yaml and yarn.lock. See documentation/engines/trees.md.
- Text engine: 22 more file types (sln, vcxproj, csproj, fsproj, vbproj, props, targets, xaml, axaml, vue, qmd, rmd, scad, hurl, tmx, asy, dtsx, sysml, kerml, sdf, lottie, babylon) with colours, Tree mode and problem checks for the XML and JSON ones, and summary tables above the code for lottie, sln and the MSBuild project files. See documentation/engines/text.md.
## [Unreleased] - 2026-11-10 (binary engine)

### Added
- Binary structure viewers (read only, nothing is run or disassembled) for exe, dll, so, elf, o, dylib, a, lib, pdb, class, dex, wasm, pyc and core files, plus a generic inspector (magic bytes, entropy chart, printable strings with search, hex preview) for crdownload, crf, del, len, priors, stat, tab_i, nbc, nbi, keystream and ap_. See documentation/engines/binaries.md.
## [Unreleased] - 2026-11-10 (scientific arrays)

- Scientific array engine: `.hdf5`, `.h5`, `.hdf`, `.nc`, `.netcdf`, `.mat` and `.fits` open in a structure tree with types, dimensions, attributes and a short value preview. HDF5 (also NetCDF-4 and MATLAB 7.3), NetCDF classic, MATLAB Level 4 and 5 and FITS are read by small bounded parsers; what is not decoded is named in the viewer. See documentation/engines/sci-arrays.md.
## [Unreleased] - 2026-11-10 (certificates and keys)

- Certificates and keys viewer for pem, crt, cer, csr, der, p12, pfx, jks, pub, gpg, pgp, asc, sops, age and JWT text: X.509 fields with expiry warning and SHA-1/SHA-256 fingerprints, CSRs, public keys, PEM block list, PKCS#12 and Java key store structure, OpenPGP packets, SOPS metadata, age headers. Read only; private keys are never shown. See documentation/engines/crypto.md.
## [Unreleased] - 2026-11-10 (statistics and database files)

### Added
- Viewer for Stata (`.dta` 114 to 119), SPSS (`.sav`), SAS (`.sas7bdat`, `.xpt`), R (`.rds`, `.rdata`, `.rda`), Apache ORC, DuckDB, and Access (`.mdb`, `.accdb`) files: file details, a windowed table of the first 200 rows, variables with labels and types, and value labels. ORC, DuckDB and Access show structure only. See documentation/engines/stats-db.md.
## [Unreleased] - 2026-11-10 (small formats)

- Viewers for 17 small formats: LevelDB tables (sst), SQLite write-ahead logs and shared-memory indexes (db-wal, db-shm), Type 1 fonts (pfb), font metrics (afm), embedded OpenType (eot, shown through the font viewer when stored uncompressed), ICC colour profiles, PDF binary CMaps (bcmap), clang serialized diagnostics (dia), animated cursors (ani), tiktoken rank tables, G-code, torrents, Windows and Internet shortcuts and RSS and Atom feeds; jfif opens in the image viewer. The plain-text types url, atom, rss and gcode moved from the text engine to these viewers. Nothing is fetched, opened or launched. See documentation/engines/misc-formats.md.
## [Unreleased] - 2026-11-10 (extra image and media formats)

### Added
- 40 more types open by default: TGA, DDS, PNM, HDR and EXR are drawn; svgz is unzipped and drawn; HEIC, HEIF, JPEG XL, JPEG 2000, XCF, camera RAW, EPS, Sketch, XD and Figma show their details and embedded preview; mkv, avi, flv, wmv, wma, m4v, 3gp, mpeg, opus and MIDI show container details, with playback only where the browser can play. See documentation/engines/images-media.md.

## [Unreleased] - 2026-11-10 (switch rule)

### Added
- Package and disk image viewer (read only) for iso, img, dmg, snap, rpm, gem, msi, asar, pak, pkg, rdb, nib and scpt files, with size, entry and depth limits and plain notes for every part that is not decoded; aab and egg files open in the archive viewer. See documentation/engines/packages.md.
- Legacy documents engine: Word 97 (doc, dot, wps), PowerPoint 97 (ppt, pps), Outlook msg, mobi, azw3, fb2, Visio vsdx, iWork pages, numbers and key, mbox, ics and vcf open in a read-only viewer on a hostile-safe compound file reader; xlsb opens read-only in the spreadsheet viewer and ott in the document viewer. See documentation/engines/legacy-docs.md.
- Special text views, each its own viewer in the "Text and Code" editor entry: HTML preview (.html, .htm) in a sandboxed frame with no scripts and no network, diff and patch viewer (.diff, .patch), log viewer (.log, .trace, .err, .out) with level filter, search and next-error jump, subtitle viewer (.srt, .vtt, .ass, .lrc, .sub) with a timing check, HTTP request file viewer (.http, .rest, never sends anything), and CPU profile, heap profile and heap snapshot viewers (.cpuprofile, .heapprofile, .heapsnapshot). New types: .htm, .out and the three profile types. See documentation/engines/views.md.
- Machine-learning file viewer: NumPy (.npy, .npz), safetensors, GGUF, ONNX, TensorFlow Lite, Core ML, and the pickle family and PyTorch checkpoints (.pkl, .pickle, .joblib, .pth, .pt, .ckpt). Shows metadata and structure without loading weights. Pickles are never loaded or run: the opcode stream is walked, referenced classes are listed and dangerous names raise a security warning. See documentation/engines/ml.md.
- 3D, CAD and map viewers (STL, OBJ, PLY, PCD, glTF, GLB, 3MF, DAE, FBX, USD, usdz, LAS, DXF, STEP, IGES, DWG header, Blender header, KML, GPX, Shapefile, DBF, MBTiles, GeoJSON map), with vendored three.js. See documentation/engines/3d-maps.md.
- Switch between FileGrix and the normal text editor: "Open in {editor name} editor" in every viewer header (unsaved changes: save or discard first), "Open in FileGrix" in the title bar and tab menu of text tabs for supported types, and "Always open this file type" in either editor, written to `workbench.editorAssociations` only after you confirm. See documentation/engines/switch-rule.md.

### Changed
- User-visible text no longer names one editor; the Edit button in spreadsheets now reads "Edit in the text editor". Enter and Space on a focused toolbar button no longer get swallowed by the spreadsheet grid.

## [Unreleased] - 2026-11-10 (gap package A: archives, CSV, JSON Lines, profile)

- Agent tools and the MCP server now refuse secret files (.env, private keys, credential stores, Terraform state, secrets.* and credentials.* names, private key content) unless the new setting `ultimateViewer.agentTools.allowSensitiveFiles` is on; Ask AI warns once for such a file.
- Text and code engine: one viewer and light editor for 184 text, code and configuration types, opened on request through "FileGrix Text and Code". See documentation/engines/text.md.

### Added
- Archive viewer: search box, per-row checkboxes, Extract selected and Extract all. One file uses a Save dialog; several go to a folder named after the archive with a Merge or Replace confirm when it exists. Unsafe names, symbolic links and repeated names are never written; limits 5,000 entries, 64 MB each, 256 MB in all.
- Zip aliases registered: `.ear`, `.aar`, `.crx` (with its Cr24 header), `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix`.
- CSV and TSV Format panel: encoding (including GBK, Shift_JIS, Big5, EUC), separator, quote and header row. Non-default choices open the file read-only; the file is never rewritten. Legacy-encoded CSV files now open as tables.
- JSON Lines (`.jsonl`, `.ndjson`) as a table in the data viewer.
- `.parq` and `.pq` open in the Parquet viewer.
- Data profile panel (types, missing and distinct counts, smallest and largest) in the data viewer and the spreadsheet viewer, bounded by row, cell and distinct-value limits.
- Registered patterns: 74 to 86.
## [Unreleased] - 2026-11-10 (spreadsheet tools)

- Convert menu: documents (PDF, Word, spreadsheets, slides, EPUB, HTML, email) to Markdown or plain text with the loss shown first, and CSV, TSV and JSON Lines to JSON, JSON Lines, YAML, TOML, XML, CSV or TSV with warnings. See documentation/engines/convert.md.
### Added
- Save a copy as CSV, TSV, XLSX or JSON from a spreadsheet, through the editor's Save dialog. A warning lists what the new format loses (formatting, formulas, other sheets) and waits for you to go on; lossless conversions save at once. Large CSV and TSV files convert too.
- Find and replace in spreadsheets (`Ctrl+F`, `Ctrl+H`): next and previous match, match case, entire cell, this sheet or all sheets, replace and replace all as one undo step. Formula cells are never changed.
- Auto-fit column width from a toolbar button or by double-clicking a column header edge.
- Insert row above and column left, and Delete now removes every selected row or column.
- An "Edit in VS Code" button for CSV and TSV that opens the text editor.
- Host: `tsv` and `xlsx` are accepted export formats (`src/messages.ts`, `src/exportFile.ts`); a test seam replaces the Save dialog when `ULTIMATE_VIEWER_TESTING=1`.
## [Unreleased] - 2026-11-10 (gap package c: Office, hex, SQLite, formats, first run)

### Added
- Word viewer reading tools: outline of headings, search with next and previous match, zoom (50 to 300 percent), and switches that show comments and tracked changes (`docxTools.js`). Editing is refused while comments or changes are shown.
- PowerPoint slide bar: previous and next, jump to a slide number, PageUp, PageDown, Home, End, and zoom (`pptxNav.js`).
- 21 registered patterns, 95 in all: `.dotx`, `.dotm`, `.docm`, `.xlsm`, `.xltx`, `.xltm`, `.pptm`, `.ppsx`, `.potx` (read-only, macros never run), `.mmd`, `.mermaid` (drawn by the Markdown viewer), `.cur`, `.apng`, `.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff`, `.amr`, `.gpkg`, `.sdb`.
- Hex view: copy as Base64, Go byte slice, Java byte array, JSON array, string literal and Intel HEX; a wider data inspector with uint24, int24, float16, bfloat16, ULEB128, SLEB128, GUID, ASCII, octal, 16-bit binary, UTF-16, GB18030, Big5, Shift-JIS and ISO-2022-KR rows (`hexExtra.js`).
- SQLite: an Info tab (page size, encoding, versions, journal mode, integrity check) and formatted JSON in the cell detail panel (`sqliteInfo.js`).
- Command `ultimateViewer.chooseFileTypes` (Choose File Types): per-family opt-out written to `workbench.editorAssociations` only after a confirmation that lists the exact change. A one-time first-run message and a three-step walkthrough.

### Changed
- The hex data inspector is 380 px wide and is a focusable scroll region.
- `.xlsm`, `.xltx` and `.xltm` get the same script permission as `.xlsx` (`needsEval`).
- Audio kinds `m4a`, `ogg`, `flac`, `aiff`, `amr` and `aac` are detected from their first bytes when the file is not streamed.

## [Unreleased] - 2026-11-09 (editor compatibility)
## [Unreleased] - 2026-11-10 (PDF view modes, markup and page tools)

### Added
- PDF underline and strikethrough: select text and choose Underline or Strike through in the annotate bar. They show at once, can be undone and redone, and are written into the file as real Underline and StrikeOut annotations in the same incremental update as the other edits (the original bytes stay at the start of the file). They cannot be saved into a password-protected PDF.
- PDF scroll modes (vertical, horizontal, wrapped, single page) and spread modes (none, odd, even), a hand tool and a text selection tool, a presentation mode (one page at a time, arrow keys, Escape to leave), and a document properties dialog (title, author, producer, dates, page size, file size, features).
- Settings `ultimateViewer.pdf.defaultZoom`, `pdf.defaultSidebar`, `pdf.scrollMode` and `pdf.spreadMode`, which can be set per folder.
- PDF page tools: delete, rotate, extract and merge pages, and reorder pages from a thumbnail grid (keyboard: arrow keys to move focus, Alt plus an arrow key to move a page). The result is a new PDF handed to the Save dialog, so the open file is never changed and replacing a file is always asked. Delete, extract and merge copy only the kept pages, so deleted pages are not in the file; form fields, links to other pages, other actions and bookmarks are left out and the dialog says how many. Password-protected PDFs are refused. Limits: 100 MB per PDF, 200 MB for a merge, 5,000 pages, 20 documents, 300 pages for reorder.
- pdf-lib 1.17.1 (MIT) in `src/webview/libs`, pinned in `MANIFEST.json` and listed in the third-party notices.



### Added
- `documentation/Editor-Compatibility.md`: 30 editors and environments with a status each (3 verified, 12 expected, 7 partial, 5 unknown, 3 not supported), the API features needed, local versus remote execution, Antigravity facts read from the installed app, platform notes, and a 10-step checklist for testing a new editor.

## [Unreleased] - 2026-11-09 (theme documentation)

### Added
- `documentation/Themes-Reference.md`: how the viewer follows the editor theme, the 27-pair contrast guard and its algorithm, every `--uv-*` token, all 27 tested themes with colours, contrast before and after the guard and audit results, page appearance modes, fixed (unthemed) colours, high contrast and forced colours behaviour, how to test a new theme, and known gaps.

## [Unreleased] - 2026-11-09 (file types reference)

### Added
- `documentation/File-Types-Reference.md`: a reference of every registered file pattern (74, plus the optional any-file editor) with viewer, view or edit, size limit, feature count and the tests that name it, and sections for features shared by all viewers, what is not supported and how the document was verified.
- `documentation/file-types/`: one page per family (documents, email, spreadsheets, presentations, Markdown and text, images, audio and video, archives, databases, columnar data, fonts, diagrams, notebooks, hex view and preview page) with every toolbar button, key, panel, limit and message, each checked against the source it names.

### Changed
- `documentation/Overview.md`: the See also list links the new reference.

## [Unreleased] - 2026-11-08 (agent tools)

### Added
- Editor language model tools `ultimateViewer_describeDocument`, `ultimateViewer_readDocument` and `ultimateViewer_readDocumentPart` (desktop only, feature-detected), with strict schemas, a confirmation for paths outside the workspace and untrusted-content wrapping of everything returned.
- A stdio MCP server, `dist/mcp/server.js` (no new dependency): `describe_document`, `read_document`, `read_document_part`; roots from `--root` or `ULTIMATE_VIEWER_MCP_ROOTS`; protocol versions 2025-11-25 to 2024-11-05; size-capped messages, cancellation, documented exit codes, metadata-only logs.
- Shared path policy (realpath, roots, regular files only).
- Commands `Copy MCP Server Configuration` and `Show Agent Tools Status`; settings `ultimateViewer.agentTools.enabled` (true) and `ultimateViewer.agentTools.mcpAutoRegister` (false, registers the server through `vscode.lm.registerMcpServerDefinitionProvider` when it exists). English and Bengali strings.
- `documentation/Agent-Tools.md`; unit tests, an MCP end-to-end test and a real-editor test (`test/agent`, `test/integration/agentTools.ts`).

## [Unreleased] - 2026-11-08 (review changes)

### Added
- **Review changes.** A Changes button with a count chip after a live reload, and a panel that compares the open file with a baseline (previous version, Git HEAD, last saved): line and key-path diffs for text and JSON, cell-level diffs for CSV, TSV and workbooks, paragraph, slide and page diffs for Word, PowerPoint and PDF, entry lists for archives, schema and row counts for SQLite, byte ranges for binary files, and a pixel diff (side by side, swipe, heat map) for pictures. Accept, Revert to baseline (modal, in-memory backup, Undo revert), Copy as unified diff, Copy summary. Spreadsheet cells changed in the last comparison are outlined.
- Settings `ultimateViewer.review.enabled`, `ultimateViewer.review.maxBaselineMB`, `ultimateViewer.review.autoShowChip`.
- Page and host messages `reviewCompare`, `reviewAccept`, `reviewRevert`, `reviewUndoRevert`, `reviewImage` (validated in `src/messages.ts`).
- `documentation/Review-Changes.md`; unit tests in `test/review/`, `test/reviewCore.test.js`; browser tests `test/e2e/review.e2e.mjs`; integration tests for the change summary and a byte-exact Revert and Undo revert.

## [Unreleased] - 2026-11-08 (roadmap decisions)

### Added
- Release engineering: `brand.config.json` (single source for name, licence, holder, contacts, registry publishers), `scripts/apply-brand.mjs` (dry run, then `--write`), `scripts/verify-brand.mjs`, `scripts/build-release.mjs` (Open VSX and Marketplace packages from one build, checksums, manifest), `scripts/make-sbom.mjs` (CycloneDX 1.5), `scripts/pin-actions.mjs`.
- Workflows `ci.yml`, `audit.yml`, `release.yml` (inert until pushed; publishing needs manual approval in protected environments), `documentation/Release-Runbook.md` with the morning checklist.
- CODE_OF_CONDUCT.md (Contributor Covenant 2.1), CONTRIBUTING.md rewrite, SECURITY.md policy, issue and pull request templates, CODEOWNERS, `.editorconfig`, grouped Dependabot.

### Fixed
- `icon.png` was a JPEG with a .png name; now a real 512 px PNG.

### Added
- `documentation/Roadmap-Decisions.md`: a decision (build now, build later, not building) with a reason for each of the 165 feature gaps and 15 recommendations in the competitor gap analysis, plus the packages, the items that conflict with our promises, the largest items with dates, and the ideas adopted from the NewCo glossary.
- Glossary: the three decision terms.

## [Unreleased] - 2026-11-08 (AI agent probe)

### Added
- `scripts/probe-agent-commands.mjs` (run with `pnpm run probe:agents`): downloads the published packages of AI agent extensions without running them, lists their commands and URI handlers, and compares them with a saved baseline (`src/ai/probe-baseline.json`, list in `src/ai/probe-list.json`). Exit code 1 when a known command disappears or changes argument usage.
- `documentation/AI-Agent-Targets.md`: per-agent findings on how to hand text to 20 agents and editors, with evidence and open points.
- `src/ai/targets.candidates.json`: candidate registry entries for the Ask AI feature (not used by the product yet).
- Unit tests for the probe parsing and diffing (`test/probeCore.test.js`).

## [Unreleased] - 2026-11-08 (Bengali font)

### Added
- Bundled Noto Serif Bengali (SIL OFL 1.1), subset to the Bengali block, danda, joiners, dotted circle, Basic Latin and common punctuation, with all shaping tables kept. One variable-weight WOFF2 of 129,968 bytes. Source, version and SHA-256 are in `src/webview/libs/fonts/NOTICE-NotoSerifBengali.md`, `MANIFEST.json` and `THIRD-PARTY-NOTICES.md`.
- Bengali text now uses it in the viewer interface, Markdown, text and code previews, Word, OpenDocument, RTF, EPUB and email views, spreadsheets and CSV, slides, print and PDF export, and HTML export. Only Bengali characters use it; Latin text keeps its fonts.
- Setting `ultimateViewer.bengaliFont` (`notoSerif` default, `editor`), English and Bengali descriptions, applied to open viewers without a reload.
- Print, PDF export and HTML export embed the font as a `data:` URI only when the page or document holds Bengali text.
- Tests: unit tests for the helpers and the shipped file, `test/e2e/bengali-font.e2e.mjs` (font and glyph counts read from Chrome for Markdown, CSV, text and Word, conjunct shaping, the setting live, page image, print and HTML export), and a real-editor test for the live setting.

### Changed
- `scripts/verify-libs.mjs` also pins `libs/fonts/`, keeps asset metadata when it rewrites the manifest, and `scripts/make-notices.mjs` lists font assets.

## [Unreleased] - 2026-11-08 (headless extraction)

### Added
- Headless document extraction core in `src/extract/` (Node, runs in the extension host or a worker thread, not in a webview): `extract`, `describe` (structure only) and `readPart` (page range, sheet and cell range, slide range, archive entry, table and row range, line range). Formats: PDF, Word (`.docx`, `.dotx`, `.docm`), RTF, OpenDocument text, EPUB, email, Excel, OpenDocument spreadsheets, CSV, TSV, PowerPoint, OpenDocument presentations, text, Markdown, code, JSON, YAML, XML, HTML, zip, tar, tar.gz, gz, SQLite, images, Parquet, Arrow, Avro, Jupyter notebooks, draw.io and fonts. Unknown binaries return metadata and a hex preview.
- `ExtractService`: a pool of one or two worker threads with queueing, cancellation, per-call limits from settings and a timeout that terminates a stuck worker. Messages are validated on both sides.
- Hostile-input guards: zip size, entry-count and ratio limits, hard inflate caps, XML entity declarations refused, depth and node limits, entry names treated as data, typed errors (`corrupt`, `unsupported`, `password-required`, `too-large`, `timeout`) and partial results marked `truncated`. Passwords are never tried.
- `untrusted(text, name)` and a plain variant mark extracted text as data, not instructions. Each result carries a machine-readable `coverage` list.
- Settings `ultimateViewer.extract.maxCharacters` (400000), `ultimateViewer.extract.timeoutSeconds` (30), `ultimateViewer.extract.includeComments` (true), English and Bengali.
- `scripts/extract-cli.mjs` for developers and later tools.
- Tests: unit tests per format with exact expected text, hostile tests (zip bombs, entity expansion, huge sheet, deep nesting, truncated and random files, passwords, path traversal) with time and memory bounds, golden snapshots of 55 sample files, a no-network test, worker and protocol tests, CLI tests and a performance test.
- Documentation: `documentation/Extract-API.md`, Architecture "Headless extraction", Overview section 11, Setup, Glossary.

### Known gaps
- Legacy `.doc` and `.7z` return `unsupported`. PDF has no OCR. Excel cell comments, charts and pivot tables are not extracted. Not available in the web build.

## [Unreleased] - 2026-11-08 (Ask AI)

### Added
- Ask AI: a floating bar on any selection with Explain, Improve, Summarize, Translate, Ask and a target menu. It does not take focus, follows scrolling, stays on screen, closes with Escape or when the selection is cleared, uses theme colours only and has 24 px targets.
- Commands **Ask AI About Selection** (`Alt+Shift+A` while a viewer tab is active) and **Show AI Targets**.
- Settings `ultimateViewer.ai.enabled`, `ultimateViewer.ai.defaultTarget`, `ultimateViewer.ai.confirmBeforeSend`, `ultimateViewer.ai.maxChars` and `ultimateViewer.ai.customTargets`, with English and Bengali text.
- `src/webview/aiContext.js`: the context object, the fixed prompt format (selected text marked untrusted, task outside the markers, end marker defused), truncation at a boundary and per-viewer location labels.
- An optional `getAiSelection(ctx, { explicit })` hook in the viewer registry, implemented for PDF, Word and other documents, spreadsheet and CSV, Markdown, the preview page, hex, PowerPoint, archives, SQLite, columnar data, notebooks, images and diagrams.
- Host bridge in `src/ai/`: a data-driven registry (`targets.json`) with Claude Code, GitHub Copilot Chat, Kilo Code, Gemini CLI companion and Copy as prompt; detection by editor, extension and command; three transports (command, in-memory staging document, clipboard) with automatic fallback; messages `aiTargets`, `askAi` and `askAiResult` validated in `src/messages.ts`.
- Registry of 23 targets from the probe research (`AI-Agent-Targets.md`), a `uri` transport kind, and fill-only behaviour by default: routes that start an agent working at once need `ultimateViewer.ai.allowAutoRun` and a confirmation.
- Tests: unit tests for the context builder, registry, detection, transports, messages and Bengali coverage; `ask-ai.e2e.mjs`; theme audit states for the toolbar and the preview dialog; a real-editor suite with a fake agent extension.

### Changed
- `src/webview/theme.js` guards three more colour pairs used by the bar (border, focus ring and error stripe on a surface).
- The browser test harness records every message the page posts in `window.__posted`.

## [Unreleased] - 2026-11-08 (links to a place)

### Added
- Click-to-open places. A link can carry where to go: `report.pdf#page=12`, `#page=12&search=revenue`, `#Sheet1!B7`, `#L40-52`, `#slide=3`, `#heading=Roadmap`, `#offset=0x1F40`, `#paragraph=5`, `#entry=src/a.txt`, `#table=orders&row=10`. Strict grammar (unknown keys, repeats, out-of-range numbers and long text are refused; nothing is evaluated).
- `goTo`, `locations` and `currentLocation` on the viewer contract, implemented by the PDF, spreadsheet and CSV, Markdown, text preview, hex, PowerPoint, Word, archive and SQLite viewers; images accept any place. A place that cannot be reached shows one calm sentence ("Could not find page 99. The document has 14 pages.").
- Command `ultimateViewer.openAt` (also in the Command Palette, which asks for a path and a place), the URI handler `vscode://haorgrix.ultimate-viewer/open?file=...&...`, fragments on a file URI (`vscode.open`, chat and Markdown links, the text-tab takeover), and clickable references in Markdown, text, log files and the terminal (`report.pdf#page=12`, `guide.md:40`). An open viewer is reused (no second tab); a file open as text opens in the viewer beside it.
- Copy Link to This Place: toolbar button, command and `Ctrl+Alt+L` / `Cmd+Alt+L`; setting `ultimateViewer.links.copyFormat` (`path`, `uri`, `both`).
- Setting `ultimateViewer.links.enabled` (default true). Activation events `onStartupFinished` and `onUri`.
- Security: a path must be inside an open workspace folder or already open, otherwise a message with an Open button asks first; traversal, URL schemes, network paths and control characters are refused; the log records only the kind of place.
- Bengali strings for every new message, setting and command. Tests: unit (location, links, messages, registry, navigation, line helpers), browser (`test/e2e/citations.e2e.mjs`) and real editor (`test/integration/citations.ts`).

### Changed
- Documents are identified by their URI without the fragment, so one file is one document whatever fragment opened it. The file watcher compares the same way.

## [Unreleased] - 2026-11-08 (hidden content)

### Added
- Hidden-content inspector: a **Hidden** button with a count in every viewer, and a side panel that lists what a reader cannot see, grouped by severity (Suspicious, Warning, Information) and category, with place, summary, excerpt, Copy, Go to (when a viewer provides the `goTo` hook), **Copy report as Markdown**, **Save report** and **Scan again**. A calm empty state names what the check covers. Everything runs locally; nothing is uploaded and nothing from the file is run.
- Scanners (all pure, in `src/webview/hidden/`): any text (invisible and zero-width characters, Unicode tag characters with the hidden message decoded, bidirectional controls, look-alike letters, long blank runs, instruction-like wording aimed at AI agents from a data file with false-positive notes), Markdown and HTML, Word, Excel (xlsx, ods, xls), PowerPoint, PDF (its own object and content stream reader), archives (zip, tar, tar.gz), images (EXIF, XMP, IPTC, PNG text chunks, data after the end marker) and SQLite (internals only). Each reports its coverage: what it checked and what it could not.
- Setting `ultimateViewer.hiddenContent.autoScan` (`badge` default, `banner`, `off`), English and Bengali descriptions. The scan runs after the file is drawn, in time slices, can be cancelled, is capped at 500 findings (the panel says when capped) and is not automatic above 32 MB.
- The report is saved through the existing export message, so `md` is now an accepted export format (`src/messages.ts`, `src/exportFile.ts`).
- Crafted fixtures for every format in `test/fixtures/hidden/` (`scripts/make-hidden-fixtures.mjs`), also written by `scripts/make-samples.mjs` into the review pack.
- Tests: a unit test per scanner, negative controls on every sample file, truncated, overwritten and random input for every scanner, performance tests (12 MB text, 300,000 cells, 4 MB Markdown), a browser test (`test/e2e/hidden.e2e.mjs`, 16 tests), accessibility audit states for the panel, the setting in the matrix and integration tests.
- Documentation: Overview ("Hidden content inspector", with the coverage and the gaps), Architecture, Glossary terms, Learnings, and a section in AI-Agent-Integration.md on how Ask AI will use the same scanners.

### Changed
- On a window narrower than 640 px the header wraps instead of running off the screen (it overflowed at 320 px before this change).
- The PDF annotation layer now names note icons and links that pdf.js leaves without a name (found by the accessibility audit on a PDF with annotations).

## [Unreleased] - 2026-11-08 (version skew)

### Fixed
- Print no longer fails with "Cannot read properties of undefined (reading 'drawPage')" in a window that was open while the extension was updated on disk. The page's script list now comes from `src/webview/scripts.json`, read from disk each time a page opens, so an older host cannot build a page that lacks a script.

### Added
- A build id (fingerprint of the webview files). When the files change after a window started, the host shows a notification and the page a banner, both with a Reload Window button.
- `UVSkew` guard: Print, PDF export and the Markdown export menu show a plain "reload the window" message with a Reload button (English and Bengali) instead of a raw TypeError when a script they need is missing.
- Tests: manifest, build id, static check of `UV*` globals, skew path, and a real-editor Print test for Markdown and PDF (test seam active only with `ULTIMATE_VIEWER_TESTING=1`).

## [Unreleased] - 2026-11-08 (live refresh)

### Added
- Live refresh: an open viewer follows its file on disk. The host watches exactly that file, waits until it has stopped changing (300 ms quiet, two matching stats 150 ms apart, at most one reload per second, newest change wins), then sends it to the page as a reload that keeps the place (PDF page and zoom, sheet and selection, scroll, image zoom).
- Setting `ultimateViewer.autoRefresh` (`always`, `unlessEdited`, `off`; default `unlessEdited`), English and Bengali descriptions.
- Command, title bar button, toolbar button and shortcut `Ctrl+Alt+R` / `Cmd+Alt+R` to refresh from disk, asking first when there are unsaved edits.
- A banner "This file changed on disk" with Reload from disk and Keep my version when the page has unsaved edits, a "File was deleted or moved" banner, and an "Updated hh:mm:ss" status line (polite live region).
- Saving over a file that changed on disk after it was loaded now asks before overwriting.

### Changed
- Revert reloads the page as a reload (keeps scroll and zoom).

## [Unreleased] - 2026-11-09 (final fixes)

### Fixed
- Spreadsheets: Ctrl+B, Ctrl+I and Ctrl+U (Cmd on a Mac) now press the Bold, Italic and Underline buttons, as their tooltips said; read-only files ignore them.
- The preview page no longer says "Here is a preview instead" when no preview is shown.
- Code highlight colours keep a small margin above the contrast limit (Solarized Dark string colour measured 4.49).
- The code block surface is fixed before the text colour that sits on it is corrected, so the unreadable-theme guard can always succeed.
- Real-editor tests: the Ask AI suite runs last (an unexplained ordering effect is recorded in Learnings), and the copy-link test waits for the link itself.

## [Unreleased] - 2026-11-08 (documentation)

### Added
- `documentation/Learnings.md`, `Market-Research.md` and `Publishing-Plan.md`: what we learned, the competitor and pricing research, and the publishing plan with release gates and open work.
- `documentation/Bengali-Review.csv` and `scripts/export-bengali-review.mjs`: every Bengali string next to its English text for a native reviewer.
- `scripts/make-review-pack.mjs`: builds the renamed sample files and the screenshots (all themes, password flows, damaged files) in `review-pack/` (git-ignored, excluded from the package).

### Fixed
- Accessibility: stacked tints for the active cell, header labels, font tabs, PDF form field names, a level-one heading in the PDF pane, slide scroll region, notebook summaries, drawio and font control names.
- Pictures are drawn pixel by pixel when each picture pixel covers two or more screen pixels.
- Printed and exported pages are drawn at up to 288 dpi.

## [Unreleased] - 2026-11-08 (page drawing)

### Fixed
- Printed and exported PDFs: inline code kept only fragments of its text, table cells overprinted the next column (a header read "Vers"), words overprinted at line starts in printed Word text, and in a dark theme inline code printed pale grey on light grey. Pages are now drawn with the browser's own layout and fonts (SVG foreignObject, `pageRaster.js`) instead of html2canvas, with a fixed light palette that meets AA contrast. Print and PDF export both use it.
- Table columns in printed Markdown no longer break a word such as a version number into pieces.

### Changed
- Page drawing is 10 to 70 times faster per page. html2canvas stays only as a fallback if the browser-layout image cannot be made or read back.
- Removed the colour-flattening step (`flattenColors`, `srgbToRgb`) that existed for html2canvas and copied theme colours onto the page.

## [Unreleased] - 2026-11-08 (PDF existing annotations)

### Fixed
- An existing highlight, free-text note, ink stroke or stamp that was changed in edit mode no longer shows twice after leaving edit mode. pdf.js keeps a cache of changed annotations (the ones its page canvas must skip because an editor draws them) and never clears it, so a page redrawn after an edit still painted the original. The cache is now cleared before every page render. Covered for edit then leave, undo, delete, zoom, rotate and save and reopen.
- An existing stamp annotation made pdf.js throw while opening it for editing (the editor layer needs a structure tree to read alt text). It now gets an empty answer, so stamps open and the other editors on the page load.

### Added
- `annotatedPdf()` in `scripts/pdf-samples.mjs` (two pages, one existing highlight, free text, ink and stamp) and `test/e2e/pdf-annotate-existing.e2e.mjs`.

## [Unreleased] - 2026-11-08 (print)

### Added
- Print for PDF, Markdown, Word (`.docx`) and the other documents (RTF, OpenDocument text, EPUB, email), spreadsheets (the visible sheet, honouring sort and filter), images and the plain text and code preview. Reach it from the Print button, `Ctrl+P` / `Cmd+P` while a viewer tab is active, and the command **Ultimate Viewer: Print** (Bengali title included).
- Printing works around the editor's blocked `window.print()` (verified in VS Code 1.145.2: no `beforeprint`, no dialog): the viewer draws A4 pages one at a time into a PDF, the host writes it to a private temporary file and opens it in the system PDF app. In the browser build, a remote window, or when no app opens, it shows the Save dialog. Temporary copies are tracked and deleted at the 21st copy and when the extension deactivates.
- New `printFile` message (validated: safe `.pdf` name, `%PDF-` header, size cap) with `printOpened`, `printSaved`, `printCancelled` and `printFailed` replies, and a `print` message from the host.
- Print budgets: 250 pages, 20,000 sheet rows by 60 columns, 2,000,000 characters of text; the copy is cut at the budget and the status says so.

### Changed
- Markdown PDF export uses the same page-by-page pipeline, so it no longer refuses documents over about 28 pages. Headings stay with the block after them, tall code blocks continue on the next page, and tables repeat their header row.
- The e2e test for an over-long Markdown file now expects a many-page PDF instead of a refusal. Removed `pdfOptions`, `flattenColors` and `maxPdfHeightPx` from `mdExport.js`; the colour conversion moved to `printCore.js`.

## [Unreleased] - 2026-11-08 (password-protected files)

### Added
- Password prompts for locked files. Office (docx, xlsx, pptx) with Agile and Standard encryption, OpenDocument (ODF 1.2 AES-CBC with PBKDF2) and zip (ZipCrypto, WinZip AES-128/192/256 AE-1 and AE-2) ask for the password in an accessible dialog, say so when it is wrong and open the file in the normal viewer when it is right. Decryption runs in memory with WebCrypto; no dependency was added.
- A document opened with a password is read-only for good, with a visible note. Edit and Save are hidden, every save path refuses, and no change or save message reaches the host, so the protection on the original file is never removed.
- Limits for hostile files: Office spinCount and PBKDF2 iterations above 1,000,000, decrypted size above 200 MB and malformed encryption descriptors end in a plain message. The password check runs in slices with a progress line and can be cancelled.
- Shared dialog `passwordPrompt.js`; the PDF password prompt now uses it.
- New modules `cryptoCore.js`, `cryptoOffice.js`, `cryptoOdf.js`, `cryptoZip.js`, `passwordFlow.js`; real fixtures from msoffcrypto-tool, LibreOffice, `zip` and pyzipper; unit tests and `test/e2e/passwords.e2e.mjs`.
- English and Bengali strings for every new message.

### Changed
- The messages for a protected file that was not opened now say that no password was entered and how to try again.
- The generator `scripts/make-edge-samples.mjs` drives LibreOffice with a macro (`soffice --convert-to` does not encrypt) and can build the Agile and WinZip AES files.
- The old `password-protected.docx` fixture had a wrong package size and integrity value (it did not verify in msoffcrypto-tool); it is replaced, and the synthetic `password-protected.odt` (random bytes) is replaced by a real one.

### Not supported
- 7-Zip and RAR passwords: libarchive.js has `usePassword`, but libarchive 3.7.2 answers "currently not supported" for both formats whatever passphrase is set.
- ODF 1.0/1.1 Blowfish and ODF 1.4 AES-GCM with Argon2id (LibreOffice 24.8 and later); Office RC4, zip64 with a password and PKWARE strong encryption. Each says so.

## [Unreleased] - 2026-11-08 (Markdown long PDF)

### Added
- PDF export builds the document one page at a time (`src/webview/mdPdf.js`): a page-sized layout, one canvas alive at a time, JPEG pages added to a jsPDF document, `Page n of m` progress, a Cancel button, and a pause between pages so the tab stays responsive. A table longer than a page splits between rows with its header repeated, a list between items, a code block between lines; headings stay with the next block; pictures and diagrams are capped to one page.
- Work cap with a clear message: 2,000 pages or 150 MB of page images. Raster scale and JPEG quality fall in steps as the page count grows.
- Letter paper for en-US, en-CA and a few other locales; A4 elsewhere.
- Front matter `title` and `author` are used as the document title and author in HTML (`<title>`, author meta), PDF (document properties) and Word (core properties). The file name is the title when there is none or the block is malformed. Values are plain text with control characters removed.
- Bengali strings for the new messages.

### Changed
- The YAML front matter block is also left out of the HTML body (it was already left out of PDF and Word).

### Removed
- The 28-page PDF refusal, `LIMITS.maxPdfHeightPx`, `pdfOptions` and `keepHeadingsWithNext`.

### Tests
- Vitest `test/mdpdf.test.js` (page planning, caps, geometry, metadata); browser `test/e2e/md-long-pdf.e2e.mjs` (150-page export, over-28-page export, Cancel, memory, responsiveness, front matter cases). The test harness keeps large exported files as a buffer instead of a JSON array.

## [Unreleased] - 2026-11-08 (SQLite viewer)

### Added
- Read-only SQLite database viewer for `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db` and `.sl3`, and for any file that starts with the `SQLite format 3` header. Sidebar of tables, views and indexes with bounded row counts, schema view, paged and sortable data grid with a filter box (bound parameters), a SQL box for one `SELECT`, `WITH`, `VALUES`, `EXPLAIN` or read-only `PRAGMA` statement, BLOB hex preview and image display, long-text detail panel, copy cell or row, CSV export through the host Save dialog, keyboard and screen reader support (ARIA grid), all themes, Bengali strings.
- The database runs in a Web Worker on the vendored sql.js 1.15.2 (SQLite 3.54.0, MIT) opened with `query_only`; a time limit (2, 10, 30 or 60 seconds) or Cancel ends a runaway query and the worker restarts. Results are capped at 10,000 rows, files at 200 MB.
- `exportFile` accepts the `csv` format.
- Samples: a database, a renamed database, a database with 3,000 tables and a never-ending view, and four damaged files.

## [Unreleased] - 2026-11-08 (archives)

### Added
- 7z, RAR (read-only), CAB, tar.xz, tar.bz2 and zstd (single files and tarballs) open in the same tree and preview as zip, with sizes. JAR, WAR, APK, VSIX, WHL, NUPKG and XPI are registered as zip. 17 new extensions (50 in all).
- Nested archives open inside the viewer with a breadcrumb and Back button, up to four levels, with nothing written to disk.
- Encrypted archives are detected and reported. Reading shows progress and a Cancel button, and the worker is stopped on cancel, on a 30 second deadline and when the viewer closes.
- Limits: 1 GiB declared total, 32 MiB per entry read, 64 MiB nested archive, 64 MiB zstd output, 5,000 entries. Hostile names, symlinks, duplicates, bombs, truncated files and deep nesting are tested.
- Vendored libarchive.js 2.0.2 (libarchive 3.7.2 as wasm) and fzstd 0.1.1; reviewed in `documentation/Dependency-Review.md`.

### Fixed
- A tar entry named `__proto__` no longer changes the prototype of the entry table.

## [Unreleased] - 2026-11-08 (TIFF, PSD, ICNS, fonts and draw.io)

### Added
- TIFF (`.tif`, `.tiff`): multi-page switcher, details with the TIFF tags, 8 and 16 bit, grey, RGB, RGBA, palette and CMYK, uncompressed, LZW, PackBits, Deflate, JPEG and CCITT. Unsupported compressions and BigTIFF give a message. Decoding runs in a Worker with a 60 second limit and a 100 megapixel cap.
- PSD (`.psd`): merged image, size and colour mode, and a read-only layer list (name, visibility, blend mode, opacity). 50 megapixel cap.
- ICNS (`.icns`): own parser, largest decodable icon, size picker, PNG, raw RGB with mask and ARGB icons; JPEG 2000 icons are explained.
- Fonts (`.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc`): specimen with size, weight and variable-axis sliders, windowed glyph grid, character map with code point details, names, licence, metrics, scripts and OpenType features. WOFF2 and TTC are drawn by the browser; their details are limited to the container header.
- Draw.io (`.drawio`, `.dio`, `.drawio.xml`): own offline renderer for the common shapes, plain and compressed files, page tabs, zoom, pan, search, a list of approximated styles, and Export SVG through the host (`exportFile` now accepts `svg`).
- Vendored utif2 4.1.0, ag-psd 34.1.0 (reader only), opentype.js 2.0.0 and fflate 0.8.3 (all MIT, all lazy-loaded); reviewed in `documentation/Dependency-Review.md`.
- Shell hook `detectText` so an XML text format can claim a plain text file by content.
- Hostile samples and tests for each family: a TIFF claiming 100000 x 100000 pixels and a looping directory chain, PSD headers of 300000 x 300000 and 900 megapixels, a damaged ICNS chunk table, a truncated font and one claiming 65535 glyphs, a draw.io file with entity expansion and one with a 1 GB deflate stream.

## [Unreleased] - 2026-11-08 (Word editing in place)

### Changed
- Saving a Word file no longer rebuilds it from the visible HTML. The original package is kept: only `word/document.xml` is rewritten (only the paragraphs you changed), every other part keeps its exact bytes, and a save with no edit writes the original file. Headers, footers, comments, footnotes, styles, numbering and pictures survive.
- Word is no longer in the lossy-save list, so the "Save over the original?" prompt now appears for Excel only (`confirmLossySave`). The decision rests on byte-for-byte tests: `test/docxZip.test.js`, `test/docxModel.test.js`, `test/e2e/word-edit.e2e.mjs`.
- The Word toolbar writes real run properties (bold, italic, underline, strikethrough, font, size, colour) and paragraph alignment. Bullet and numbered lists and highlight colour are disabled with an explanation.

### Added
- `docxModel.js` (paragraph model and XML patcher), `docxZip.js` (single-part replacement in a zip), read-only marking of fields, tracked changes, comments, footnotes, hyperlinks, content controls, equations, text boxes, headers and footers while editing.
- Undo and redo for Word typing, Enter and formatting.

### Removed
- html-docx-js (and its MANIFEST and audit entries).

## [Unreleased] - 2026-11-08 (columnar data)

### Added
- Read-only viewer for Apache Parquet (`.parquet`), Arrow IPC and Feather version 2 (`.arrow`, `.feather`, `.arrows`) and Avro (`.avro`). Schema panel, windowed grid with scaled scrolling (a million rows keep about 30 rows in the page), row detail tree for nested values, exact 64-bit integers, decimals, dates, timestamps with time zone, binary, NaN and null shown apart, column visibility, go to row, copy cell and row, export of a row range to CSV or JSON through the host.
- Sorting and filtering for files up to 100,000 rows; larger files scroll and export only, and say so.
- Hostile-file limits: footer size, schema size and depth, claimed row counts, byte ranges outside the file, per-page decompression cap checked before inflating, Avro block and collection caps. Each stops with a message.
- Vendored hyparquet 1.33.0 (MIT, with the gzip, brotli, LZ4 and zstd decoders; no WebAssembly) and apache-arrow 21.2.0 (Apache-2.0, tree-shaken), reviewed in `documentation/Dependency-Review.md`. The Avro reader is written for the viewer.
- Host: `exportFile` accepts `csv` and `json`.

## [Unreleased] - 2026-11-08 (Spreadsheet virtualisation)

### Added
- Windowed spreadsheet grid: only the visible rows and columns are drawn (under 2,000 cells), for sheets up to 1,048,576 rows by 16,384 columns. A sheet taller than the browser's element-height cap uses scaled scrolling so the last row is reachable. Column widths, row heights and merged cells from the file are kept, including a merge that starts above the window.
- CSV and TSV files over 1 MiB open as a text table: decoded and indexed in slices of about 30 ms with a progress bar, one 32-bit offset per row. Saving rewrites only edited rows, byte for byte elsewhere, and keeps the byte order mark, line ending and final line break. A 1,000,000-row by 10-column file opens in about 2 seconds.
- Keyboard: Home, End, Ctrl+Home, Ctrl+End, PageUp, PageDown, Ctrl+Arrow, Shift+Arrow and Ctrl+A, with focus kept on the grid through `aria-activedescendant`. Click a column letter or row number to select it.
- Search keeps every match, highlights them, and Enter and Shift+Enter step through them (with "Match 3 of 12").
- Selection summary adds minimum and maximum, updates for every selection (mouse or keyboard) as a polite announcement, and counts big selections in slices.
- Copy, cut and paste as tab-separated text. Sort and filter of large sheets run in slices with progress.
- New modules `sheetWindow.js` (windowing maths) and `sheetText.js` (large text tables, time slicing). New end-to-end test `sheet-virtual.e2e.mjs` and unit tests.

### Changed
- The grid is built from `div` elements with grid roles instead of a `table`. The "Show more rows" paging is gone.
- Arrow keys no longer move the cell while a toolbar field (filter, font size) has focus.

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
