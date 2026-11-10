# Code and config converters

These converters join the Convert button through the converter group registry (`window.UVConvertGroups`, see `convert.md`). Each conversion shows the loss dialog first, then the editor's Save dialog. All work runs in the page; nothing uses the network.

## What converts to what

| Source | Targets |
|---|---|
| Every code and config type of the text engine except json, yaml, toml, xml, plist, csv, tsv, md, html, txt, log and b64 (go, rs, java, php, rb, lua, scss, graphql, proto, dockerfile, cmake and so on) | highlighted HTML page, Markdown with one code block, plain text in six encodings with LF or CRLF line endings |
| json | formatted JSON, minified JSON |
| json5, jsonc | strict JSON, formatted or minified |
| openapi, swagger | JSON when the file is YAML, YAML when the file is JSON (the first character decides) |
| opml, rss, atom, xliff, resx, xsd | CSV, JSON and Markdown list of the repeated records |
| po, pot, strings | CSV and JSON of the messages or entries |
| properties | JSON object |
| bib | CSV and JSON of the entries |

Types that already convert elsewhere get none of these duplicated: the text encoding items are not offered for types the pack converter already covers (js, ts, py, sh, css, ini, sql, tex, rst, properties, env, cfg, conf), and yaml, toml, xml, plist and the structured data conversions stay with `structConvert.js`. The encoding result is saved as `.txt` because the Save dialog has no other text formats; the dialog says so.

## Files

| File | Job |
|---|---|
| `codeCore.js` | Limits, error type, the type list, reading a file as text |
| `codeRender.js` | HTML page and Markdown fence writers |
| `codeJson.js` | One parser for JSON, JSONC and JSON5 that keeps number digits, and the JSON writer |
| `codeRecords.js` | Record readers (XML ones use the document converters' safe XML walker) and the CSV, JSON and Markdown writers |
| `codeConvert.js` | Which conversions exist, wiring, error handling, registration |

## Safety

- Everything from the file is escaped. The HTML page carries a Content-Security-Policy (`default-src 'none'`), so scripts, frames and network access are forbidden. The page has its own light and dark colours (`prefers-color-scheme`). Colour comes from the vendored highlight.js; its output is accepted only if it holds nothing but `span` tags, otherwise the code is shown plain.
- Colours are skipped above 2 MB of source, or when the colour library is not loaded; the dialog says so.
- The Markdown fence is longer than any run of backticks in the source, so the source cannot end it early.
- Markdown lists escape every punctuation character in values, and put links and ids in code spans. CSV cells that start with `=`, `+`, `-` or `@` get a leading apostrophe.
- XML: entity definitions are refused, depth and node counts are capped. JSON: nesting capped at 200, 5 million values. Records: 200,000 rows, 200 columns, 20,000 characters per cell. Input 16 MB, output 64 MB.
- No eval, no network, no native code. A `__proto__` key stays plain data.

## What is lost (shown in the loss dialog)

- JSON5 and JSONC to JSON: comments are removed and named with their line numbers; hexadecimal numbers become decimal; duplicate keys are kept as written. Infinity and NaN are refused.
- Feeds: only title, link, id, date, author and categories. XLIFF notes are joined with " | ". RESX binary data is not written. XSD lists named declarations only.
- PO: the header entry is not a row; plural forms are joined with " | "; previous-message comments are dropped. Strings: only the comment just before each entry. Properties: comments are dropped, keys stay flat. BibTeX: LaTeX markup is kept as written, `@string` macros are expanded.
- Types the text engine does not open (patch, url, trace) are not registered.

Tests: `test/convert/codeConvert.test.js` (33 tests: round trips, malformed and oversized input, injection) and `test/e2e/convert-code.e2e.mjs`.
