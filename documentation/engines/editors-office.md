# Office copy editors

Three small editors for Office-style files. All are off unless the setting `ultimateViewer.allowEditing` is on. None of them writes over the file you opened: the result is always a new file chosen in the editor's Save dialog (the `exportFile` message), after a confirmation that lists the changes and what the copy loses. The host refuses in-place writes for these types (`isEditable` stays false), so even a bug in the page cannot overwrite the original.

A button appears in the header only after the viewer has drawn the file. If the file is damaged and the viewer falls back to a preview, there is no editor.

## Spreadsheets: xlsm, xltx, xltm, xls, xlsb, ods
The normal spreadsheet cell editor (typing, paste, formats, undo and redo) works on these files. The header button **Save as new .xlsx** writes the workbook as it is now through ExcelJS. Ctrl+S and the Save button do nothing for these files, and editing does not mark the document as changed.

Loss statement shown in the confirmation:
- Macros (xlsm, xltm) are dropped. Template settings (xltx, xltm) are dropped.
- xlsm, xltx and xltm are read by ExcelJS, so formulas keep their text. Charts, pictures, pivot tables, form controls, slicers, sparklines and some conditional formatting may not be kept.
- xls, xlsb and ods are read as values by SheetJS or the OpenDocument reader: formulas are saved as their last calculated values and cell formatting is not carried over.
- The copy is always .xlsx. Writing .ods was not chosen: the workbook passes through ExcelJS cells, and an ods written from cell text would turn numbers into text.
- ots and fods are not opened by the spreadsheet viewer, so they have no editor.

## Word-family text: dotx, dotm, docm, odt, rtf, doc, wps, epub
**Edit text** opens a panel with one row per block: a type (paragraph, heading 1 to 4, bullet or numbered item), the text, bold and italic for a whole paragraph, move up and down, insert below and delete. Tables show as a grid of text boxes. Undo, Redo (50 steps) and Reset to the original are in the toolbar. **Save as new .docx** writes the blocks with the project's own small writer.

Where the blocks come from:
- dotx, dotm, docm: `word/document.xml` (heading styles, list paragraphs, tables, whole-paragraph bold and italic; text boxes and deleted text are skipped).
- odt, rtf: the existing reader's paragraph text. Headings, lists and tables are shown as paragraphs.
- doc, wps: the legacy reader's text blocks and tables.
- epub: book title, author, chapter titles, then headings, paragraphs, lists and tables of each chapter.

Loss statement: only text is kept. Page layout, fonts, colours, headers, footers, pictures, comments, tracked changes and fields are dropped. Macros (docm, dotm) and template settings are removed. The writer (`docxWriteCore.js`) builds fixed parts from fixed templates (content types, relationships, styles for Normal, Heading 1 to 6, List Paragraph and Table Grid, numbering for bullets and numbers, core properties) and puts all text through XML escaping, so text cannot add markup.

## Slides: pptx, pptm, ppsx, potx
**Edit slides** lists the slides in order with the text of each shape's paragraphs. You can change paragraph text, move slides up or down and delete slides (never the last one). **Save as new .pptx** edits the XML inside a copy of the original zip: pictures, layouts, masters, themes and notes are copied byte for byte. A changed paragraph keeps its paragraph properties, the first run's look and its end-of-paragraph properties; other formatting inside that paragraph becomes one style. Line breaks typed into a paragraph become spaces.

Deleting a slide also removes its relationship, content-type entry, slide part and notes page. A slide that another kept slide links to cannot be deleted (the link would dangle); the save stops and says so. Slide sections and custom shows are removed when slides are moved or deleted, because they list slide ids in the old order. pptm: the VBA project, its relationship and its content type are removed. ppsx and potx: the content type becomes a normal presentation.

odp is not supported: it is not a PowerPoint package, so there is nothing to edit in place and a new deck would have to be built from scratch.

## Limits and safety
Every part read is capped (8 MB of XML for a slide, 32 MB for a Word body; 16 million characters per XML text), inflated with a running byte count so a compressed bomb stops early, and refused if it declares a DOCTYPE or ENTITY. At most 2,000 slides, 20,000 package parts, 200,000 Word blocks (20,000 for reading), 200 table columns and 20,000 table rows. Relationship targets must stay inside the package (no `..`, no drive letters, no URLs). XML is scanned with `indexOf`, never a backtracking pattern over the whole document. No network, no eval, no native code.

## Where the code is
All in `src/webview/engines/editorsOffice/`:
- `officeXml.js`: XML escaping, hostile-XML guard, capped reads, element scanning.
- `pptxEditCore.js`, `wordEditCore.js`, `docxWriteCore.js`, `sheetCopyCore.js`: pure logic, tested in `test/officeEdit.test.js`.
- `officeShell.js`: the panel frame, the confirmation dialog and the export hand-off.
- `wordEditUi.js`, `pptxEditUi.js`: the two panels. `officeEditUi.js`: wraps each viewer's render to offer the header button.
- `officeEdit.css`: theme tokens only, one column from 320 px up.
- Shared files touched: `src/formats.ts` (copy-edit set), `src/messages.ts` and `src/exportFile.ts` (`pptx` export format), `src/webview/spreadsheetView.js` (copy mode and `copyBytes`), `src/webview/scripts.json`, `package.json` (e2e list), `test/copyEdit.test.ts`.
- Browser test: `test/e2e/editors-office.e2e.mjs` (all four areas, 320 px, no unsafe-eval).

## Not verified
Run inside a real editor window: the Save dialog and the host's refusal of in-place writes are covered by the message and format tests, not by an integration test. Output files were checked by reading them back with our own readers and ExcelJS, not by opening them in Microsoft Office or LibreOffice. No Bengali strings were added (English keys fall back). The old sample files for xls and xlsb in the samples folder are damaged, so those two formats were tried with files written by SheetJS.
