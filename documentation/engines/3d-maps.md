# 3D, CAD and map viewers

What opens: STL, OBJ, PLY, PCD, glTF, GLB, 3MF, Collada (dae), FBX, USD (text and binary through the three.js USD loader), usdz, LAS (thinned point cloud), DXF (2D entities drawn as SVG), STEP and IGES (header and entity counts only), DWG (version header only; the open readers are GPL), Blender (header and version only), KML, GPX, Shapefile (.shp geometry), dBASE (.dbf table), MBTiles (tile count and metadata) and GeoJSON (plain-canvas map).

Libraries: three.js 0.187.0 (MIT), bundled from scripts/vendor/three-entry.mjs into src/webview/libs/three-viewer.min.js with esbuild (`esbuild scripts/vendor/three-entry.mjs --bundle --minify --format=iife --global-name=UVThree --alias:three=<pkg>/build/three.module.js --alias:three/addons=<pkg>/examples/jsm`), hash in libs/MANIFEST.json. Loaded on first use; loaders fetch nothing (non-data URLs are blanked).

Keys. 3D view: arrows pan, Ctrl or Command with arrows rotates, plus and minus zoom, R resets, W wireframe, G grid. Map canvas: arrows pan, plus and minus zoom, 0 resets.

Limits: 96 MB per file, 200000 LAS points drawn (thinned by stride), 20000 map features, 600000 map vertices, 500 table rows. Without WebGL only statistics are shown.

Not done: STEP, IGES, DWG and Blender geometry is not drawn (no vendored CAD engine under 8 MB). Shapefile attributes need the sibling .dbf, which the page cannot read (host change needed); open the .dbf directly. LAZ is not decoded. No settings were added.

Code: `engines/3d/` geoCore.js, structCore.js (pure, unit tested), modelView.js, mapView.js, viewKit.js. A viewer can now claim a file by extension before content sniffing (`claim` hook in registry.js and viewer.js). GeoJSON stays in the text engine list but the map viewer claims it.
