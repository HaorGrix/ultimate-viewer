# Review changes

When an AI agent rewrites a file that is open in Ultimate Viewer, the viewer reloads it (see Overview section 4.1). **Review changes** answers the next question: what exactly changed. A **Changes** button in the toolbar shows a count after a live reload, and a panel lists the changes by area, with **Accept** and **Revert**.

Everything runs on your machine. Nothing is sent over the network, and Ultimate Viewer writes nothing to disk for this feature except when you press Revert (it writes the file you are reviewing). Earlier versions are kept in memory only.

## Baselines

A baseline is the version the current file is compared with. The panel has a chooser; versions that do not exist are shown as "not available".

| Baseline | What it is | When it exists |
|---|---|---|
| Previous version | The content the viewer showed before the last live reload or Refresh | After the first reload that brought different content |
| Git HEAD | The committed version of the file, read from the built-in Git extension | The file is tracked in a repository and the Git extension is present and answers within 4 seconds. Otherwise the option is simply unavailable. |
| Last saved | The content when the viewer opened the file, or when you last saved it, or when you last pressed Accept | Always, once the file has been read |

Memory is capped by `ultimateViewer.review.maxBaselineMB` (default 50) for all open files together. A single file may use at most half of it. When the cap is passed, the oldest versions are dropped first (Git copy, then undo copy, then previous, then saved, and only last the current copy of other files). A file too large to keep has no baseline and the panel says "not available".

## What is compared, by file type

| File type | Comparison | Shown |
|---|---|---|
| Markdown, text, code, YAML, XML, HTML, notebooks, draw.io | Line diff (Myers, iterative, bounded) | Changed hunks with old and new text, unified diff |
| JSON | Key paths added, removed, changed (arrays by index), plus the line diff | Paths such as `b.c[2]`, unified diff |
| CSV, TSV | Cell level: changed cells, added and removed rows (rows are aligned first, so an inserted row is one added row) | Cell `B3` with old and new value, cells outlined in the document |
| Excel, OpenDocument spreadsheets | Same, per sheet, plus sheets added and removed | `Sheet2!B3` with old and new value, cells outlined on the sheet on screen |
| Word, OpenDocument text, RTF, EPUB, email | Line diff of the extracted text by paragraph | Changed paragraphs, unified diff |
| PowerPoint, OpenDocument presentations | Text per slide: changed, added, removed slides, line diff of the text | Slide numbers in the chip |
| PDF | Text per page: changed, added, removed pages, line diff of the text | Page numbers in the chip |
| Pictures (PNG, JPEG, GIF, WebP, BMP) | Format and dimensions from the headers on the host; pixel difference on a canvas in the page | Changed pixel count, side by side, swipe slider, difference heat map |
| ZIP, TAR, 7z, gzip | Entry list: added, removed, size changed | Entry names with sizes |
| SQLite | Schema statements and row count per table | Changed tables, indexes, row counts |
| Hex view, unknown binary, text with binary garbage | Changed byte ranges | Offset ranges with a hex sample of both sides |
| Binary files over 16 MB | Size and a hash of each side | Size and SHA-256 prefix |

Word, PowerPoint, PDF, archive and SQLite content is read by the headless extraction core in a worker thread (the `ExtractService`), with its limits and time limit (`ultimateViewer.extract.timeoutSeconds`). Text of a very long document may be cut by the extraction limits; the panel then says "Only the start of the document was compared."

## Limits

No comparison has unbounded time or memory. When a limit is hit the panel says "Too large to compare." and names the limit.

- Line diff: 200,000 lines per side, an edit distance of 2,000 (aligned rows of a sheet: 5,000), and 20 million steps. Memory grows with the square of the edit distance, which is why that limit exists.
- Sheets and delimited files: 200,000 rows per sheet, 2,000 columns for delimited files, 20 million cells. If only the row alignment is too large, the sheet is compared by row position and the panel says so.
- JSON structure: 200,000 nodes, depth 64. Above that the line diff is shown alone.
- Bytes: 64 MB scanned, 100,000 ranges.
- Pictures: the pixel comparison is skipped above 50 megapixels, and a baseline picture above 24 MB is not sent to the page.
- What the page receives: at most 200 items per group, 40 groups, 5,000 outlined cells per sheet, and the whole summary is trimmed below 300,000 characters. Totals and the headline stay exact; the panel says "The list is shortened."

## The panel

- The **Changes** button appears when review is enabled. After a live reload that changed the content, a chip such as "Changed lines: 12", "Changed cells: 3" or "Changed pages: 2, 5" appears on it and is announced politely to screen readers. Turn the automatic chip off with `ultimateViewer.review.autoShowChip`.
- **Go to** jumps to a change when the viewer offers a `goTo(ctx, place)` hook; otherwise the place is announced as text. Spreadsheet cells changed in the last comparison are outlined with the accent colour until you press **Clear highlights**. Markdown and text viewers have no gutter, so their changed lines appear only in the panel.
- **Accept** makes the current version the baseline for Previous and Last saved and clears the chip.
- **Revert to baseline** asks first in a modal that names the file, keeps the current content in memory, writes the baseline bytes to the file, and reloads the viewer. **Undo revert** writes the kept content back for the rest of the session. Revert is refused while the page has unsaved edits, and refused (nothing written) when the file changed on disk after the viewer loaded it. If the current content is too large to keep for undo, the modal says so and asks again.
- **Copy as unified diff** (text types) and **Copy summary** use the clipboard.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `ultimateViewer.review.enabled` | true | Show the Changes button and keep earlier versions in memory |
| `ultimateViewer.review.maxBaselineMB` | 50 | Memory for earlier versions of all open files |
| `ultimateViewer.review.autoShowChip` | true | Show the count chip after a live reload |

## Privacy

Earlier versions live only in the extension host's memory and are dropped when the file closes or the window reloads. Nothing is written to disk by this feature other than a Revert you confirm. Git is asked only for the committed version of the open file, through the editor's own Git extension. No network call, no telemetry.

## What is not covered

- Markdown and text lines are not marked in the document itself (no gutter).
- Go to works only in viewers that provide `goTo`; the citations work adds it for some viewers.
- Pictures that are not PNG, JPEG, GIF, WebP or BMP get dimensions and size only, no pixel comparison when the browser cannot decode them.
- Scanned PDFs have no text layer, so only changes in embedded text are seen.
- Word comments and tracked changes are compared as the extractor writes them.
- The web build of the extension has no extraction worker: Word, PowerPoint, PDF, spreadsheet-package, archive and SQLite comparisons report "needs the desktop version"; text, CSV, JSON, picture and byte comparisons work.
- A file that is streamed (large pictures, PDFs over 32 MB) has no previous version kept unless the host read its bytes; its comparison appears only when a baseline exists.

## Code map

`src/review/`: `lineDiff.ts` (Myers), `textDiff.ts`, `jsonDiff.ts`, `gridParse.ts`, `gridDiff.ts`, `unitDiff.ts`, `listDiff.ts`, `sqliteDiff.ts`, `binaryDiff.ts`, `imageInfo.ts`, `compare.ts` (chooses the engine), `baselineStore.ts`, `gitBaseline.ts`, `extractBridge.ts`, `reviewController.ts`, `protocol.ts`. Page: `src/webview/reviewCore.js` (pure), `reviewView.js`, `reviewView.css`.
