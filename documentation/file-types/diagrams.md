# Diagrams: draw.io (.drawio, .dio, .drawio.xml)

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

## draw.io diagram {#drawio}

draw.io (also called diagrams.net) saves diagrams as XML, either plain or with each page packed (compressed and encoded). The viewer draws them with its own offline renderer (see src/webview/drawioView.js, drawioCore.js). No draw.io code and no network are used.

**Detection.** Three selectors select the main editor: `*.drawio`, `*.dio` and `*.drawio.xml`. The content decides: a text file that has `<mxfile` or `<mxGraphModel` in its first 4,096 bytes is a draw.io diagram, whatever its name (so a plain `.xml` that is a diagram also opens, through "Open With") (see detectText in src/webview/drawioView.js). The compound name `.drawio.xml` has the extension `xml`; the takeover rules treat it specially (see src/takeoverRules.ts). A packed page is inflated by the fflate library, loaded on first use ("The decompression library could not be loaded." if that fails).

### Toolbar (role toolbar, label "Diagram controls")

| Control | Id | What it does |
|---|---|---|
| Page tabs | | A tab list named "Diagram pages", one tab per page, Left, Right, Home and End move between tabs. Up to 100 pages are read ("Only the first 100 pages are shown."). |
| Zoom Out | drawio-zoom-out | Divides the zoom by 1.25. Shown as "-". |
| Zoom label | drawio-zoom-level | Zoom in percent, polite live region. |
| Zoom In | drawio-zoom-in | Multiplies the zoom by 1.25. Shown as "+". |
| Fit | drawio-fit | "Fit to window": centres the page; never enlarges beyond 100 percent. |
| 1:1 | drawio-actual | "1:1 Actual size": 100 percent, centred. |
| Search in diagram... | drawio-search | A search box (label "Search in diagram"). Searches the text of the shapes and connector labels of the current page as you type. |
| Previous match, Next match | drawio-prev, drawio-next | Move among matches; the match is outlined and centred. Enter in the box goes to the next, Shift+Enter to the previous. |
| Match count | drawio-count | "N of M" or "No matches". |
| Export SVG | drawio-export | "Export this page as SVG": the current page as an SVG file through the host's Save dialog, named after the file and, for several pages, the page name. |
| Status | drawio-status | "Drawing...", "Choose where to save the SVG...", "Saved {name}", "Export cancelled." Cleared after 8 seconds. |
| Approximations | | A collapsible "Approximations (N)" list of what was drawn less exactly (below). |

### The drawing area

A focusable stage (id drawio-stage, role application) named "Diagram. Arrow keys pan, plus and minus zoom, zero fits." The zoom range is 5 percent to 800 percent.

| Key or gesture | What it does |
|---|---|
| Arrow keys | Pan by 40 pixels. |
| + or = | Zoom in (times 1.25). |
| - | Zoom out. |
| 0 | Fit to window. |
| Ctrl + mouse wheel, or Cmd + wheel | Zoom by 10 percent a step. |
| Drag | Pan. |

### What is drawn, and what is approximated

Drawn: rectangles, rounded boxes, ellipses, rhombus, triangles, cylinders and data stores, clouds, notes, actors, swimlanes, hexagons, parallelograms, trapezoids, process, step, document and folder shapes, cards, text, lines and embedded images; fills and strokes, dashed lines, opacity, rotation, rounded corners, font style, horizontal and vertical text alignment, hidden cells (the children of a hidden cell are skipped), and edges with arrowheads and labels. The viewer lists what it did not draw exactly in the "Approximations" list:

- "Stencil shapes (mxgraph.*) are drawn as plain boxes."
- "Orthogonal and elbow edge routing is approximated."
- "Curved edges are drawn as straight lines."
- "Gradients are drawn as flat fills."
- "Shadows are not drawn."
- "Images that are not embedded as data are not drawn."
- "Some arrowhead styles are drawn as the classic arrow."
- "The page has more than 20000 cells; the rest are not drawn."

The SVG is cleaned by DOMPurify before it enters the page (no styles, links, `use` or `foreignObject`), and image sources must be data addresses (see src/webview/drawioCore.js).

### Limits and messages

| Limit | Value | Message |
|---|---|---|
| File size | 20 MB | "This diagram is N MB. The viewer opens diagrams up to 20 MB." (the viewer then opens the preview page) |
| One packed page, inflated | 32 MB | "The diagram file is too large." / "A compressed diagram inflates beyond the size limit." (the second is the headless reader's wording) |
| Cells per page | 20,000 | The note above |
| Pages | 100 | "Only the first 100 pages are shown." |
| Label length | 5,000 characters; 200 lines | Cut |
| Nesting | 50 levels | Deeper shapes are not drawn |
| Page that cannot be drawn | | "This page could not be drawn: {reason}" |
| Whole file cannot be read | | "This diagram could not be opened: {reason}" |
| Drawing removed by the safety filter | | "The drawing was removed by the safety filter." |

**View or edit.** Read only. **Print, Ask AI.** Ask AI works on selected text in the pane (generic "document" kind); print is not available. **Go to a place and Copy link.** None. **Remembered place.** Page and zoom. **Hidden-content scan.** A `.drawio` or `.dio` file is scanned as plain text (invisible and zero-width characters, Unicode tag characters, text direction controls, look-alike letters, long runs of blank space, instruction-like wording). A `.drawio.xml` file counts as `xml` and gets the markup scan, which also looks at comments and hidden elements (see HTML_EXT in src/webview/hidden/index.js). **Review changes.** Lines of text. **Headless extraction.** Shape and connector labels and the connections between them; geometry and styling are not covered (see src/extract/extractors/drawio.ts). **Languages.** English and Bengali.

**Known limits.** No editing; no layers panel; no links between pages; no animations.
