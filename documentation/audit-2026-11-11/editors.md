# Editors audit, 2026-11-11

Numbers first. 27 editor families, 515 extensions. New suite: 4 files in test/editors (56 vitest tests, all green) plus 117 of 117 existing editor browser tests green (14 e2e files, run through the heavy lock). One product defect found and fixed. 10 of 27 families now have an independent-tool check in the new suite; 17 do not yet (listed below, with what still has to be done).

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

## Families not yet given an independent check

These have only the existing browser tests (all green, 117/117) and unit tests. What is left for each is a Playwright round trip that saves a real sample and validates it:
- PDF annotations: validate with pdfinfo, pdftotext, and byte compare of the original prefix (incremental update). Not done.
- Word in place: soffice convert plus compare of every zip entry except word/document.xml. Not done.
- Spreadsheet cells in place and Spreadsheet copy: soffice convert to csv. Not done.
- Markdown: e2e checks CRLF; byte compare not added.
- SQLite: sqlite3 PRAGMA integrity_check on the saved database. Not done.
- SVG: Python XML parse. Not done.
- Text-based data (notebook, cal, mail, feed, geo, code): Python json/xml/email parsers. Not done.
- Pixel image, copy: magick identify on the saved file. Not done.
- MIDI: no independent tool installed; round trip only.

## Not covered by a test and why
- Save of a very large PDF over the edit limit: opens read-only by design (covered by the existing size gate).
- The conflict dialog and the modal for lossy saves need the real editor; they are covered by the integration suite, not re-run here.
- Disk-full and read-only through the real editor UI were checked at the writer level with a stubbed fs, not by filling a disk.

## How to run
`pnpm exec vitest run test/editors` (about 6 s, needs soffice, ffmpeg, magick, python3, unzip, tar; a missing tool skips its check).
