# UI controls audit, 2026-11-11 (Dark+ pass, first run)

Pages audited: 145 (145 samples, Dark+ only; Light+ not yet run). Controls found: 3391. Activated: 2427. Activated with no failure: 2114. Failures: 1003. Allow-listed: 20.

Failures by kind: layout-320 401, layout-1280 210, small-target 204, unclickable 101, no-op 24, disabled-unexplained 23, error 13, escape-does-not-close 12, tab-arrow-keys 9, duplicate-name 6.

## Per viewer family

| family | pages | found | activated | ok | broken | no-op | a11y | layout |
|---|---|---|---|---|---|---|---|---|
| code-viewer | 6 | 117 | 120 | 93 | 9 | 15 | 0 | 3 |
| data-viewer | 22 | 318 | 219 | 204 | 15 | 0 | 0 | 363 |
| doc-viewer | 5 | 26 | 22 | 18 | 4 | 0 | 0 | 0 |
| docx-viewer | 1 | 19 | 31 | 28 | 2 | 0 | 0 | 3 |
| drawio-viewer | 5 | 66 | 59 | 59 | 0 | 0 | 0 | 3 |
| fallback-viewer | 20 | 189 | 404 | 394 | 10 | 0 | 0 | 96 |
| font-viewer | 6 | 52 | 40 | 40 | 0 | 0 | 0 | 8 |
| html-viewer | 1 | 6 | 6 | 6 | 0 | 0 | 0 | 0 |
| image-viewer | 19 | 211 | 194 | 194 | 0 | 0 | 0 | 0 |
| log-viewer | 1 | 13 | 13 | 12 | 0 | 1 | 0 | 0 |
| markdown-viewer | 9 | 246 | 263 | 239 | 0 | 0 | 0 | 151 |
| media-viewer | 5 | 20 | 20 | 20 | 0 | 0 | 0 | 0 |
| misc-viewer | 4 | 26 | 26 | 16 | 0 | 0 | 0 | 13 |
| notebook-viewer | 4 | 87 | 89 | 8 | 81 | 0 | 4 | 60 |
| pdf-viewer | 5 | 209 | 220 | 179 | 5 | 8 | 1 | 36 |
| pptx-viewer | 1 | 12 | 12 | 12 | 0 | 0 | 0 | 0 |
| spreadsheet-viewer | 10 | 438 | 380 | 360 | 0 | 0 | 0 | 0 |
| sqlite-viewer | 3 | 1070 | 44 | 35 | 9 | 0 | 7 | 10 |
| svgedit-viewer | 2 | 14 | 12 | 10 | 0 | 0 | 0 | 2 |
| zip-viewer | 16 | 252 | 253 | 187 | 0 | 0 | 17 | 67 |

## Fixed in this pass

- Spreadsheet viewer: pane had `height:100%` overriding the card height, so the sheet tab bar sat 25 px below the visible area at 1280x800. Removed the override (src/webview/viewer.css).
- Formula bar and sheet search inputs were 20 and 23 px high; now 24 px minimum.
- Checker corrected: Escape is only required of menus and dialogs, not disclosure buttons such as Profile.

## Allow-listed

- Spreadsheet text and fill colour native inputs (zero size by design; the visible buttons are the controls).

## Open failures (grouped, with counts across pages)

- layout-320 / data-viewer: 176 (e.g. button:tags x16; button:score x16; button:price x16)
- small-target / data-viewer: 99 (e.g. button:tags x8; button:score x8; button:price x8)
- layout-1280 / markdown-viewer: 91 (e.g. link:link (Opens in your browser) x59; link:Section 60 x1; link:Section 59 x1)
- layout-320 / fallback-viewer: 90 (e.g. button:Open with another app x28; generic:Hex preview x26; button:Show in folder x26)
- layout-1280 / data-viewer: 88 (e.g. button:tags x16; button:price x16; button:person x16)
- unclickable / notebook-viewer: 81 (e.g. button:Hide output x10; region:Notebook cells x4; group:Text output x4)
- small-target / zip-viewer: 62 (e.g. checkbox:Select sub/b.md x4; checkbox:Select sub/ x4; checkbox:Select pic.png x4)
- layout-320 / markdown-viewer: 60 (e.g. link:link (Opens in your browser) x60)
- layout-320 / notebook-viewer: 37 (e.g. button:Hide output x8; group:Text output x4; group:Traceback x3)
- small-target / pdf-viewer: 25 (e.g. button:Yellow x5; button:Red x5; button:Pink x5)
- layout-1280 / notebook-viewer: 22 (e.g. button:Hide output x4; group:Traceback x2; group:Text output x2)
- disabled-unexplained / zip-viewer: 16 (e.g. button:Extract selected x16)
- no-op / code-viewer: 15 (e.g. button:Redo x6; button:Next x6; button:Undo x3)
- escape-does-not-close / data-viewer: 12 (e.g. button:Columns x12)
- layout-320 / pdf-viewer: 11 (e.g. textbox:fullname x2; select:country x2; select:colour x2)
- error / fallback-viewer: 10 (e.g. button:Normal view x10)
- layout-320 / sqlite-viewer: 10 (e.g. button:idx_orders_customer x2; button:big_orders x2; button:orders1,200 x1)
- layout-320 / misc-viewer: 10 (e.g. button:Open as hex x4; textbox:Filter Text strings x3; region:Text strings table x3)
- unclickable / code-viewer: 9 (e.g. button:Hidden characters x6; button:Tree x3)
- tab-arrow-keys / sqlite-viewer: 9 (e.g. tab:Schema x3; tab:SQL x3; tab:Info x3)
- no-op / pdf-viewer: 8 (e.g. button:Page 2 x4; button:Page 1 x2; button:Second page x1)
- small-target / font-viewer: 8 (e.g. slider:Weight x4; slider:Size in pixels x4)
- disabled-unexplained / sqlite-viewer: 7 (e.g. button:Previous page x3; button:Next page x2; button:Export CSV x2)
- layout-1280 / fallback-viewer: 6 (e.g. button:Show more x6)
- unclickable / pdf-viewer: 5 (e.g. radio:plan x2; generic:(nameless) x1; checkbox:agree x1)
- layout-320 / zip-viewer: 5 (e.g. button:📄 ctrl\u0007\u202ename.txt unsafe path x2; checkbox:Select src/util/helpers.js x1; button:📄 helpers.js 36 B 2026-11-08 x1)
- duplicate-name / notebook-viewer: 4 (e.g. button|Hide output x2; group|Text output x1; group|Stream output x1)
- unclickable / doc-viewer: 4 (e.g. button:Refresh x1; button:Open in the text editor x1; button:Hiddennone found x1)
- small-target / code-viewer: 3 (e.g. summary:No problems found x3)
- small-target / drawio-viewer: 3 (e.g. summary:Approximations (2) x3)
- error / data-viewer: 3 (e.g. button:Copy row x3)
- layout-1280 / misc-viewer: 3 (e.g. button:Open as hex x3)
- small-target / docx-viewer: 3 (e.g. checkbox:Show tracked changes x1; checkbox:Show comments x1; checkbox:Match case x1)
- layout-320 / svgedit-viewer: 2 (e.g. button:Reset x2)
- unclickable / docx-viewer: 2 (e.g. checkbox:Show tracked changes x1; checkbox:Show comments x1)
- no-op / log-viewer: 1 (e.g. button:Next error x1)
- duplicate-name / zip-viewer: 1 (e.g. button|📄 test.txt 20 B x1)
- small-target / notebook-viewer: 1 (e.g. group:Input of code cell 1, run 1 x1)
- duplicate-name / pdf-viewer: 1 (e.g. radio|plan x1)

Full failure list (file, control, detail) is in /Users/musfiqurtuhin/Desktop/UltimateViewer-Review/ui-controls-dark.json.

## Remaining

Most layout rows come from the checker treating controls inside scrolling regions (data grid header buttons, markdown external-link badges) as clipped; the checker needs a scroll-container exemption before these can be separated from real clipping. Unclickable Hide output (notebook), Hidden characters (code), Columns Escape (data viewer), tab arrow keys (9) and the 320 px fallback viewer overflow are probable product defects not yet fixed. Re-run with: UV_SAMPLES=<samples> UV_THEMES='Dark+|Light+' UV_WORKERS=2 scripts/with-heavy-lock.sh node test/e2e/ui-controls.mjs --json out.json.
