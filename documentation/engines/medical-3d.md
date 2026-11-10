# Medical images and 3D scenes

What opens by default: DICOM (`.dcm`), NIfTI (`.nii`, `.nii.gz`), MRtrix tractography (`.tck`), 3D Gaussian splats (`.splat`, `.gsplat`), Babylon.js scene JSON (`.babylon`) and Blockbench models (`.bbmodel`). One viewer (`med3d`, pane `med3d-viewer`) handles all of them. Nothing is sent anywhere.

## What each type shows
| Type | What you get |
|---|---|
| dcm | Metadata table and the picture. The reader handles the file meta group, explicit and implicit VR, little and big endian, and sequences (listed, not opened). Pixels are drawn for uncompressed 8 and 16 bit monochrome and 8 bit RGB (also YBR_FULL), with the rescale slope and intercept applied. Multi-frame files get a frame slider. Compressed syntaxes (JPEG, JPEG-LS, JPEG 2000, RLE, deflate) show the metadata and the sentence "not decoded". RLE is not decoded either: the fragments are not read. |
| nii, nii.gz | NIfTI-1 and NIfTI-2 header table, then axial, coronal and sagittal slices of the first volume (a volume slider appears for 4D files) with window and level taken from the 2nd to 98th percentile. Slice shapes use the voxel sizes, so a 2 x 2 x 3 mm volume is not stretched. RGB24 data is drawn without a window. gzip is unpacked in memory with a size cap. |
| tck | Header table, streamline and point counts, bounds, and a 3D point preview along the streamlines coloured by position. |
| splat, gsplat | Splat count and bounds, and one coloured point per splat. Size, opacity and rotation are not rendered. |
| babylon | Counts (meshes, materials, cameras, lights, textures and more), mesh and material tables, and the meshes that carry positions and indices drawn in one grey material with their own position, rotation and scaling. Parent nodes, materials, textures and animation are not applied. |
| bbmodel | Format, element, texture and animation tables, and cubes drawn in grey with their own origin and rotation. Groups, meshes, textures and animation are listed but not drawn. |

## Patient safety
Patient name, ID, birth date and birth time, other IDs and names, address, telephone, referring and performing physicians, operator and institution are treated as identifying. They are not written into the page until the person presses "Show identifying fields", and pressing "Hide identifying fields" removes them again. The list is in `IDENTIFYING` in `dicomCore.js`. Other tags (study and series UIDs, dates, descriptions) are shown, so a file can still carry personal data in free text fields such as the study description.

## Keys (picture)
With the picture focused: Up and Down change the window level, Left and Right change the window width (Shift is ten times larger), Page Up and Page Down step through frames or slices, I inverts, R resets the window. The same controls exist as sliders and buttons. Scenes: arrows pan, Ctrl or Command with arrows rotates, plus and minus zoom, R resets.

## How a file is recognised
The extension and the content must agree (claim hook in `registry.js`). `.dcm` needs the DICM marker or a plausible raw data set start, `.nii` a header size of 348 or 540, `.nii.gz` a gzip header, `.tck` the first line `mrtrix tracks`, and `.babylon` and `.bbmodel` must start with `{`. Anything else falls back to the preview.

## Limits (hostile input)
- Files up to 256 MB; gzip output up to 256 MB, stopped as soon as it passes the cap (a bomb never grows past it).
- Pictures up to 50 megapixels per slice (DICOM) and 256 million voxels per volume, 65535 per side (NIfTI). The dimensions are multiplied and compared with the bytes actually present before any buffer is allocated.
- DICOM: 400000 elements scanned, sequences nested 16 deep, 3000 elements listed, 1000 shown.
- 200000 points drawn for tck and splat (evenly thinned). Babylon: 500000 triangles and 1.5 million vertices; bbmodel: 20000 cubes read and 5000 drawn; JSON up to 32 MB.
- Without WebGL only the tables are shown.

## Where the code is
`src/webview/engines/med3d/`: `medCore.js` (window and level, capped gunzip), `dicomCore.js`, `niftiCore.js`, `sceneCore.js` (pure readers, unit tested), `med3dView.js` (viewer), `med3d.css`. The scene preview uses the vendored three.js from the 3D engine and the 3D toolkit `viewKit.js`; the tractogram is drawn as points because the vendored build does not export line classes and rebuilding it was out of scope. Tests: `test/med3d.test.js` (fixtures in `test/fixtures/med3d`), `test/e2e/med3d.e2e.mjs`.

## Not done
DICOM JPEG, JPEG 2000 and RLE pixels, palette colour, 32 bit pixels, DICOM series assembled from several files, NIfTI orientation reslicing (slices follow the stored voxel order), tractography as real lines, splat sizes and opacity, Babylon.js hierarchy and materials, Blockbench groups and textures. No settings were added.
