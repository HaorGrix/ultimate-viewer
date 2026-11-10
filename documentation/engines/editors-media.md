# Metadata, subtitle and SVG editors

Four editors for media files. The audio and picture editors are off unless the setting `ultimateViewer.allowEditing` is on, and they never write over the file you opened: the result goes through the editor's Save dialog as a new file after a confirmation that lists each change. The subtitle and SVG editors work on text files, so they save the file in place like other text types (also only with `allowEditing` on).

## Audio tags
A Metadata button appears under the player of mp3, wav, ogg, flac, m4a and aiff files. The file is read from the page (or fetched from its streamed address) up to 256 MB.

| Type | Where the tags live | Fields | Cover picture |
|---|---|---|---|
| mp3 | ID3v2.3 or ID3v2.4 at the start | title, artist, album, year, track, genre, comment | view, replace, remove (JPEG, PNG, GIF, WebP) |
| flac | Vorbis comments and a picture block | all seven | view, replace, remove |
| m4a | iTunes `ilst` list in `moov/udta/meta` | all seven (track as `3/12`) | view, replace, remove (JPEG, PNG) |
| ogg, opus | Vorbis comments in the header pages | all seven | not edited; an embedded picture is kept |
| wav | `LIST INFO` chunk | all seven | none |
| aiff | `NAME`, `AUTH`, `ANNO` chunks | title, artist, comment | none |

What stays the same: the audio data is copied byte for byte (tests compare it), and every tag, frame, chunk or comment the editor does not show is copied unchanged, including its flags. A field you did not change is not rewritten. An empty value removes the tag.

Details that matter:
- mp3: ID3v2.2 is not edited, and an ID3v1 block at the end of the file is left alone. A tag that says it is larger than the file, or has a frame that runs past the tag, is refused for writing (reading shows what could be read and says where it stopped). New tags are v2.3; an existing tag keeps its version. Text is written as Latin-1 or UTF-16 in v2.3 and UTF-8 in v2.4.
- flac: the metadata blocks are rewritten without padding; the audio frames follow unchanged.
- m4a: when the `moov` box changes size and the audio comes after it, every chunk offset (`stco`, `co64`) is moved by the same amount. Fragmented files are refused.
- ogg and opus: the comment header changes the number of header pages, so later pages get new sequence numbers and checksums; their audio data is not touched. Ogg FLAC, Speex, chained or multiplexed streams and files whose headers share a page with audio are refused.
- wav and aiff: the file is refused for writing if its last chunk is cut off.

## Picture metadata
| Type | What you can do |
|---|---|
| jpg, jpeg | See every EXIF tag (main, Exif, GPS, interoperability, thumbnail). Edit ImageDescription, Make, Model, Software, Artist, Copyright, DateTime, DateTimeOriginal, DateTimeDigitized and UserComment. Remove the GPS block, or remove all metadata (EXIF, XMP, IPTC and comments; the colour profile is kept). |
| png | See, edit, add and remove `tEXt`, `zTXt` and `iTXt` chunks (compressed text is decoded with the editor's own decompression, capped at 8 MB). Remove all text, or the embedded `eXIf` chunk. New text is written uncompressed: `tEXt` when it is Latin-1, otherwise `iTXt`. |
| webp | See EXIF and XMP; remove either or both. The VP8X flags and the RIFF size are fixed up. |

The JPEG pixel data is never re-encoded: every byte from the start of the scan to the end of the file is copied (a test compares them). EXIF text tags accept plain printable ASCII only, dates must look like `2024:05:17 14:30:00`, and the whole EXIF block must fit in 64 KB. Because camera MakerNote data holds offsets that cannot be moved safely, saving changed EXIF text drops the MakerNote and the confirmation says so. A damaged EXIF block (values pointing outside it) cannot be edited; "Remove all metadata" still works.

## Subtitle timing editor
Opens from the subtitle viewer (srt, vtt, ass, lrc, sub) as an "Edit timing" button when editing is allowed. The panel has:
- Shift all cues by an offset (`+1.5`, `-0.25`, `250ms`, or a clock such as `-0:01.5`), optionally only from cue N to cue M. Times stop at 0:00:00 and the status says how many were stopped.
- Scale timing by a factor or two frame rates (`25/23.976`).
- A cue table (100 cues a page) where start, end and text can be edited and a cue deleted. Line breaks show as `\n` (ASS keeps its own `\N`).
- Renumber (srt and vtt), Undo, Redo (30 steps), Reset, and Save, which writes the file with its own encoding, byte order mark and line breaks.

The file is read into cues and everything else (headers, notes, styles, other ASS sections, lyric tags) is kept as written. A cue you did not touch keeps its original time text, so an unedited file is written back exactly. Blank lines between srt and vtt cues are normalised to one. MicroDVD `.sub` files use the stated frame rate (25 if none); image based `.sub` files are not edited. The cue limit is 200,000.

## SVG editor
An SVG that is plain text, up to 3,000,000 characters, opens with the source on one side and a live preview on the other (stacked below 800 px). The preview is the text drawn through an image element made from a blob, the same way the image viewer draws it, so scripts, event handlers and links to other files never run or load. The status line says whether the text is well formed and counts scripts, handlers, outside links and embedded HTML it will not run. Save writes the file in place. With editing off, a larger file or a non-text file, the plain image viewer opens.

## Where the code is
- `src/webview/engines/editmedia/`: `tagsBytes.js`, `tagsId3.js`, `tagsVorbis.js` (comments and FLAC), `tagsOgg.js`, `tagsMp4.js`, `tagsRiff.js`, `audioTagCore.js` (one entry point), `exifCore.js`, `pngTextCore.js`, `webpMetaCore.js`, `subtitleEditCore.js`, `svgEditCore.js` (all pure and tested), and the UI files `metaEditUi.js`, `subtitleEditUi.js`, `svgEditView.js` with `editmedia.css`.
- `src/webview/mediaView.js` (hooks for the Metadata button), `src/webview/engines/views/subtitleView.js` (mount point and save), `src/webview/body.html` (`svgedit-viewer` pane).
- Host: `src/formats.ts` (`svg` is editable; audio extensions are copy-editable), `src/messages.ts` and `src/exportFile.ts` (export formats mp3, flac, m4a, ogg, opus, aiff).
- Tests: `test/editmediaAudio.test.js`, `test/editmediaImage.test.js`, `test/editmediaSubtitle.test.js`, `test/e2e/editmedia.e2e.mjs` (wav tags from a streamed address, JPEG at 320 px, subtitle shift and save, SVG preview and save).

## Not verified or not done
- Not run inside a real editor window: the Save dialog and the streamed fetch are covered by the page tests only. The page harness has no audio codec check, so mp3, flac, m4a and ogg are proved by the byte level unit tests with built files, not by a browser test.
- `.opus` files open in the details viewer, which has no Metadata button yet; the tag code supports opus.
- No Bengali strings were added (English keys fall back). No new theme colour pairs were added.
- Not done: ID3v2.2, ID3v1, APEv2, pictures inside Ogg, WavPack, XMP editing, IPTC editing, MakerNote preservation, AIFF ID3 chunks.
