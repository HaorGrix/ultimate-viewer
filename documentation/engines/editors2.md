# Archive and image editors

Two small editors that work on a copy. Both are off unless the setting `ultimateViewer.allowEditing` is on, and neither writes over the file you opened: the result always goes through the editor's Save dialog as a new file, so nothing is saved silently.

## Archive editor
Opens for zip, jar, war, apk, vsix, whl, nupkg, xpi, ear and aar when the file is a plain zip at the top level. Epub, Office files, nested archives, tar, 7z and RAR stay read-only. An archive with a password is not editable.

| Control | What it does |
|---|---|
| Rename | Changes the name or path of the picked item. A folder moves with everything inside it. |
| Delete | Removes the picked item (a folder with its contents). |
| Add file | Opens the editor's file picker through the host (message `pickFileToAdd`), then asks for the name inside the archive. Up to 64 MB per file. |
| Reset | Reopens the original archive and forgets every change. |
| Save as new zip | Shows a confirmation that lists each change, then opens the Save dialog. The copy is named `name-edited.zip`. |

Checks: every name is made relative and refused if it is empty, absolute (leading slash, backslash or drive letter), contains `.` or `..` parts or control characters, is longer than 240 characters or already exists. The same check runs again for every entry when the new zip is written. Limits: 5,000 entries, 64 MB per entry and 512 MB in total, counted on the bytes really read, so a header that lies about its size or a compressed bomb stops the save. Links and special files stop the save. Compression method (stored or deflate) and modification dates are kept; permissions and comments are kept when present. Renamed items move to the end of the list. A jar, apk or similar archive that carries signatures no longer matches them after an edit, and the confirmation says so.

## Image editor
Opens for png, jpg, jpeg, webp, bmp and gif when the picture is loaded in the page (not streamed). An Edit button joins the image toolbar.

- Rotate left, right and 180; flip horizontally and vertically.
- Crop: drag on the picture, or type left, top, width and height. With the crop area focused, arrow keys move it by 1 pixel (10 with Shift) and Alt plus arrow keys resize it.
- Resize with an aspect lock (on by default).
- Brightness and contrast, each from -100 to 100.
- Undo and Redo (20 steps), and Reset to the original.
- Save as a new file: the same format (png, jpg, webp, bmp) or another one of those. GIF is read but cannot be written; only its first frame is edited, and the editor says so. A WebP that is animated also uses its first frame. A jpeg file is saved with the `.jpg` extension.

The editor decodes at most 50 megapixels, and a resize cannot go past that either. Saving drops metadata such as EXIF (camera, location, colour profile), and the panel says so. JPEG and BMP have no transparency, so see-through areas are flattened onto white. JPEG and WebP are written at quality 0.92.

## Where the code is
- `src/webview/engines/editors2/archiveEditCore.js`: name checks, rename, delete and add plans, budgets, the zip rebuild (pure, tested in `test/archiveEdit.test.js`).
- `src/webview/engines/editors2/archiveEditUi.js`: the controls, wired to `zipView.js`.
- `src/webview/engines/editors2/imageEditCore.js`: rectangle and resize maths, step plans, brightness and contrast, history, BMP encoder, save names (pure, tested in `test/imageEdit.test.js`).
- `src/webview/engines/editors2/imageEditUi.js`: the controls and canvas drawing, wired to `mediaView.js`.
- `src/pickFileToAdd.ts`, `src/formats.ts` (`canEditAsCopy`), `src/messages.ts` (`pickFileToAdd`, `zip` export format): the host side. The init message carries `copyEditing`.
- Tests: `test/copyEdit.test.ts` (host rules and message validation), `test/e2e/editors2.e2e.mjs` (both editors in a browser, 320 px included).

## Not verified
Run inside a real editor window: the file picker and the Save dialog are covered only by the page tests and the message tests, not by an integration test. No new theme colour pairs were added; the controls use existing tokens. No Bengali strings were added (English keys fall back).
