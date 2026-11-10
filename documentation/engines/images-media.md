# Extra image, design and media formats

FileGrix opens 40 more file types by default. Pixel formats are drawn in the image pane (zoom, fit, 1:1, details). Everything else opens in a details pane that shows what is stored in the file and, where one exists, the embedded preview. Nothing is sent anywhere, and no media is decoded except by the browser itself.

## What each type does
| Types | What you get |
|---|---|
| tga, dds, ppm, pgm, pnm | Drawn in the image pane. TGA: colour mapped, true colour and grey, with run-length compression. DDS: DXT1, DXT3, DXT5 and plain pixel data (first mip level, first cube face). PNM: P1 to P6. |
| hdr, exr | Drawn with an automatic exposure and a tone curve (the real values are kept in the file, not changed). EXR decodes uncompressed, ZIPS and ZIP scanlines. Other compression (PIZ, PXR24, B44, DWA), tiled, deep and multi-part files show the header only: size, channels, compression. |
| svgz | Unzipped in the browser, then drawn like an SVG (through an image element, so scripts inside never run). |
| heic, heif, jxl, jp2 | Details only: brands, image sizes, bit depth, item types, colour space, and for HEIC the embedded EXIF thumbnail when there is one. The pixels are not decoded: no permissive decoder small enough to ship was available, and nothing is fetched. |
| xcf | Header, compression, comment and the layer list with sizes. GIMP stores no merged picture, so none is shown. |
| dng, raw, cr2, nef, arw | Camera, lens and exposure tags and the largest embedded JPEG preview (lossless JPEG raw data is never mistaken for a preview). The sensor data is not decoded. |
| sketch, xd, fig | Pages, artboards or frames listed from the archive, plus the stored preview image. Modern .fig files (fig-kiwi) show only version and chunk sizes: their frames are not decoded. |
| ai | A PDF-compatible Illustrator file is opened by the PDF viewer, chosen by content. An older PostScript based .ai is shown like EPS. |
| eps, ps | Header comments (title, bounding box, creator), the PostScript text (first 256 KB) and an ASCII `%%BeginPreview` bitmap when present. A DOS EPS wrapper is understood. A TIFF preview inside a DOS wrapper is reported but not decoded. PostScript is never run. |
| mkv, avi, flv, wmv, wma, m4v, 3gp, mpeg, mpg, opus | Container, duration, tracks (codec, size, frame rate, sample rate, channels) and tags. m4v, opus and MPEG audio also get a player. The others are not played: the browser cannot. |
| midi, mid | Format, tempo, time signature, key, channels, a piano roll and a list of up to 1,000 notes with times. There is no synthesizer, so MIDI is shown, not played. |

## How a file is recognised
The extension and the content must agree. A `.sketch` that is not a zip, a `.wma` that is not ASF or a `.xcf` without the GIMP signature is not claimed and falls back to the preview. The hook is `claim(ctx)` in the viewer registry (see src/webview/registry.js).

## Limits
- Pixels: 50 megapixels for any decoded picture, files up to 256 MB (details pane: 512 MB). EXR blocks inflate to at most 256 MB. svgz: 32 MB compressed and decompressed.
- Hostile input: every offset is bounds checked; box, element, IFD, track and tag counts are capped (Matroska 20,000 elements, ISO boxes 4,000, IFDs 32, zip entries 5,000, design JSON 8 MB each, MIDI 2,000,000 events and 200,000 notes). Decode errors become a plain sentence, never a blank page.
- Durations of MPEG program streams are estimated from the system clock references and labelled so.

## Where the code is
- `src/webview/engines/image/imgDecode.js`: pixel decoders (pure, tested).
- `src/webview/engines/image/imgMeta.js`: HEIF, JPEG 2000, JPEG XL, XCF, RAW, EPS and design archive readers (pure, tested).
- `src/webview/engines/media/mediaMeta.js`: container readers (pure, tested).
- `src/webview/engines/image/extraImageView.js`, `src/webview/engines/media/infoView.js`, `infoView.css`: the viewers (pane `xinfo-viewer` in body.html).
- Tests: `test/extraImage.test.js`, `test/extraMedia.test.js` (fixtures in `test/fixtures/media`), `test/e2e/extra-image-media.e2e.mjs`.

## Not done
- HEIC, HEIF, JPEG XL and JPEG 2000 pixels, EXR PIZ, PXR24, B44 and DWA, TIFF previews inside DOS EPS, Figma fig-kiwi frames, Sketch and XD layer drawing, and playing mkv, avi, flv, wmv, wma, 3gp, MPEG video and MIDI.
