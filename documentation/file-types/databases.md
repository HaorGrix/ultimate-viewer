# Databases: SQLite

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

## SQLite database (.db, .sqlite, .sqlite3, .db3, .s3db, .sl3) {#sqlite}

**Detection.** Six extensions select the main editor (see src/webview/sqliteView.js, `EXTENSIONS`). The content decides: the first 16 bytes must be `SQLite format 3` followed by a zero byte, so a renamed database also opens correctly through "Open With" (the viewer asks every registered viewer to recognise binary content). A file with one of the six extensions that does not start with that header is not drawn as a database. It lands on the preview page (no byte preview) with: "This file with a database extension does not start with the SQLite header. It may be encrypted (for example with SQLCipher), a different kind of database, or damaged." An empty file is not treated that way (see src/webview/protection.js).

**What you see.** The database is opened by sql.js (SQLite compiled to WebAssembly) inside a worker made from a blob. A hostile query can therefore be stopped by ending the worker and the page never freezes (see src/webview/sqliteView.js). The database is opened with `PRAGMA query_only = ON`, so nothing can be written to it, and nothing is ever saved. The viewer has three areas.

### Object list (left side)

| Control | Id | What it does |
|---|---|---|
| Search objects | sq-object-filter | Filters the list by name as you type. Label "Objects". |
| Lists "Tables", "Views", "Indexes" | | Each object is a button (aria-current marks the selected one). Internal `sqlite_` tables are hidden. Row counts of the first 200 tables are filled in one by one in the background and stop at 1,000,000, shown as "1,000,000+". |

The list shows at most 1,000 objects at once ("Showing the first N objects. Type to search."), and at most 5,000 are read from the database. Empty states: "This database has no tables.", "No objects match." The side list is a navigation landmark named "Database objects". Announced after opening: "N objects".

### Tabs: Data, Schema, SQL

A tab list named "Views of the database" with Left, Right, Home and End moving between the three tabs (one tab stop).

**Data tab.**

| Control | Id | What it does |
|---|---|---|
| Filter | sq-filter | Searches all columns of the table (up to 100 columns are used) for the typed text. It applies 350 ms after you stop typing, or at once on Enter. |
| Previous page, Next page | sq-prev, sq-next | Pages of rows; page numbers are not shown, only the range "Rows 1 to 100 of 12,345" (the total is exact up to 1,000,000). |
| Rows per page | sq-page-size | 50, 100 (default) or 250. |
| Export CSV | sq-export-data | Exports the table (with the current filter and sort) as CSV through the host's Save dialog: at most 100,000 rows and 32 MB. Announces "Building the CSV file...", "Choose where to save {name}", "The file holds the first N rows." and, after saving, "Saved {name}" or "Export cancelled." |
| The grid | | An accessible grid named "Table rows". Click a column title, or press Space or Enter on it, to sort (the click on a body cell opens the cell panel instead): first ascending, then descending, then no sort ("Sorted by {name}, ascending" / "Sorting cleared"). At most 200 columns are shown ("Showing the first N of M columns. Use the SQL tab to see the rest."). |
| Cell detail | sq-detail | Clicking a cell, or pressing Enter on it, opens a panel "Row {row}, column {name}" with the full value, a Copy cell button (sq-copy-cell), a Copy row button (sq-copy-row) and Close (sq-detail-close). Escape closes it and returns to the grid. |

Grid keys: arrows, Home, End (Ctrl+Home and Ctrl+End for first and last row and column), Page Up, Page Down, Enter opens a cell, Space or Enter on a header sorts, Ctrl+C copies the cell, Ctrl+Shift+C copies the row (aria-keyshortcuts says so). Announcements: "Cell copied", "Row copied", "Could not copy".

Value display: text over 200 characters is shortened in the grid; the detail panel shows up to 20,000 characters ("Showing the first N of M characters."). A BLOB shows "BLOB, N bytes" with the image type when recognised; a PNG, JPEG, GIF, WebP or BMP BLOB up to 1 MB is drawn ("Image stored in {column}"; larger: "The image is larger than 1 MB, so it is not drawn."), and every BLOB gets a hex preview of its first 256 bytes ("Showing the first 256 bytes.").

**Schema tab.** For the selected object: its type (Table, View, Index), "On table {table}." and "Unique." for an index, the stored "Definition" (the `CREATE` text, up to 100,000 characters), and tables of Columns (Name, Type, Not null, Default, Primary key), Foreign keys (Column, References, On update, On delete) and Indexes (Name, Unique, Columns). A table created automatically shows "The database keeps no definition for this object (it was created automatically)."

**SQL tab.**

| Control | Id | What it does |
|---|---|---|
| SQL statement | sq-sql | A text box (label "SQL statement"). Ctrl+Enter or Cmd+Enter runs the statement. |
| Run | sq-run | Runs it (aria-keyshortcuts Control+Enter). Shows "Running... N s". |
| Cancel | sq-cancel | Appears while a statement runs; ends the worker. "Cancelled." |
| Time limit | sq-limit | 2, 10 (default), 30 or 60 seconds. At the limit: "Stopped after N seconds. The query took too long. Add a LIMIT, or choose a longer time limit." |
| Export CSV | sq-export-sql | Exports the result (at most 100,000 rows). |
| Message | sq-sql-message | "N rows in M ms", "Showing the first N rows; the query has more." (at most 10,000 rows shown, and a 16 million character result cap). |

Only one statement is allowed, and it must be a read: `SELECT`, `WITH`, `VALUES`, `EXPLAIN` (of a SELECT, WITH or VALUES) or a PRAGMA that only reads. The allowed pragmas are table_info, table_xinfo, table_list, index_list, index_info, index_xinfo, foreign_key_list, database_list, collation_list, function_list, module_list, pragma_list, compile_options, page_count, page_size, freelist_count, schema_version, user_version, application_id, encoding, journal_mode, integrity_check, quick_check and foreign_key_check; a pragma with `=` is always refused. Refusals say: "Only one statement can run at a time.", "This viewer is read-only. {word} is not allowed." (for INSERT, UPDATE, DELETE, ATTACH, DETACH, VACUUM, DROP, CREATE, ALTER, REINDEX, ANALYZE, BEGIN, COMMIT, ROLLBACK, SAVEPOINT, RELEASE, LOAD_EXTENSION), "Only SELECT, WITH, VALUES, EXPLAIN and read-only PRAGMA statements are allowed.", "A PRAGMA cannot be set here. Only reading is allowed.", "PRAGMA {name} is not available. ...", "Type a statement first.", "The statement is longer than 100,000 characters.", and messages for unclosed comments, quotes and brackets (see src/webview/sqliteCore.js).

Messages from the engine: "The database engine stopped. Try again.", "This page cannot run the database engine."

### Limits

| Limit | Value | At the cap |
|---|---|---|
| Database file | 200 MB (the whole file is held in memory); also `maxFileSizeMB` | "This database is N MB. Databases above 200 MB are not opened, because the whole file is held in memory." |
| Opening time | 120 seconds (schema read: three times the query limit) | "Reading the database took too long." |
| Count of one table | 5 seconds, capped at 1,000,000 | Shown as "1,000,000+" |
| Result rows | 10,000 | "Showing the first N rows; the query has more." |
| Export | 100,000 rows, 32 MB | "The file holds the first N rows." |
| Grid columns | 200 | Message above |

**Print.** Not available. **Export.** CSV (two places above). **Go to a place and Copy link.** `#table=orders` and `#table=orders&row=10`; a missing table says "Could not find the table {name}."; Copy link gives the selected table. **Ask AI.** Selected cells with the table name and row range; a lone focused cell is sent when asked with Alt+Shift+A. **Hidden-content scan.** Only the header-level facts: application_id and user_version, internal tables, views and triggers in the schema list, the write-ahead logging flag. Table contents are deliberately not scanned; a `-wal` file next to the database is not read (see src/webview/hidden/sqliteScan.js). **Review changes.** Schema changes and per-table row counts ("Schema changes", "Changed tables") (see src/review/sqliteDiff.ts). **Headless extraction.** Schema, sample rows, definitions of views and triggers; statements stored in the file are not covered (see src/extract/extractors/sqlite.ts). **Languages.** English and Bengali for every label and message. **Known limits.** No editing, no multi-statement scripts, no encrypted (SQLCipher) databases, no -wal file merging, no ER diagram.

## Info tab, JSON cells, `.gpkg` and `.sdb` (added 2026-11-10)

A fourth tab, Info, shows page size, pages, size of all pages, unused pages, text encoding, user version, application ID, schema version and journal mode, and a Run integrity check button. A text cell holding a complete JSON object or array is shown formatted in the cell detail, with a toggle for the raw text. `.gpkg` (GeoPackage) and `.sdb` are registered; they open as databases because their first 16 bytes are the SQLite header. The spatial tables of a GeoPackage are shown as ordinary tables (geometry columns appear as BLOB).

