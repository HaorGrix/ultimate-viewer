# Picture and media converters (raster, reports, video frames, FITS)

These items appear in the Convert menu. Each result goes through the loss dialog and then the Save dialog. Nothing is written beside the original and nothing uses the network. The code is the converter group `UVRasterConvert` in `src/webview/engines/convert/rasterConvert.js`, registered in `window.UVConvertGroups`. Everything the browser does (canvas, video, loading the decoder libraries) sits behind a small host object, so Node tests replace it.

## Pictures to PNG, JPEG or WebP

- Sources the viewers already draw: tif, tiff (first page), psd (the merged picture), icns (the largest icon that can be drawn), dds (largest picture), exr and hdr (tone mapped with automatic exposure, 8 bits), apng (first frame; the dialog says how many frames were left out).
- heic, heif, jxl, jp2 and avif are offered only when the editor's browser engine decodes that very file. The menu starts a quick decode when it is built and shows the items the next time it is opened. If the engine cannot decode it, nothing is offered. Files over 64 MB are never probed.
- TIFF and PSD are decoded on the page thread with the utif2 and ag-psd libraries (loaded from the extension on demand). A page-thread decode has no time cap, so the size caps carry the safety: 50 megapixels for every type (TIFF reads its size from the header first), 256 MB of input (64 MB for ICNS).
- JPEG puts transparent areas on white. WebP is lossy (quality 92). If the engine cannot write WebP the result is an error, never a PNG saved under a WebP name.
- Not kept: metadata, colour profiles, layers, other pages, other icon sizes, mip levels and animation frames after the first. The dialog lists what applies.
- Not done: APNG to a zip of all frames, because the project has no APNG frame parser. FITS to PNG, because the FITS reader exposes only a short preview of the first values, not the pixel array.

## Media reports

- avi, mkv, flv, mp4, mov, webm, wmv, mid, midi: Report (JSON) and Report (text) with container, duration, tracks, codecs and tags from `mediaMeta.js`. Only headers are read.
- mid, midi: MIDI notes (JSON) with ticks per quarter note, tempo, tracks and every note (track, channel, note, name, start and end in ticks and seconds, velocity), and MIDI notes (CSV) with the columns track, tick, note, velocity, duration (ticks). The note count follows the reader's cap.

## Video pictures

- mp4, mov, webm: First frame (PNG) and Contact sheet of 9 frames (PNG, 3 x 3, tiles at most 480 pixels wide) are offered only when the page's video element reports it can play that type. If the codec inside is not playable the conversion ends with a plain error.
- Limits: 256 MB of input, 50 megapixel frames, 15 seconds to open, 5 seconds for each seek, 40 seconds in total. Seeking is approximate, so a frame can differ slightly from the time asked for.

## FITS

- fits, fit, fts: Header cards (JSON), every HDU with its axes and cards (the reader's card cap applies). Pixel and table data are not converted.

## Tests

`test/convert/rasterConvert.test.js` (16 tests: tiny TIFF, PSD, ICNS, DDS, HDR, APNG, MIDI and FITS builders, host-injected encoder, probe, contact sheet, truncated and oversized input) and `test/e2e/convert-raster.e2e.mjs` (TIFF to a real PNG and MIDI to CSV through the real menu).
