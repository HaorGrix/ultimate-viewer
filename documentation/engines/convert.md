# Convert engine

FileGrix converts files in two ways. Every result goes through the editor's Save dialog, or opens as a new unsaved document. Nothing is written next to the original silently, and nothing uses the network.

## Documents to Markdown or plain text (done)

Applies to PDF, Word (.docx), spreadsheets (.xlsx, .xls, .ods, .csv, .tsv), PowerPoint (.pptx), EPUB, HTML and email (.eml).

- Where: the Convert button in the viewer header, or the command "Convert Document to Markdown" (`ultimateViewer.convertToMarkdown`).
- Menu items: Markdown file, plain text file, or open as a new Markdown document.
- How: the extension host reads the file and runs the same extraction core as the agent tools (`src/extract/`), in a worker thread, with the existing size, character and time limits (settings `ultimateViewer.extract.*`). The progress notification has a Cancel button.
- Loss dialog: before converting, a modal dialog lists what is lost for that file type (images dropped, layout lost, formulas become values, and so on). Declining writes nothing.
- A result cut short by the character limit shows a warning.
- Desktop only: the web build has no worker threads and says so.
- Code: `src/convert/documents.ts` (pure rules), `src/convertDocument.ts` (host), message `convertDocument` in `src/messages.ts`, UI in `src/webview/convertUi.js`.

## Structured data (done)

JSON, JSON Lines, YAML, TOML, XML, CSV and TSV convert into each other. The Convert menu offers "Convert to ..." for CSV, TSV and JSONL files. The text viewer can call the same logic later:

- `UVConvert.options(ext)` returns `[{ format, label, ext }]` for a source extension (empty when not structured).
- `UVConvert.run(ext, target, text)` returns `{ ok, text, ext, warnings }` or `{ ok: false, error: { code, message } }`. It never throws.

Rules (`src/webview/structConvert.js`):

- Numbers keep their exact text (12345678901234567890 and 1.50 survive). Object key order is kept, including keys like "10".
- Warnings are shown in a dialog before saving: comments dropped, duplicate keys, dates become text, null becomes empty, types lost in CSV, XML attributes and mixed text, spreadsheet formula risk.
- Clear errors for shapes that do not fit (CSV needs a list of records, TOML needs an object at the top and has no null, XML names must be valid, JSON Lines needs a list).
- YAML: a practical subset. Anchors, aliases, tags, merge keys and several documents are refused. XML: entity definitions are refused and never expanded.
- Limits: 16 MB of input text, 100 levels deep, 2 million values, 64 MB of output.
- Only the saved file is converted. Unsaved edits in the spreadsheet viewer are not included.

## Pictures, PDF pages and fonts (done)

All of these are in the Convert menu of the viewer header. Each one asks for its options, then shows the loss dialog, then the editor's Save dialog. Nothing is written silently and nothing uses the network.

- Pictures: png, jpg, webp, bmp, gif (first frame only), tga, ppm, pgm, pnm, svg, svgz and ico or cur convert to PNG, JPEG or WebP (never to the format the file already is). The picture is drawn on a canvas and encoded by the editor's own encoder, with a quality setting (1 to 100) for JPEG and WebP. SVG and SVGZ ask for an output width and keep the proportions. Transparency becomes white for JPEG. If the editor cannot encode WebP, the conversion says so instead of saving a wrong file. An icon file converts one size only, the one the image decoder shows.
- Pixel cap: 50 megapixels and 16384 pixels on the longest side. PNG, JPEG, GIF, BMP and WebP sizes are read from the file header first, so an oversized picture is refused before it is decoded. SVGZ is unpacked up to 16 MB.
- PDF pages: "Save this page as a picture" (the page on screen) and "Save pages as pictures" (a range such as `1-3, 5`, empty for all pages), as PNG or JPEG at 1x, 2x or 3x. 1x is 96 pixels per inch of page. One page is saved as one image; several pages are saved as one zip (through the vendored JSZip, stored without recompression, names like `report-page-03.png`). Caps: 200 pages per run, 50 megapixels per page, 200 MB of pictures per zip. Pages are drawn by the PDF viewer's own renderer, so annotations appear as the viewer shows them. Page text and PDF to Markdown are not repeated here: the document items above already do that through the extraction core.
- Fonts: TTF or OTF to WOFF (zlib through the vendored fflate; tables that do not shrink are stored raw), and WOFF back to TTF or OTF (the outline type is taken from the file). Only the container changes, glyph tables are copied unchanged. WOFF2 is not offered in either direction because no Brotli codec is vendored; font collections (.ttc) are refused. Unpacking checks every table length against the file, caps the unpacked size at 64 MB and unpacks into a buffer of the declared size.
- Code: rules and caps in `src/webview/convertMediaCore.js` and `src/webview/fontConvertCore.js` (pure, Node tests in `test/convert/media.test.js`), drawing, dialogs and encoding in `src/webview/convertMedia.js`, PDF page access (`currentPage`, `pageSize`, `renderPage`) in the PDF viewer handle. The export message accepts the extra formats `zip`, `woff`, `ttf` and `otf`. Browser test: `test/e2e/convert-media.e2e.mjs` (round trips for JPEG, PNG, WOFF and the zip).
- Not done: audio (WAV re-encoding is out of scope), AVIF and BMP output, animated GIF output.
