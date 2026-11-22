# Audio and video: MP3, WAV, MP4, MOV and WebM

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

Five extensions open in the media pane (id media-viewer): `.mp3`, `.wav` (audio) and `.mp4`, `.mov`, `.webm` (video) (see src/webview/mediaView.js).

**Detection.** The content decides (see src/webview/formats.js):

| Kind | What is checked |
|---|---|
| MP3 | A leading `ID3` tag, or the byte pair `FF FB`, `FF F3` or `FF F2` (a frame sync). |
| WAV | `RIFF` at the start and `WAVE` at byte 8. A `RIFF` file that is neither WAVE nor WebP (for example AVI) is classed as binary. |
| MP4 | An ISO base media file (`ftyp` box) with any brand other than the ones below. This includes `.m4a` audio, which is therefore opened as MP4. |
| MOV | An `ftyp` box with brand `qt  `. |
| WebM | The EBML signature `1A 45 DF A3`. Matroska (`.mkv`) files share it and are classed as WebM. |
| Not media | `avif` and `avis` brands are images; HEIC and HEIF brands (`heic`, `heix`, `hevc`, `hevx`, `heim`, `heis`, `mif1`, `msf1`) are classed as binary. |

**What you see.** The editor's own audio or video player with its built-in controls (play, seek, volume, full screen where the engine offers them). Playback never starts by itself. An audio file also shows a large music-note badge above the player. The viewer adds no buttons or keys of its own; whatever the player offers is provided by the editor's web engine, and the exact controls are not verified in the viewer's code.

| Feature | Behaviour |
|---|---|
| Player | An audio or video element with the engine's built-in controls, in a container (id media-player-container). |
| No autoplay | `autoplay` is off; the player waits for you. |
| Audio badge | A large music-note badge above the audio player. |
| Streaming | The player reads the file by address; no copy in memory. |
| Cleanup | When the viewer is replaced, playback is paused, the source removed and the player reloaded empty, and temporary addresses are released. |
| Failure | "The player could not play this file." on the preview page. |
| Mime type | Taken from the detected kind: audio/mp3, audio/wav, video/mp4, video/quicktime, video/webm. |

**View or edit.** Playback is read only. For `.mp4`, `.mov` and the sound-only `.m4a`, an editing strip appears under the player (see below). It is offered only when `ultimateViewer.allowEditing` is on.

**Which codecs play.** The viewer hands the file to the engine inside the editor. Whether a file plays depends on the codecs that engine has. If it cannot play the file, the player is removed and the preview page opens with the reason "The player could not play this file." and a hex preview of the first bytes. The viewer does not convert anything.

**Streaming and size.** Audio and video are always streamed from disk by address (local files and remote workspaces), so they are not limited by `maxFileSizeMB` and a large file does not pass through memory. On a virtual file system streaming is not possible: the bytes are sent and the load limit applies (see src/formats.ts, src/viewerProvider.ts). A streamed file's players are released and stopped (`pause`, source removed) when the viewer is replaced.

**Hidden-content scan.** Not done: "This file is streamed from disk, so it was not scanned." **Print, Ask AI, Go to a place, Copy link.** Not available. **Review changes.** Compared as bytes up to 16 MB each, otherwise by size and a hash. **Headless extraction.** Identified by signature (MP3, WAV, MP4/QuickTime, WebM/Matroska) with metadata (size) and a hex preview of the first 256 bytes; the media content is not read (see src/extract/extractors/binary.ts). **Live refresh.** Yes (the address carries a version stamp so the new file is fetched). **Languages.** The viewer adds no text of its own except the failure message (English and Bengali).

**Known limits.** No playlist, no speed control or captions beyond what the engine's player gives, no waveform, no tags view (ID3 data is not read), no conversion.

## More audio types (added 2026-11-10)

`.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff` and `.amr` use the audio player and stream like `.mp3`. Playback depends on the codecs of the editor's browser engine; when the player cannot play a file the preview page is shown. For files that arrive as bytes (not streamed), the type is found from the first bytes: `OggS`, `fLaC`, an AIFF or AIFC form, `#!AMR`, and an `M4A `, `M4B ` or `M4P ` brand in the MP4 header; an AAC stream also needs the name `.aac` because its signature is weak.


## Lossless video cutting (MP4, MOV, M4A and WebM)

The editing strip under the player works like a video editor: a timeline with a playhead, **Split** at the playhead, **Delete** the selected piece, **Trim start** and **Trim end** at the playhead, dragging the edges of a piece to trim it, **Undo** and **Redo**, zoom, and playback that skips what was cut out. Keys: Space plays, S splits, Delete deletes, [ and ] trim, Left and Right move the playhead, Up and Down select a piece, Ctrl or Cmd with Z undoes. Below it, **More** holds exact times, joining clips, the sound of another file, turning the picture and metadata. It trims, cuts out the middle, joins and splits a video without losing any quality. Nothing is decoded or encoded: the chosen frames and sound blocks are copied byte for byte, and only the index of the file (the `moov` box) is written again. The result is always a new file; the original is never changed [src/webview/mp4Core.js, src/webview/mp4Cut.js, src/videoCut.ts].

| What you can do | How it works |
|---|---|
| Trim, or cut out a part | Parts to keep are listed with a start and an end (typed, or taken from the player time). **Split at the player time** divides a part; **Remove** cuts a part out. |
| Join | Several kept parts become one file. The sound is placed so that it never drifts from the picture by more than half a sound block, however many parts are joined. |
| Split | **Save each part as its own file** writes one file per part, from a single Save dialog. |
| Remove the sound, or keep only the sound | The sound tracks are left out, or the picture is. A sound-only result is saved as `.m4a`. |
| Turn the picture | A quarter turn is stored in the track header (the rotation flag); no frame is changed. Most players obey it. |
| Remove metadata | Drops the `udta` and `meta` boxes (title, location, device and similar). Boxes outside the movie index, such as XMP, are not copied. |
| Save one picture | **Save the picture at the player time as PNG** writes the frame on screen. When the page may not read the pixels of the player, the one group of frames that holds it is cut out losslessly, played from memory and drawn from there; the frame is the same one. |
| Add another clip (MP4, MOV) | **Add another clip** joins a clip from another file after the parts. The clips must have been made with the same settings (codec, size, frame rate, sound format, colour information), because nothing is re-encoded; a clip that differs is refused with a plain sentence. Parts can be moved earlier or later. Bitrate fields that describe the clip rather than the codec (`btrt`, and the bitrates of the AAC `esds`) are ignored in that comparison. |
| Use the sound of another file (MP4, MOV) | **Use the sound of another file** replaces the sound of the whole result with the sound of a chosen file, starting at the time given (the picture length decides how much is used). The file is added through the editor's Open dialog; the page holds only a token for it and reads it a piece at a time. |

**Where a part starts and ends.** A video can only be cut without loss where the decoder can start, so a part starts on the last keyframe at or before the time you choose, and nothing you asked for is lost. For H.264 only IDR keyframes count (a later frame may refer to pictures before any other keyframe), for HEVC IDR, broken-link and clean random access pictures, and a keyframe that has frames shown before it is skipped. The panel shows the times that will really be used before anything is written. A part ends on the frame that holds the requested end. When the gap between two parts is shorter than the space between keyframes it cannot be cut out, and the parts are joined; the panel says so.

**What is checked.** The decoded frames of a cut are identical to the same frames of the original (compared with ffmpeg), the packets of an uncut file are identical, every cut decodes without an error in ffmpeg, and the new index is read back and compared sample by sample with the original (test/mp4Cut.test.js, test/mkvCut.test.js, test/e2e/video-cut.e2e.mjs, test/integration/videoCut.ts). For WebM and Matroska the decoded frames of a cut are compared with the same frames of the original for H.264 with B-frames, VP8 and VP9, including a file with a single cluster so that the first cluster is rewritten.

**How a large video is handled.** The page reads only the index, in ranges, through the editor's streaming address. The extension then copies the chosen byte ranges from the original file to a temporary file in the target's folder in 4 MB pieces, flushes it and renames it into place, with a progress notification that can be cancelled. A cancel or a failure removes the unfinished file. A target that is the original video is refused. A video that changed on disk after it was opened is refused. On file systems the editor reaches only through its own API, a video up to 1 GB is cut in memory.

**WebM and Matroska.** A WebM video is cut by the same panel (src/webview/mkvCut.js). A part starts at the last keyframe of the picture at or before the chosen time and ends at the chosen end; video blocks stored after the keyframe but shown before it are left out, because they need frames that are not kept. The file is written again around the blocks: the EBML header, the Segment header, the Info (with the new duration), the Tracks, a new Cues index with one entry per cluster, and every cluster starts with a new header and a time stamp that begins at 0. When a cut starts in the middle of a cluster, the blocks of that cluster get new relative times; every other block is copied untouched. The page cannot hand those new bytes to the extension as ranges of the original, so a plan carries them itself (`inline`), and a range whose source is -1 points into them. The clusters of a file with no Cues are found one after the other. Not supported for WebM: joining clips of other files, the sound of another file, turning the picture, files recorded live (clusters of unknown length) and files that end early. Matroska (`.mkv`, `.mka`) cuts correctly in the engine and in tests, but the panel is offered only where the viewer has a player, which is MP4, MOV and WebM.

**Known limits.** Fragmented MP4 (recordings and streaming formats), encrypted videos, files with several edits in their timeline and compact sample tables are refused with a plain message. Only the first picture track and the sound tracks are kept: subtitle, timecode and data tracks are left out and the panel says so. Cutting an AAC sound stream at a join can leave one very short click, because the first block of a part lacks the overlap of the block before it. A cut that is exact to the frame (not to the keyframe), crop, speed, filters and overlays need a re-encode and are not part of this panel.
