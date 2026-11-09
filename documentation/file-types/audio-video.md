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

**View or edit.** Read only. No toolbar.

**Which codecs play.** The viewer hands the file to the engine inside the editor. Whether a file plays depends on the codecs that engine has. If it cannot play the file, the player is removed and the preview page opens with the reason "The player could not play this file." and a hex preview of the first bytes. The viewer does not convert anything.

**Streaming and size.** Audio and video are always streamed from disk by address (local files and remote workspaces), so they are not limited by `maxFileSizeMB` and a large file does not pass through memory. On a virtual file system streaming is not possible: the bytes are sent and the load limit applies (see src/formats.ts, src/viewerProvider.ts). A streamed file's players are released and stopped (`pause`, source removed) when the viewer is replaced.

**Hidden-content scan.** Not done: "This file is streamed from disk, so it was not scanned." **Print, Ask AI, Go to a place, Copy link.** Not available. **Review changes.** Compared as bytes up to 16 MB each, otherwise by size and a hash. **Headless extraction.** Identified by signature (MP3, WAV, MP4/QuickTime, WebM/Matroska) with metadata (size) and a hex preview of the first 256 bytes; the media content is not read (see src/extract/extractors/binary.ts). **Live refresh.** Yes (the address carries a version stamp so the new file is fetched). **Languages.** The viewer adds no text of its own except the failure message (English and Bengali).

**Known limits.** No playlist, no speed control or captions beyond what the engine's player gives, no waveform, no tags view (ID3 data is not read), no conversion.

## More audio types (added 2026-11-10)

`.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff` and `.amr` use the audio player and stream like `.mp3`. Playback depends on the codecs of the editor's browser engine; when the player cannot play a file the preview page is shown. For files that arrive as bytes (not streamed), the type is found from the first bytes: `OggS`, `fLaC`, an AIFF or AIFC form, `#!AMR`, and an `M4A `, `M4B ` or `M4P ` brand in the MP4 header; an AAC stream also needs the name `.aac` because its signature is weak.

