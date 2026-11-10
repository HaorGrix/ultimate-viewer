# Report converters

The Convert menu offers data exports, metadata reports and CAD/3D conversions for the types below. The converters are the module `UVReportConvert` (`src/webview/engines/convert/reportConvert.js`), which registers itself in `window.UVConvertGroups`. Each result goes through the usual loss dialog and Save dialog. Nothing leaves the page and nothing in a file is executed.

## Files

- `reportCore.js` is the shared report model (`format`, `title`, `summary`, `sections`, `notes`, `warnings`), the adapters from each viewer's display model, the JSON, text and CSV writers, and the key-material filter.
- `reportArrays.js` holds the data exports.
- `reportModels.js` holds the metadata reports.
- `reportCad.js` holds DXF, 3MF, Collada and the CAD reports.
- `reportConvert.js` lists the menu items per type and wraps every result as `{ ok, ext, data, warnings }`. It never rejects.

The readers are the viewers' own (`UVMlNumpy`, `UVStreamMsgpack`, `UVStreamProtobuf`, `UVMiscDocs`, `UVSciCore`, `UVMlDetect`, `UVStatParse`, `UVPkgCore`, `UVBinAnalyze`, `UVKeysAnalyze`, `UVStructCore`, `UVImgMeta`). A report says what the viewer says and nothing more. They are looked up on first use, so script order does not matter.

## Data exports

| Type | Menu items | Notes |
| --- | --- | --- |
| npy | CSV, JSON | Up to 2,000,000 elements. 1-D is one column, 2-D keeps its shape, higher dimensions flatten to (first axis, the rest) in C order and the shape is named in the warnings. Fortran order is rewritten as row order. NaN is `null` in JSON and `nan` in CSV. Object arrays (pickles), structured, complex and datetime arrays are refused. |
| npz | CSV (zip of one CSV per array), JSON (one object) | 2,000,000 elements in total, 500 arrays. |
| msgpack | JSON | Rebuilt from the reader's rows. Text over 200 characters is cut by the reader; binary and extension values are written as the short text the viewer shows. |
| pb | JSON | The wire dump with the reader's guesses (no schema). |
| torrent | JSON | The viewer's summary and file list. |
| h5, hdf5, hdf, nc, netcdf, mat, fits | JSON structure, text outline, zip of CSV files | The reader previews at most 16 values per variable, so a larger variable gives a partial CSV and a warning that says how many values are missing. Up to 200 variables. |
| mbtiles | zip of tiles | PNG and JPEG tiles only, at most 2000, as `tiles/{z}/{x}/{y}` with y counted from the top, plus `metadata.json`. Vector tiles are left out. |

## Metadata reports (JSON and text)

safetensors, onnx, tflite, gguf, pt, pth, ckpt, pkl, mlmodel, duckdb, accdb, mdb, snap, so, dll, exe, elf, class, wasm, lib, core, dump, rsc, age, asc, p12, pfx and sha256. Tensors, rows, code and payloads are not exported. Private key material is never written: the viewers do not show it, and `safeText` also replaces PEM private key blocks, age secret keys and long hex values after a key label before anything is written. A pickle is scanned by the viewer, never run.

## CAD and 3D

- dxf to SVG: lines, polylines, circles, arcs, ellipses, splines (as straight segments), points and text, one `<g>` per layer, scaled into a 1000 x 700 viewBox. Hatches, dimensions, blocks and colours are not drawn. The DXF model in `structCore.js` now also carries the layer of each shape and a `texts` list.
- 3mf and dae to binary STL, OBJ and GLB: corner positions only, at most 1,000,000 triangles (400,000 for OBJ). 3MF build item and component transforms are applied; Collada scene transforms are not. The model unit is named in the warnings because these formats do not store one.
- step, stp, iges, igs, dwg, fbx, usd, usda, usdz: JSON or text report with the counts the viewer reads. The geometry is not decoded, so no model is written. The viewer's USD reader exposes prim counts, not triangles, so usd and usdz have no OBJ export.
- sketch, xd, fig: report of pages and artboards.

## Limits and safety

Files over 192 MB are refused. Every reader keeps its own size, depth and entry caps. Values written to a report are cut at 2000 characters and tables at 20,000 rows. CSV cells that start with `=`, `+`, `-` or `@` are prefixed with an apostrophe so a spreadsheet does not run them.

## Tests

`test/convert/reportConvert.test.js` (round trips, truncation, caps, key material) and `test/e2e/convert-reports.e2e.mjs`.
