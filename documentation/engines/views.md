# Special text views

Six viewers for text files that a plain code view shows poorly. They belong to the same editor entry as the text engine ("FileGrix Text and Code", `ultimateViewer.text`, priority "default"): the normal editor stays the default and FileGrix opens these files on request ("Reopen Editor With" or "Open With FileGrix"). They are read-only. The shared header button "Open in the text editor" works in every one of them.

Each viewer registers itself through `UVRegistry` with its own extensions. Those extensions are not in `EXTENSIONS` of `src/webview/engines/text/textTypes.js`, so the code viewer never claims them. `src/webview/engines/views/viewTypes.js` lists them, and `test/textEngine.test.ts` checks that the code viewer list plus this list equals the package.json selector and `TEXT_ENGINE_EXTENSIONS` in `src/takeoverRules.ts`, with no extension in both.

| Viewer | Extensions | Parsing and rules |
|---|---|---|
| HTML preview | html, htm | `htmlCore.js` |
| Diff and patch | diff, patch | `diffCore.js` |
| Log | log, trace, err, out | `logCore.js` |
| Subtitles | srt, vtt, ass, lrc, sub | `subtitleCore.js` |
| HTTP requests | http, rest | `httpCore.js` |
| Profiles | cpuprofile, heapprofile, heapsnapshot | `profileCore.js` |

The cores are plain functions with unit tests (`test/viewsCore.test.js`). The viewers (`htmlView.js`, `diffView.js` and so on) only draw. `viewKit.js` holds what they share: reading the file as text, an element builder that removes its listeners, and a windowed list that keeps only the rows in view in the page. The stylesheet is `views.css` and uses only the editor theme tokens. A file that is not text (binary content, UTF-32) falls back to the preview page, as in the code viewer.

## HTML preview
- A Source | Preview switch. Preview is the default.
- The page goes through the bundled DOMPurify first. Removed: scripts, frames, objects, forms and form controls, link, meta and base tags, audio and video, event attributes. Every address attribute is dropped unless it is a `#anchor` or a `data:image/...;base64` picture, so remote images and links to other pages are gone. A note says how many parts were removed.
- The result is drawn in an iframe with an empty `sandbox` attribute (no scripts, no same-origin access, no forms, no top navigation). The page inside carries its own policy: `default-src 'none'; img-src data:; style-src 'unsafe-inline'`. The webview policy already forbids network requests, so there are three independent layers.
- Because DOMPurify protects against DOM clobbering, an `id` such as `title` or `name` is removed from the preview. The source view shows the text unchanged.
- Limits: a page over 2,000,000 characters is shown as source only; the source view draws at most 1,000,000 characters.

## Diff and patch
- Parses git, svn and plain `diff -u` output and mailbox patches into files and hunks. Combined diffs (`@@@`) are shown as plain lines and a note says they are not decoded. Binary patches show a notice, not content.
- A file list (buttons, with status and counts) and Previous or Next hunk and file buttons. Added lines carry "+" on the selection colour, removed lines "-" in the error colour, so colour is never the only signal.
- Limits: 400,000 rows, 5,000 files, 100,000 hunks, 2,000 characters per line; more is cut and a note says so.

## Log
- A windowed list. Level detection reads the first 160 characters of a line (after any timestamp) for FATAL, ERROR, WARN, INFO, DEBUG, TRACE and common synonyms; a line without a level that continues an earlier one (indented, `at ...`, `Caused by:`) takes that level. Toggle buttons show or hide Error, Warn, Info, Debug and Other lines, each with its count.
- Search narrows the list to lines that contain the text (not case sensitive). Next error and Previous error (also F8 and Shift+F8 inside the viewer) jump between error lines in the current view and wrap round.
- Timestamps: ISO 8601, `YYYY/MM/DD hh:mm:ss`, syslog (`May  1 10:00:09`), a clock at the line start and 10 or 13 digit epoch values. The time is highlighted, the dominant format and the covered span are reported. Syslog times have no year, so they are listed but do not count toward the span; a clock time without a date counts as a time of day.
- Limits: 2,000,000 lines indexed, 2,000 characters shown per line. The file size limit `ultimateViewer.maxFileSizeMB` applies.

## Subtitles
- A table of cues (number, start, end, length, text, timing result), a search box, and a "Timing problems only" toggle.
- Formats: SubRip, WebVTT (notes, styles and regions skipped), Advanced SubStation (the `[Events]` Format line decides the columns; override tags are stripped, never run), lyrics (`[mm:ss.xx]`, several stamps per line, no end times), and `.sub` as MicroDVD (frames converted at the stated frame rate, 25 if none is stated, and the page says so) or SubViewer text. Image based DVD `.sub` files are not decoded.
- Timing check: end before start, zero length, shorter than 0.3 s, longer than 10 s, overlap with the previous cue, start before the previous cue. These are hints for review, not errors in the format.
- Limit: 200,000 cues.

## HTTP request files
- Requests separated by `###` (the text after it is the title); `# @name` sets a name. Each shows method, address, headers and body. `@name = value` lines are listed as file variables. `{{variables}}` are named, never filled in. A body given as `< ./file` is shown as a file reference and not read. Response scripts (`> {% ... %}`) are shown and never run.
- Nothing is sent, and the page has no way to send: there is no network access in the webview.
- Limits: 5,000 requests, 200 headers per request, 200,000 body characters.

## Profiles
- `.cpuprofile`: top functions by own time (from samples and time deltas, or from hit counts when the file has no samples) with share, inclusive time (a function that calls itself is counted once) and call count.
- `.heapprofile`: top functions by own allocated bytes.
- `.heapsnapshot`: top objects by retained size, and a second table of object counts by constructor with own size. Retained size is computed from a dominator tree over the references that keep an object alive (weak and shortcut references are ignored). If the snapshot has more than 1,500,000 objects or 8,000,000 references, or the work takes over 8 seconds, the page shows own size only and says so.
- All tables list the top 200 rows. Files over 200,000,000 characters are not parsed. Damaged files show one plain sentence in place of the tables.

## Not done
- No editing, no export and no conversion from these views.
- HTML preview does not run scripts and does not load stylesheets or images from outside the file, by design.
- The HTTP viewer does not resolve variables or imports.
