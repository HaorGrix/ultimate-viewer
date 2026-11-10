# Table converters

The Convert button turns tables into other table formats. Every result goes through the loss dialog (which lists exactly what changes) and then the editor's Save dialog. Nothing is written silently and nothing uses the network. The code is in `src/webview/engines/convert/`: `tableConvert.js` (the menu and the converters, joins the menu through `window.UVConvertGroups`), `tableModel.js` (text readers and writers), `tableSources.js` (readers per file type), `tableSqlite.js` (SQLite, SQL dump, GeoPackage), `tableSchema.js` (JSON Schema).

## What converts to what

| Source | Targets |
|---|---|
| Parquet (.parquet, .parq, .pq), Arrow and Feather (.arrow, .feather, .arrows), Avro, Excel (.xlsx, .xlsm, .xls), ODS (first sheet), JSON Lines (.jsonl, .ndjson), JSON (a list at the top), CSV, TSV | CSV (comma, UTF-8), CSV with BOM, TSV, JSON (list of objects), JSON Lines, SQL, Markdown table, HTML table, JSON Schema |
| CSV and TSV only | also CSV with semicolons, with or without BOM |
| CSV, TSV, JSON, JSON Lines | also Excel (.xlsx) and OpenDocument spreadsheet (.ods) |
| SQLite (.sqlite, .sqlite3, .db, .db3, .s3db, .sl3) | one set of items per table (up to 50): CSV, JSON, JSON Lines, SQL; plus a whole-database SQL dump |
| GeoPackage (.gpkg) | the SQLite items, plus GeoJSON for each feature table; geometry is written as WKT in CSV and as a GeoJSON geometry in JSON |

The item for a SQLite table can be listed without loading the database engine: a small reader follows the catalogue pages of the file (page, depth and record limits) and the menu is built from that. The rows are read by sql.js (the engine of the SQLite viewer) only when you choose an item, using fixed SELECT statements on real tables with `query_only` on and `trusted_schema` off. Virtual tables are skipped.

ORC is not offered here: no bundled reader decodes ORC rows. The statistics converter already refuses it with a plain sentence.

## Reading rules

- Text is decoded from the byte order mark (UTF-8, UTF-16 LE or BE), from the NUL pattern of UTF-16 without a mark, then as strict UTF-8, else as Windows-1252 (which includes Latin-1) with a warning. UTF-32 is refused. The CSV delimiter (comma, semicolon, tab, pipe) is detected from the first line.
- CSV text has no types. A column becomes numbers or true/false only when every filled cell looks like one; leading zeros, `-0`, exponents and decimals with more than 15 digits stay text. Empty cells become null. Duplicate or empty header names get unique names. Ragged rows are padded.
- JSON is read by a strict reader of its own: objects keep key order, keys such as `__proto__` are plain keys, integers beyond 2^53 stay exact until written. Depth is capped at 64.
- Spreadsheets: the first sheet only, first row is the header, formulas become their saved values, merged cells keep the top-left value.
- Parquet, Arrow and Avro use the data viewer's readers and limits.

## Limits

| Limit | Value |
|---|---|
| Input size (text and spreadsheets) | 64 MB |
| Rows read from CSV, TSV, JSON, JSON Lines, spreadsheets | 1,000,000 |
| Rows read from Parquet, Arrow, Avro, SQLite tables | 100,000 (the data viewer's export limit) |
| Rows written to a spreadsheet | 100,000 |
| Columns | 2,000 |
| Text output | 64 MB (SQL: 50 MB) |
| SQLite file | 200 MB |
| Spreadsheet cell text | 32,767 characters |

A cut table says "Only the first N of M rows are written". The whole-database dump stops at 50 MB and names the table it stopped in; indexes, views and triggers are then missing.

## What the warnings cover

- JSON and JSON Lines: integers beyond 2^53 become strings, NaN and infinity become strings, dates become ISO 8601 text, binary becomes hexadecimal, decimals become text.
- CSV, TSV, Markdown, HTML: column types are lost, null becomes empty, nested values become JSON text. Text that starts with `=`, `+`, `-` (not followed by a digit), `@`, a tab or a carriage return gets a leading apostrophe so a spreadsheet does not run it as a formula. TSV replaces tabs and line breaks inside cells with spaces. Markdown escapes its special characters; HTML escapes `& < > " '` and carries no script.
- SQL: types are guessed (INTEGER, REAL, TEXT, BLOB), the table is named `data`, no keys or constraints; strings are escaped literals, blobs are `X'..'`, NaN becomes NULL. A SQLite table or dump keeps the file's own CREATE statements; settings such as `user_version`, virtual tables and AUTOINCREMENT counters are not written.
- XLSX and ODS: one sheet of plain cells, no formatting; strings are always stored as text (never as formulas); integers beyond 2^53 become text.
- GeoJSON: the spatial reference name and code are shown; coordinates are not reprojected, so a table that is not in WGS 84 says so. Z values are kept, M values are dropped, curve geometry types are not supported, unreadable geometry becomes null and is counted.
- JSON Schema (draft 2020-12): types, nullability, `date` and `date-time` formats, an enum when a column has fewer than 20 different values that repeat at least twice each on average, and `required` for columns that are never null or missing. It describes the rows that were read.

## Tests

`test/convert/tableConvert.test.js` (round trips for every target, hostile input, SQLite and GeoPackage built in the test) and `test/e2e/convert-tables.e2e.mjs` (menu, loss dialog, Save request).

## Notes for maintainers

`convertExtras.js` now passes the open file's bytes to `targetsFor(ext, bytes)` as a second argument so a group can list items from the content. Existing groups ignore it.
