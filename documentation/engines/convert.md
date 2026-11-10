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

## Images and PDF pages (not built yet)

Planned: canvas conversion between PNG, JPEG, WebP, AVIF (when the browser can encode) and BMP, GIF first frame as input, SVG to PNG at a chosen size, and "Save pages as images" for PDFs with a page range and a cap. The export formats `png`, `jpg`, `webp`, `avif` and `bmp` are already accepted by the export message and Save dialog.
