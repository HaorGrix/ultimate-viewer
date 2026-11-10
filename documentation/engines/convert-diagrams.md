# Diagram export (Convert menu)

Mermaid, draw.io and Excalidraw files convert to SVG or PNG from the Convert button. Each item shows the loss dialog, then the editor's Save dialog. Nothing is fetched and nothing is written silently.

| Source | How it is drawn | Targets |
|---|---|---|
| `.mmd`, `.mermaid` | The Mermaid library the Markdown viewer already loads, in Mermaid's default light theme, strict security level, no HTML labels | SVG, PNG 1x, 2x, 3x |
| `.drawio`, `.dio`, draw.io `.xml` | The draw.io viewer's own renderer (`UVDrawio`), first page only | SVG, PNG 1x, 2x, 3x |
| `.excalidraw` | `excalidrawSvg.js`: rectangles, ellipses, diamonds, lines, arrows (with heads), text; clean lines, hand-drawn style off | SVG, PNG 1x, 2x, 3x |

A plain `.xml` file is offered only when its first 4 KB hold an `mxfile` or `mxGraphModel` tag.

Not offered: Graphviz (`.gv`, `.dot`) and PlantUML (`.puml`, `.plantuml`). Those files open in the text engine, where no renderer is loaded (the Graphviz engine is only loaded for Markdown fences, and PlantUML has no renderer at all). Nothing was invented for them.

## Safety

- Mermaid and draw.io SVG pass DOMPurify with the viewers' own settings. Every output (including Excalidraw) then passes `assertSafeSvg`, which refuses script, event handlers, `javascript:` addresses, style imports, `url()` that is not an inside reference, links that are not `#` or an embedded PNG, JPEG, GIF or WebP, foreign objects, animation and entity definitions. A failure stops the export with a plain message.
- The root element gets an explicit pixel size from the viewBox so the picture loads at its natural size.
- Excalidraw input is hostile: 16 MB file, 20,000 elements, 5,000 points per line, coordinates within one million, colours and fonts checked against short patterns, text escaped.
- PNG: drawn on a canvas over white, at 1x, 2x or 3x of the SVG size, with the picture converter's caps (50 megapixels, 16,384 pixels on a side). A size over the cap is refused before drawing.

## Hook

The page-side renderers are reached through `window.UVDiagramRender = { mermaid(source), drawio(text) }`. `diagramConvert.js` installs a default that uses `window.mermaid`, `window.DOMPurify` and `window.UVDrawio`, and keeps one that already exists. Mermaid is loaded only while a Markdown-family file (including `.mmd`) is open, so the Mermaid items work from the `.mmd` view. Compressed draw.io files need the fflate library the draw.io viewer loads when it opens such a file.

## Code and tests

`src/webview/engines/convert/diagramConvert.js` (module `UVDiagramConvert`), `excalidrawSvg.js`; `test/convert/diagramConvert.test.js` (22 tests: sanitising, size math, Excalidraw renderer, hostile input); `test/e2e/convert-diagrams.e2e.mjs`. Not verified: PNG output in the browser (no e2e), Mermaid in a real editor.
