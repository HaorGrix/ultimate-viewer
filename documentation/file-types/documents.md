# Documents: PDF, Word, OpenDocument text, RTF and EPUB

Part of the [File Types Reference](../File-Types-Reference.md). Terms are explained in the [Glossary](../Glossary.md). Every statement here was checked against the source named in brackets, for example (see src/webview/pdfView.js). Email (`.eml`) has its own page: [email.md](email.md).

How a document reaches the screen is described once, in the main reference: the host (the part of the extension that runs in the editor) reads the file, sends the bytes to a web page inside the tab (the webview), and the page works out the real type from the content, not from the name. A file that cannot be drawn by its viewer is shown on the preview page instead (see [hex-and-other.md](hex-and-other.md)).

## PDF (.pdf) {#pdf}

**Detection.** The extension `.pdf` selects the main editor. The page then reads the content: a file counts as PDF when `%PDF-` appears in the first 1,024 bytes and only blank space or non-text bytes come before it, so plain text that merely mentions `%PDF-` is not treated as a PDF (see src/webview/formats.js). A PDF with no `N N obj` object marker in its first 512 KB is refused at once with the reason "It has no readable pages." (see src/webview/builtinViewers.js).

**What you see.** Pages scroll one under the other. Pages are drawn only when they come within about 900 pixels of the visible area, so a long PDF opens fast. Text is real, selectable text laid over each page (see src/webview/pdfView.js). The viewer engine is pdf.js (see the Glossary).

**View or edit.** PDF is the only document type with a built-in annotation tool. It is editable when the setting `ultimateViewer.allowEditing` is on, the file was sent as bytes (not streamed) and it is no larger than the smaller of 100 MB and `ultimateViewer.maxFileSizeMB` (see src/formats.ts and src/viewerProvider.ts). Otherwise it is read only.

### Controls

| Control | Id | What it does |
|---|---|---|
| Show outline | pdf-outline-toggle | Shows or hides the PDF's own table of contents (bookmarks). The button is hidden when the PDF has no outline. It is a toggle (aria-pressed). Entries without a target are disabled; sub-entries are nested up to seven levels. |
| Show page thumbnails / Hide page thumbnails | pdf-thumbs-toggle | Shows a column of small page pictures. Each is a button labelled "Page N"; clicking one scrolls to that page. The current page carries aria-current="page". Thumbnails are drawn only when they scroll into view. |
| Previous page | pdf-prev | Scrolls smoothly to the previous page. |
| Page number | pdf-page-input | A number box. Typing a number and leaving the box (or pressing Enter) goes to that page; the value is kept between 1 and the page count. |
| Page count | pdf-page-total | Shows "/ N". |
| Next page | pdf-next | Scrolls smoothly to the next page. |
| Zoom Out | pdf-zoom-out | Steps to the next lower zoom level. |
| Zoom label | pdf-zoom-level | Shows the zoom in percent. 100% is the starting view (1.25 times the page's natural size). |
| Zoom In | pdf-zoom-in | Steps to the next higher zoom level. |
| Fit | pdf-fit | Fits the first page's width to the window (window width minus 48 pixels). |
| Rotate page | pdf-rotate | Turns all pages 90 degrees clockwise per click. The turn is a view setting; it is never saved into the file. |
| Search in document | pdf-search-input | Search box (see Search below). |
| Previous match / Next match | pdf-search-prev, pdf-search-next | Move between matches and wrap around at the ends. |
| Search status | pdf-search-status | Announced politely (role status): "Match 3 of 12" or "No matches". |

Zoom steps are 50%, 75%, 100%, 125%, 150%, 200%, 300% and 400% requested; the real limits are 20% and 320% (scale 0.25 to 4), so the top step lands on 320% (see src/webview/pdfView.js). The same page controls are repeated in the global header: Copy link, Refresh, Theme, Print, Hidden, Changes (see the main reference, section 3).

### View modes, tools and page tools

A second toolbar (View and page tools) holds the scroll mode and page layout selects, the text selection and hand tools, presentation mode, document properties and page tools. The defaults come from the `ultimateViewer.pdf.*` settings; the layout is kept when the tab is hidden and shown again.

- **Scroll modes.** Vertical, horizontal, wrapped (pages fill a row, then wrap) and single page (Previous and Next, or the page box, change the page). **Spreads.** Odd pairs 1-2, 3-4; even leaves page 1 alone and pairs 2-3, 4-5. Previous and Next step by spread.
- **Hand tool.** Drag to scroll. It switches text selection off, so use the text selection tool before underlining. Annotation editing modes take the pointer first, so the hand tool does not pan over an active editing layer.
- **Presentation mode.** One page fitted to the window, a small control bar, arrow keys, Page Up and Page Down, Space, Home, End, Escape to leave. It asks for browser full screen and works inside the window when the editor refuses it (verified in the browser test harness only, not in a real editor).
- **Document properties.** Title, author, subject, keywords, creator, producer, dates, PDF version, page count, page size (with paper name), file size and features. All text comes from the file and is shown as plain text, control characters removed, 500 characters at most.
- **Underline and strikethrough.** Select text, then use the Underline or Strike through button. Each is a real annotation (Underline or StrikeOut with an appearance stream) appended to the file; undo and redo cover them. They are not selectable or editable after saving, only through other PDF tools.
- **Page tools.** Delete, rotate, extract (page list such as `1-3, 5, 8-`), merge (this document plus up to 19 chosen PDFs in an order you set) and reorder (thumbnails; arrow keys move focus, Alt plus an arrow key moves the page; no drag and drop). The result goes to the Save dialog as a new file named after the source. Unsaved annotations in the open document are included. Delete, extract and merge copy only the kept pages and leave out form fields, links to other pages, non-web actions and bookmarks; the dialog reports the counts. Password-protected PDFs and PDFs over 100 MB or streamed from disk are refused with a message. Parsing a very large or hostile file runs on the page thread, so it can pause the viewer briefly; there is no time limit, only the size and page limits.

### Annotation toolbar

Shown only when the PDF is editable. It is a toolbar named "Annotate" (id pdf-annotate-bar) with these buttons (see src/webview/pdfAnnotate.js):

| Control | Id | What it does |
|---|---|---|
| Highlight text | pdf-annotate-highlight | Turns highlight mode on or off. With text already selected, it highlights the selection at once when pressed from the keyboard. Announces "Highlight mode on. Select text to highlight it." |
| Add text | pdf-annotate-text | Text mode. Click the page, or press Enter on it, to add a text box. Announces "Text mode on. Click the page, or press Enter on it, to add a text box." |
| Draw | pdf-annotate-draw | Drawing mode. Announces "Drawing mode on. Drag on the page to draw." |
| Add image | pdf-annotate-image | Opens a file picker for PNG, JPEG, WebP or GIF, up to 10 MB. Messages: "Choose a PNG, JPEG, WebP or GIF image.", "That image is larger than 10 MB.", "That image file is empty.", "Scroll to a page first.", "The image could not be added.", and on success "Image added. Drag it into place, then press Delete to remove it." |
| Delete selected annotation | pdf-annotate-remove | Deletes the selected annotation (disabled until one is selected). Announces "Annotation deleted." |
| Undo annotation / Redo annotation | pdf-annotate-undo, pdf-annotate-redo | Step through annotation edits (disabled when nothing to undo or redo). |
| Highlight colour swatches | (five buttons) | Yellow #FFFF98, Green #53FFBC, Blue #80EBFF, Pink #FFCBE6, Red #FF6F7B. Each keeps black text at a 7:1 contrast ratio or better. Announces "Highlight colour: Yellow" and so on. |
| Status | pdf-annotate-status | Polite live region for all of the messages above, and "Annotation mode off." |

Every annotation object also has pdf.js controls with translated names: change colour and colour choices, text colour, drawing colour, remove text box, remove highlight, remove drawing, remove image, and eight resize handles ("Resize from the top left corner" and so on). Alert text for new objects: "Highlight added", "Text box added", "Drawing added", "Image added".

**Form fields.** Existing form fields (text boxes, check boxes, lists) can be filled when the PDF is editable. When it is not editable the fields are shown but disabled and keep their normal strength. Fields are given their own alternative text or field name as the accessible name, or "Form field". Note icons without text get the name "Annotation"; links without text get "Link" (see src/webview/pdfAnnotate.js).

### Keyboard

| Key | What it does |
|---|---|
| Ctrl+F (Cmd+F on Mac) | Moves focus to the search box and selects its text. |
| Ctrl+= or Ctrl++ (Cmd on Mac) | Zoom in one step. |
| Ctrl+- (Cmd on Mac) | Zoom out one step. |
| Enter in the search box | Runs the search the first time; with the same text and matches already found, goes to the next match. Shift+Enter goes to the previous one. |
| F3 / Shift+F3 | Next / previous match, even when the focus is not in the search box. |
| Escape in the search box | Clears the search and moves focus to the pages. |
| Ctrl+Z, Ctrl+Y (Cmd on Mac) | Outside text fields the key is taken over so the editor's own Undo and Redo do the work once (the editor calls back into the page). The Edit menu and the same keys therefore undo annotation edits. |
| Ctrl+P (Cmd+P) | Print (see Print). |

The pages area is labelled "PDF pages" and its label is updated to "Page N of total" as you scroll. Each page is a group labelled "Page N" and its canvas is hidden from assistive technology; the text layer carries the readable text.

### Search

- Case-insensitive, whole-document search over the text layer. It handles letters whose lower-case form has a different length (for example the dotted capital I) so highlights land on the right characters.
- Stops after 5,000 matches without saying so.
- It is not incremental: press Enter to start it.
- A scanned PDF with no text layer finds nothing ("No matches"); the viewer does no character recognition.
- Matches are painted on the text layer: other matches in one colour, the current match in a stronger colour.

### Editing and saving

- Saving (Ctrl+S or Save As; PDF has no Save button in the header) asks pdf.js for an incremental update: new data is appended and every original byte stays untouched. Before writing, the page compares the result with the original in 4 MB steps and refuses a result that does not start with every original byte (see src/webview/pdfAnnotateCore.js). The refusal message is: "The saved PDF did not keep the original file intact, so nothing was written."
- Nothing is lost silently, so there is no "lossy save" warning for PDF.
- Edits mark the tab as changed; hot exit keeps them in a backup.
- If editing is off the message in a status line under the controls is one of: "Editing is off: this PDF is larger than N MB." (read-only because of size), or "Editing is off for this PDF because it is streamed from disk." If `allowEditing` is off nothing is shown and the file is read only.
- If saving is attempted without editing: "Editing is off for this PDF, so there is nothing to save."
- Whether an annotated save of a password-protected PDF keeps its protection is not verified in code. The viewer does not mark an unlocked PDF read-only (it does so for Office, OpenDocument and zip files only).

### Limits and safety

| Limit | Value | At the cap |
|---|---|---|
| Load limit for bytes | `ultimateViewer.maxFileSizeMB` (default 100 MB) | A PDF above the stream threshold (32 MB) is not copied through the host: pdf.js reads it from its address (streamed). It then cannot be annotated. A PDF on a virtual file system cannot stream, so it falls under the load limit. |
| Edit limit | smaller of 100 MB and `maxFileSizeMB` | Opens read only with the "larger than N MB" notice. |
| Engine start time | 20 seconds | "The PDF engine did not start. Reopen the file, or check the Ultimate Viewer log." The timer is paused while a password dialog is open. |
| Search matches | 5,000 | Search stops there. |
| Hidden-content scan | 96 MB for PDF; streamed files are not scanned | "The file is larger than the scan limit (96 MB), so it was not scanned." / "This file is streamed from disk, so it was not scanned." |

Safety: scripts inside a PDF never run (document scripting is off, `isEvalSupported` is false, XFA forms are off) (see src/webview/pdfView.js). The page allows WebAssembly (needed for JPEG 2000 and JBIG2 images) but not JavaScript `eval` for PDF (see src/html.ts). Links inside a PDF open outside the editor only for `https`, `http` and `mailto` addresses and only after the host checks them again (see src/messages.ts); other link kinds are inert (`href="#"`).

**Password-protected PDF.** A dialog titled "This PDF is password-protected" asks for the password ("Enter the password to open it. It is used only to open this file and is never stored."). A wrong password shows "The password is incorrect. Try again." and asks again. Cancelling ends in the preview page with the reason "This PDF is password-protected and no password was entered." The password goes straight to pdf.js and the field is cleared afterwards (see src/webview/pdfView.js, src/webview/passwordPrompt.js).

**Damaged PDF.** The preview page opens with "This file could not be opened as PDF document: {reason} Here is a preview instead." and a hex preview of the start of the file.

### Print, export, links, AI

- **Print.** The PDF itself (with annotations if it is editable) is handed to the host, which writes a temporary copy and opens it in the system's PDF app, where the normal print dialog exists. If no app opens, a Save dialog is offered instead. Messages: "Opened {name} in your PDF app. Print it from there." or "Saved {name}. Open it to print." (see src/webview/printUi.js, src/printFile.ts).
- **Go to a place and Copy link.** Locations of kind `page` are understood (`#page=12`, optionally `&search=word` to search and jump to the first match on that page, and `&rect=x,y,w,h` to outline a box; values up to 1 are fractions of the page, larger values are points at 100%). A missing page gives "Could not find page N. The document has M pages." The Copy link button copies the current page (see src/webview/location.js, src/webview/builtinViewers.js).
- **Ask AI.** A selection of text sends its text with the page number (or first and last page, or the character range within one page) (see src/webview/aiViewers.js).
- **Remembered place.** Page and zoom are remembered when the tab is hidden and restored (see src/webview/session.js).
- **Hidden-content scan.** Covers annotations and their text, embedded files, JavaScript, launch, URI, remote and submit actions, XFA forms, layers switched off, document information and XMP metadata, form field values and tooltips, text drawn invisibly, in white, under 2 pt, outside the page or on a hidden layer, and data after the end of the file. Not covered: text covered by an image or shape, contents of embedded files, and everything in an encrypted PDF (see src/webview/hidden/pdfScan.js).
- **Review changes diff kind.** Text per page, shown as "Changed pages" (see src/review/compare.ts).
- **Headless extraction.** Text per page, outline, annotations and form field values. Not covered: images and OCR of scanned pages (see src/extract/extractors/pdf.ts).
- **Languages.** English and Bengali for every label above; the pdf.js annotation controls are translated through the same table.
- **Known limits.** No page-by-page select of pages to delete or reorder; no signing; rotation is not saved; no character recognition.

## Word (.docx) {#docx}

**Detection.** `.docx` selects the main editor. The content decides: a zip containing `word/document.xml` is a Word file (see src/webview/formats.js). A password-protected Word file (an old-style container holding `EncryptionInfo` and `EncryptedPackage`) is caught first and asks for the password (see Password-protected Office files).

**What you see.** Pages drawn by the docx-preview library: formatting, tables, images, headers and footers. The page is scaled down (never up) to fit the window width, so a narrow window shows a smaller page (see src/webview/docxEditView.js). The tab shows only the pages; there is no zoom control.

**View or edit.** Read only by default. Editing is opt-in with `ultimateViewer.editWordDocuments` (default off) and also needs `allowEditing`. When both are on, an Edit button appears in the header.

### Controls

| Control | Id | What it does |
|---|---|---|
| Edit / Preview | global-tb-edit | Switches editing on (the label turns to "Preview" and the button is pressed) and off. When the file cannot be edited the page says "This document cannot be edited here: {reason}". |
| Save | global-tb-save | Asks the host to save (same as Ctrl+S). |
| Theme | global-tb-appearance | "Match theme colours" / "Original colours". Only for PDF and Word. In a dark theme it inverts the page colours (images are counter-inverted so photos look normal). In a light theme it changes nothing (see src/webview/viewer.css). Starting state comes from `ultimateViewer.pageAppearance`. |
| Undo / Redo | docx-tb-undo, docx-tb-redo | Step through edits. |
| Font Family | docx-tb-font-family | Arial, Inter, Roboto, Times New Roman, Courier New, Georgia, Verdana. |
| Font Size | docx-tb-font-size | Small, Normal, Large, Huge (written as 8, 11, 16 and 24 points). |
| Bold, Italic, Underline, Strikethrough | docx-tb-bold, docx-tb-italic, docx-tb-underline, docx-tb-strike | Toggle the formatting of the selection. Ctrl+B, Ctrl+I, Ctrl+U also work in the page. |
| Text Color | docx-tb-text-color-btn, docx-tb-text-color | Colour of the selected text. |
| Align Left, Align Center, Align Right, Justify | docx-tb-align-left, docx-tb-align-center, docx-tb-align-right, docx-tb-align-justify | Paragraph alignment. |
| Highlight Color, Bullet List, Numbered List | docx-tb-fill-color-btn, docx-tb-list-bullet, docx-tb-list-check | Disabled (aria-disabled) with the explanation "Not available for Word files yet: it could not be saved without changing the document." |

The editing toolbar is shown only while editing. Controls appear in the order of the table. Sizes map to half-points 16, 22, 32 and 48 (see src/webview/docxEditView.js).

### Editing and saving

- The file is never rebuilt from what is drawn. The original package is kept; `word/document.xml` is held as text with a model of its paragraphs (see src/webview/docxModel.js). An edit in the page is mapped back to its paragraph and only that paragraph's text is changed. Saving replaces only `word/document.xml` inside the original zip; every other part keeps its exact bytes (see src/webview/docxZip.js). A save with no edits writes the original bytes unchanged. This is "byte-preserving": the unchanged parts are identical byte for byte.
- Shown but not editable (marked with a striped edge and the tooltip "This part is read-only. It is kept unchanged."): fields, tracked changes, comments, footnotes, content controls, equations, text boxes, hyperlinks, headers and footers. When editing starts the page says: "Parts with a striped edge are read-only and stay unchanged: fields, tracked changes, comments, footnotes, headers and footers."
- Messages while editing: "Select some text first." (formatting with no selection), "That part is read-only, so the change was undone.", "The change could not be applied: {reason}". Drag and drop inside the page is blocked while editing; a paste is split into lines.
- Edits are written to the model about 800 ms after typing stops (300 ms after a composition input ends).
- Undo and Redo are available from the toolbar buttons, Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, and from the editor's Edit menu.
- If the model cannot be built the page still shows the document, but Edit explains why: "The file has no document part.", "The document part is too large." (above 50 MB), "The document is not UTF-8 text." or the model's own message ("Nesting is too deep." above 200 levels, "The document has too many paragraphs to edit." above 100,000).
- Before writing, the edited XML is parsed; if it is not valid the save fails with "The edited document is not valid, so nothing was written."
- Password-opened files are read only for good (below).

### Limits and safety

| Limit | Value | At the cap |
|---|---|---|
| Load limit | `maxFileSizeMB` (100 MB default) | Message "{name} is {size} MB, above the {limit} MB limit. Raise \"ultimateViewer.maxFileSizeMB\" to open it." |
| Editable file size | 200 MB (zip reader input limit), 5,000 zip entries, 50 MB for `document.xml` | Editing explained as unavailable; the document is still shown. |
| Hidden-content scan | 128 MB | Not scanned, with a message. |

If docx-preview cannot draw the file, the page falls back to the plain paragraphs of the document (text only) in the document pane with the note "Showing the text only: the full layout could not be drawn." If even that finds no text the preview page explains the error. XML that is not strictly valid (unclosed tags, stray ampersands, a known bad `w:t` pattern) is repaired in memory so that files Word accepts also open here (see src/webview/viewer.js). Macros are never run.

### Print, links, AI

- **Print.** Each drawn page becomes a print page (landscape pages stay landscape); at most 250 pages are printed, then "Printing stopped after N pages." (see src/webview/printProviders.js, printCore.js).
- **Go to a place and Copy link.** Locations `paragraph` (`#paragraph=5`) and `heading` (`#heading=Roadmap`). Messages: "Could not find paragraph N. The document has M paragraphs." and "Could not find the heading {name}." The Copy link button copies the first paragraph at least partly on screen.
- **Ask AI.** Selected text with the paragraph number and heading path.
- **Hidden-content scan.** Hidden runs, tiny text, text coloured like its background, tracked changes, comments, headers and footers, remote templates, fields that run programs and macros by name. Not covered: text covered by a shape, theme tints (see src/webview/hidden/wordScan.js).
- **Review changes.** Paragraph diff.
- **Headless extraction.** Headings, lists, tables, headers and footers, footnotes, comments and tracked changes (when `extract.includeComments` is on), text boxes, hyperlinks. Equations and charts are not covered; images only by alternative text (see src/extract/extractors/docx.ts).
- **Not supported.** Spell check, comments editing, lists and highlight in the toolbar, images editing.

### Password-protected Office files {#office-password}

For `.docx`, `.xlsx`, `.pptx` and their relatives locked by Office's own password feature, a dialog titled "This {app} is password-protected" asks for the password. Supported: Agile encryption (Office 2010 and later; hash rounds up to 1,000,000) and Standard encryption (Office 2007). A correct password opens the file **read only for good**: the editing buttons are hidden and a note reads "Opened with a password. Read-only: saving would remove the protection." (role status). Every message that could write the file back is dropped, and Save answers "Saving was refused. This document was opened with a password, and saving would remove the protection." A live refresh of such a file asks for the password again ("Updated {time}. The password is not kept, enter it again."). The password is held only while it is checked.

If the dialog is cancelled the preview page shows: "This {app} is password-protected and no password was entered. Reopen the file to try again, open it with the app that made it, or save an unprotected copy to view it here." Other outcomes: "The password is incorrect. Try again.", "This file uses an encryption method that Ultimate Viewer cannot open. Open it with the app that made it.", "This file asks for more password work than the viewer allows, so it will not be opened. It may be damaged or hostile.", "The password is right, but the file has been changed or damaged, so it will not be opened.", "This file is too large to open with a password here." (200 MB). While checking, the dialog shows "Checking the password... N%" (see src/webview/passwordFlow.js, cryptoOffice.js, cryptoCore.js).

## OpenDocument text (.odt) {#odt}

**Detection.** The zip's `mimetype` entry says `application/vnd.oasis.opendocument.text`, or the body of `content.xml` is a text body (see src/webview/formats.js).

**What you see.** Plain paragraphs in reading order, drawn as `<p>` elements in the document pane (id doc-viewer, label "Document"). Formatting, tables, images, headers and footnotes are not drawn. Tracked changes, form controls, presentation notes and comments are skipped. Spaces, tabs and line breaks are kept. An empty document shows "This document has no text." (see src/webview/docView.js, src/webview/formats.js).

**Read only.** No toolbar except the global header.

**Limits.** XML member limited to 50 MB, 5,000 entries, 200 levels of nesting, file input 200 MB (see src/webview/formats.js).

**Password-protected.** Files encrypted by LibreOffice or Apache OpenOffice as ODF 1.2 with AES (128, 192 or 256 bit) and PBKDF2 ask for a password and open read only like Office files above. Not supported, with the message "This OpenDocument file uses the old Blowfish encryption of ODF 1.0 and 1.1 that Ultimate Viewer cannot open. Open it with LibreOffice, or save it again as ODF 1.2 with a password." The newest AES-256-GCM with Argon2id variant is also not supported (see src/webview/cryptoOdf.js).

**Print.** The paragraphs as a flowing document. **Ask AI.** Selected text with a paragraph number and heading path. **Copy link / go to.** Not available (no locations). **Hidden-content scan.** Only the entry names inside the package are checked; text, comments and hidden formatting inside the ODT are not (see src/webview/hidden/index.js). **Review diff.** Paragraphs. **Headless extraction.** Headings, lists, tables, headers and footers, footnotes, comments, tracked changes (partly), text boxes (see src/extract/extractors/odf.ts).

**Damaged file.** Messages from the reader: "This file has no document content (content.xml is missing)", then the preview page.

## Rich Text Format (.rtf) {#rtf}

**Detection.** The file starts with `{\rtf` (see src/webview/formats.js). A file named `.rtf` whose bytes are not text and not RTF reaches the preview page with "The contents do not look like a Rich Text Format document file. It may be damaged, or have the wrong extension. Here is a preview instead." (the wording is built from the label of the expected type, and only for binary content; see src/webview/viewer.js). A file named `.rtf` that is plain text gets the generic preview page ("There is no dedicated viewer for this kind of file, so here is a preview.").

**What you see.** Plain paragraphs of the body text. Font tables, colour tables, style sheets, document info, pictures and list tables are skipped. Text in code page 1252 and Unicode escapes are decoded. Nested groups deeper than 200 levels stop the read. An empty result shows "This document has no text."

**Read only.** Print, Ask AI and the other cross-cutting features work as for ODT. Headless extraction reads body text; tables partly, no headers or pictures (see src/extract/extractors/rtf.ts).

## EPUB (.epub) {#epub}

**Detection.** A zip whose `mimetype` says `application/epub+zip`, or that has `META-INF/container.xml` (see src/webview/formats.js).

**What you see.** The title (or "Untitled"), the author, and each chapter in reading order as a section with a heading. The chapter HTML is cleaned by DOMPurify: scripts, styles, forms, frames and similar tags are removed and links keep only `http`, `https`, `mailto` and `#` targets. Images, audio and video are replaced by their alternative text in brackets (or "[Image]") so nothing is fetched. The EPUB table of contents is not used. Chapters are titled from their first heading, or "Chapter N".

**Limits.** At most 5,000 chapters, 100 MB of chapter text in total, 50 MB per chapter. Errors: "This EPUB has no package file (.opf)" and "This EPUB has no readable chapters".

**Read only.** Print (flowing document), Ask AI (paragraph and heading path), review diff (paragraphs), headless extraction of the chapter text (images and table of contents not covered).

## Word reading tools, templates and macro files (added 2026-11-10)

The Word viewer (id `docx`) now has a reading bar above the page (see src/webview/docxTools.js).

| Control | What it does |
|---|---|
| Outline | Opens a list of the headings (paragraphs whose Word style is a heading or title) and scrolls to the one you press. |
| Search in document | Finds text in the drawn paragraphs. Enter and Shift+Enter move to the next and previous match, Match case switches case sensitivity, Ctrl+F or Cmd+F focuses the box. Matches are marked with the CSS Custom Highlight API, so the text is not changed. At most 5,000 matches are kept. |
| Zoom out, zoom in, reset | 50, 75, 100, 125, 150, 200 and 300 percent; Ctrl or Cmd with plus, minus or 0. |
| Show comments, Show tracked changes | Redraw the page with docx-preview's `renderComments` and `renderChanges`. They are off by default and are refused while editing (editing asks you to turn them off first). |

`.dotx`, `.dotm` and `.docm` use the same viewer. They are always read-only and no macro is run. The viewer reads the file's content, not its name, so any zip with a Word document part opens here.

