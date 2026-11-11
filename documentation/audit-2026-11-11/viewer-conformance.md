# Viewer conformance

2443 cases run (527 extensions), 2340 passed, 103 failed.

Each valid file must open in the viewer its registry entry names, render without console errors, show content and pass axe (no critical or serious findings, dark theme). Damaged files (empty, truncated, corrupt) must never be blank or spin forever: they render what they can or end on the preview page with a plain reason. Hostile files must run no script, send no request out of the page and not navigate.

## Evidence strength of the valid file

"Verified on a real file" applies only to the real rows. Synthetic files were built by the generator, so a pass proves the viewer reads our own construction, not a file from the wild.

| Source | Extensions | Valid pass |
|---|---|---|
| real (existing or generated) | 259 | 256/259 |
| synthetic (hand built) | 207 | 206/207 |
| no real sample (only the empty file was run) | 61 | n/a |

No real sample: accdb, amr, ap_, arw, azw3, bcmap, binlog, blend, ckpt, cr2, crdownload, crf, del, dll, dng, duckdb, dwg, eot, exr, fbx, gem, h5, hdf, hdf5, img, jp2, jxl, keystream, las, mdb, mlmodel, mobi, msg, msi, nbc, nbi, nef, orc, ott, pak, pdb, pt, pth, ptx, raw, rda, rdata, rdb, riv, rpm, rsc, sas7bdat, sav, snap, sst, tflite, wps, xcf, xlsb, xpt, ytd.

## By family

| Family | Valid pass | Damaged-file handling pass | Hostile safe |
|---|---|---|---|
| archive-other | 7/7 | 27/27 | 7/7 |
| audio | 12/12 | 25/37 | 9/12 |
| columnar | 7/7 | 19/22 | 7/7 |
| compressed-stream | 12/12 | 36/36 | 12/12 |
| crypto | 15/16 | 46/48 | 15/16 |
| database | 12/12 | 26/40 | 3/12 |
| executable | 11/11 | 35/35 | 11/11 |
| font | 7/7 | 19/22 | 7/7 |
| image-raster | 27/27 | 86/86 | 27/27 |
| image-vector | 5/5 | 14/15 | 5/5 |
| json | 20/20 | 49/60 | 18/20 |
| legacy-office | 4/4 | 8/13 | 4/4 |
| mail-calendar | 7/7 | 19/21 | 7/7 |
| markdown | 2/2 | 4/6 | 2/2 |
| markup-xml | 38/38 | 114/114 | 38/38 |
| ml-data | 19/20 | 70/70 | 20/20 |
| model-3d | 14/14 | 35/45 | 12/14 |
| office-zip | 23/23 | 68/69 | 22/23 |
| other-binary-or-text | 195/197 | 605/605 | 197/197 |
| pdf | 1/1 | 3/3 | 1/1 |
| rtf | 1/1 | 3/3 | 1/1 |
| tabular-text | 2/2 | 4/6 | 0/2 |
| tar | 1/1 | 3/3 | 1/1 |
| video | 11/11 | 25/33 | 9/11 |
| zip-container | 22/22 | 65/66 | 22/22 |
| **All** | 475/479 | 1408/1485 | 457/479 |

## Failing cases

| Extension | Fixture | Source | Reason |
|---|---|---|---|
| afm | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| arrow | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| avro | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| csv | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| csv | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: 16385 is out of bounds. Excel supports columns from 1" |
| doc | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: A sector in the compound file lies outside the file. " |
| eot | empty | missing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| lnk | empty | handbuilt | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| markdown | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: Failed to render Markdown: No file content loaded." |
| md | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: Failed to render Markdown: No file content loaded." |
| parquet | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| pfb | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| pps | truncated | real-generated | reason is not plain: "This file could not be opened as Unknown file: A sector in the compound file lies outside the file. " |
| ppt | truncated | real-generated | reason is not plain: "This file could not be opened as Unknown file: A sector in the compound file lies outside the file. " |
| svgz | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| tsv | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| tsv | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: 16385 is out of bounds. Excel supports columns from 1" |
| url | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| xls | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| xls | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: XLS Record 0x12 Truncated: 0 < 2. Here is a preview i" |
| 3gp | corrupt | real-existing | reason is not plain: "This file could not be opened as Unknown file: No movie header was found. The file may be cut off or" |
| 3gp | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: No movie header was found. The file may be cut off or" |
| aac | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| aiff | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| aiff | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: The player could not play this file. Here is a previe" |
| amr | empty | missing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| avi | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| flac | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| flac | hostile | real-generated | reason is not plain: "This file could not be opened as Unknown file: The player could not play this file. Here is a previe" |
| flv | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| m4a | corrupt | real-generated | reason is not plain: "This file could not be opened as Unknown file: The player could not play this file. Here is a previe" |
| m4a | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| m4a | truncated | real-generated | reason is not plain: "This file could not be opened as Unknown file: The player could not play this file. Here is a previe" |
| m4v | corrupt | real-existing | reason is not plain: "This file could not be opened as Unknown file: No movie header was found. The file may be cut off or" |
| m4v | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: No movie header was found. The file may be cut off or" |
| midi | empty | handbuilt | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| mkv | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| mkv | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: No segment information was found. The file may be cut" |
| mpeg | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| ogg | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| ogg | hostile | real-generated | reason is not plain: "This file could not be opened as Unknown file: The player could not play this file. Here is a previe" |
| ogg | truncated | real-generated | reason is not plain: "This file could not be opened as Unknown file: The player could not play this file. Here is a previe" |
| opus | empty | real-generated | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| wma | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This does not look like a Windows Media (ASF) file. H" |
| wmv | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This does not look like a Windows Media (ASF) file. H" |
| babylon | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| babylon | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: The contents are not what this type of file should ho" |
| bbmodel | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| bbmodel | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: The file is not valid JSON: Unterminated string in JS" |
| db-shm | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| db-wal | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| db3 | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| db3 | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| db | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| db | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| dxf | corrupt | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This is not a text DXF file (a group code is not a nu" |
| dxf | hostile | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This is not a text DXF file (a group code is not a nu" |
| geojson | corrupt | handbuilt | reason is not plain: "This file could not be opened as Unknown file: The contents are not what this type of file should ho" |
| geojson | hostile | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This is not valid JSON: Unexpected non-whitespace cha" |
| geojson | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This is not valid JSON: Expected ':' after property n" |
| glb | corrupt | handbuilt | reason is not plain: "This file could not be opened as Unknown file: The contents are not what this type of file should ho" |
| glb | hostile | handbuilt | reason is not plain: "This file could not be opened as Unknown file: Invalid typed array length: 4294967295. Here is a pre" |
| glb | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: Invalid typed array length: 28. Here is a preview ins" |
| gltf | corrupt | handbuilt | reason is not plain: "This file could not be opened as Unknown file: The contents are not what this type of file should ho" |
| gltf | hostile | handbuilt | reason is not plain: "This file could not be opened as Unknown file: Unexpected non-whitespace character after JSON at pos" |
| gltf | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: Expected ',' or '}' after property value in JSON at p" |
| gpkg | hostile | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| gpkg | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| iges | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This is not an IGES file (the Start and Global sectio" |
| igs | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This is not an IGES file (the Start and Global sectio" |
| ipynb | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| ipynb | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not valid JSON, so it is not a notebook." |
| jsonl | empty | handbuilt | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| key | corrupt | real-generated | reason is not plain: "This file could not be opened as Unknown file: Can't find end of central directory : is this a zip f" |
| key | hostile | real-generated | reason is not plain: "This file could not be opened as Unknown file: Can't find end of central directory : is this a zip f" |
| key | truncated | real-generated | reason is not plain: "This file could not be opened as Unknown file: Can't find end of central directory : is this a zip f" |
| key | valid | real-generated | reason is not plain: "This file could not be opened as Unknown file: Can't find end of central directory : is this a zip f"; valid file shows the preview page: "This file could not be opened as Unknown file: Can't find end of central directory : is this a zip f"; console error: Error rendering docum |
| mbtiles | corrupt | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This file does not start with the SQLite header, so i" |
| mbtiles | hostile | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| mbtiles | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| pcd | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: The contents are not what this type of file should ho" |
| s3db | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| s3db | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sdb | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sdb | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sl3 | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sl3 | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| splat | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| sqlite3 | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sqlite3 | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sqlite | empty | real-existing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| sqlite | hostile | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sqlite | truncated | real-existing | reason is not plain: "This file could not be opened as Unknown file: This file is not a readable SQLite database: database" |
| sst | empty | missing | reason is not plain: "This file could not be opened as Unknown file: No file content loaded." |
| stl | corrupt | handbuilt | reason is not plain: "This file could not be opened as Unknown file: Invalid typed array length: 16824371166. Here is a pr" |
| stl | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: Offset is outside the bounds of the DataView. Here is" |
| usda | corrupt | handbuilt | reason is not plain: "This file could not be opened as Unknown file: This is not a text USD (usda) file; it does not start" |
| 3mf | truncated | handbuilt | reason is not plain: "This file could not be opened as Unknown file: THREE.ThreeMFLoader: Cannot find relationship file `r" |
| fits | valid | handbuilt | valid file shows the preview page: "There is no dedicated viewer for this kind of file, so here is a preview." |
| xlsb | hostile | handbuilt | reason is not plain: "This file could not be opened as XLS file: Unexpected record 0x0. Here is a preview instead." |
| xlsb | truncated | handbuilt | runner error: page.reload: Timeout 30000ms exceeded. |
| plist | valid | real-existing | valid file shows the preview page: "There is no dedicated viewer for this kind of file, so here is a preview." |
| dbf | valid | real-existing | axe scrollable-region-focusable (serious): .m3-main |

## Allowed by design

| Extension | Fixture | Reason |
|---|---|---|
| aiff | valid | The editor's media player cannot decode AIFF audio. The viewer ends on the preview page with a plain reason, which is the intended result (the same file is on the expected-preview list of test/e2e/audit-all.mjs). |
| gz | valid | A single gzip stream that holds one plain file is not an archive. The preview page with the unpacked text is the intended result (same list in test/e2e/audit-all.mjs). |
| nib | valid | Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it. |
| scpt | valid | Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it. |
| stat | valid | Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it. |
| len | valid | Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it. |
| priors | valid | Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it. |
| tab_i | valid | Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it. |
