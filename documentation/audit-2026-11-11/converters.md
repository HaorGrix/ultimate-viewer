# Converters audit, 2026-11-11 (final)

## Final numbers

- Node groups (12 registry groups plus struct and font), real files from Review/samples, test/fixtures and the conformance corpus (real-existing and real-generated entries only), builders only for gaps: 4,247 conversions, 4,247 passed an independent tool (soffice, pdfinfo, pdftotext, magick, sqlite3, openssl, tar, unzip, Python parsers, PyYAML). 1,846 of 1,846 fidelity checks passed (row counts, and Bengali, Arabic, Hindi, Chinese, Japanese and emoji text in the output).
- Browser groups (media, raster, diagram), run in the real viewer page through Playwright and the heavy lock: 243 conversions validated by ffprobe, magick identify and pdfinfo, 243 passed; after the draw.io fix the packed .dio file adds 16 more (svg, png 1x/2x/3x for two files), 16 of 16 passed. Total 4,506 conversions, 4,506 passed.
- Bad input (empty, truncated, corrupt fixtures from the conformance corpus, up to 4 targets each): 2,049 node conversions plus 238 browser conversions. Every one ended in a plain refusal sentence or in an output the independent validator accepts. 0 hangs, 0 stack traces, 0 garbage files, 0 empty-file outputs. 72 re-encodings of non-UTF-8 corrupt text have no independent validator (the source cannot be decoded).
- Tests: 55 in test/converters (loss dialog, cancel, export names, collisions, read-only folder, round trips, locked and junk files, determinism), 390 in test/convert, all passing; tsc and eslint clean.

## Fixed in this pass

1. Long source file names made the host drop the export silently (earlier pass).
2. Zip outputs differed on every run (earlier pass).
3. A 5-byte junk or text file named .xlsx, .xlsm or .ods is refused before conversion ("not a valid .xlsx file").
4. Password protected ODS, ODT, DOCX and XLSX say so and tell the user to open the file in the viewer and enter its password.
5. An empty CSV, TSV, YAML or JSON no longer converts to "[]" or "{}"; it is refused as empty.
6. A cut-off gzip, zlib or deflate file is refused instead of saved short.
7. A packed (compressed) draw.io file failed with "Cannot read properties of undefined (reading 'Inflate')" because fflate was not loaded; it is now loaded on demand.
8. Name collision: the Save dialog opens on the next free name ("name (2).ext"), so nothing is replaced unless the person picks that name and confirms the dialog's own replace question.
9. A read-only or full target folder gives a plain message ("Nothing was written. Choose another folder"), nothing is left behind, and the page is told (new exportFailed outcome).
10. Cancel: registry conversions show a Cancel box after 0.3 s; Cancel or Escape answers at once (test: under 1 s), drops the result, and nothing reaches the Save dialog.

## What remains

- Cancel drops the result and sends an abort signal, but no converter reads the signal yet, so heavy synchronous work still finishes in the background. The picture and PDF-page flows in convertMedia.js are not wrapped.
- Honest refusals, not defects: wma audio and a MicroDVD .sub sample the browser cannot decode or read; an EXR sample with an invalid header; rar, 7z, cab, xz, bzip2 need the page backend (refused in node).
- Source types still without a real or real-generated sample: see the per-group lists below (hand-built conformance files were excluded by instruction).
- Real-editor checks of the Save dialog itself (overwrite prompt, read-only folder through the dialog) are covered by unit tests with a fake picker, not by the editor suite.

---

# Earlier pass (first run, kept for the per-group tables)

Result in numbers: 3,484 conversions on real or built sample files were opened by independent tools; 3,483 passed, 1 has no independent validator (a raw `.bin` from a gzip decompress). 43 fidelity checks passed. 41 new unit tests in test/converters/converterAudit.test.ts pass. Two product defects were found and fixed (below). The three browser-only groups (media, raster, diagram) could not be run end to end in this pass; see the honest list.

## How it was run

- `node test/converters/lib/runGroups.mjs <outDir>` loads every converter group (the 13 registry groups, structConvert and fontConvertCore), takes one or two real files per source type from Review/samples, test/fixtures and test/e2e/samples (builders in test/converters/lib/synth.mjs fill the gaps, with Bengali, Arabic, Hindi, Chinese, Japanese and emoji text), converts to every target the group offers for that file, and writes each output plus a manifest.
- `python3 test/converters/lib/validate.py <outDir>` checks each output with tools that are not ours: soffice (opens docx, xlsx, odt, ods, rtf, to PDF) then pdfinfo and pdftotext, magick identify, ffprobe, sqlite3, openssl asn1parse, tar and unzip -t, and the Python standard parsers (csv, json, xml, tomllib, email), plus PyYAML. It also compares row counts with the source and checks that script text survives.
- `node test/converters/lib/report.mjs <outDir>` builds the tables below.
- Output of the full run is 254 MB and lives in the scratchpad, not in the repo.

## Per group

| Group | Source types converted | Pairs converted | Passed independent check | Failed | Refused with a plain message | Source types with no sample |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| UVMeshConvert | 3 | 10 | 10 | 0 | 0 | 2 |
| UVGeoConvert | 3 | 6 | 6 | 0 | 0 | 1 |
| UVKeyConvert | 4 | 12 | 12 | 0 | 7 | 1 |
| UVStatConvert | 7 | 8 | 8 | 0 | 1 | 0 |
| UVMediaConvert | 4 | 14 | 14 | 0 | 72 | 14 |
| UVCodeConvert | 181 | 2367 | 2367 | 0 | 32 | 0 |
| UVPackConvert | 147 | 697 | 696 | 1 | 22 | 372 |
| UVTableConvert | 14 | 175 | 175 | 0 | 29 | 1 |
| UVDocConvert | 17 | 59 | 59 | 0 | 7 | 1 |
| UVOfficeConvert | 4 | 21 | 21 | 0 | 0 | 17 |
| UVDiagramConvert | 1 | 1 | 1 | 0 | 19 | 0 |
| UVRasterConvert | 7 | 16 | 16 | 0 | 12 | 7 |
| UVReportConvert | 13 | 42 | 42 | 0 | 0 | 43 |
| UVStructConvert | 10 | 53 | 53 | 0 | 32 | 0 |
| UVFontConvertCore | 3 | 3 | 3 | 0 | 0 | 0 |

Validators that ran, per group:

- UVMeshConvert: python header check, python stl size=84+50n
- UVGeoConvert: python json, python xml
- UVKeyConvert: openssl asn1parse, python json, python utf-8 decode
- UVStatConvert: python csv
- UVMediaConvert: ffprobe, python glb header+json, python json
- UVCodeConvert: python html (not strict xml), python json, python utf-8 decode
- UVPackConvert: none, openssl asn1parse (PEM), python csv, python gzip, python json, python json lines, python tomllib, python utf-8 decode, python xml, pyyaml, tar -t, unzip -t
- UVTableConvert: python csv, python html (not strict xml), python json, python json lines, python utf-8 decode, soffice+pdfinfo, sqlite3 executescript
- UVDocConvert: python csv, python html (not strict xml), python json, python utf-8 decode, soffice+pdfinfo
- UVOfficeConvert: python csv, python html (not strict xml), python json, python utf-8 decode
- UVDiagramConvert: python xml
- UVRasterConvert: python csv, python json, python utf-8 decode
- UVReportConvert: python csv, python json, python utf-8 decode, unzip -t
- UVStructConvert: python csv, python json, python json lines, python tomllib, python xml, pyyaml
- UVFontConvertCore: python magic

Refusals (each is a plain message from the converter; the input was an encrypted, damaged or unsupported file, or a backend only the page has):

- UVKeyConvert .crt: This file is already PEM text. (1)
- UVKeyConvert .csr: This file is already PEM text. (1)
- UVKeyConvert .pub: This file is not PEM text, so there is nothing to convert to DER. (1)
- UVKeyConvert .pub: This file is not DER data. (3)
- UVKeyConvert .cer: This file is already PEM text. (1)
- UVStatConvert .orc: The viewer reads no data rows from this file (ORC), so there is nothing to write. Only the column list is avai (1)
- UVMediaConvert .ico: This editor cannot decode this picture. (5)
- UVMediaConvert .bmp: This editor cannot decode this picture. (5)
- UVMediaConvert .gif: This editor cannot decode this picture. (6)
- UVMediaConvert .jpeg: This editor cannot decode this picture. (7)
- UVMediaConvert .jpg: This editor cannot decode this picture. (14)
- UVMediaConvert .png: This editor cannot decode this picture. (14)
- UVMediaConvert .webp: This editor cannot decode this picture. (7)
- UVMediaConvert .mp3: This editor cannot decode mp3 audio. (7)
- UVMediaConvert .wma: This editor cannot decode wma audio. (7)
- UVCodeConvert .atom: No records were found in the file. (3)
- UVCodeConvert .rss: No records were found in the file. (3)
- UVCodeConvert .bib: No records were found in the file. (2)
- UVCodeConvert .json5: An unexpected character "#" (line 1). (2)
- UVCodeConvert .jsonc: An unexpected character "#" (line 1). (2)
- UVCodeConvert .openapi: Line 3: unexpected content (check the indentation). (1)
- UVCodeConvert .opml: No records were found in the file. (3)
- UVCodeConvert .po: Line 2 is not valid PO syntax. (2)
- UVCodeConvert .pot: Line 2 is not valid PO syntax. (2)
- UVCodeConvert .resx: No records were found in the file. (3)
- UVCodeConvert .strings: Expected a quoted string (line 1). (2)
- UVCodeConvert .swagger: Line 3: unexpected content (check the indentation). (1)
- UVCodeConvert .xliff: No records were found in the file. (3)
- UVCodeConvert .xsd: No records were found in the file. (3)
- UVPackConvert .rar: 7-Zip, RAR, CAB, xz and bzip2 files cannot be read in this editor. (3)
- UVPackConvert .7z: 7-Zip, RAR, CAB, xz and bzip2 files cannot be read in this editor. (3)
- UVPackConvert .bz2: 7-Zip, RAR, CAB, xz and bzip2 files cannot be read in this editor. (4)
- UVPackConvert .xz: 7-Zip, RAR, CAB, xz and bzip2 files cannot be read in this editor. (4)
- UVPackConvert .zst: This file holds an archive of several files, not one compressed file. Use a zip or tar option instead. (1)
- UVPackConvert .cab: 7-Zip, RAR, CAB, xz and bzip2 files cannot be read in this editor. (3)
- UVPackConvert .gz: This is a single compressed file, not an archive of several files. Use the decompress option instead. (2)
- UVPackConvert .pub: Only a PEM file with exactly one "PUBLIC KEY" block can be converted to an OpenSSH key. (1)
- UVPackConvert .pem: Only a PEM file with exactly one "PUBLIC KEY" block can be converted to an OpenSSH key. (1)
- UVTableConvert .ods: The spreadsheet could not be read: Bad compressed size: 1120 != 4161858334 (9)
- UVTableConvert .json: The JSON file must hold a list at the top (for example [{"a": 1}, {"a": 2}]). A single object cannot become a  (20)
- UVDocConvert .ipynb: The file holds no readable content. (2)
- UVDocConvert .odt: The XML is damaged (an unclosed tag). (3)
- UVDocConvert .docx: This is not a valid zip-based document (no directory found). The file may be damaged or cut short. (2)
- UVDiagramConvert .dio: The draw.io renderer is not loaded in this view. (4)
- UVDiagramConvert .drawio: The draw.io renderer is not loaded in this view. (4)
- UVDiagramConvert .mmd: The Mermaid library is not loaded in this view. (4)
- UVDiagramConvert .mermaid: The Mermaid library is not loaded in this view. (4)
- UVDiagramConvert .excalidraw: This editor cannot draw pictures. (3)
- UVRasterConvert .icns: This editor cannot decode this kind of picture. (3)
- UVRasterConvert .psd: The file is damaged or could not be converted. (3)
- UVRasterConvert .tiff: The file is damaged or could not be converted. (3)
- UVRasterConvert .tif: The file is damaged or could not be converted. (3)
- UVStructConvert .csv: TOML needs an object at the top. This file has a list. Wrap it under a key first. (2)
- UVStructConvert .json: JSON Lines needs a list of records at the top. This file has a single object. (2)
- UVStructConvert .json: CSV needs a list of records (objects with the same keys) or a list of rows at the top. (2)
- UVStructConvert .json: TSV needs a list of records (objects with the same keys) or a list of rows at the top. (2)
- UVStructConvert .xml: JSON Lines needs a list of records at the top. This file has a single object. (2)
- UVStructConvert .xml: CSV needs a list of records (objects with the same keys) or a list of rows at the top. (2)
- UVStructConvert .xml: TSV needs a list of records (objects with the same keys) or a list of rows at the top. (2)
- UVStructConvert .yaml: JSON Lines needs a list of records at the top. This file has a single object. (2)
- UVStructConvert .yaml: CSV needs a list of records (objects with the same keys) or a list of rows at the top. (2)
- UVStructConvert .yaml: TSV needs a list of records (objects with the same keys) or a list of rows at the top. (2)
- UVStructConvert .tsv: TOML needs an object at the top. This file has a list. Wrap it under a key first. (1)
- UVStructConvert .jsonl: TOML needs an object at the top. This file has a list. Wrap it under a key first. (1)
- UVStructConvert .ndjson: TOML needs an object at the top. This file has a list. Wrap it under a key first. (1)
- UVStructConvert .plist: JSON Lines needs a list of records at the top. This file has a single object. (1)
- UVStructConvert .plist: CSV needs a list of records (objects with the same keys) or a list of rows at the top. (1)
- UVStructConvert .plist: TSV needs a list of records (objects with the same keys) or a list of rows at the top. (1)
- UVStructConvert .toml: JSON Lines needs a list of records at the top. This file has a single object. (1)
- UVStructConvert .toml: CSV needs a list of records (objects with the same keys) or a list of rows at the top. (1)
- UVStructConvert .toml: TSV needs a list of records (objects with the same keys) or a list of rows at the top. (1)
- UVStructConvert .yml: JSON Lines needs a list of records at the top. This file has a single object. (1)
- UVStructConvert .yml: CSV needs a list of records (objects with the same keys) or a list of rows at the top. (1)
- UVStructConvert .yml: TSV needs a list of records (objects with the same keys) or a list of rows at the top. (1)

Source types with no sample file and no builder (not converted in this run):

- UVMeshConvert (2): gltf glb
- UVGeoConvert (1): shp
- UVKeyConvert (1): der
- UVMediaConvert (14): ogg flac m4a aac aiff amr gltf glb opus ass lrc srt sub vtt
- UVPackConvert (372): txz tbz2 tbz tzst jar war apk vsix whl nupkg xpi ear aar crx cbz kmz ipa appx msix sqlite3 db3 s3db sl3 ttc aab egg iso img dmg snap rpm gem msi asar pak pkg rdb nib scpt drawio.xml dotx dotm xlsm xltx xltm pptm ppsx potx cur apng ogg flac m4a aac aiff amr gpkg sdb wps ppt pps xlsb ott vsdx pages numbers mobi azw3 msg dll so o a pdb crdownload crf del len priors stat tab_i nbc nbi keystream ap_ hdf5 h5 hdf netcdf fits der jwt safetensors gguf onnx tflite mlmodel pickle joblib pth pt ckpt duckdb accdb mdb sst pfb eot icc bcmap dia ani torrent lnk jfif afm tiktoken cff swiftdeps rsc zi gcode url atom rss pcd gltf glb 3mf dae fbx usd usda usdz las dxf step stp iges igs dwg blend shp dbf mbtiles tga dds ppm pgm pnm hdr exr heic heif jxl jp2 xcf dng raw cr2 nef arw svgz sketch fig xd ai eps ps avi mpeg mpg opus midi nii.gz gsplat hex msgpack pb pcap pcapng pcm deflate gzip lzma dic dump adoc applescript arff asciidoc ass asy avsc axaml b64 bak bat bazel bib bnf bpmn bsd bzl c cc cfg cmake coffee conf cpp cpuprofile crontab csh css cts cu cuh def diff dockerfile doctest dot dtsx edgelist ejs entitlements erb err f90 fish fsproj g4 gdb gemspec gitignore go gql graphql gv gyp h har hbs heapprofile heapsnapshot hpp http hurl iml ini interp java jinja js jsdoc json5 jsonc jst jsx kerml kt kts lark ld lgpl license lock lrc lua mako map mdc mdown mdx mf mjs mobileconfig mod modulemap mplstyle mts n3 njs notice nu openapi opml org orig out owl patch pbxproj pdl php pid pl plantuml po pot prisma properties props proto ps1 ps1xml psd1 psm1 ptx puml pxd pxi pyf pyi pyx qmd rb rdf rels renv rest resx rmd rockspec rs rst scad scss sdf sh sha256 smali sql srt strings sub svelte swagger swift sysml targets tex textile thrift tmlanguage tmpl tmx topojson tpl trace tsbuildinfo tsx ttl ttx vbproj vcxproj vtt vue webmanifest wsdl xaml xcconfig xcscheme xib xliff xrc xsd xsh xsl xslt zsh
- UVTableConvert (1): xlsm
- UVDocConvert (1): dotx
- UVOfficeConvert (17): xltx xltm pptm ppsx potx wps ppt pps xlsb vsdx pages numbers key mobi azw3 msg dot
- UVRasterConvert (7): apng fits dds hdr exr avi midi
- UVReportConvert (43): snap dll so hdf5 h5 hdf netcdf fits p12 pfx safetensors gguf onnx tflite mlmodel pth pt ckpt duckdb accdb mdb torrent rsc 3mf dae fbx usd usda usdz dxf step stp iges igs dwg mbtiles sketch fig xd msgpack pb dump sha256

Fidelity checks:

- 43 checks (row counts against the source, and Bengali, Arabic, Hindi, Chinese, Japanese and emoji text surviving into the output), 43 passed.

## Defects found and fixed

1. A source file with a long name (over about 190 characters, or about 100 emoji) could not be exported. The page built an export name over 200 characters and the host drops such a message without saying anything, so Save never opened and the page waited for an answer. Fixed in src/webview/convertUi.js and src/webview/convertMediaCore.js: the base name is cut at 150 (120 for pictures) UTF-16 units without splitting a surrogate pair and without a trailing dot or space. Regression test: "the export name made from ... is accepted by the host".
2. The same input gave different Word, CSV-zip, array-report zip and key-bundle zip bytes on every run, because zip entries carried the current time. Fixed in docModel.js, officeConvert.js, reportArrays.js and packKeys.js with a fixed entry date. Regression test: "gives identical bytes twice" (docx, rtf, html, xlsx, ods, json, ply, binary STL).

## Lossy pairs

The loss dialog (convertUi.js, deliver) shows every warning and waits before it posts anything to the Save dialog. Tests with a real DOM: Cancel and Escape write nothing and say the conversion was cancelled; Save sends exactly one export; a result with no warnings goes straight to Save. Pairs asserted to carry a warning that names what is lost: CSV to XLSX (no formatting, one sheet), CSV to JSON and XML to JSON (types are guessed or stay text), Markdown to DOCX and TXT, OBJ to STL, GeoJSON to GPX, any text to Latin-1 ("N characters cannot be stored ... replaced with ?"). Other lossy families, by design: any group's table output caps rows and says so ("Only the first N rows"), nested values to CSV, and woff to ttf drops WOFF metadata.

## Round trips (all pass)

CSV to XLSX to CSV and CSV to ODS to CSV (rows, columns, every script), flat JSON to CSV to JSON, JSONL to CSV to JSONL, GeoJSON to KML to GeoJSON (coordinates), OBJ to PLY to OBJ (4 vertices, 2 faces), Markdown to DOCX to TXT (headings, list, every script), PEM to DER to PEM (certificate identical), TTF to WOFF to TTF (same table tags), base64 output decoded by Node equals the input.

## Limits

- Struct conversion past its size cap and table input of 64 MB plus one byte give a plain message at once, no hang.
- Empty and junk Word files are refused with a plain message, never thrown.
- Odd file names (spaces, Bengali, Japanese, emoji, `:*?"<>|`, leading dots, 250 characters, 150 emoji) all produce a name the host accepts.
- Name collisions: the write goes through the editor's Save dialog, which asks before replacing a file; the converters never write by themselves. Not exercised here (needs the real editor).
- Cancel in the middle of a conversion: the converters have no cancel hook (one promise, a 60 s guard in the harness). Cancel exists at the loss dialog only. Not changed; noted as a product gap.
- Read-only target folder: handled by writeFileAtomic in the host; needs the real editor suite, not run here.

## Pairs that could not be independently validated

- UVMediaConvert, UVRasterConvert, UVDiagramConvert: they decode with the page (createImageBitmap, Web Audio, Mermaid, draw.io). Under Node they refuse with "This editor cannot decode this picture" and similar, so 103 pairs were not run. The 14 media and 16 raster outputs that did run were audio, subtitle and table-like reports only. These need the Playwright path (heavy lock) in a follow-up.
- UVReportConvert (43 source types), UVOfficeConvert (17), UVPackConvert (372, mostly archive and package types) have no sample file or builder; listed above.
- Backend-only: rar, 7z, cab, xz and bzip2 need the page backend and refused here.
- `log.gz` decompress to `.bin`: no validator for an arbitrary binary.
- Password-protected spreadsheets and documents refuse with messages that name an internal reason, for example "Bad compressed size: 1120 != 4161858334" for an encrypted ODS, "The XML is damaged" for an encrypted ODT. They do not say the file is password protected. Minor wording defect, not fixed in this pass.
- A 5-byte junk file named .xlsx converts to a one-cell CSV (the spreadsheet library reads it as text). Not fixed in this pass.
- The Pack group's `from-base64`-style targets are not offered for a plain text source, so decode was checked through Node instead.
