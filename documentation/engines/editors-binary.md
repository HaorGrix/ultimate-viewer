# Binary editors: more archives, rasters, MIDI and the hex list

These editors work on a copy and are off unless the setting `ultimateViewer.allowEditing` is on. The result always goes through the editor's Save dialog as a new file; the original is never changed. See `editors2.md` (zip and image editors) and `editors-hex-tar.md` (hex and tar editors) for the controls.

## Archives
- **Zip editor** now also opens cbz, kmz, ipa, appx, msix, egg and aab. The copy is a plain zip named `name-edited.zip`; rename it to the original extension. For ipa, appx, msix and aab the confirmation says that the package signature is invalidated and the package must be signed again.
- **crx** (a Chrome extension: a header with a signature, then a zip) stays read-only. The copy would be a plain zip without the header, so the editor refuses it instead of producing a file that cannot be installed.
- **gem** is a tar of `metadata.gz`, `data.tar.gz` and `checksums.yaml.gz`. It opens in the tar editor, which edits the outer tar only. The confirmation says that the checksums and any gem signature no longer match; the copy is a `.tar` to rename to `.gem`.
- **7z, rar, cab, iso, img, dmg and snap stay read-only.**

## Raster images
The image editor also opens ico, cur, icns, tif, tiff, pgm, ppm, pnm, apng, avif, heic, jxl and psd. It edits the picture the viewer already decoded and drew (the viewer's own TIFF, PSD, ICNS and PNM decoders, or the browser for ico, cur, apng and avif), so no second decoder exists. The Edit button appears once that picture has loaded.

The original format is never rewritten: the copy is saved as PNG (the default), JPEG, WebP or BMP, and the panel says so. Per type: apng edits the first frame only; psd edits the flattened composite (layers, masks and text are lost); tif edits the page shown; icns edits the size shown; ico and cur edit the image shown (a cursor loses its hot spot). Crop, resize, rotate, flip, brightness and contrast, undo and reset work as for png. Limit: 50 megapixels. heic and jxl have no picture viewer in the editor today (their details page shows only a thumbnail or file details), so the Edit button does not appear for them until a viewer draws them; the type is listed so it works as soon as one does.

## MIDI note editor
Opens on the details page of mid and midi files (standard MIDI files with beat based timing). Not offered for SMPTE timing, damaged or truncated files, or files over 16 MB, 256 tracks, 200,000 notes or 2,000,000 events: the page says why.

| Control | What it does |
|---|---|
| Table of notes | Track, start and length in ticks, pitch (number and name), velocity. Pitch, start, length and velocity are editable cells with range checks. The first 1,000 notes are listed; the other tools apply to all. |
| Transpose | Moves the selected notes (all when none are selected) by whole semitones. Drum notes (channel 10) are never moved. The whole action is refused if any note would leave 0 to 127. |
| Set tempo | One tempo for the whole piece, 20 to 400 beats per minute. Every other tempo change in the original is removed, and the confirmation says so. |
| Quantise | Moves note starts to the nearest quarter, eighth, sixteenth or thirty-second note. Refused when the file's resolution cannot be divided that far. |
| Delete selected, Undo, Redo (20 steps), Reset | As named. |
| Save as new MIDI file | A confirmation lists the changes, then the Save dialog opens. The copy is named `name-edited.mid`. |

The writer keeps the file type (0, 1 or 2) and resolution, and keeps every non-note event (program changes, controllers, lyrics, signatures, system exclusive) as the original bytes. Notes are written as note-on and note-off events without running status. A note with no note-off is ended at the end of its track and the confirmation says so.

## Hex editing availability
`HEX_EDIT_EXTENSIONS` in `src/formats.ts` is the set of binary types for which the hex view offers editing (it equals the binary takeover set, 290-plus extensions). `canHexEdit(extension, settings)` is what the host uses for the `hexEditing` flag: editing must be on, and the type must be in that set or have no registered type; types a text editor shows well (text viewer and text engine types) are not offered, because they have a real text editor. The 64 MB limit is checked at runtime by the hex editor, which shows the button disabled for a larger file. The matrix test counts the set.

## Where the code is
`src/webview/engines/editors2/midiEditCore.js` (reader, edits, writer; `test/midiEdit.test.js`), `midiEditUi.js` (hooked into `engines/media/infoView.js`), `imageEditCore.js` and `imageEditUi.js` (decoded types; hooked into `rasterView.js` and `engines/image/extraImageView.js`), `archiveEditCore.js` and `tarEditCore.js` (extension lists and notes), `src/formats.ts`, `src/messages.ts` (export format `mid`), `src/exportFile.ts`. Tests: `test/copyEdit.test.ts`, `test/e2e/editors-binary.e2e.mjs`.

## Not verified
The Save dialog is covered by the page and message tests only, not by an integration test in a real editor window. avif was not tried in a browser that decodes it, and psd, tif and icns editing was not run in a browser (they share the PPM path, which was). No Bengali strings were added.
