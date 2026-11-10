# Document converters (Markdown, HTML, Word, OpenDocument, RTF, EPUB, notebooks, mail, calendar, contacts, tables)

These converters join the Convert button through the converter group registry (`window.UVConvertGroups`, see `convert.md`). Each conversion shows the loss dialog first, then the editor's Save dialog. Nothing is written silently and nothing uses the network. All of it runs in the page.

## What converts to what

| Source | Targets |
|---|---|
| md, markdown | HTML page, Word (.docx), plain text, Rich Text (.rtf) |
| html, htm | Markdown, plain text |
| docx, dotx, docm | HTML page, plain text |
| odt | plain text, HTML page, Markdown |
| rtf | plain text, Markdown, HTML page |
| epub | plain text, Markdown, HTML page |
| ipynb | Markdown, Python script (.py), HTML page |
| eml, mbox | plain text, HTML page, Markdown, CSV summary, JSON summary |
| ics, vcf | CSV summary, JSON summary |
| csv, tsv, json | Markdown table, HTML table |

The Python script format `py` was added to the Save dialog format list (`src/messages.ts`, `src/exportFile.ts`).

## How it works

Every reader produces one small block model (headings, paragraphs, list items with a depth, code, quotes, tables, rules; inline bold, italic, strike, code, links) and every writer consumes it, so a new format needs one reader and one writer.

| File | Job |
|---|---|
| `docModel.js` | Model, limits, link checks, and the writers: HTML, Markdown, text, RTF, DOCX (through the vendored JSZip) |
| `docMd.js` | Markdown reader (headings, lists, tables, fenced code, quotes, emphasis, links, strikethrough, front matter) |
| `docHtml.js` | HTML reader: a tokenizer, not the browser's parser, so nothing is ever loaded or run |
| `docXml.js` | Safe XML walker: any `<!ENTITY` is refused, only the five basic entities and numeric references are decoded |
| `docZip.js` | Zip reader with a pre-scan of the directory and a streamed, capped unpack |
| `docOffice.js` | Word, OpenDocument, RTF and EPUB readers |
| `docData.js` | CSV, TSV, JSON, notebook, mail, calendar and contact readers, and the CSV and JSON summaries |
| `docConvert.js` | Which conversions exist, wiring, error handling, registration |

## Safety

- Output is built only from the model and always escaped. The HTML page carries a Content-Security-Policy meta tag (`default-src 'none'`) that forbids scripts, frames, forms and network access, so it stays inert even if opened in a browser.
- Scripts, styles, frames, objects, forms and every unknown tag are dropped when reading HTML. Event handler attributes are never read. Raw HTML inside Markdown is shown as text. Link addresses with schemes other than http, https, mailto, tel, in-page and relative (javascript:, data:, file: and so on) are dropped and the link text is kept.
- Zip files (docx, odt, epub): at most 5,000 entries, 48 MB per part, 128 MB in total, and a part that expands more than 200 times (over 1 MB) is refused as a zip bomb. Encrypted entries and Zip64 are refused. Each part is unpacked as a stream that stops as soon as it passes the size its directory entry declares, so a file that lies about its size cannot fill memory.
- XML: entity definitions refused, nesting capped at 200, element count capped at 3 million. RTF: group nesting capped at 256. MIME mail: depth 8, 200 parts per message, 5,000 messages per mailbox.
- Input limit 32 MB (64 MB for EPUB and mbox), output 64 MB, 20 seconds of work, 200,000 blocks, 10,000 table rows and 200 table columns. A cut table says so in the loss dialog.
- CSV and JSON summaries prefix cells that start with `=`, `+`, `-` or `@` with an apostrophe so a spreadsheet does not run them as formulas, and the dialog says so.
- No eval, no network, no native code, no telemetry.

## What is lost (shown in the loss dialog)

Each conversion lists exactly what it did not keep. The common ones:

- To Markdown or plain text: colours, fonts, page layout and pictures. Plain text also drops bold, italic and table structure, and writes link addresses in brackets.
- Word, OpenDocument, RTF and EPUB readers: pictures and drawings, headers and footers, comments, footnotes, text boxes, tracked deletions (inserted text is kept), nested tables (flattened). EPUB images, fonts and style sheets are not kept; chapters follow the reading order, not the table of contents file.
- RTF written by FileGrix: tables become tab-separated lines. RTF read by FileGrix: tables are read as tab-separated lines.
- Notebooks: images and rich outputs, execution counts and metadata. The Python script turns lines starting with `%` or `!` into comments.
- Mail: only From, To, Cc, Date and Subject are kept; attachments are listed by name, not extracted. An HTML-only message is converted from its HTML without loading images or styles. CSV and JSON write headers and counts only, never message text.
- Calendar and contacts: times are written as in the file, without time zone conversion; alarms, attendees, photos and attachments are not included.
- Tables: every value becomes text; the first row is the header.

Markdown to Word uses built-in styles for headings, lists (bullets restart per ordered list), quotes, code, links and tables with a simple grid.

## Tests

`test/convert/docConvert.test.js` (30 tests): round trips (Markdown to HTML to Markdown, Markdown to RTF and Word and back, including non-Latin text and characters outside the basic plane), script and event handler injection, unsafe links, truncated and non-zip files, a zip bomb, a part that lies about its size, entity expansion, deep XML, RTF and HTML nesting, encrypted entries, runaway MIME nesting, row caps, formula guards and the size limit. `test/e2e/convert-docs.e2e.mjs` converts a Markdown file to an HTML page through the real Convert button and dialog, checks that the script arrives escaped, and converts a CSV to a Markdown table.
