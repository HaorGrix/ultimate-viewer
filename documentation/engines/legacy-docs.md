# Legacy documents engine

Opens older Office files, e-books, Visio and iWork bundles, and mail, calendar and contact files in one read-only viewer (`legacy`, pane `legacy-viewer`). Two more types reuse existing viewers: `.xlsb` goes to the spreadsheet viewer (read-only) and `.ott` to the document viewer. Every parser is plain JavaScript in `src/webview/engines/legacy/`, runs inside the page, makes no network call and executes nothing from the file.

## Types
| Type | What is shown | Not decoded |
| --- | --- | --- |
| doc, dot, wps (Word 97 binary) | body text, table rows, title and author from the properties | headings and styles, lists, images, headers, footers, footnotes; password-protected files are reported only |
| ppt, pps (PowerPoint 97) | slide titles and text, notes (in file order) | layout, shapes, pictures, animation; notes may not line up with slides |
| msg (Outlook) | From, To, Cc, date, subject, body (plain, or HTML as text), attachment names and sizes | compressed RTF bodies, attachment contents |
| mobi, azw3, fb2 | metadata, cover, text split into chapters | DRM books, Huffman/CDIC compression; AZW3 (KF8) markup is flattened so chapter breaks are approximate |
| vsdx (Visio) | page list, shape text, embedded images | geometry, connectors, styles |
| pages, numbers, key (iWork) | preview image, text found in the document parts | order, layout, tables, formulas, charts, slide structure |
| mbox | message list: headers, body, attachment names | attachment contents |
| ics, vcf | events and contacts as cards, raw text one button away | contact photos |
| xlsb | spreadsheet viewer through the bundled SheetJS (read-only) | formatting and formulas as in `.xls` |
| ott | document viewer (the ODF text reader) | as `.odt` |

`.dot` is opened here only when the content is a Word template. A `.dot` that is Graphviz text stays with the text engine, and `*.dot` is not in the default selector. `.wps` is read only when it is a Word 97 binary; a Microsoft Works `.wps` is reported as not decodable.

## Compound file reader (`cfb.js`)
Shared core for doc, ppt and msg. It checks the signature and sector sizes, walks the FAT and DIFAT chains with a visited set and a length bound (a loop is an error, not a hang), caps sectors (4,194,304), directory entries (20,000) and stream size (128 MB), and bounds-checks every sector and mini sector read.

## Limits
- Text blocks on screen: 20,000 (the rest is cut with a note). Table rows per table: 2,000. Images: 24 per file, JPEG, PNG, GIF and WebP only (shown from blob URLs, never SVG).
- mbox: 5,000 messages, 2 MB read per message. ics and vcf: 5,000 cards. E-book text: 12 MB, 2,000 chapters. Visio: 50 pages. iWork: 4,000 text runs. Zip parts: 5,000 entries, 20 MB each.
- PowerPoint walk: depth 24, 400,000 records. fb2: element depth 64.
- The normal `ultimateViewer.maxFileSizeMB` limit applies first.

## Keys and settings
No new settings. Entries are native `details` elements (Enter or Space opens one). "Show raw text" on mbox, ics and vcf switches to the file text and back. Strings use `t()` with English keys; the Bengali pass is separate.

## Overlap with the text engine
`ics`, `vcf` and `mbox` are also in the text engine list. They are deliberately shared: all three are in the viewer's editor selector (so the cards viewer is offered and, as a default custom editor, opens them), while the takeover rules and the editing rules still treat them as text engine types (a tab opened as text is not taken over, and they stay editable in the text engine). "Reopen Editor With" switches between the two. `test/textEngine.test.ts` carries the explicit allow list.

## Tests
`test/legacyDocs.test.js` (unit, hand-built compound files, MOBI, PowerPoint streams and Snappy blocks; small fixtures under `test/fixtures/legacy/`). Truncated, damaged, looping and over-deep inputs are covered.
