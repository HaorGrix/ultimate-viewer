# Viewer conformance

2417 cases run (527 extensions), 2417 passed, 0 failed.

Each valid file must open in the viewer its registry entry names, render without console errors, show content and pass axe (no critical or serious findings, dark theme). Damaged files (empty, truncated, corrupt) must never be blank or spin forever: they render what they can or end on the preview page with a plain reason. Hostile files must run no script, send no request out of the page and not navigate.

## Evidence strength of the valid file

"Verified on a real file" applies only to the real rows. Synthetic files were built by the generator, so a pass proves the viewer reads our own construction, not a file from the wild.

| Source | Extensions | Valid pass |
|---|---|---|
| real (existing or generated) | 262 | 262/262 |
| synthetic (hand built) | 210 | 210/210 |
| no real sample (only the empty file was run) | 55 | n/a |

No real sample: accdb, amr, ap_, arw, azw3, bcmap, binlog, blend, ckpt, cr2, crdownload, crf, del, dll, dng, duckdb, dwg, eot, fbx, gem, h5, hdf, hdf5, img, jxl, keystream, mdb, mlmodel, mobi, msg, msi, nbc, nbi, nef, orc, pak, pdb, pt, pth, raw, rda, rdata, riv, rpm, rsc, sas7bdat, sav, snap, sst, tflite, wps, xcf, xlsb, xpt, ytd.

## By family

| Family | Valid pass | Damaged-file handling pass | Hostile safe |
|---|---|---|---|
| archive-other | 7/7 | 27/27 | 7/7 |
| audio | 12/12 | 37/37 | 12/12 |
| columnar | 7/7 | 22/22 | 7/7 |
| compressed-stream | 12/12 | 36/36 | 12/12 |
| crypto | 16/16 | 48/48 | 16/16 |
| database | 12/12 | 40/40 | 12/12 |
| executable | 11/11 | 35/35 | 11/11 |
| font | 7/7 | 22/22 | 7/7 |
| image-raster | 25/25 | 82/82 | 25/25 |
| image-vector | 5/5 | 15/15 | 5/5 |
| json | 20/20 | 60/60 | 20/20 |
| legacy-office | 4/4 | 13/13 | 4/4 |
| mail-calendar | 6/6 | 19/19 | 7/7 |
| markdown | 2/2 | 6/6 | 2/2 |
| markup-xml | 38/38 | 114/114 | 38/38 |
| ml-data | 17/17 | 64/64 | 17/17 |
| model-3d | 14/14 | 45/45 | 14/14 |
| office-zip | 22/22 | 67/67 | 23/23 |
| other-binary-or-text | 197/197 | 605/605 | 197/197 |
| pdf | 1/1 | 3/3 | 1/1 |
| rtf | 1/1 | 3/3 | 1/1 |
| tabular-text | 2/2 | 6/6 | 2/2 |
| tar | 1/1 | 3/3 | 1/1 |
| video | 11/11 | 33/33 | 11/11 |
| zip-container | 22/22 | 66/66 | 22/22 |
| **All** | 472/472 | 1471/1471 | 474/474 |

## Failing cases

None.

## Allowed by design

| Extension | Fixture | Reason |
|---|---|---|
| gz | valid | A single gzip stream holding one plain file is not an archive: src/webview/archiveCore.js (the "single compressed file is not a tar archive" case) and src/webview/zipView.js list only archives with entries. The preview page with the unpacked text is the intended result, and test/e2e/audit-all.mjs lists the same case as an expected preview. |
