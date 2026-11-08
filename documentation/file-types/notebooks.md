# Notebooks: Jupyter (.ipynb)

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

## Jupyter notebook {#ipynb}

A Jupyter notebook is a JSON file of cells: text (Markdown) cells and code cells with their saved outputs. The viewer draws notebooks and **never runs them**: no code is executed, no kernel is started, no widget or script in an output runs (see src/webview/notebookView.js, notebookCore.js).

**Detection.** `.ipynb` selects the main editor. A text file with that extension is a notebook (see src/webview/viewer.js). The content must be JSON with a `cells` list, otherwise the page says "This file is not valid JSON, so it is not a notebook." or "This JSON file does not look like a Jupyter notebook: it has no cells." (these texts become the reason line of the preview page: "This file could not be opened as Unknown file: {text} Here is a preview instead." The type label reads "Unknown file" because the label table in src/webview/formats.js has no entry for notebooks). Older notebooks (nbformat 3) are read; an unknown version still shows "This notebook uses an nbformat version the viewer does not know. It is shown as well as it can be read."

**What you see.** A header bar (role toolbar, label "Notebook controls"), an optional outline, and the cells in a scrolling region labelled "Notebook cells" (a list; each cell is a list item).

| Control | Id | What it does |
|---|---|---|
| Outline | nb-outline-toggle | Shows or hides a list of the headings of all Markdown cells (aria-pressed). Each heading is a button that scrolls to its cell. "This notebook has no headings." when there are none. |
| Collapse all outputs | nb-collapse-all | Closes the output of every code cell. |
| Expand all outputs | nb-expand-all | Opens them all. |
| Summary | nb-summary | "N cells, M code, python, nbformat 4"; while a large notebook is drawn: "(drawing i of n)". |
| Notice | nb-notice | Role status. "Only the first 5000 cells are shown; N more are not drawn.", "This notebook has no cells." and the nbformat note. |
| Cell output toggle | (one per code cell with output) | "Hide output" / "Show output" (aria-expanded and aria-controls); the output region is labelled "Output of cell N". |

**Cells.** Each cell is a list item labelled "Markdown cell N", "Code cell N" or "Raw cell N". A code cell shows its input with a prompt hidden from assistive technology and an accessible label "Input of code cell N" or "Input of code cell N, run M" when it has an execution count. An empty Markdown cell says "Empty Markdown cell". The notebook is drawn in slices of about 40 ms, so a big notebook stays responsive.

**Markdown cells** go through the same safe rich Markdown renderer as `.md` files (highlighting, maths with KaTeX, heading anchors, sanitising), but without Mermaid and Graphviz. Links to `http`, `https` and `mailto` open in the browser; `#` links scroll to the heading inside the cell; other links are inert.

**Code cells** are highlighted with highlight.js, with the language taken from the notebook metadata (aliases such as ir to R, python3 and ipython to Python, node to JavaScript, `c++` to C++, `c#` to C sharp, sh and zsh to Bash).

### Outputs

The richest safe form of each output is chosen in this order: HTML, SVG, PNG, JPEG, GIF, Markdown, LaTeX, JSON, plain text. Error output, stream output (stdout and stderr) and execution results are all drawn.

| Output | Behaviour |
|---|---|
| Text, streams, tracebacks | Preformatted text in a group labelled "Text output", "Stream output", "Error stream output" or "Traceback". Colour codes (ANSI) become styled text (colours, bold, dim, italic, underline, strike, inverse) built from text nodes; the colours are corrected to a readable contrast. The first 20,000 characters are shown; a button "Show all (N more characters)" adds the rest up to 2,000,000, then "Output cut at 2,000,000 characters." |
| Error | A group "Error output" with the exception name and value (or "Error") and the traceback. |
| HTML | Sanitised (scripts, styles, forms, frames, media, SVG, math, templates, base tags and more are removed) in a group "HTML output". Tables get a scrolling group "Table output". Images inside must be PNG, JPEG, GIF or WebP data addresses of at most 10 MB; others become "Image not shown". "This HTML output has nothing left to show once scripts are removed." and "This HTML output is larger than 2 MB and was not drawn." |
| SVG | Sanitised and shown as a picture with the alternative text "Output image". "This SVG output is larger than 2 MB and was not drawn." or "This SVG output could not be drawn." |
| PNG, JPEG, GIF | Checked by their signature and size, then shown. Limits: 10 MB per image, 64 MB of images in the notebook, 64 million pixels. Messages: "Image not shown: it is larger than 10 MB.", "Image not shown: its data is not a valid image.", "Image not shown: it claims more pixels than the viewer will draw.", "Image not shown: this image type is not supported.", "Image not shown: the notebook already holds 64 MB of images." |
| JSON | A tree labelled "JSON output": at most 5,000 entries ("Showing the first 5000 entries only."), 12 levels deep ("Nested too deeply to show."), long lists cut ("and N more"). Over 1,000,000 characters: "This JSON output is too large to show as a tree." |
| Interactive output (JavaScript, widgets) | Never run: "Interactive output (JavaScript or a widget) is not run in this viewer." An output with no form the viewer can show: "This output has no form the viewer can show." |
| Many outputs | At most 500 per cell: "N more outputs are not shown." |

### Limits and messages

| Limit | Value | Message |
|---|---|---|
| File size | 50 MB | "This notebook is larger than 50 MB, the limit of the notebook viewer." |
| Cells | 5,000 | The notice above |
| Nesting | | "This notebook is nested too deeply to read safely." |

**View or edit.** Read only. **Print.** Not available. **Export.** None. **Go to a place and Copy link.** None. **Ask AI.** Selected text with the cell number and its type (code, markdown, raw). **Hidden-content scan.** A notebook is JSON text, so it is scanned as plain text: invisible and zero-width characters, Unicode tag characters, text direction controls, look-alike letters in one word, long runs of blank space and instruction-like wording; hidden outputs and cell metadata are not examined as such. **Review changes.** Lines of text. **Headless extraction.** Markdown and code cells and text outputs; image and HTML outputs and cell metadata are not covered (see src/extract/extractors/notebook.ts). **Theme.** The viewer redraws on a theme change (code and ANSI colours are recomputed). **Languages.** English and Bengali.

**Known limits.** No running, no editing, no per-cell copy, no search inside the notebook.
