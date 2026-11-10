# Data editor

Edits table values in a copy. It is off unless the setting `ultimateViewer.allowEditing` is on, and it never writes over the file you opened: the result goes through the editor's Save dialog as a new file.

## What opens it
An Edit table button joins the toolbar of the columnar data viewer (parquet, parq, pq, arrow, feather, arrows, avro, jsonl, ndjson) and sits above the Data tab of the statistics viewer (dta, sav, rds, orc). It works only where the existing reader holds the table within its caps.

## What you can do
- Change a cell. The value is checked against the column type: whole numbers (no larger than 9007199254740991), decimal numbers (no NaN or Infinity), true or false (also yes, no, 1, 0), and text. An empty number or true or false cell means a missing value; an empty text cell is an empty string. Dates, times, binary, lists and records are shown but are read only.
- Add a row (after the last picked row, or at the end) and delete the picked rows.
- Rename a column (not empty, up to 200 characters, no control characters, unique) and delete a column (the last column cannot be deleted).
- Undo steps back one change at a time; Reset undoes everything.
- Save as a new file lists every change in a confirmation first. Nothing is sent before you confirm.

## What is saved
| Opened file | Saved as |
|---|---|
| jsonl, ndjson | JSON Lines, same format |
| parquet, parq, pq, arrow, feather, arrows, avro, orc, dta, sav, rds | CSV or JSON Lines. The panel and the confirmation say: the original binary format is not rewritten. Column types, value labels and file metadata are not kept. |

No parquet or arrow writer is vendored, and none was added. The copy is named `name-edited.csv` (or `.jsonl`). CSV cells that start with `=`, `+`, `-` or `@` are written as they are, so a spreadsheet may treat them as formulas; check before opening a copy from an untrusted file in a spreadsheet.

## Limits
The edit window is the first 100,000 rows and at most 2,000 columns. If the file has more rows, the panel says how many are not in the copy. A cell is at most 100,000 characters. The output is capped at 512 MB of text. The grid shows 50 rows and 12 columns at a time. Integers bigger than 9007199254740991 in untouched cells are written as text so no digit is lost.

## JSON arrays
`tableFromJson` in the core turns a JSON file that is an array of flat objects into a table (nested values, mixed-type columns and arrays of other things are refused or read only). The viewer has no JSON grid mode yet, so there is no button for it; the logic and its tests are ready for that mode, and a JSON save would write an array of objects.

## Where the code is
- `src/webview/engines/editorsData/tableEditCore.js`: type checks, edit operations, undo, writers (pure, tested in `test/tableEdit.test.js`).
- `src/webview/engines/editorsData/tableEditUi.js`: the panel, wired from `dataView.js` and `engines/statdb/statView.js`. Styles are in `engines/editors2/editorsEdit.css`.
- `src/formats.ts` (`COPY_EDIT_EXTENSIONS`): the host sends `copyEditing` for these types.
- Tests: `test/e2e/editors-data.e2e.mjs` (jsonl and parquet, 320 px included).

## Not verified
The statistics viewer wiring (dta, sav, rds, orc) has no browser test of its own; the existing statdb e2e still passes. The Save dialog is covered only by the page tests. No Bengali strings were added.
