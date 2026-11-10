# Small formats (misc engine)

One viewer pane (`misc-viewer`) draws the result of a small parser for each of 17 formats. Each parser is a pure module in `src/webview/engines/misc/` that returns a plain model: a title, a list of label and value rows, notes, filterable tables and optionally the start of the source text. `miscView.js` draws the model and registers one entry per format in the viewer registry. Everything from the file is inserted as text. Nothing is fetched, opened, launched or executed: addresses, trackers, links and shortcut targets are shown as text only.

## What opens

| Extension | What it is | What is shown | Not decoded |
|---|---|---|---|
| sst | LevelDB table | Footer, index and metaindex blocks, data block count, entry count, smallest and largest key, put and delete counts, a key table (stored and Snappy blocks) | Values, block checksums. A RocksDB table is recognised and only named |
| db-wal | SQLite write-ahead log | Header, page size, salts, every frame with its salt and checksum result, commits, pages changed | Page contents |
| db-shm | SQLite shared-memory index | Both header copies, change counter, page size, last valid frame, read marks, backfill | Hash tables |
| pfb | Type 1 font | Segments, font dictionary (name, bounding box and so on), glyph names from the encrypted private part. A bare CFF font or a text (PFA) font saved under this name is recognised | Glyph outlines |
| afm | Font metrics | Header keys, character metrics table (code, name, width, box) | Kerning pairs (counted) |
| eot | Embedded OpenType | Header, flags, the four names. If the font data is stored uncompressed (or only XOR-encrypted) it is extracted and shown by the font viewer, with the header in a collapsed block | MicroType Express compressed data (named, not decoded) |
| icc | Colour profile | Header (version, class, spaces, intent, illuminant, profile ID), tag table with decoded descriptions, copyright and XYZ tags | Colour tables and curves |
| bcmap | PDF.js binary CMap | Writing mode, comments, used CMap, code space ranges and every mapping, cross-checked on all 168 CMaps bundled with the PDF library | The map name (it is the file name) |
| dia | clang serialized diagnostics | Version, diagnostics with severity, file, line, column, category and message (best effort) | Fix-its and source ranges (counted) |
| ani | Animated cursor | Header, frames with size and hotspot, playback steps with rates in jiffies (1/60 s) and milliseconds | Frame pixels |
| tiktoken | Tokenizer rank table | Token count, rank range, longest token, token table with text and bytes | Special tokens (not stored in the file) |
| gcode | G-code | Slicer name, print time and filament notes only when the file comments state them, moves, layers by height, printed area, extruded length, temperatures, layer table, source start | Print time is never estimated |
| torrent | BitTorrent file | Name, files, sizes, piece count, trackers, web seeds, creator, dates, info hash, magnet link as text | Piece hashes |
| lnk | Windows shortcut | Target, relative path, arguments, working directory, icon, description, window mode, hot key, times, attributes | The binary item list (named when it is the only target) |
| url | Internet shortcut | Address as text, every field, a warning for script schemes, source | |
| atom, rss | Feed | Feed title, link, dates, entries with date, author and link, source start | Images, enclosures (never loaded) |
| jfif | A JPEG | Opens in the image viewer (extension added to the image routes) | |

## Routing

The registry entries claim by extension only (`detect` for binary content and `detectText` for text content), so a file is never claimed by guesswork. The types that were text files before (url, atom, rss, gcode) were removed from the text engine lists (`textTypes.js`, `TEXT_ENGINE_EXTENSIONS`, the `ultimateViewer.text` selector); the user can still pick "Open as Text" or the normal text editor. Every extension is in the `ultimateViewer.preview` selector, in `takeoverRules.ts` (binary types in `BINARY_VIEWER_EXTENSIONS`, text types in `TEXT_VIEWER_EXTENSIONS`), in `typeOptOut.ts` (family "Small formats", and jfif under images) and in the title-bar rule written by `scripts/sync-switch-when.mjs`. The `extract` core and the agent tools do not read these types.

## Limits and safety

- Tables keep at most 20,000 rows; the view shows 500 at a time with a filter box and "Show more rows", and states the real total.
- LevelDB: at most 200,000 data blocks and 5 million entries; a Snappy block may not claim more than 64 MB. WAL: frames are walked one at a time and the walk stops at the first frame that fails, as SQLite does. CMap: 2 million entries. Diagnostics: 500,000 records, 8 levels of blocks. Bencode: 24 levels deep, 2 million items. Glyph names: 65,535. Feeds: 5,000 entries and the XML reader's node and depth caps. ICC: 1,000 tags. G-code and tiktoken: 20 million lines.
- A read past the end of a file stops that parser with "The file ends before the structure it describes is complete." A damaged file shows a clear message in the same pane (it does not fall back to a blank page).
- No eval, no network, no native code, no new libraries. A small SHA-1 is included for the torrent info hash.

## Tests

`test/misc.test.js` and `test/miscDocs.test.js` (parsers, hostile and truncated input, registration against package.json) and `test/e2e/misc-formats.e2e.mjs` (browser: opening, filtering, damaged files, EOT hand-off to the font viewer, axe in two themes). Fixtures: `test/fixtures/misc/` holds a real SQLite log and index; all other fixtures are built inside the tests.
