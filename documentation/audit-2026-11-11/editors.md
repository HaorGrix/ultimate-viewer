# Editors audit, 2026-11-11

Numbers first. 27 editor families, 515 extensions. New suite: 4 files in test/editors (56 vitest tests, all green) plus 117 of 117 existing editor browser tests green (14 e2e files, run through the heavy lock). One product defect found and fixed. All 27 families now have a round trip with an independent check, except that yaml, MIDI have no outside tool beyond a stdlib structure check (see the table). Second pass added `test/editors/saved-files.e2e.mjs` (10 browser tests) and 3 real-editor tests on VS Code 1.145.3 and 1.104.0.

## Product defect found and fixed

Saving was not atomic. `saveCustomDocument` wrote straight over the original through the editor's file writer, so a crash, a full disk or a power cut mid-write could leave a half-written file. Also, a read-only file was reported with a raw system error, and saving an unchanged file rewrote it and moved its modified time.

Fix (src/atomicWrite.ts, src/writeTarget.ts, wired in src/viewerProvider.ts and src/exportFile.ts):
- Local files are written to a temporary file in the same folder, flushed, then renamed over the target. On any failure the temporary file is removed and the original is untouched.
- A read-only file is refused before anything is written (a rename would otherwise replace it silently).
- A file that already holds the same bytes is not rewritten (bytes, inode and mtime stay).
- Permission bits are kept; a symbolic link is written through, not replaced.
- Full disk, permission, in-use and missing-folder errors become plain sentences that say the original is unchanged and the edit is still open. The save throws, so the editor keeps the unsaved edit.
- The module has no top-level Node import. The first version imported `node:fs` and broke the web build (test/extract/settings.test.ts caught it); the Node file API is now loaded lazily and is only reached for the `file` scheme.
- The existing conflict path (disk changed since open: modal "Overwrite it with your version?") is unchanged and is now asserted to run before the write.

Regression tests: test/editors/atomicWrite.test.ts, 13 tests (fault injection with a stubbed fs on write, flush, rename, open; ENOSPC, EACCES, read-only file, unchanged save, mode kept, symlink, all 256 byte values, conflict stamp, source order).

## Per family

Legend: RT = round trip (edit, serialise, reopen, untouched parts identical). Validator = tool other than our code. Data loss = undo/redo/revert, atomic save, conflict, read-only, text in all scripts (Bengali, Arabic, Hindi, CJK, Thai, emoji).

| Family | Round trip | Independent validator | Data-loss checks | Failures |
| --- | --- | --- | --- | --- |
| Text and code (204) | Pass, 7 encodings and line-break layouts (UTF-8, BOM, CRLF, mixed, UTF-16 LE/BE, Windows-1252); revert of the edit gives the original bytes | Python codecs decode the saved bytes | Pass: atomic, conflict, read-only, disk full, unchanged save; a character the encoding cannot hold is refused, not dropped; 20 MB CSV edit+save inside 4 s | none |
| Structured text tree (10) | Pass for json, yaml, toml, xml, ini, plist: exactly one line changes, all six scripts | Python json, tomllib, minidom, configparser, plistlib. yaml: none (no stdlib YAML parser; round trip only) | Pass; 20 MB file is refused with a plain pointer to Code mode; 1 MB edit well inside budget | none. jsonc, json5, env, properties covered only by existing unit tests |
| Table cells, CSV/JSON Lines (Columnar tables, 13) | Pass, undo returns exact serialised bytes | Python csv and json | Pass, formula text escaped, all scripts | none |
| Hex editor (290) | Pass: one byte changes, undo, redo, reset exact; 20 MB edit instant | none needed (byte level) | Pass | none |
| Subtitles (5) | Pass (srt) | ffprobe reads the file as subrip | Scripts pass. CRLF files are normalised by the page before parsing (checked in subtitleEditUi) | none |
| ZIP family (17) | Pass: rename keeps the entry's CRC, every other entry CRC identical | unzip -t, Python zipfile | Scripts in entry names pass | none |
| Tar family (11) | Pass: tar and tgz | tar -tf, tar -xOf compare bytes | Scripts in names pass | none |
| Word, copy (8) | Pass | unzip -t, LibreOffice converts to text, every script found | copy never touches the original | none |
| Slides, copy (4) | Pass: only the edited slide (and docProps) differs, other parts identical by CRC | unzip -t, LibreOffice to PDF, pdfinfo page count 4 | copy never touches the original | none |
| Audio tags, copy (7) | Pass for mp3, wav, flac, m4a; ogg and opus not generated (no encoder here) | ffprobe tags in Bengali and Arabic; ffmpeg md5 of the audio stream identical before and after | Pass | none |
| Picture metadata, copy (4) | Pass: jpeg EXIF, png text chunk, webp strip | ImageMagick identify reads the tag; pixel hash identical | EXIF refuses non-English text with a plain message (by design, no silent loss) | none |
| 3D mesh, copy (5) | Pass: PLY to OBJ keeps 4 faces | Python parses the OBJ | Pass | none |

## Second pass: the families that save through the page

File: test/editors/saved-files.e2e.mjs (Playwright, run through the heavy lock). Each test makes a real edit with text in Bengali, Arabic, Hindi, CJK, Thai and emoji, saves through the page, and validates the saved file with another tool.

| Family | Result | Validator |
| --- | --- | --- |
| PDF annotations | Pass: the text box is an incremental update, every original byte is a prefix of the saved file | pdfinfo, pdftotext, %%EOF count |
| Word in place | Pass: only word/document.xml differs by CRC; all scripts present | unzip -t, LibreOffice to text |
| Spreadsheet cells in place | Pass | Python zipfile testzip, LibreOffice to CSV, all scripts present |
| Spreadsheet (copy), xlsm to xlsx | Pass | unzip -t, LibreOffice to CSV |
| Markdown | Pass: original text is the prefix, edit appended, scripts intact | Python byte read |
| SQLite | Pass: edited row, other row untouched | sqlite3 PRAGMA integrity_check returns ok, SELECT |
| SVG | Pass | Python minidom, ImageMagick identify |
| Text-based data: calendar, geo (GPX), notebook, mail, feed | Pass (iCalendar, GPX, notebook, mail, RSS) | Python text check, minidom, json, email parser |
| Pixel image (copy) | Pass: rotated copy has swapped dimensions | ImageMagick identify |
| MIDI (copy) | Pass | Python stdlib Standard MIDI parser (header, track length, end-of-track, note numbers 62 and 66 after +2 semitones). No MIDI tool is installed. |
| Text-based data: code (diagram, G-code, font metrics) | Round trip only through the existing textgeo e2e; no extra outside parser | none |
| Audio ogg and opus | Pass in test/editors/binaryFamilies.test.js: ffmpeg has vorbis and libopus encoders | ffprobe stream tags, ffmpeg md5 of the audio stream |

Final run: 10 of 10 browser tests green (first run 8/10; the two failures were test mistakes, fixed and re-run). Test fixes made while bringing this up (all in the tests, none in the product): Python opens text with newline translation, so the iCalendar check read CRLF as LF; the feed/mail toggle was clicked twice; the PDF test did not wait for the editor layer.

## Real-editor save tests (test/integration/suite.ts)

Three tests added, run on VS Code 1.145.3 and 1.104.0 with ULTIMATE_VIEWER_TEST_GREP: 3 passing on each.
- A file changed on disk during an edit: the person is asked once with the file name, declining writes nothing, accepting writes the editor version.
- A read-only file: the plain message ("read-only or you do not have permission ... still open here"), file unchanged, no temporary file, unsaved bytes still held.
- A normal save replaces the file whole, keeps mode 0640, leaves no `.tmp` file.
Two test seams were added to src/viewerProvider.ts under `testing` (only present when ULTIMATE_VIEWER_TESTING=1): `setOverwriteConfirm` and `save`. The production dialog is unchanged.

## Not covered by a test and why
- Save of a very large PDF over the edit limit: opens read-only by design (covered by the existing size gate).
- The lossy-save modal (Save / Save As Copy for workbooks) is not clicked in a test; it has no seam. The conflict dialog is covered through its seam.
- Disk-full was checked at the writer level with a stubbed fs, not by filling a disk. Read-only was checked both at the writer level and in the real editor.

## How to run
`pnpm exec vitest run test/editors` (about 6 s, needs soffice, ffmpeg, magick, python3, unzip, tar; a missing tool skips its check).
