# Viewer conformance fixtures

527 registered extensions, 2,421 fixture files, 45.8 MB in total (cap 250 MB). Corpus: `~/Desktop/UltimateViewer-Review/conformance/`, one folder per extension, plus `manifest.json`.

## Source of the valid file

| Source | Extensions |
|---|---|
| real-existing | 214 (Review samples 65, repo test data 54, system folders 56, node_modules 27) |
| real-generated | 55 (ffmpeg, magick, soffice, sqlite3, openssl, keytool, gpg, bsdtar, fontTools, cc, python3) |
| handbuilt | 210 |
| missing | 48 |

Fixtures written: valid 479, empty 527, truncated 479, corrupt 479, hostile 479. The 48 missing extensions have only an empty file.

## Missing (no real file on this Mac, no tool, no safe hand-built form)

accdb amr ap_ arw azw3 bcmap binlog blend ckpt cr2 crdownload crf del dll dng duckdb dwg eot fbx gem hdf5 img keystream mdb mobi msi nbc nbi nef orc pak pdb raw rda rdata riv rpm rsc sas7bdat sav snap sst tflite wps xpt ytd h5 hdf

## Rules the script follows

- Local search covers the Review samples, test/e2e/samples, test/fixtures, node_modules and system or Homebrew folders. Downloads and Clients are not searched, so nothing private can be copied. A candidate is rejected if its name looks hostile, broken, private (env, secret, token, key) or fails a magic-byte check, or if a crypto-type file holds a private key.
- Hand-built files are marked in the manifest with a note. Zip containers (apk, ipa, appx, sketch and similar) have a valid zip but invented inner content.
- corrupt and truncated are seeded per extension, so re-runs give the same bytes. Generator output that embeds timestamps (ffmpeg, soffice) is kept once made, because existing fixtures are never rebuilt.
- hostile per family: zip bomb plus traversal names, tar traversal and symlink, 20 MB compression bombs, huge declared image dimensions, script and event-handler SVG and HTML, markdown with javascript: links, CSV formula cells, 5000-level JSON, XML and RTF nesting, billion-laughs XML, SQLite header page counts, parquet footer length, PDF JavaScript and nested arrays.

## Run

`node scripts/make-conformance.mjs [--out DIR] [--only a,b] [--no-system] [--max-mb 250]`. The test is `test/conformanceManifest.test.ts` (ten extensions into a temp folder, four checks, passes).
