# Columnar data: Parquet, Arrow, Feather and Avro

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

Columnar data files store a table with its columns kept together. Five extensions open in one data viewer (id data, pane data-viewer): `.parquet`, `.arrow`, `.feather`, `.arrows` and `.avro` (see src/webview/dataView.js). The viewer is read only. Nothing is saved.

## Detection {#detection}

The content decides (see src/webview/dataFormat.js `sniffData`): `PAR1` (or `PARE` for an encrypted Parquet file) at the start is Parquet; `ARROW1` is Arrow (the IPC file format, which is also Feather version 2); `Obj` followed by byte 1 is Avro; four `FF` bytes at the start of a file with the extension `.arrows` is an Arrow stream. If the content is not recognised the extension still decides ("parquet", "arrow" for `.arrow`, `.feather`, `.arrows`, and "avro"), so a file with a wrong or damaged start gets a clear message from the data viewer instead of an anonymous preview.

## What you see {#view}

A table that reads only the rows near the window: a million rows or hundreds of millions cost the same memory as ten. Scrolling is scaled when the table is taller than 10 million pixels. Rows are 26 pixels high; columns 170 pixels wide.

### Toolbar (role toolbar, label "Data table toolbar")

| Control | Id | What it does |
|---|---|---|
| Summary | | "{rows} rows, {cols} columns" (numbers with thousands separators). |
| Schema | dv-schema panel | Opens a side panel "Schema and file details" (aria-expanded): file facts, column table, metadata, groups. |
| Columns | dv-columns-menu | A menu group "Visible columns" with a checkbox per column, plus the buttons "Show all" and "First 64". Announces "N columns shown". |
| Go to row | | A number box (label "Go to row") and the button Go, or Enter. A wrong number says "Enter a row number from 1 to N". |
| Rows to export | | A text box ("Rows to export, for example 1-1000", placeholder "Rows 1-1000") that takes one row number (`7`) or one range (`1-1000`, also `1:1000`). A range cannot start after the last row. |
| Export CSV, Export JSON | | Save the chosen rows (all visible columns) through the host's Save dialog. At most 100,000 rows per export: "Export at most 100,000 rows at a time." Failure: "Export failed: {message}". |
| Copy row | | Copies the active row as JSON. |
| Filter all rows | | A search box, shown only when the table is small enough to sort (below); label "Filter all N rows". |

### The grid

An accessible grid named "Data table" (aria-readonly, aria-rowcount, aria-colcount, aria-selected on the active cell, a polite status line). The first column is the row number, then the first 64 columns by default ("Showing the first 64 of N columns. Use Columns to choose others."). Cells show at most 160 characters; a cut cell has the tooltip "N characters. Press Enter to read all of it." Null values show the word "null". Parquet and Arrow dates, times and timestamps, decimals, nested lists, maps and structs are formatted as text; very large integers are shown exactly.

| Key | What it does |
|---|---|
| Arrow keys | Move the active cell. |
| Page Up, Page Down | One screen. |
| Home, End | First and last column of the row. |
| Ctrl+Home, Ctrl+End (Cmd on Mac) | First and last row. |
| Enter, or a double-click or a click on a cut cell | Opens the row details. |
| Escape | Closes the row details. |
| Ctrl+C (Cmd+C) | Copies the active cell's value. "Value copied". |
| Click a column title | Sorts by it (ascending, then descending, then off); announces "Sorted by {name}, ascending" or "Sort cleared". Only for small tables. |

### Sorting and filtering

They need every row in memory, so they exist only up to 100,000 rows and 4,000,000 cells. Larger files say: "Sorting and filtering are off for files over 100,000 rows or 4,000,000 cells: they would need every row in memory." Smaller ones say "Click a column title to sort. Sorting and filtering read every row, so they are available only up to 100,000 rows." While reading: "Reading every row for sorting...". Result: "N rows match" and the status "Rows 1 to 40 of 300 (filtered from 1,000)".

### Row details panel

"Row N" (aside "Row details") with a tree: lists, maps and structs open with arrows; up to 500 items per level and 24 levels deep ("N more not shown"). Each value has a Copy button ("Copy value of {name}"). Strings are cut at 2,000 characters with "Show all (N characters)"; beyond 1,048,576 characters they stay cut: "Cut at 1,048,576 characters." There is a Copy row button and Close.

### The schema panel

File facts (format, rows, compression, row groups and so on), the schema table (Name, Type, Nullable, Note; cut at 5,000 entries: "Schema list cut at 5,000 entries."), the key-value metadata (200 entries, values cut at 400 characters) and the groups: "Row groups" (Parquet) or "Record batches" (Arrow), with index, rows, size, compressed size and compression; "Only the first 200 are listed."

## Formats and codecs {#codecs}

| Format | Reader | Supported |
|---|---|---|
| Parquet | hyparquet, loaded on first use | Compression: uncompressed, SNAPPY, GZIP, BROTLI, ZSTD, LZ4 and LZ4_RAW, each with a limit on the unpacked size. Encrypted files (`PARE`): "This Parquet file uses encryption, which the viewer does not support." |
| Arrow, Feather v2, Arrow stream | apache-arrow, loaded on first use | IPC files and streams. A file whose end is cut shows only the complete blocks: "This file is cut short. Only the complete blocks are shown." |
| Avro | The viewer's own reader | Codecs null, deflate and snappy (snappy with its CRC checked). Any other: "This Avro file is compressed with \"{codec}\", which the viewer does not support. Supported: null, deflate, snappy." |

(see src/webview/dataSources.js, avroReader.js).

## Limits and safety {#limits}

| Limit | Value |
|---|---|
| File size | `maxFileSizeMB` (100 MB by default): a larger file does not load. These extensions are not streamed. Raise the setting to open larger files. |
| Parquet footer | 16 MB |
| One decompressed Parquet page or Avro block | 64 MB, checked against the size the file claims before anything is inflated |
| Schema | 50,000 elements, 32 levels deep, 20,000 columns |
| Row groups | 2,000,000; Arrow record batches 1,000,000; Avro blocks 4,000,000 |
| Rows a file may claim | 10 billion; more is refused as damaged or hostile |
| Cells decoded for one row group | 12,000,000 (hide columns to read a wider group) |
| Avro | 64 levels of nesting, 2,000,000 collection items per record, 5,000,000 records per block, 1,000 header entries |
| Export | 100,000 rows |

A file that cannot be shown opens a panel (role alert) titled "This file cannot be shown" with one of these summary lines and the technical reason, then "The file was not changed. You can open it as text or with another program.":

| Summary |
|---|
| The file does not start with the marker this format requires. |
| The file is cut short or damaged. |
| The file is internally inconsistent, so it is damaged. |
| The file passes a safety limit of the viewer. |
| A compressed part claims an unsafe size once unpacked, so the file was refused. |
| The file is encrypted, which the viewer does not support. |
| The file uses a compression method the viewer does not support. |
| The file needs more memory than is available. |
| The file could not be read. |

## Other behaviour {#other}

- **Print, Go to a place, Copy link.** None (the viewer has its own Go to row box; there is no link location kind for it).
- **Ask AI.** Selected text with the row range ("data file"); a lone focused cell with Alt+Shift+A.
- **Hidden-content scan.** Not available for these files ("this kind of file has no scanner (it is binary)").
- **Review changes.** Compared as bytes (up to 16 MB each; larger by size and hash).
- **Headless extraction.** Schema, key-value metadata and the first rows for Parquet, Arrow and Avro (see src/extract/extractors/columnar.ts).
- **Remembered place.** First visible row, active row and column.
- **Languages.** English and Bengali.
- **Known limits.** Read only; nested data is shown as text and in the details tree; no charts; no SQL; no joins.

## Parquet names, JSON Lines and the data profile {#gap-a}

`.parq` and `.pq` are registered for the Parquet viewer (content `PAR1` still decides; the extension is the fallback, see src/webview/dataFormat.js).

`.jsonl` and `.ndjson` open as a table (src/webview/jsonlSource.js, kind `jsonl`, found by `detectText` because the file is text). One row per non-blank line; columns are top-level keys in first-seen order; a line that is not an object goes in a `value` column; nested values stay values. Limits: 256 MB, 1,000,000 rows, 500 columns (more keys are left out, with a note), 4,000,000 characters per line. A line that is not valid JSON is skipped and counted; the Schema panel lists the first 20 with their line number. A file where no line is valid shows an error. Numbers are doubles. The reader is read-only.

The Profile button opens a panel (src/webview/dataProfile.js, profileView.js) with type, values present, missing (count and percent), distinct (a lower bound `>= 5,000` past the cap), smallest and largest. Limits: 100,000 rows, 2,000,000 cells, 5,000 distinct values per column, 500 columns; only the shown columns are read, and the panel says how many rows it used. Date columns show their text. No histogram.
