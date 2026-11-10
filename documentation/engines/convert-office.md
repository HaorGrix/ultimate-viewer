# Office extraction converters

The Convert menu offers text, Markdown, HTML, CSV and JSON for older and less common Office-style files. The module is `UVOfficeConvert` in `src/webview/engines/convert/officeConvert.js`. It writes no binary parser of its own: it reuses the legacy readers (`engines/legacy/`), the vendored SheetJS, and the safe zip and XML walkers of the document converters (`docZip.js`, `docXml.js`, `docModel.js`). Only the OOXML and OpenDocument presentation XML is read in this file. Nothing leaves the page.

## What is offered
| Types | Targets | What is written |
| --- | --- | --- |
| ppt, pps, pptx, pptm, ppsx, potx, odp | txt, md, html, csv, json | One section per slide: title, text, speaker notes. CSV columns: slide, title, text, notes |
| key, pages, numbers | txt, md, html, json | Text found inside the file; if none can be decoded the conversion stops and says the content is not decoded |
| doc, dot, wps | txt, md, html | Paragraphs and table rows from the legacy Word reader |
| xlsb, xltx, xltm | CSV files in a zip (one per sheet), json | Saved values of every sheet (up to 200 sheets, 100,000 rows, 1,000 columns) |
| vsdx | txt, md, html, csv, json | Shape text per page; CSV columns: page, text |
| fb2, mobi, azw3 | txt, md, html | Chapters as headings with their text |
| msg | txt, md, html, email-style text | Subject, From, To, Cc, Date, body, attachment names. Email-style text has mail headers and is saved as `.txt` (rename to `.eml`) |

Outputs use only formats already allowed in the Save dialog (txt, md, html, csv, json, zip). Types that `docConvert` or `tableConvert` already convert are not offered again.

## What is lost (shown in the loss dialog)
- Presentations: layout, pictures, charts, shapes without text, animations, transitions, formatting; slide numbers, dates and footers. In the 97 format, speaker notes cannot be matched to slides, so they follow the slides and are left out of CSV and JSON rows.
- Keynote, Pages, Numbers: order, layout, styles, images, tables, formulas.
- Word 97: headings, styles, lists, images, headers, footers, footnotes.
- Spreadsheets: formulas, formatting, charts, merged cells, macros. Dates become ISO text.
- Visio: geometry, connectors, styles, images. E-books: images, cover, fonts, links. Outlook: attachment contents, inline images, rich formatting.
- CSV cells that start with `=`, `+`, `-` or `@` get a leading apostrophe so a spreadsheet does not run them.

## Limits and safety
Source up to 64 MB (the normal file limit applies first). Zip-based files are checked before unpacking (entry count, declared sizes, compression ratio, encryption, Zip64). XML with entity definitions is refused; depth, node count and time are capped; each slide is capped at 50,000 text runs; 2,000 slides. The converter never rejects: failures come back as `{ ok: false, error: { code, message } }`.

## Registration
The module appends `{ global: 'UVOfficeConvert' }` to `window.UVConvertGroups` and is listed in `scripts.json` right after `docConvert.js` because it needs the document converter modules loaded first (`convertExtras.js` reads the group list when the menu opens, not at load).

## Tests
`test/convert/officeConvert.test.js`: fixtures are built in the test (JSZip, the legacy builders, SheetJS). Truncated, wrong-type and entity-bomb inputs are covered.
