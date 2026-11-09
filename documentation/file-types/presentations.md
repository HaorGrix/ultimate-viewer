# Presentations: PowerPoint and OpenDocument presentations

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

## PowerPoint (.pptx) {#pptx}

**Detection.** `.pptx` selects the main editor. The content decides: a zip with `ppt/presentation.xml` is a PowerPoint file (see src/webview/formats.js). A password-protected deck asks for the password like other Office files (see [documents.md](documents.md#office-password)). Related names that are not registered (`.pptm`, `.ppsx`, `.potx`) open through "Open With" and the any-file editor if their content is a presentation (the content check is by member name, not by extension), but are always read only.

**What you see.** Every slide is drawn as a scaled card, one under the other, in a scrolling list (container labelled "Slides", role region). There is no previous or next button and no zoom control; the cards scale to the width of the window (see src/webview/pptxView.js). Each card is a group labelled "Slide N of total".

| Feature | Behaviour |
|---|---|
| Text shapes | Drawn at their position with their fill, paragraph alignment (left, center, right, justify), vertical anchoring (top, middle, bottom), insets, and the text size (18 pt default, 32 pt for titles). Font colours come from the slide, its layout and the deck's theme colours. A text colour that would be hard to read on the slide background is lifted to a 4.5:1 contrast ratio. |
| Pictures | PNG, JPEG, GIF, WebP, SVG and BMP pictures stored in the file. The alternative text is used as the picture's label; with none, "Picture". Pictures are turned into temporary blob addresses and released when the viewer is replaced. |
| Tables | Rows, columns, spans (merged cells) and cell fills. |
| Grouped shapes | Drawn with the group's offset and scale. |
| Slide background | A solid colour or a theme colour. Gradients, picture backgrounds and effects are not drawn. |
| Speaker notes | A collapsed "Speaker notes" block under a slide, when the slide has notes. |
| Anything else (charts, SmartArt, embedded objects) | A box reading "Unsupported content: {name}". |
| A slide that cannot be drawn | A card reading "Slide {n} could not be displayed". |
| Files that are not decks | "Not a PowerPoint file: the file is not a zip archive", "Not a PowerPoint file: ppt/presentation.xml is not valid" or "...is missing", then the preview page. |

All file text is inserted as text, never as HTML (see the file header of src/webview/pptxView.js).

**View or edit.** Read only. No toolbar.

**Limits.** The host cap `maxFileSizeMB` (100 MB default) and the 200 MB parser input cap. There is no slide count cap in the viewer; the headless reader stops at 1,000 slides and the hidden-content scan at 1,000 (see src/extract/limits.ts, src/webview/hidden/pptxScan.js).

**Print.** Not available: the Print button is hidden for presentations. **Export.** None.

**Go to a place and Copy link.** `#slide=3`. A missing slide gives "Could not find slide N. The deck has M slides." Copy link copies the slide at the top of the screen.

**Ask AI.** Selected text with its slide number. **Live refresh.** Yes. **Remembered place.** The scroll position (generic).

**Hidden-content scan.** Hidden slides, speaker notes, shapes hidden in the selection pane, shapes outside the slide area, white, same-colour and tiny text, alternative text, comments, text in layouts and masters, click actions that launch programs, embedded objects, macros and external links, document properties. Not covered: text covered by another shape or picture, gradient and picture backgrounds, text inside charts and images, animations that hide text until a click, the code in macros (see src/webview/hidden/pptxScan.js).

**Review changes diff kind.** By slide ("Changed slides") using the slide text.

**Headless extraction.** Slide text, speaker notes, tables, alternative text, comments (when `extract.includeComments` is on) and marks for hidden slides, with a slide range selector. Not covered: charts, SmartArt and images (see src/extract/extractors/pptx.ts).

**Languages.** English and Bengali.

**Known limits.** No slide show mode for PowerPoint files (only Markdown has Slides), no transitions or animations, no editing.

## OpenDocument presentation (.odp) {#odp}

**Detection.** The zip's `mimetype` says presentation, or `content.xml` has a presentation body (see src/webview/formats.js). Password-protected ODP files ask for a password like other OpenDocument files (see [documents.md](documents.md#odt)).

**What you see.** In the document pane (id doc-viewer, label "Document"): one card per slide, each a group labelled "Slide N of total", with the slide title as a heading (or "Slide N") and the slide's paragraphs. Only text is shown: no shapes, pictures, tables as tables, backgrounds or speaker notes (notes are skipped on purpose). At most 5,000 slides are read.

**Read only.** Print works (flowing document). Ask AI works (paragraph number and heading path). Go to a place is not available (the ODP viewer has no locations, unlike PPTX). The hidden-content scan checks only the entry names in the package. Review diff: by slide. Headless extraction: slide text, speaker notes, tables, comments (when on); not images and charts (see src/extract/extractors/odf.ts).

## Slide navigation and extra types (added 2026-11-10)

A slide bar (src/webview/pptxNav.js) sits above the slides: Previous slide, Next slide, a Slide number box (Enter jumps; a number past the end stops at the last slide), and zoom out, reset and zoom in (50 to 200 percent of the 960 px base width). With the viewer focused, PageDown and PageUp move one slide, Home and End go to the first and last, and Ctrl or Cmd with plus, minus or 0 change the zoom.

`.pptm`, `.ppsx` and `.potx` use the same viewer, read-only; macros are never run.

