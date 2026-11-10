# Text and geo editors

Form and table editors for notebooks, diagrams, calendars, contacts, mail, feeds, link shortcuts, G-code, font metrics and geo files, plus mesh tools. Everything is off unless the setting `ultimateViewer.allowEditing` is on. An Edit button joins the toolbar and opens a panel over the viewer. The panel has Undo, Reset (back to the file as opened), Preview changes (the lines that would change) and Save.

## Where it saves
- Text types (ipynb, mmd, mermaid, ics, vcf, eml, mbox, rss, atom, url, kml, gpx, afm, gcode) save in place through the normal save path, like Code mode: the dirty marker, Save As and the "file changed on disk" check work as usual. The file keeps its encoding and byte order mark.
- Mesh types (stl, ply, obj, glb, gltf) save as a NEW file through the export Save dialog, in STL (binary or ASCII), OBJ, ASCII PLY, GLB or glTF. The original is never overwritten.

## What each editor does
| Type | Edits | Kept as it was |
|---|---|---|
| ipynb | Cell source, cell type, insert, delete, move, clear one or all outputs, metadata title. Nothing is run. | Unknown keys, nbformat and nbformat_minor, indent, final line break. Only format 4 and newer. |
| mmd, mermaid | Source with line numbers, live problem list, drawn preview (the viewer's Mermaid renderer, strict security level, sanitised SVG). The error line is listed. | Everything you do not change. |
| ics | Events: summary, start, end, location, description; add and delete events. | Unknown properties, parameters, alarms, line breaks. Edited lines fold at 75 octets. |
| vcf | Contacts: name, phones, emails, organisation, address; add and delete. A property that uses QUOTED-PRINTABLE or another encoding is read only. | All other lines. The structured name (N) is not changed when the name changes, and the panel says so. |
| eml, mbox | Subject, From, To, Date and a plain body. A body is edited only when it is single part 7bit or 8bit text. | Other headers, multipart structure, attachments, encoded parts. Non-ASCII is allowed in Subject only (written as an encoded word). In a mailbox, body lines that start with "From " get a ">" . |
| rss, atom | Items or entries: title, link, date, summary; add, delete, move. Links must be http, https, mailto or file. | Comments and everything outside the edited element (changes are splices at scanner offsets, using the tree editor's XML scanner). |
| url | The URL, with the scheme check: only http, https, mailto and file. javascript:, data: and the rest are refused. | Other lines. |
| kml, gpx | Placemarks, waypoints, routes, tracks: rename, edit point coordinates (latitude -90..90, longitude -180..180), delete, reorder, simplify a track by a tolerance in metres, remove time stamps. | The rest of the XML text. |
| afm, gcode | Validated Code mode: line numbers, a list of problems. G-code is only read for word letters and numbers and is never run or sent. | The text you do not change. |
| stl, ply, obj, glb, gltf | Scale (uniform or per axis), rotate in 90 degree steps, move, centre on the origin, flip normals, weld vertices at a tolerance. The count of duplicate vertices is shown. | Triangles only: colours, materials and texture coordinates are not kept, and the panel says so. |

## Safety
Every file is hostile input. Limits: 8 million characters, 2,000 entries shown (pages of 20), 32 levels of nesting for calendars, 500,000 points per track (200,000 for simplify). XML entities are never expanded and a file that declares entities is refused. Values are escaped for their format, so a value cannot add a header, a property line or an element. Numbers must be plain decimals within range (no NaN, Infinity or hex). Keys such as `__proto__` are plain data. A result that no longer parses is refused. Text is written with textContent, never as HTML.

## Known limits
- Simplify uses a flat local plane in metres (fine for tracks up to a few hundred kilometres across), keeps the first and last point and does not read elevation.
- Time stamps inside a KML gx:Track are kept, because they must match the coordinates.
- A .webloc editor exists in the logic but the type is not opened by default, so it has no entry point yet.
- The Mermaid preview needs the Mermaid library that the Markdown viewer loads; where it is missing the panel says the preview is not available.
- English strings only; the Bengali pass is later.

## Where the code is
`src/webview/engines/textgeo/`: `tgKit.js` (limits, escapes, folding, URL check), `tgXml.js` (splice helpers on `treeEditXml.js`), `tgNotebook.js`, `tgCal.js`, `tgMail.js`, `tgFeed.js`, `tgGeo.js`, `tgCode.js`, `tgMesh.js` (pure logic, no DOM), `tgEdit.js` and `tgEdit.css` (panel). Each logic module has `view(text, ext)` and `apply(text, ext, op)`. The shell calls `UVTextGeoEdit.attach` after a file is drawn and uses `dirty` and `save` in `performSave` (`viewer.js`). Host side: `src/formats.ts` (`EDITABLE_EXTENSIONS`, `COPY_EDIT_EXTENSIONS`). Tests: `test/textGeoEdit.test.js` (34 unit tests), `test/e2e/textgeo.e2e.mjs`.
