# Tree value editor and SQLite row editor

Both editors are off when `ultimateViewer.allowEditing` is off or the file is read-only. Neither one writes to disk by itself: a change is first reviewed and applied to the open document, and the file is written only when the person saves (Save, or the editor's own save). Both use the normal save path, so the dirty marker, backups, Save As and the "file changed on disk" check work as for any other file.

## Tree mode: editing values

Where: Tree mode of the text and code viewer (see [trees.md](trees.md)), for `.json`, `.jsonc`, `.json5`, `.geojson` and `.topojson`. Not for source maps, npm lockfiles, `.jsonl`, or a file that has a problem (the tree would show only part of it).

What you can do, on the selected row:
- Edit value: a text, number, boolean or null row. Objects and arrays are not replaced; add or delete rows inside them. A value that is cut for display (long text) must be edited in Code mode.
- Add: a key (object) or an item (array) at the end, of type text, number, boolean, null, empty object or empty array. A key that already exists is refused.
- Delete: the selected key or item, with one comma. The whole document cannot be deleted.

Checks: a number must be plain decimal JSON (no hex, `NaN` or `Infinity`, no leading zero) and is written exactly as typed, so large numbers keep every digit. A boolean is `true` or `false`. Text is written with JSON escapes. Paths are lists of keys and indexes, never evaluated, so keys such as `__proto__` are ordinary text. A key that appears twice in the same object is refused (use Code mode). The result is read again before it is offered, and a result that would be invalid is refused.

Formatting: the change is a splice of the original text at the exact place of the value. Comments, indentation, key order, single quotes, bare keys and every other byte stay as they were. Deleting a key also removes the comma and whitespace up to the next entry, so a comment sitting between two entries goes with the entry before it. Because nothing is re-serialised, JSON with comments and JSON5 lose nothing.

YAML, TOML, XML, plist and INI trees are not editable. Their readers build a display tree and cannot write the file back without losing comments and layout, so the tree shows a note and Code mode stays the lossless way to edit them.

Review: every change opens a list of the lines that would change (removed, added, a little context, at most 200 lines) and a sentence on what stays. Apply takes it into the open text (and marks the file changed); Discard drops it. One change at a time, so a row never points at a place an earlier change moved.

Limits: files up to 3,000,000 characters, 64 levels deep, 200,000 values; larger ones say so and point to Code mode.

## SQLite viewer: editing rows

Where: the Data tab, after pressing Edit in the toolbar (the button becomes View). Works for the database extensions the viewer opens (`.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3`, `.sdb`, `.gpkg`).

Which tables: a table with a row id is edited by its row id. A WITHOUT ROWID table is edited by its primary key (values must be plain text or numbers under 100,000 characters). Refused, with the reason on screen: views, virtual tables, a table whose column is named like the row id and that has no primary key, and any table that has neither a row id nor a primary key. Generated columns, binary values and text that is shown cut cannot be edited.

What you can do: Edit cell (text, number or NULL), Insert row (each column: Default, NULL, text or number; Default leaves the column out so the database default applies), Delete row. Changes are collected, not run one by one. Review and apply lists the exact statements (values shown as literals for reading). Apply runs them in one transaction in the database worker: if any statement fails, or does not change exactly one row, nothing is applied. Foreign keys are enforced during the transaction. Discard drops the collection. Pressing View, or opening another table, is refused while changes are waiting.

How it is kept safe: statements are built only in `sqliteEdit.js` from names the database itself reported, each quoted with doubled quotes, and bound parameters (`?`); no value is ever joined into the SQL text. The worker rebuilds the plan and the statements itself from the database, so a request from the page cannot carry SQL. The database stays in `query_only` mode except inside the transaction, and the SQL tab still accepts read-only statements only. After Apply the worker exports the new database bytes; the page keeps them as the current copy (also for a restarted worker), and Save writes them.

Limits: 5,000 changes per apply, 1,000,000 characters per text value, integers beyond 9,007,199,254,740,991 cannot be typed. A GeoPackage with spatial triggers may refuse a change because the engine has no spatial functions; the transaction then rolls back and the message says so.

## Files
`src/webview/engines/text/treeEdit.js` (pure edit logic and diff), `treeEditUi.js` (interface), `treeView.js` (adds `selected()`), `codeView.js` (mounts the editor). `src/webview/sqliteEdit.js` (pure plan and statements, also loaded in the worker), `sqliteEditUi.js` (interface), `sqliteWorker.js` (`editPlan`, `applyEdits`, `exportDb`, `lockState`), `sqliteView.js` (Edit and Save hooks), and `EDITABLE_EXTENSIONS` in `src/formats.ts`. Tests: `test/treeEdit.test.js`, `test/sqliteEdit.test.js`, `test/sqliteEditWorker.test.js` (unit, real sql.js), `test/e2e/tree-edit.e2e.mjs`, `test/e2e/sqlite-edit.e2e.mjs`.
