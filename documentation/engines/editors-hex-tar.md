# Hex and tar editors

Two more editors that work on a copy. Both are off unless the setting `ultimateViewer.allowEditing` is on, and neither writes over the file you opened: the result always goes through the editor's Save dialog as a new file. See `editors2.md` for the zip and image editors they sit next to.

## Hex editor
Part of the hex view (Open in hex view). An Edit button joins the toolbar. It works for any file up to 64 MB; a larger file shows the button disabled and a line saying the hex view is read-only for it. An empty file has nothing to edit.

| Control | What it does |
|---|---|
| Typing goes to | Hex digits (default) or Text. Clicking a byte in the text column switches to Text, clicking one in the hex column switches back. |
| Type a hex digit | The first digit sets the high half of the selected byte, the second the low half and moves to the next byte. Both digits are one undo step. Escape forgets a half-typed byte. |
| Type a character (Text) | Writes its ASCII code (space to tilde) and moves on. |
| Insert bytes | Asks for hex bytes (spaces, commas, colons and 0x prefixes are fine) and inserts them before the selected byte. |
| Delete selection | Removes the selected bytes. Delete does the same; Backspace removes the byte before the cursor when only one byte is selected. The file always keeps at least one byte. |
| Fill selection | Sets every selected byte to one value. |
| Paste hex | Asks for hex bytes and writes them from the selected byte, extending the file if they run past the end. Ctrl+V on the grid does the same with the clipboard. |
| Undo, Redo, Reset | Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y. 100 steps are kept; Reset returns to the original bytes. |
| Changes | A list of the kept steps with the offset at the time of the edit and the bytes before and after (long ones cut with their length). Older steps beyond 100 stay in the file but are not listed, and the list says how many. |
| Save as a new file | A confirmation lists the changes and the new size, then the Save dialog opens. The copy is named `name-edited.ext`, keeps the original extension and is sent as export format `bin`. |

Limits: one edit changes at most 16 MB; the file stays between 1 byte and 64 MB. Bad input (odd digit count, non-hex characters) is refused with a message and nothing changes. Editing clears a running search. The grid is a keyboard grid (arrow keys, Home, End, Page keys); every edit control is a native button or field, 24 px high, and the toolbar wraps down to 320 px.

Not done: modified bytes are not coloured in the grid (the change list is the record), and the data inspector shows the current bytes.

## Tar editor
Opens in the archive viewer for tar, tgz, tar.gz, txz, tar.xz, tbz, tbz2, tar.bz2, tzst and tar.zst when the viewer can read the archive at the top level. A "Edit tar archive" group appears in the archive sidebar.

| Control | What it does |
|---|---|
| Rename | Changes the name or path of the picked item; a folder moves with everything inside. Missing parent folders are created as folder entries. |
| Delete | Removes the picked item (a folder with its contents). |
| Add file | Uses the editor's file picker (message `pickFileToAdd`), then asks for the name inside the archive. Up to 64 MB per file. |
| Reset | Reopens the original archive and forgets the changes. |
| Save as new tar, Save as new tgz | A confirmation lists each change and what is lost, then the Save dialog opens. The copy is named `name-edited.tar` or `name-edited.tgz`. The gzip step uses the vendored fflate library, loaded when needed. |

Checks: the same name rules as the zip editor (relative, no `.` or `..` parts, no control characters, no existing name), run again for every entry when the tar is written. A leading `./` in stored names is removed. Names are written into a plain POSIX ustar header: up to 100 bytes, or up to 255 bytes when a `/` splits them into a prefix of at most 155 and a name of at most 100. Longer names, and link targets over 100 bytes, are refused with a message; no PAX or GNU headers are written. Limits: 5,000 entries, 64 MB per entry, 512 MB in total.

What is kept and lost: for tar, tgz and tzst (where the viewer holds the raw tar) permissions, owner ids and names, modification time and link entries are kept. PAX and GNU long-name headers are read; other PAX records (for example extended attributes) are dropped and the confirmation says so. For xz and bzip2 tarballs, read through the archive backend, permissions are not known: files are saved as 0644 and folders as 0755, and links stop the save. xz, bzip2 and zstd cannot be written, so those archives are saved as a plain tar or a gzip tar, and the confirmation says so. A tar with a device, pipe or damaged header, or one cut short, is not editable.

## Read-only types
cab, 7z, rar, iso and img archives stay read-only; no editor is offered for them.

## Where the code is
- `src/webview/engines/editors2/hexEditCore.js`: hex parsing, edit buffer, undo, change list, copy name (tested in `test/hexEdit.test.js`).
- `src/webview/engines/editors2/hexEditUi.js`: the controls, wired into `src/webview/hexView.js` through a small `editApi`.
- `src/webview/engines/editors2/tarEditCore.js`: tar reader for editing, rename, delete and add plans, the ustar writer, gzip step, notes (tested in `test/tarEdit.test.js`, including a round trip through the viewer's own tar reader and the system `tar`).
- `src/webview/engines/editors2/tarEditUi.js`: the controls, wired into `src/webview/zipView.js`.
- Host side: `src/formats.ts` (tarball extensions in `COPY_EDIT_EXTENSIONS`), `src/viewerProvider.ts` (the init message carries `hexEditing`), `src/messages.ts` (`bin` exports keep any safe original extension) and `src/exportFile.ts` (the Save dialog filter follows that extension). Tests: `test/copyEdit.test.ts`, `test/e2e/editors-hex-tar.e2e.mjs`.

## Not verified
The Save dialog and the file picker are covered by the page and message tests only, not by an integration test in a real editor window. The xz and bzip2 tar path needs the archive backend and has no browser test. No Bengali strings were added (English keys fall back).
