# Statistics and database file engine

This engine opens files from statistics packages and a few databases. It shows what the file says about itself (version, labels, variables) and the first rows of data where the format allows. The files are untrusted input: every size is bounded and nothing in a file is ever run.

## What opens

| Type | Extensions | Table of rows | Notes |
|---|---|---|---|
| Stata | `.dta` versions 114 to 119 | yes | Variable names, labels, types, formats, value labels. Date formats `%td`, `%tc`, `%tC` are shown as dates. strL (long string) cells show as "strL". |
| SPSS | `.sav` | yes | Header, variables with long names, labels, print formats, measure, value labels, weight variable. Uncompressed and bytecode compressed cases. Zlib compressed files (`.zsav`) show the dictionary only. Very long strings (over 255 bytes) show as separate segments. |
| SAS data set | `.sas7bdat` | yes | 32 and 64 bit, either byte order. Files compressed with the SAS RLE or RDC schemes show columns only. |
| SAS transport | `.xpt` versions 5 and 8 | yes | IBM floating point is converted. Version 8 long names and labels are not read. The row count is derived from the file size. |
| R | `.rds`, `.rdata`, `.rda` | yes | gzip and bzip2 are unpacked; xz is recognised and reported but not unpacked. XDR serialization only (the ASCII and native binary forms are refused with a message). Data frames (factors, dates), vectors, matrices and lists are read. Functions, environments and byte code are named and skipped, never run. |
| ORC | `.orc` | no | Footer, schema tree, stripes, user metadata. Uncompressed and zlib footers. Rows are not decoded. |
| DuckDB | `.duckdb` | no | File header and storage format version. Table names are not decoded: DuckDB keeps its catalog in a binary checkpoint. |
| Access | `.mdb`, `.accdb` | no | Jet or ACE header, format version, page size. Object names are read from the catalog pages. Object kind and hidden flags are not decoded. Encrypted files, and catalogs with compressed names, can give an empty list. |

## What you see

A title, a "File details" block, notes about anything not decoded, then tabs: Data (first rows, with value labels shown beside the value as `30 (Adult)`), Variables, and Value labels when the file has any. A file with several tables (an RData workspace) has a table picker. The grid draws only the visible cells, so thousands of variables stay responsive. The tab and table choice is remembered while the tab stays open.

## Limits

| Limit | Value |
|---|---|
| File size | 512 MB |
| Rows read | first 200 |
| Variables shown | first 5,000 |
| Value labels per variable | first 200 |
| Decompressed size (gzip, bzip2, ORC footer) | 192 MB (64 MB for an ORC footer) |
| R objects / nesting depth | 4,000,000 / 64 |
| Text in one cell, name or label | 2,000 characters |

A file that fails a limit, is cut short or is damaged shows one plain sentence. A cut file keeps whatever was read before the damage.

## Keys and settings

The grid is a focusable scroll area: arrow keys, Page Up, Page Down, Home and End scroll it. Tabs follow the usual pattern (left and right arrows, Home, End). There are no settings. The types are in the "Statistics and database files" group of "Choose File Types".

## What is not verified

The SAS, Access and R readers follow public descriptions of the formats and are tested against small files built from those descriptions, not against files written by SAS, Access or R. Real files may use features the readers do not cover (shown as a note or an error, never as wrong data in a known-good case). The sample files shipped in the sample folder are header-only generated files.

## Files

`src/webview/engines/statdb/`: `statCore.js` (limits, byte reader, helpers), one reader per family (`dtaReader.js`, `savReader.js`, `sasReader.js`, `xptReader.js`, `rReader.js`, `dbReaders.js`), `bzip2.js`, `statParse.js` (chooses the reader), `statView.js` and `statView.css` (the viewer). Tests: `test/statdb.test.js`, `test/e2e/statdb.e2e.mjs`.
