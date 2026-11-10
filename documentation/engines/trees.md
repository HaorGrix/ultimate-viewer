# Tree mode (structured text)

The text and code viewer (see [text.md](text.md)) has a Code | Tree toggle for structured files. Tree mode shows the file as a collapsible outline. It is read-only: editing happens in Code mode, and the Edit button is off while the tree is shown. A tree is a view of the file as it is open, so it follows edits made in Code mode.

## What gets a tree
| Type | Reader | Notes |
|---|---|---|
| `.json`, `.geojson`, `.topojson` | strict JSON | GeoJSON and TopoJSON objects are labelled with their `type` (a feature also with its `name`, `title` or `id`). |
| `.jsonc` | JSON with comments | Comments and trailing commas allowed. |
| `.json5` | JSON5 | Single quotes, bare keys, hex numbers, `Infinity`, `NaN`, leading `+` and `.5`. |
| `.jsonl` | JSON Lines | One tree per non-empty line under a root list; a bad line becomes an error row and reading continues. |
| `.yaml`, `.yml` | YAML | See limits below. Several documents (`---`) become a list. |
| `.toml` | TOML | Tables, arrays of tables, dotted keys, inline tables, multi-line strings, dates. |
| `.xml` | XML | Elements, attributes (`@name`) and text (`#text`). Paths look like `/root/item[2]/@id`. |
| `.plist` | property list (XML) | Shown as dictionaries, lists and typed values (date, binary). A `.plist` that is not a property list is shown as plain XML. |
| `.ini` | INI | Sections as objects; all values are strings because INI has no types. |
| `.map` | source map | Summary view, see below. A `.map` file that is not a source map is shown as plain JSON. |
| `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock` | lockfile | Package list, see below. Other `.json`, `.yaml` and `.lock` files are not treated as lockfiles. |

`.jsonl` and `.ndjson` currently open in the data viewer by default, not in the text viewer, so the JSON Lines tree is reached when the file is opened in the text viewer. The reader itself is ready; the routing is unchanged.

## Using it
- Search matches keys, values and labels (case-insensitive), shows "n of m", and opens the path to each match. Enter and Shift+Enter step through matches.
- Expand all and Collapse all. Collapse all keeps the root open.
- Copy path copies the path of the selected row, also shown under the tree. JSON-like files use JSONPath (`$.server.ports[1]`); XML uses an XPath-like path. In the source map and lockfile views the path points to the real place in the file (for example `$.packages["node_modules/left-pad"]`); in a yarn.lock the path is the entry's header line.
- Every row shows a type badge (object, array, string, number, boolean, null, date and time, element, attribute, text, info, package, error, limit, binary) and a count for containers.
- Keyboard: Up and Down, PageUp and PageDown, Home and End move; Right opens or goes to the first child; Left closes or goes to the parent; Enter and Space toggle. The tree is a single focus stop with `aria-activedescendant`.

## Source map view
Shows `version`, `file`, `sourceRoot`, the list of `sources` (each marked with whether its text is embedded and how long it is), the list of `names`, and for `mappings` the number of segments and generated lines. Mappings are counted, not decoded. The embedded source text is not shown. Index maps (`sections`) list each section's offset and a one-line summary. Nothing is fetched: `sourceMappingURL` and `sources` are never followed.

## Lockfile view
A `packages` list sorted by name, each row showing the version, with the lock entry (resolved URL, integrity, dependencies) underneath. npm: lockfileVersion 2 and 3 (`packages`) and version 1 (`dependencies`, nested entries flattened); the hint shows `dev`, `optional`, `peer` and where a copy is nested. pnpm: old (`/name/1.2.3`, `/name@1.2.3`) and new (`name@1.2.3(peer@1)`) keys. yarn: classic and Berry. Package names are cut from the lock's own keys; nothing is resolved or checked against a registry.

## Limits
- Text over 32,000,000 characters is not turned into a tree ("too large for Tree mode"; use Code mode).
- At most 100,000 nodes, nesting up to 64 levels deep (deeper parts show as one "limit" row and the rest of the file keeps reading), a 4 second reading budget. When a limit is reached the tree built so far is shown with a note.
- Values are cut to 300 characters for display; the real length is shown for long strings.
- Only about 120 rows exist in the page at a time (windowed), so a tree of 100,000 nodes stays fast.
- A file that is not valid shows the part before the first problem plus the message and line. The Code mode problem list is unchanged.
- YAML: block and flow collections, quoted, plain and block scalars (`|`, `>`), anchors and aliases are read. Aliases are shown as `*name`, not resolved. Merge keys (`<<`) are shown as ordinary keys. Tags are ignored. Complex `? ` keys and flow collections used as keys are not read (the tree stops there with a message). Plain words like `yes` and `no` are strings (YAML 1.2).
- XML: DOCTYPE content and processing instructions are skipped; entities other than the five predefined and numeric ones are left as written.
- Nothing is executed or fetched. The readers are written for this viewer (no libraries, no `eval`).

## Files
`src/webview/engines/text/treeCore.js` (nodes, limits, paths, JSON readers), `treeFormats.js` (YAML, TOML, XML, plist, INI), `treeSpecial.js` (source maps, lockfiles, GeoJSON labels), `treeParse.js` (which tree a file gets, entry point), `treeView.js` and `treeView.css` (the outline), and the toggle in `codeView.js`. Tests: `test/treeEngine.test.js` (unit) and `test/e2e/tree.e2e.mjs` (browser).
