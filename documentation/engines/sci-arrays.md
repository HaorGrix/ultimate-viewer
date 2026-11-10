# Scientific array engine

Opens `.hdf5`, `.h5`, `.hdf`, `.nc`, `.netcdf`, `.mat` and `.fits`. The viewer shows the structure of the file as a tree (groups, datasets, variables, HDUs, columns), and for the selected item its type, dimensions, attributes, a short preview of the first values and a plain list of what was not decoded. It is read only. Terms: the superblock is the fixed header at the start of an HDF5 file; an HDU (header data unit) is one section of a FITS file; a chunk is a block in which HDF5 stores a large dataset in pieces.

The format is chosen by the file's content, not its name. A `.nc` file can be classic NetCDF or NetCDF-4, and a `.mat` file can be MATLAB Level 4, Level 5 or 7.3.

## What each format shows

| Format | How it is read | Shown |
| --- | --- | --- |
| HDF5, NetCDF-4, MATLAB 7.3 | Own bounded reader (`sciHdf5.js`) | Superblock summary, groups, datasets (type, shape, maximum shape, storage, filters), attributes, first values of contiguous and compact numeric and fixed-length string datasets, soft and hard links, a note for hard-link loops |
| NetCDF classic (CDF-1, CDF-2, CDF-5) | Whole header parsed (`sciNetcdf.js`) | Dimensions (the unlimited one is marked), global and variable attributes, variables with types and shapes, first values of every variable |
| MATLAB Level 5 | Element list (`sciMat.js`) | Variable names, classes, dimensions, structure fields, cell elements (to depth 4), first values of numeric, logical and text arrays. Compressed variables are unpacked with the browser's `DecompressionStream`, reading at most 256 KB of each |
| MATLAB Level 4 | `sciMat.js` | Names, dimensions, type, first values |
| FITS | `sciFits.js` | Every HDU, up to 400 header cards per HDU, image shape and first pixel values (raw, `BSCALE` and `BZERO` are listed but not applied), table columns with their format and unit |
| HDF4 (`.hdf`) | Signature only | A note that HDF4 is a different, older format and is not decoded |

MATLAB arrays are stored column by column, so a preview of a matrix lists the first column first.

## Not decoded (the viewer says so on the page)

- HDF5 groups that keep their members in a dense index (fractal heap, used by files written with the newest library settings) and dense attributes. Compact groups and old-style groups are listed.
- HDF5 values in chunked, compressed or virtual datasets, variable-length data, compound, enum and reference values. Their type, shape, chunk size and filter list are shown.
- HDF5 shared header messages, external link targets, and the content of a v4 chunk index.
- FITS table cell values and random-groups data.
- MATLAB sparse arrays, function handles, opaque objects, and the later parts of a variable larger than 256 KB.
- HDF4 contents.

A superblock that cannot be read (for example a file that holds only the HDF5 signature) gives a page with that message instead of an error.

## Limits

All files are treated as hostile. Every read is bounds checked, a work budget stops runaway walks, and nothing runs code from the file or touches the network.

| Limit | Value |
| --- | --- |
| Items in the tree | 2000 |
| Group depth | 24 |
| Attributes shown per item | 64 |
| Values previewed | 16 |
| Text length per value or name | 200 characters |
| Work steps | 400000 |
| FITS HDUs, header cards per HDU | 256, 400 |
| MATLAB nesting, unpacked bytes per variable | 4 levels, 256 KB |
| Header blocks per HDF5 object | 64 |

Control characters and text direction overrides in names and values are replaced by a middle dot.

## Using it

The tree is keyboard operable: Up and Down move, Right opens a group or moves into it, Left closes it or moves to the parent, Home and End jump, Enter and Space toggle. The layout stacks tree above details below 720 px wide and works from 320 px. Colours come from the theme tokens only.

There are no settings. To open one of these types in the text editor instead, use the "Scientific arrays" family in the file type opt-out list, or the "Open in the text editor" button in the viewer header.

## Files

- `src/webview/engines/sci/sciBytes.js`: limits, bounds-checked reads, number formatting, the zlib reader
- `sciHdf5.js`, `sciNetcdf.js`, `sciMat.js`, `sciFits.js`: one parser each
- `sciCore.js`: detection and dispatch; `sciView.js`, `sciView.css`: the viewer
- Tests: `test/sciEngine.test.js` (parsers, truncated and corrupted input), `test/e2e/sci.e2e.mjs` (browser). HDF5 test files are built by `test/helpers/sciHdf5Builder.js`; MATLAB and NetCDF samples in `test/fixtures/sci/` were written with SciPy.
