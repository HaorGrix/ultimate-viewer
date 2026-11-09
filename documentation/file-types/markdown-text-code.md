# Markdown, plain text and code

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

Only Markdown has a full viewer. Plain text, JSON, HTML, source code and every other text file have no registered extension: they open in the normal text editor by default. They reach Ultimate Viewer only through "Open With > Ultimate Viewer (any file)" or the Explorer command "Open With Ultimate Viewer", and then they are shown on the **preview page** described in the second half of this file.

## Markdown (.md, .markdown) {#markdown}

**Detection.** `.md` and `.markdown` select the main editor. A text file with either extension is treated as Markdown whatever its content (see src/webview/viewer.js). Binary content under these names goes to the preview page with the "contents do not look like" wording.

**What you see.** A rendered document with a table of contents sidebar. Rendering is done by the marked library with GitHub-style rules (`gfm: true`), then every piece of HTML passes through DOMPurify (see src/webview/md.js, mdRich.js). The result is drawn in a region labelled "Markdown document" (id markdown-container).

| Feature | Behaviour |
|---|---|
| Headings | Get GitHub-style ids (lower case, punctuation removed, spaces to hyphens, repeats numbered `-1`, `-2`), prefixed `user-content-` so a heading called "title" cannot damage the page. In-page `#heading` links scroll to the heading. |
| Table of contents | A collapsible block "Table of contents" (details and a navigation landmark with the same name) beside the text, shown only when the document has more than one heading. The heading in view carries `aria-current="location"`. |
| Front matter | A leading `---` block of simple `key: value` lines, inline lists `[a, b]` and `- item` lists is shown as a collapsed "Front matter" table. It is only parsed, never evaluated. |
| Code highlighting | highlight.js; token colours are corrected until they reach a 4.5:1 contrast with the code background in the current theme. |
| Maths | KaTeX: inline `$x^2$`, display `$$ ... $$` and fenced `math` blocks. Trust is off, errors are shown as text and the formula size and macro expansion are limited. |
| Mermaid diagrams | Fenced `mermaid` blocks, drawn with security level "strict", in the editor's colours, and drawn again when the theme changes. A diagram that fails shows its source and "Diagram could not be drawn: {reason}". Each diagram is an image with the label "Diagram". |
| Graphviz diagrams | Fenced `dot`, `graphviz` or `gv` blocks, laid out by a WebAssembly build of Graphviz, loaded on first use. A DOT source above 64 KB is refused: "The DOT source is N KB; the limit is 64 KB." Links in the figure may point only inside the figure. |
| PlantUML | Not drawn. The block is kept as code under the note "PlantUML diagrams are not drawn: PlantUML needs Java or a server, and this viewer never uses the network." |
| Images | Only `data:image/...` pictures are drawn. Every other image, local or remote, becomes a placeholder "Image not shown" with the alternative text and the path, because nothing is fetched. |
| Links | `http` and `https` links open in the browser (after the host checks them again) and carry a hidden hint "(Opens in your browser)". `#` links scroll in the page. Relative links to other files and any other kind of link do nothing. |
| Raw HTML | Cleaned: `style`, `form`, `input`, `button`, `textarea`, `select`, `iframe`, `object` and `embed` tags and `style` attributes are removed; custom data attributes are off. As a consequence the check boxes of task lists (`input`) are not drawn (derived from the list, not run). |
| Theme | Colours come from the editor's theme; diagrams and code colours follow theme changes. The Theme button is not offered for Markdown. |

**View or edit.** Editable (when `allowEditing` is on, the default). Buttons in the global header:

| Control | Id | What it does |
|---|---|---|
| Edit / Preview | global-tb-edit | Switches between the rendered view and the source editor (a plain text box labelled "Markdown editor"). On the way back the preview is drawn again from the typed text. |
| Save | global-tb-save | Saves with Ctrl+S semantics. |
| Export | global-tb-pdf | A menu button (aria-haspopup menu) labelled "Export" with three items: HTML page (.html), PDF document (.pdf), Word document (.docx). |
| Slides | global-tb-slides | "Present as slides": opens the slide show (below). Needs the rich renderer: otherwise "Slides need the rich Markdown renderer." |
| Print | global-tb-print | Print (below). |

The edit toolbar (id markdown-toolbar) is shown only in edit mode and wraps the selection (or inserts at the caret):

| Control | Id | What it inserts |
|---|---|---|
| Undo, Redo | md-tb-undo, md-tb-redo | Step through the text history (a snapshot is taken 800 ms after typing stops and around each toolbar action). Ctrl+Z and Ctrl+Y work in the box; the editor's Edit menu works too. |
| Bold | md-tb-bold | `**selection**` |
| Italic | md-tb-italic | `*selection*` |
| Strikethrough | md-tb-strike | `~~selection~~` |
| Inline Code | md-tb-code | `` `selection` `` |
| Heading 1, Heading 2, Heading 3 | md-tb-h1, md-tb-h2, md-tb-h3 | `# `, `## `, `### ` before the selection. |
| Insert Link | md-tb-link | `[selection](url)` |
| Insert Blockquote | md-tb-quote | `> ` |
| Bullet List, Numbered List | md-tb-list-bullet, md-tb-list-num | `- `, `1. ` |
| Insert Table | md-tb-table | A two-column template table. |

**Keyboard.** In the editor: Ctrl+Z, Ctrl+Y (Cmd on Mac). Nothing else is bound; Tab moves focus out of the text box as usual.

**Saving.** The text is written back as typed; the original byte order mark (UTF-8 or UTF-16) and line ending (LF or CRLF, whichever was dominant) are restored (see src/webview/formats.js `encodeTextFile`). Nothing is rebuilt from the preview, so there is no lossy warning. Invalid UTF-8 is read as Windows-1252.

### Export menu {#md-export}

Built from the current text, including edits that are not saved yet. One export can run at a time ("An export is already running."). A status line (role status, a progress bar named "Export progress") reports each step, and the final line tells where the file went: "Choose where to save {name}" (a Save dialog opens next to the source file; the viewer cannot write files itself). Failure: "Export failed." with the reason. A skew message appears if the extension was updated on disk: "Ultimate Viewer was updated and this window still has the old version. Reload the window and try again."

| Feature | Behaviour |
|---|---|
| HTML page | A standalone file: no scripts, no remote resources, with a policy meta tag that forbids both. Light colours by default, dark when the reader's system asks for it. Embeds the Bengali font when the text contains Bengali. Title and author come from the front matter, or the file name. |
| PDF document | Built one page at a time so memory stays low. Pages are pictures (the text cannot be selected); headings stay with the block after them, table rows and code lines are not cut where a break can be avoided. Paper is A4, or Letter for en-US, en-CA, en-PH, es-MX, es-US, fil and tl. Margins 14 mm top and bottom, 12 mm sides. Status "Preparing the PDF...", "Laying out the pages...", "Page N of M". A Cancel button is shown for PDF only: "Export cancelled." |
| Word document | Real Word structures (headings, lists up to 8 levels, tables with alignment, code with a grey fill in Consolas, images up to 600 px wide). Status "Reading the document...", "Building the Word document...". |
| Limits | Word: 60,000 elements, 40 MB of images, a code block of 20,000 lines; Mermaid and Graphviz diagrams are turned into PNG pictures of at most 4,096 pixels on a side. PDF: 2,000 pages, 150 MB of page images, 250,000 elements. Title and author for all three come from the front matter, or the file name. |
| Limit messages | "This document is too large to export. Split it and try again.", "This document needs more than 2000 pages, the limit for PDF export. Export it as HTML or Word instead.", "The PDF would be larger than 150 MB, the limit for PDF export. Export it as HTML or Word instead.", "The images in this document are too large to export." |

(see src/webview/mdExport.js, mdPdf.js, mdExportUi.js, and src/exportFile.ts)

### Slides {#md-slides}

The Slides button splits the document at horizontal rules (`---`, `***`, `___`) and at level 1 and 2 headings, ignoring those inside code fences and maths blocks. Speaker notes (a "Note:" line, or an HTML comment starting "notes:") are removed and never shown. At most 500 slides; beyond that the slide show says "Only the first N slides are shown." If there is nothing to show: "There is nothing to show as slides."

The slide show is a full-window modal dialog labelled "Slide show" with these controls:

| Control | What it does |
|---|---|
| Previous slide | Back one slide. |
| Next slide | Forward one slide. |
| Full screen (F) | Toggles full screen (hidden if the browser cannot). |
| Close slide show (Escape) | Closes the dialog. |
| Position text | "Slide N of total", announced politely. |
| Slide progress | A progress bar with minimum 1 and maximum total. |
| Keys: Right, Down, Page Down, Space, Enter | Next slide. |
| Keys: Left, Up, Page Up, Backspace | Previous slide. |
| Keys: Home, End | First, last slide. |
| Keys: F | Full screen. |
| Keys: Escape | Close. |
| Key: Tab | Moves focus among the dialog's buttons only; focus is trapped. |

Each slide is a section with role description "slide" and the label "Slide N of total". Content is scaled down to fit (never below 55 percent) (see src/webview/mdSlides.js).

### Other behaviour

- **Print.** The rendered document as a flowing layout with headings kept with the following text; 250 pages at most ("Printing stopped after N pages.").
- **Go to a place and Copy link.** `#L40` / `#L40-52` / `#line=40` and `#heading=Roadmap`. In edit mode a line is selected in the text box; in the preview the matching block is scrolled to the top and outlined for about two seconds (a plain outline if the reader asked for less motion); if blocks cannot be matched to lines the page scrolls proportionally. Messages: "Could not find line N. The file has M lines." and "Could not find the heading {name}." Copy link gives the line at the top of the screen (or the caret line while editing).
- **Ask AI.** In the preview: selected text with its heading path (no line numbers, because the renderer keeps none). In the editor: selected text with start and end line.
- **Live refresh and review.** Reloads when the file changes on disk (unless there are unsaved edits and the setting is `unlessEdited`, see the main reference). Review diff is by line and, for the preview, shown as "Changed lines".
- **Remembered place.** Scroll position; edit mode is not remembered.
- **Hidden-content scan.** HTML comments, hidden elements and styles in embedded HTML, white or same-colour text, link text against link target, `data:` and `javascript:` addresses, image alt text, collapsed blocks, unused link definitions, front matter, invisible and direction characters, instruction-like wording. Not covered: colours from style sheets or classes, text hidden by scripts (see src/webview/hidden/markupScan.js).
- **Headless extraction.** The text as it is (formatting not covered) (see src/extract/extractors/text.ts).
- **Limits.** The host cap `maxFileSizeMB` (100 MB by default); no separate Markdown size cap.
- **Languages.** English and Bengali; Bengali text uses the bundled Noto Serif Bengali unless `ultimateViewer.bengaliFont` is `editor`.
- **Known limits.** Local images are not shown (placeholders); no live preview next to the editor; no find box in the preview; no checkboxes for task lists.

## The preview page: plain text, JSON, HTML and code {#preview}

This is the page every file without a registered viewer lands on, and the page every viewer falls back to when it cannot open a file. It is never an error page (see src/webview/fallbackView.js).

**When you see it for text.** Any file whose content looks like text, for example `.txt`, `.log`, `.json`, `.html`, `.xml`, `.yaml`, `.py`, `.ts`, `.css`, `.sql`: the content is judged text when the first 64 KB decode as UTF-8 (or UTF-16 with a byte order mark), contain no NUL byte (UTF-8) and fewer than 5 percent control characters (see src/webview/formats.js). It reads "There is no dedicated viewer for this kind of file, so here is a preview." plus the type.

| Feature | Behaviour |
|---|---|
| Title | The file name, as a heading (id fallback-title). |
| Message | The reason or the plain note above (id fallback-message, role status). |
| Facts | "Type" (for example "Text file", "JSON data", "HTML document", "SVG image", "Email message") and "Size" (B, KB, MB or GB). |
| Preview | A monospaced block labelled "Text preview". The first 200 KB are shown; a "Show more" button (id fallback-more) adds 200 KB each time. The text is shown exactly as stored: no syntax highlighting, no line numbers, no wrapping control. |
| JSON | When the whole file is shown and it is valid JSON, it is printed with two-space indentation. |
| Open as Text | id fb-open-text: opens the normal text editor for the file (the viewer will not take it back for about ten seconds). |
| Open in hex view | id fb-open-hex: shown when there is content; switches to the hex view ([hex-and-other.md](hex-and-other.md)). |
| Open with another app | id fb-open-external: hands the file to the operating system's default app. |
| Show in folder | id fb-reveal: reveals the file in the Explorer, Finder or file manager. |
| Print | The text, in blocks of 60 lines, up to 2,000,000 characters ("The rest of this file is not printed."). Hidden when the preview is hex. |
| Go to a line and Copy link | `#L40`, `#L40-52`, `#L40C5`: selects the line(s) in the preview (loading more of the file as needed) and scrolls near it. "Could not find line N. The file has M lines." Copy link gives the line at the top of the preview. |
| Ask AI | Selected text with its line range (kind "text file"). |

**Limits.** The host cap `maxFileSizeMB` applies (100 MB by default): a larger file does not load, and the page says "{name} is {size} MB, above the {limit} MB limit. Raise \"ultimateViewer.maxFileSizeMB\" to open it." with the buttons to open it another way. Files over the cap that are streamable (images, audio, video, PDF) stream instead.

**HTML files** are not rendered. They are shown as source with the type "HTML document". Scripts never run (see the main reference, "What is NOT supported"). **SVG** files are drawn as images (see [images.md](images.md)). **Code** is shown without highlighting. **Notebooks, CSV, Markdown, draw.io** are recognised by name or content and have their own viewers.

**Hidden-content scan.** Plain text and code get the character scan: invisible and zero-width characters, Unicode tag characters, text direction controls, look-alike letters in one word, long runs of blank space and instruction-like wording. HTML, SVG, XML and similar files get the markup scan (comments, hidden elements, white text, link text against target, data and javascript addresses, image alt text). Text files above 32 MB are scanned only in part ("text after the first 32 MB" is reported as not checked) (see src/webview/hidden/index.js).

**Review diff kinds.** Lines for text, code, YAML, XML, HTML, Markdown, draw.io and notebooks; key paths plus lines for JSON.

**Headless extraction.** Text, JSON, YAML, XML, HTML and 44 code extensions and names (including Makefile and Dockerfile) read as text; HTML gives visible text (scripts, styles and hidden elements not covered) (see src/extract/detect.ts, extractors/text.ts).

## `.mmd` and `.mermaid` (added 2026-11-10)

A standalone Mermaid file is drawn by the Markdown viewer: the text is wrapped in one `mermaid` code block (the fence is made longer than any run of backticks in the file) and shown read-only. Mermaid errors are shown the way they are for a Markdown block. The page loads the same libraries as a Markdown page (see `pageKindOf` in src/scriptManifest.ts).

