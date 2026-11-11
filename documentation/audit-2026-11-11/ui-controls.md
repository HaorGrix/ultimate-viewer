# UI controls audit, 2026-11-11

Result: after fixes, 290 pages (145 samples x Dark+ and Light+) show 6782 controls found, 4719 activated, 4650 activated with no failure, 72 allow-listed findings (each with a written reason), and 1 failure left in the last full run (a PDF presentation-mode race, fixed afterwards in src/webview/pdfView.js; re-run of the three PDFs in both themes is noted in the final report).

Before (first Dark+ run, 145 pages, before any fix): 3391 controls found, 2427 activated, 2114 ok, 1003 failures (layout-320 401, layout-1280 210, small-target 204, unclickable 101, no-op 24, disabled-unexplained 23, error 13, escape-does-not-close 12, tab-arrow-keys 9, duplicate-name 6). Part of that was checker noise (scroll regions, cascades after mode clicks), removed by fixing the checker.

## Per viewer family (final run, both themes)

| family | pages | found | activated | ok | broken | no-op | a11y | layout |
|---|---|---|---|---|---|---|---|---|
| code-viewer | 12 | 234 | 198 | 192 | 0 | 0 | 0 | 0 |
| data-viewer | 44 | 636 | 436 | 436 | 0 | 0 | 0 | 0 |
| doc-viewer | 10 | 52 | 42 | 42 | 0 | 0 | 0 | 0 |
| docx-viewer | 2 | 38 | 34 | 34 | 0 | 0 | 0 | 0 |
| drawio-viewer | 10 | 132 | 118 | 118 | 0 | 0 | 0 | 0 |
| fallback-viewer | 40 | 378 | 808 | 808 | 0 | 0 | 0 | 0 |
| font-viewer | 12 | 104 | 80 | 80 | 0 | 0 | 0 | 0 |
| html-viewer | 2 | 12 | 12 | 12 | 0 | 0 | 0 | 0 |
| image-viewer | 38 | 422 | 388 | 388 | 0 | 0 | 0 | 0 |
| log-viewer | 2 | 26 | 26 | 24 | 0 | 0 | 0 | 0 |
| markdown-viewer | 18 | 492 | 526 | 526 | 0 | 0 | 0 | 0 |
| media-viewer | 10 | 40 | 40 | 40 | 0 | 0 | 0 | 0 |
| misc-viewer | 8 | 52 | 52 | 52 | 0 | 0 | 0 | 0 |
| notebook-viewer | 8 | 174 | 114 | 110 | 0 | 0 | 0 | 0 |
| pdf-viewer | 10 | 418 | 443 | 426 | 1 | 0 | 0 | 0 |
| pptx-viewer | 2 | 24 | 24 | 24 | 0 | 0 | 0 | 0 |
| spreadsheet-viewer | 20 | 876 | 760 | 720 | 0 | 0 | 0 | 0 |
| sqlite-viewer | 6 | 2140 | 88 | 88 | 0 | 0 | 0 | 0 |
| svgedit-viewer | 4 | 28 | 24 | 24 | 0 | 0 | 0 | 0 |
| zip-viewer | 32 | 504 | 506 | 506 | 0 | 0 | 0 | 0 |

Counts exclude allow-listed findings. Controls skipped on purpose: destructive ones (Revert, Delete, Save, Export, Print, Download), file inputs, external links, disabled controls.

## Product fixes

- Pane height: spreadsheet, fallback, PDF, notebook, hex, DOCX and Markdown panes had `height: 100%` that overrode the card height, pushing sheet tabs, the Markdown table of contents and page bottoms 24 px out of view. Removed. Markdown table of contents max height now fits the pane.
- Fallback preview no longer overflows at 320 px.
- Target size 24 px minimum: PDF colour swatches, formula bar, sheet search, data column sort buttons, archive tree checkboxes, DOCX reading-bar checkboxes, font sliders, code problems summary, diagram notes summary, notebook input blocks.
- Data viewer: Escape closes the Columns menu and returns focus to its button. Copy row and Copy cell report an unreadable row instead of an unhandled rejection.
- Fallback viewer: Normal view on an unreadable file shows a message instead of an unhandled rejection and stays in hex view.
- Database viewer: arrow keys move from the focused tab (WAI-ARIA tabs). Previous page, Next page and both Export CSV buttons carry a reason when disabled.
- Archive viewer: Extract selected has a title, a visible hint and aria-describedby when disabled.
- Code viewer: Next with an empty find box focuses it and says what to do; Undo and Redo with nothing to undo or redo say so.
- Notebook: output toggles name their cell (Hide output of cell 3), removing identical names.
- Hidden-content button: label and count lay out in one row instead of stacking.
- DOCX reading bar: checkboxes use the accent colour and sit next to their labels.
- PDF: the annotation layer is attached only while the page still holds its text layer (race when entering presentation mode).

Regression tests: test/uiControlsRegression.test.js (10 tests, in the normal vitest run) plus the browser audit itself.

## Allow-list (each needs a reason, see test/e2e/uiControlsAllow.mjs)

- Zero-size native colour inputs behind the visible colour buttons (spreadsheet).
- Next and Next error with a single match land on the shown match, so nothing changes.
- Focusable read-only notebook text regions (tabindex 0): clicking only focuses.
- Repeated notebook outputs of one type in a cell; radio buttons of one PDF form group; same file name in different archive folders.
- PDF form fields at 320 px: fixed-size page content that scrolls inside its container.
- Multi-line inline links whose box centre falls on neighbouring text.

## UX critique from page screenshots (1280x800 and 320x568, Dark+ and Light+, 14 viewers)

Screenshots: /Users/musfiqurtuhin/Desktop/UltimateViewer-Review/ui-shots/. Reviewed from contact sheets at reduced size, so fine detail (exact contrast, 1 px alignment) was not judged.

P1 (fixed)

- Sheet tab bar, Markdown table of contents bottom and page bottoms cut off by the pane height bug.
- Fallback card wider than the screen at 320 px.

P2 (fixed)

- Hidden-content button stacked its label above the count circle in every toolbar.
- DOCX reading bar showed bare white native checkboxes, detached from their labels, on a dark surface.

P2 (open, not fixed)

- At 320 px the top toolbar wraps to two or three rows and takes about a quarter of the screen (all families). A fix needs an overflow menu or a horizontally scrolling single row, a design decision beyond a CSS patch, and it touches every viewer.

P3 (opinions)

- Toolbar text is small (about 11 to 12 px) at 1280, especially the PDF and spreadsheet bars; icons carry no labels in several groups, so their meaning depends on tooltips.
- Font viewer sliders use the browser blue instead of the theme accent.
- Button styles differ between viewers: bordered buttons in the fallback card and database viewer, flat buttons in the top toolbar, filled Save in the accent colour.
- Image viewer toolbar is sparse and centred while other viewers align left.
- The archive fallback message for an unreadable sample reads as an error with no next step beyond three buttons.
- Empty states (empty find, no matches) could use a short hint in several viewers.

Stale screenshot bundle_zip-* in the folder is from a sample name that does not exist; bundle.tar was used afterwards.
