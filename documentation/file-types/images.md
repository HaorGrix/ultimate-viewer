# Images: PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, SVG, TIFF, PSD and ICNS

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

Twelve extensions open in one image pane (id image-viewer, label "Image preview"): `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.ico`, `.avif`, `.svg` are drawn by the editor's own web engine; `.tif`, `.tiff`, `.psd` and `.icns` are decoded by the viewer first and then drawn in the same pane with the same controls (see src/webview/mediaView.js, rasterView.js).

## The shared image pane {#pane}

### Controls

| Control | Id | What it does |
|---|---|---|
| Zoom Out | img-zoom-out | Divides the zoom by 1.25. |
| Zoom label | img-zoom-level | Shows the zoom in percent. The range is 5 percent to 3,200 percent. |
| Zoom In | img-zoom-in | Multiplies the zoom by 1.25. |
| Fit | img-fit | "Fit to window": scales the picture to the window (minus a 16 pixel margin on each side) and centres it. A small picture is never enlarged past 100 percent by Fit. This is also the start view. |
| 1:1 | img-actual | "Actual size": 100 percent, centred. |
| Size | img-size | Shows the picture's size in pixels, "width x height". |
| Details | img-details-toggle | "Show photo details": opens a panel (aria-pressed) with facts about the file (below). |
| Picture stage | img-stage | The area that holds the picture; it takes the keyboard focus when the picture opens. |

### Mouse and keyboard on the stage

| Key | What it does |
|---|---|
| Arrow keys | Pan the picture by 40 pixels. |
| + or = | Zoom in (times 1.25). |
| - | Zoom out (divide by 1.25). |
| 0 | Fit to window. |
| Ctrl + mouse wheel, or Cmd + wheel | Zoom in or out by 10 percent a step. |
| Drag with the mouse or a finger | Pan (pointer capture, so the drag continues outside the stage). |

Smoothing: when each picture pixel covers two or more screen pixels, the picture is drawn pixel by pixel without smoothing, so pixel art stays sharp; below that normal smoothing is used (see src/webview/imageView.js).

The zoom is remembered when the tab is hidden and comes back.

### The details panel

| Row | Where it comes from |
|---|---|
| Format | The file's extension in capitals (PNG, JPG, ...). |
| Dimensions | Width x height in pixels, read from the loaded picture. |
| Camera, Lens, Taken, Exposure, Aperture, ISO, Focal length, Size in file, Software | JPEG only: the EXIF block (make and model, lens, date taken, shutter time such as 1/125 s, f-number, ISO, focal length in mm, pixel size recorded by the camera, software). If a JPEG has none: "Camera: No photo details in this file". For a streamed JPEG the first 256 KB are read. |

(see src/webview/mediaView.js, imageView.js). The reader of EXIF never throws on malformed data.

### Common behaviour

- **Streaming.** Images stream from disk (no copy through the host) when they are larger than 32 MB, on local and remote-workspace files; below that they are sent as bytes and shown from a temporary blob address. Streamed images are not limited by `maxFileSizeMB`; a streamed file's hidden-content scan is skipped ("This file is streamed from disk, so it was not scanned.") (see src/formats.ts).
- **If the picture cannot be drawn** the preview page opens with "This file could not be opened as ...: The browser could not draw this image. Here is a preview instead." and a hex preview.
- **Print.** One page. The picture is scaled to fit an A4 page with margins and never enlarged beyond its own size; a picture that is more than 15 percent wider than high prints on a landscape page. Streamed pictures are read first. A decoded TIFF, PSD or ICNS picture is scaled down to at most 4,096 pixels on a side before it is printed.
- **Ask AI.** With selected text (none for a picture), or with the Alt+Shift+A shortcut: the request carries the picture's size and no text ("image" kind). Nothing from the pixels is sent.
- **Go to a place and Copy link.** Pictures have no places. A link to a picture just opens it. The Copy link button is not shown.
- **Hidden-content scan.** For PNG, JPEG, GIF and WebP: EXIF, XMP and IPTC text fields, JPEG and GIF comments, PNG text chunks and large private chunks, whether GPS location is present, data after the end marker of the picture. Not covered: text drawn into the pixels, steganography, metadata of TIFF, HEIC, AVIF, BMP and ICO (see src/webview/hidden/imageScan.js).
- **Review changes.** A picture compared with an earlier version is compared pixel by pixel, in the page: "Changed pixels: N (P%)", with three views: Side by side, Swipe (a slider named "Swipe position") and Difference (a heat map). Limits: pictures above 24 MB are not sent to the page ("The earlier picture is too large to compare here."), and above 50 million pixels "Too large to compare. Limit: 50000000 pixels." (see src/review/protocol.ts, src/webview/reviewCore.js). Applies to PNG, JPEG, GIF, WebP and BMP; SVG is compared as text lines.
- **Headless extraction.** Type, size and dimensions, and EXIF and PNG text fields, for PNG, JPEG, GIF, WebP, BMP, TIFF, ICO and ISO-media (AVIF, HEIF) files; no pixels and no character recognition (see src/extract/extractors/image.ts). PSD and ICNS are only identified by name with a hex preview (see src/extract/extractors/binary.ts).
- **Languages.** English and Bengali.

## Per type {#types}

### PNG (.png), JPEG (.jpg, .jpeg), GIF (.gif), WebP (.webp), BMP (.bmp) {#raster}

**Detection.** The first bytes decide, not the name (PNG signature, `FF D8 FF`, `GIF8`, `RIFF....WEBP`, and `BM` with a plausible header); a PNG called `.jpg` opens as a PNG (see src/webview/formats.js).

**Behaviour.** The pane above. The picture is shown with a standard image element, so how an animated GIF or WebP plays and how colours are managed is decided by the editor's web engine (not verified in the viewer's code); there is no pause button.

### Icon (.ico) {#ico}

**Detection.** The signature `00 00 01 00` and a non-zero image count. The engine draws the icon (its choice of size). There is no picker for the sizes inside an `.ico`. Hidden-content scan: no metadata scanner for ICO.

### AVIF (.avif) {#avif}

**Detection.** An ISO base media file whose brand is `avif` or `avis`. Whether it can be drawn depends on the editor's web engine; if it cannot: "The browser could not draw this image." HEIC and HEIF files are not treated as AVIF: they are classified as binary (see "What is NOT supported" in the main reference).

### SVG (.svg) {#svg}

**Detection.** Text that begins with `<svg`, `<?xml` or `<!doctype svg` (or any text with the extension `.svg` that contains `<svg`) (see src/webview/formats.js).

**Behaviour.** Drawn as a picture from a blob of type `image/svg+xml`, so scripts, event handlers and external fetches inside the SVG never run (the engine does not run scripts in an image). The same zoom and pan controls apply. The scan for hidden content treats an SVG as markup (comments, hidden elements, invisible text). To see the XML use "Open as Text" from the preview page, or the normal text editor. The review diff compares SVG as text lines.

### TIFF (.tif, .tiff) {#tiff}

**Detection.** The signature of TIFF (little or big endian, classic or BigTIFF); the content is recognised even when the name is wrong (see src/webview/imgFormats.js).

**Behaviour.** Decoded off the page thread in a worker made from a blob, loading the utif2 library on first use; the page pane then draws the result as a PNG. Controls added to the pane's bar: a "Page" picker (id raster-picker, labelled "Page", options "Page N of total (width x height)") when the file has more than one page, and a status text (id raster-status, role status) reading "Reading the file...", "Decoding page N..." and "Page N of total". The Details panel adds the file size, the number of pages and, per page, a summary and the raw TIFF tags.

| Limit | Value | At the cap |
|---|---|---|
| File size | 256 MB | "This TIFF file is N MB. The viewer opens files up to 256.0 MB." |
| Pixels per page | 100 million | A message with the size and "The viewer decodes at most 100 megapixels to protect memory." |
| Pages | 2,000; 4,096 entries per directory | Pages beyond the cap are not listed. |
| Decode time | 60 seconds | The worker is stopped: "Decoding took longer than 60 seconds and was stopped." |
| A page that cannot be decoded | | "This page could not be decoded: {reason}" |

**Print.** The decoded page. **Hidden-content scan.** No metadata scanner for TIFF.

### Photoshop (.psd) {#psd}

**Detection.** The signature `8BPS` with at least a 26-byte header.

**Behaviour.** Shows the **merged (flattened) image** the file stores. Layers are not drawn; they are listed in the Details panel under "Layers (read only)" (a list labelled "Layer list"), together with dimensions, colour mode, bit depth and channels. A PSD saved without a merged image says: "This file has no merged image. Save it again in Photoshop with Maximize Compatibility on." Decoding runs in a worker with the ag-psd library, loaded on first use. Status text: "Decoding...".

| Limit | Value | At the cap |
|---|---|---|
| File size | 256 MB | "This PSD file is N MB. The viewer opens files up to 256.0 MB." |
| Pixels | 50 million | "The viewer decodes at most 50 megapixels to protect memory." |
| Decode time | 60 seconds | "Decoding took longer than 60 seconds and was stopped." |
| Failure | | "This file could not be decoded: {reason}" |

### Apple icon (.icns) {#icns}

**Detection.** The signature `icns` and at least 8 bytes.

**Behaviour.** A picker named "Icon size" lists every icon in the file, largest first (for example by pixel size and retina flag); entries that cannot be shown are marked "not shown" with the reason ("The PNG inside this icon has an invalid size.", "This icon is stored as JPEG 2000, which this browser engine cannot draw.", "The icon data is in an unknown format."). PNG icons up to 4,096 pixels on a side are shown directly; the older run-length encoded kinds are decoded here. The Details panel lists the format, size, number of icons and an "Icon list".

| Limit | Value |
|---|---|
| File size | 64 MB ("This ICNS file is N MB. The viewer opens files up to 64.0 MB.") |
| Chunks | 256 |

## `.cur` and `.apng` (added 2026-11-10)

Both are registered on the image viewer and drawn by the editor's browser engine. `.apng` is a PNG and is found by its PNG signature (an animation plays if the engine supports APNG). `.cur` is a Windows cursor: its signature is shared with other binary files, so it is accepted only when the name ends in `.cur` and the header says type 2 with at least one image. If the engine cannot draw the file the preview page is shown.

