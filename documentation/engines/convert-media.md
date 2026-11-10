# Media converters (audio, pictures, subtitles, 3D)

These items appear in the Convert menu of the viewer header. Each result goes through the loss dialog (it lists what is lost) and then the Save dialog. Nothing is written beside the original and nothing uses the network. The code is the converter group `UVMediaConvert` in `src/webview/engines/convert/mediaConvert.js`, registered in `window.UVConvertGroups`. The writers are pure files that Node tests can load: `mediaAudioCore.js`, `mediaImageCore.js`, `mediaSubtitleCore.js` and `mediaGltfCore.js`.

Format keys may carry options after a colon, for example `wav:rate=16000,mono=1,start=2,end=9`. The menu offers presets; the start and end (trim) options are available to callers of `convert()` but have no menu item yet.

## Audio to WAV or AIFF

- Sources: wav, aiff (aif), mp3, m4a, aac, ogg, opus, flac, amr, wma.
- WAV and AIFF are parsed by the editor's own code (8, 16, 24 and 32-bit integer, 32-bit float; AIFF-C only when uncompressed or "sowt"). Every other format is decoded by the page's Web Audio decoder. If the browser cannot decode it, the result is "This editor cannot decode X audio." and nothing is saved. Which formats decode depends on the editor's browser engine; the e2e test does not cover compressed audio.
- Targets: 16-bit PCM WAV (same rate and channels, mono, 8000 or 16000 Hz mono, 22050, 44100, 48000 Hz). A WAV can also become 16-bit AIFF. WAV to WAV re-encodes.
- Options: mono mixdown (average of channels), rate 8000, 16000, 22050, 44100 or 48000 (window average when lowering, linear interpolation when raising; no filter), trim start and end in seconds.
- Limits: 256 MB of input, 80 million samples, 8 channels, rates up to 384000 Hz.

## Pictures

- Sources: png, jpg, jpeg, webp, bmp, gif (first frame only), ico. The browser decodes them; the header size is checked first and pictures over 50 megapixels or 16384 pixels on a side are refused.
- Targets: ICO (6 sizes 16 to 256, or 3 sizes 16, 32, 48, each a PNG, fitted inside a square), GIF (first frame, up to 256 colours by median cut, one transparent colour), BMP 24-bit (alpha flattened on white) or 32-bit (BITMAPV4HEADER, alpha kept), uncompressed baseline TIFF (RGB, or RGBA when transparent), and PDF (one page, page size in points equals the pixel size). A JPEG without an EXIF rotation is embedded unchanged (DCTDecode); anything else is stored as Flate-compressed RGB with a soft mask for transparency.
- Not done: animated GIF to a zip of PNG frames. The project has no GIF frame decoder and the browser only gives the first frame, so this was skipped rather than faked.

## Subtitles

- Sources and targets: srt, vtt, lrc, ass (dialogue lines), sub (MicroDVD). Reading uses the subtitle viewer's parser. MicroDVD targets come in 23.976, 24, 25, 29.97 and 30 frames per second; a header line `{1}{1}fps` keeps the rate.
- The loss dialog states: styling, positions and colours are dropped; LRC has no end times (and the reverse, where each line ends at the next start, at most 3 seconds); ASS and LRC round to 10 ms; MicroDVD rounds to whole frames; curly braces and vertical bars are replaced where the target reads them as codes; a file that is not UTF-8 is read as Windows-1252.
- Limit: 16 MB, and the parser's cue cap.

## 3D

- glTF to GLB packs every data-URI buffer into one binary part and remaps the buffer views. GLB to glTF stores the binary part as a data URI. A buffer that names an outside file is refused. Pictures that are separate files stay separate and the loss dialog says so.
- OBJ, STL and PLY to glTF or GLB reuse the mesh readers of `meshConvert.js`. The result is one mesh of triangles with flat normals computed from the shape. Vertex colours, materials and texture coordinates are not carried (the shared reader keeps triangle positions only; this is stated in the dialog).
- glTF or GLB to OBJ with materials dropped already exists in the 3D model group and is not repeated here.
- Limits: 96 MB, 1 million triangles, 256 buffers.

## Tests

`test/convert/mediaConvert.test.js` (round trips for every writer, a GIF LZW decoder, PDF cross-reference check, hostile and truncated input) and `test/e2e/convert-media-extra.e2e.mjs` (subtitle, picture and 3D items through the real menu).
