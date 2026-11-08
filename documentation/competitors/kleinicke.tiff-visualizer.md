# Feature inventory: Scientific Image Visualizer / TIFF Visualizer (kleinicke.tiff-visualizer)

Source: Open VSX vsix 1.11.4 unpacked at work/kleinicke.tiff-visualizer/extension (readme.md, changelog.md, docs/*.md 22 files, THIRD_PARTY_NOTICES.md, package.json, out/extension.js, media/*), GitHub API. Tags: [doc], [code], [inf]. Marketplace id kleinicke.tiff-visualizer; display name "Scientific Image Visualizer" (renamed from "TIFF Visualizer" in 1.10.0). The image viewer webview is a Svelte 5 app (docs/SVELTE.md) with Rust/WebAssembly decoders.

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | kleinicke.tiff-visualizer | package.json |
| Display name | Scientific Image Visualizer | package.json |
| Publisher | kleinicke | package.json |
| Version | 1.11.4 (Open VSX timestamp 2026-11-01; Marketplace lastUpdated 2026-11-01) | package.json, APIs |
| VSIX size / files | 4,407,472 bytes (Open VSX) / 112 files | download |
| Min VS Code | ^1.80.0 | package.json |
| Activation | onStartupFinished | package.json |
| extensionKind | ["ui","workspace"] | package.json |
| Web extension | Yes, browser entry ./out/extension.web.js; virtualWorkspaces true [package.json]. Also a hosted website images.f-kleinicke.de and a JetBrains plugin [doc readme] | package.json, readme |
| Capabilities | virtualWorkspaces true, untrustedWorkspaces supported true | package.json |
| Licence | MIT (third-party notices for libjxl, jSquash, tiff crate, lerc-reader, JXRLib, dicom-toolkit-jpeg2000, pure_jpegls, pure_jpegli, lzma-rs, geotiff.js, pako, parse-exr, parse-hdr, tga-js, UPNG.js, ag-psd, fflate, tslib, vscode-uri) | package.json, THIRD_PARTY_NOTICES.md |
| Installs | about 3,400 on Marketplace; rating 5.0 (2 ratings) | Marketplace API |
| Repo | https://github.com/kleinicke/tiff-visualizer (9 stars, 3 open issues, MIT) | package.json, GitHub |

Changelog highlights (changelog.md): Unreleased: Xenium viewer (image channels, cell outlines, gene transcripts), cell overlays from TIFF label masks or Parquet boundaries with CSV/TSV tables, channel and gene groups, optional scroll-to-zoom and drag-to-pan, better Fit for small images, SGI RGB support, NumPy dataset loading; 1.11.0 (2026-09-06) faster loading, extra TIFF compressions, GeoTIFF georeferencing and CRS label with map coordinates under cursor, massive TIFF with low-res plus high-res visible area above 130 MP, standalone JPEG 2000, open image from URL; 1.10.0 (2026-08-22) renamed category and settings section, Rust rewrite, GPU speedups, measurement palette for segmenting, experimental debayering, DICOM improvements plus CZI/ND2/LIF, documentation command, 268 MP canvas cap, website version; 1.9.0 (2026-07-24) metadata panel with statistics and EXIF/GPS, multidimensional navigation for OME-TIFF/FITS/DICOM/NetCDF, previews for ORA/KRA/PSD/PSB/XCF/Affinity.

## 2. package.json contributes

Keys: customEditors, commands, keybindings, menus, configuration. No languages, views.

### Identity fields (package.json)
- name: tiff-visualizer
- displayName: Scientific Image Visualizer
- publisher: kleinicke
- version: 1.11.4
- license: MIT
- engines: {'vscode': '^1.80.0'}; categories: ['Data Science', 'Visualization', 'Other']; keywords: ['tiff', 'tif', 'exr', 'openexr', 'ppm', 'pgm', 'pbm', 'pfm', 'image', 'viewer', 'visualizer', 'wasm', 'float', 'scientific', 'raster', 'depth', 'analysis', 'pixel', 'gamma', 'uint16', 'float16', 'hdr', 'jxl', 'jpeg xl', 'nan', 'mask', 'preview', 'netpbm', 'png', 'jpg', 'jpeg', 'npy', 'ome-tiff', 'multi-page', 'fits', 'dicom', 'medical imaging', 'netcdf', 'czi', 'nd2', 'lif', 'zeiss', 'microscopy', 'openraster', 'ora', 'kra', 'krita', 'psd', 'photoshop', 'psb', 'xcf', 'gimp', 'affinity photo', 'afphoto', 'layered image', 'layers', 'avif', 'webp']
- extensionKind: ['ui', 'workspace']; capabilities: {'virtualWorkspaces': True, 'untrustedWorkspaces': {'supported': True}}; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/kleinicke/tiff-visualizer.git'}; bugs: None
- main: ./out/extension.js; browser: ./out/extension.web.js; activationEvents: ['onStartupFinished']
- contributes keys: ['customEditors', 'commands', 'keybindings', 'menus', 'configuration']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|tiffVisualizer.previewEditor|Scientific Image Visualizer|default|[{'filenamePattern': '*.{tif,tiff,tf2,tf8,btf,exr,pfm,npy,npz,ppm,pgm,pbm,hdr,tga,rgb,rgba,sgi,bw,jxl,jxr,wdp,hdp,jp2,jpf,jpx,j2k,j2c,jpc,fits,fit,fts,dcm,dicom,DCM,DICOM,nc,cdf,czi,nd2,lif,sdt,ora,kra,psd,psb,xcf,afphoto,af}'}, {'filenamePattern': '*.{png,jpeg,jpg,bmp,ico,webp,avif}'}]|
|tiffVisualizer.xeniumViewer|Xenium Viewer|default|[{'filenamePattern': '*.xenium'}]|

### commands
|id|title|category|icon|enablement|keybinding|
|--|--|--|--|--|--|
|tiffVisualizer.openImageFromUrl|Open Image from URL...|Scientific Image Visualizer||||
|tiffVisualizer.openDicomFolder|Open Folder as DICOM Dataset|Scientific Image Visualizer||||
|tiffVisualizer.zoomIn|Zoom In|Scientific Image Visualizer||||
|tiffVisualizer.zoomOut|Zoom Out|Scientific Image Visualizer||||
|tiffVisualizer.copyImage|Copy Image|Scientific Image Visualizer||||
|tiffVisualizer.pastePosition|Paste Position|Scientific Image Visualizer||||
|tiffVisualizer.resetZoom|Reset Zoom|Scientific Image Visualizer||||
|tiffVisualizer.setNormalizationRange|Set Normalization Range|Scientific Image Visualizer||||
|tiffVisualizer.exportLayers|Export…|Scientific Image Visualizer||||
|tiffVisualizer.setGamma|Set Gamma|Scientific Image Visualizer||||
|tiffVisualizer.setBrightness|Set Brightness|Scientific Image Visualizer||||
|tiffVisualizer.selectForCompare|Select Image for Side-by-Side Compare|Scientific Image Visualizer||||
|tiffVisualizer.compareWithSelected|Compare Side by Side with Selected|Scientific Image Visualizer||||
|tiffVisualizer.toggleLayers|Open Layers View|Scientific Image Visualizer||||
|tiffVisualizer.addLayer|Add Image as Layer|Scientific Image Visualizer||||
|tiffVisualizer.toggleNanColor|Cycle No-Value Color (Black/Fuchsia/Transparent)|Scientific Image Visualizer||||
|tiffVisualizer.browseAndAddToCollection|Add Images to Collection|Scientific Image Visualizer||||
|tiffVisualizer.openComparisonPanel|Open Comparison Gallery (Legacy Renderer)|Scientific Image Visualizer||||
|tiffVisualizer.resetAllSettings|Reset All Settings to Defaults|Scientific Image Visualizer||||
|tiffVisualizer.toggleScrollToZoom|Toggle Scroll to Zoom|Scientific Image Visualizer||||
|tiffVisualizer.toggleHistogram|Toggle Histogram|Scientific Image Visualizer|||ctrl+h (mac cmd+h) when activeCustomEditorId == 'tiffVisualizer.previewEditor'|
|tiffVisualizer.toggleMetadata|Toggle Metadata Panel|Scientific Image Visualizer|||ctrl+m (mac cmd+m) when activeCustomEditorId == 'tiffVisualizer.previewEditor'|
|tiffVisualizer.toggleMeasure|Measure|Scientific Image Visualizer|||ctrl+shift+m (mac cmd+shift+m) when activeCustomEditorId == 'tiffVisualizer.previewEditor'|
|tiffVisualizer.toggleChannels|Channels|Scientific Image Visualizer||||
|tiffVisualizer.toggleCells|Toggle Cells|Scientific Image Visualizer||||
|tiffVisualizer.toggleScaleBar|Toggle Scale Bar|Scientific Image Visualizer||||
|tiffVisualizer.convertColormapToFloat|Decode Colormap Image to Float|Scientific Image Visualizer||||
|tiffVisualizer.applyColormap|Apply Colormap (Pseudocolor)|Scientific Image Visualizer||||
|tiffVisualizer.toggleDebayer|Debayer (Demosaic CFA Image)|Scientific Image Visualizer||||
|tiffVisualizer.revertToOriginal|Revert to Original Image|Scientific Image Visualizer||||
|tiffVisualizer.toggleColorPickerMode|Toggle Color Picker: Show Modified Values|Scientific Image Visualizer||||
|tiffVisualizer.copyImageInfo|Copy Image Information to Clipboard|Scientific Image Visualizer|||ctrl+shift+i (mac cmd+shift+i) when activeCustomEditorId == 'tiffVisualizer.previewEditor'|
|tiffVisualizer.toggleRgb24Mode|Toggle RGB as 24-bit Grayscale|Scientific Image Visualizer||||
|tiffVisualizer.openAsPointCloud|Open as Point Cloud|Scientific Image Visualizer||||
|tiffVisualizer.showDocumentation|Show Documentation|Scientific Image Visualizer||||

### keybindings
|command|key|mac|when|
|--|--|--|--|
|tiffVisualizer.urlHistoryPrevious|up||tiffVisualizer.urlInputActive && inQuickOpen|
|tiffVisualizer.urlHistoryNext|down||tiffVisualizer.urlInputActive && inQuickOpen|
|tiffVisualizer.toggleHistogram|ctrl+h|cmd+h|activeCustomEditorId == 'tiffVisualizer.previewEditor'|
|tiffVisualizer.toggleMetadata|ctrl+m|cmd+m|activeCustomEditorId == 'tiffVisualizer.previewEditor'|
|tiffVisualizer.toggleMeasure|ctrl+shift+m|cmd+shift+m|activeCustomEditorId == 'tiffVisualizer.previewEditor'|
|tiffVisualizer.copyImageInfo|ctrl+shift+i|cmd+shift+i|activeCustomEditorId == 'tiffVisualizer.previewEditor'|

### menus (grouped; variants = number of when clauses, usually one per language id)
|menu|command|group|variants|first when|all language ids in when|
|--|--|--|--|--|--|
|explorer/context|tiffVisualizer.browseAndAddToCollection|navigation@1|2|resourceExtname =~ /^\.(png\|jpe?g\|tiff?\|exr\|pfm\|npy\|npz\|pp[mgb]\|hdr\|tga\|rgb\|rgba\|sgi\|bw\|webp\|avif\|bmp\|ico\|jxl\|fits?\|fts\|dcm\|dicom\|nc\|cdf\|czi\|nd2\|lif\|ora\|kra\|psd\|psb\|xcf\|afphoto\|af)$/i && tiffVisualizer.activeMode != 'layers'|[]|
|explorer/context|tiffVisualizer.addLayer|navigation@1|1|resourceExtname =~ /^\.(png\|jpe?g\|tiff?\|exr\|pfm\|npy\|npz\|pp[mgb]\|hdr\|tga\|rgb\|rgba\|sgi\|bw\|webp\|avif\|bmp\|ico\|jxl\|fits?\|fts\|dcm\|dicom\|nc\|cdf\|czi\|nd2\|lif\|ora\|kra\|psd\|psb\|xcf\|afphoto\|af)$/i && tiffVisualizer.hasActivePreview && tiffVisualizer.activeMode == 'layers'||
|editor/context|tiffVisualizer.showDocumentation|z_help@1|1|activeCustomEditorId == 'tiffVisualizer.previewEditor'||
|editor/context|tiffVisualizer.selectForCompare|comparison@1|1|activeCustomEditorId == 'tiffVisualizer.previewEditor'||
|editor/context|tiffVisualizer.compareWithSelected|comparison@1|1|activeCustomEditorId == 'tiffVisualizer.previewEditor' && tiffVisualizer.hasComparisonImage||

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|tiffVisualizer.navigationShortcuts|object|{}||Override shared image navigation keys by control position (1–4). Each pair is [previous, next]. Use physical codes such as `KeyJ`, `KeyK`, `BracketLeft`, or `Shift+Comma`; a single character such as `j` or `ü` follows the layout. Example: `{"1": ["KeyJ", "KeyK"]}`. Omitted/invalid pairs use defaults. A lone slice slider uses pair 2. Hints show the active bindings. Shortcuts apply while the preview has focus; avoid keys used by other viewer tools.|
|tiffVisualizer.scrollToZoom|boolean|false||Zoom with the mouse wheel or trackpad scroll about the cursor without holding a modifier key, and pan by dragging the image. Single clicks do not zoom; double-click fits the image. Off by default: the wheel scrolls the image and Option (macOS) or Ctrl zooms.|
|tiffVisualizer.fitUpscale|boolean|true||Fit enlarges images smaller than the window to fill it (with hard pixel edges above 3x) and sizes them again when the window is resized. Turn it off to keep small images at their natural size, as before.|
|tiffVisualizer.channels.autoComposite|boolean|false||Open images whose channels are described by OME-TIFF or ImageJ metadata (fluorescence stacks, hyperstacks) in composite mode. Ordinary RGB images are not affected. Turning composite off by hand keeps it off for that preview.|
|tiffVisualizer.channels.autoOpenPanel|boolean|false||Open the Channels panel when an image whose channels are described by OME-TIFF or ImageJ metadata opens. For multi-page stacks it opens before the other channels have decoded, so the loading progress is visible. Applies once per file; ordinary RGB images are not affected.|
|tiffVisualizer.channels.colorsByName|object|{}||Channel tints by channel name, matched case-insensitively, for example {"DAPI": "#3399ff", "GFP": "#00ff00"}. Takes precedence over colorsByNumber and over colours stored in the file.|
|tiffVisualizer.channels.colorsByNumber|object|{}||Channel tints by channel number as shown in the Channels panel (starting at 1), for example {"1": "#00ff00"}. Takes precedence over colours stored in the file.|
|tiffVisualizer.channels.groups|object|{}||Named groups of channels for the Channels panel, for example {"T Cells": ["CD3e", "CD8", "CD4"]}. Each value lists channel names (exact, case-insensitive) or 1-based channel numbers. A group can be switched on or off, or soloed, as a unit.|
|tiffVisualizer.cells.autoOpenPanel|string|"auto"|['auto', 'always', 'never'] ['Open the Channels panel, which ends in the Cells section, for multichannel OME-TIFF images with a micron scale, which is what fluorescence microscopy looks like. Other images never see it.', 'Open the Channels panel with its Cells section for every image.', 'Never open it by itself. Run Scientific Image Visualizer: Toggle Cells.']|When the Channels panel and its Cells section open by themselves. It opens once per file, so closing it is not undone as you step through Z or T.|
|tiffVisualizer.cells.cellIdCol|array|[]||Other names for the column that identifies the cell in a cell table (.parquet, .csv or .tsv), besides cell_id, for example ["Object"] for the intensity tables steinbock writes. Matched without regard to case; cell_id is tried first, then these in order. The ids must match the values painted in the mask image or the cell_id of the cell set the table is added to.|
|tiffVisualizer.cells.cellData|object|{}||Extra cell tables, as name → {path, parent}, for example {"xenium_segtraq": {"path": "segtraq/{sample_name}/{sample_name}.segtraq_cells.parquet", "parent": "Xenium cells"}}. Each file is a .parquet, .csv or .tsv table with a cell id column (cell_id, or a name from tiffVisualizer.cells.cellIdCol). It is listed under its parent cell set only, and its columns are merged into that set by cell id when you click Load. The parent is Xenium cells (the bundle's own cells) or a name from tiffVisualizer.cells.cellBoundaries. {sample_name} is the name of the folder that holds experiment.xenium in a Xenium bundle, and the image's file name without its extension (a.ome.tif gives a) in the image viewer. Relative paths start at the workspace folder. Used by the Xenium viewer and by the Cells section of the image viewer. Replaces tiffVisualizer.cells.cellsParquet, which is still read.|
|tiffVisualizer.transcripts.groups|object|{}||Gene groups for the Transcripts section of Xenium bundles, as name → gene list, for example {"Epithelial": ["EPCAM", "KRT8"]}, or name → {genes, color} to choose the group colour. Groups are offered in the Transcripts section's Add group list; none is added until you pick it. Groups can also be made in the panel, from a pasted list of gene names.|
|tiffVisualizer.cells.cellBoundaries|object|{}||Extra cell segmentations, as name → path, for example {"sam2": "sam2/{sample_name}/cell_boundaries.parquet", "cellpose": "masks/{sample_name}_mask.tif"}. Each file is a Xenium-style cell_boundaries.parquet (cell_id, vertex_x, vertex_y in microns), a .csv or .tsv of the same columns, or a .tif label mask (unsigned integers, objects numbered from 1). {sample_name} is the name of the folder that holds experiment.xenium in a Xenium bundle, and the image's file name without its extension (a.ome.tif gives a) in the image viewer. Relative paths start at the workspace folder. Used by the Xenium viewer and by the Cells section of the image viewer. Replaces tiffVisualizer.cells.cellBoundariesParquet, which is still read. Segmentations are listed in the Cells section and loaded when you click Load.|
|tiffVisualizer.cells.nucleusBoundaries|object|{}||Extra nucleus outlines, as name → {path, parent}, for example {"sam2_nuclei": {"path": "sam2/{sample_name}/nucleus_boundaries.parquet", "parent": "sam2"}}. Each file is a Xenium-style nucleus_boundaries.parquet (cell_id, vertex_x, vertex_y in microns) whose cell ids match its parent. It is listed under its parent cell set only and loaded when you click Load; a cell set shows one nucleus file at a time, so loading one replaces the previous. {sample_name} is the name of the folder that holds experiment.xenium in a Xenium bundle, and the image's file name without its extension (a.ome.tif gives a) in the image viewer. Relative paths start at the workspace folder. Replaces tiffVisualizer.cells.nucleusBoundariesParquet, which is still read.|
|tiffVisualizer.gpuAcceleration|boolean|true||Use GPU acceleration via WebGPU or WebGL2 for supported image rendering paths. Disable this if a GPU/driver causes incorrect output or slower rendering.|
|tiffVisualizer.experimentalRegionDecode|boolean|false||Experimental: use rectangle reads for images that have NO resolution pyramid, so the cost of a view follows the window rather than the file. Pyramidal images (Cloud-Optimized GeoTIFF, whole-slide) do this already whenever their level is set to Auto, and are unaffected by this setting. Nothing uses it yet for images without a pyramid: drawing those a region at a time needs the canvas to become a window onto the image, which is not implemented.|

<!-- counts commands=35 settings=16 editors=2 -->

### dependencies
{"dependencies": {"ag-psd": "^31.0.2", "fflate": "^0.8.3", "geotiff": "^2.1.3", "pako": "^2.1.0", "parse-exr": "^1.0.2", "parse-hdr": "^1.0.0", "path-browserify": "^1.0.1", "tga-js": "^1.1.1", "tslib": "^2.8.1", "upng-js": "^2.1.0", "vscode-uri": "^3.0.6"}, "devDependencies_count": 20}

The first customEditor selector (full): *.{tif,tiff,tf2,tf8,btf,exr,pfm,npy,npz,ppm,pgm,pbm,hdr,tga,rgb,rgba,sgi,bw,jxl,jxr,wdp,hdp,jp2,jpf,jpx,j2k,j2c,jpc,fits,fit,fts,dcm,dicom,DCM,DICOM,nc,cdf,czi,nd2,lif,sdt,ora,kra,psd,psb,xcf,afphoto,af}; second selector: *.{png,jpeg,jpg,bmp,ico,webp,avif} [package.json]. Xenium editor selector: *.xenium. Additional commands tiffVisualizer.urlHistoryPrevious / urlHistoryNext are bound to up/down keys inside the "Open Image from URL" input box (when tiffVisualizer.urlInputActive && inQuickOpen) [package.json keybindings].

## 3. File types and what the viewer shows

| Group | Extensions | Notes |
|---|---|---|
| TIFF family | .tif .tiff .tf2 .tf8 .btf (BigTIFF), OME-TIFF | Rust/WASM decode; compressions LZW, Deflate, PackBits, Zstd, LZMA, LERC (LERC_DEFLATE, LERC_ZSTD), PNG-in-TIFF, JPEG, JPEG 2000 (incl. Aperio), JPEG XR, JPEG XL; uint8/16, float16/32; multi-page; multi-file OME C/Z/T filesets; Cloud-Optimized GeoTIFF and whole-slide pyramids; GeoTIFF GeoKeys [doc readme, changelog] |
| HDR and float | .exr .pfm .hdr (Radiance RGBE) | float16/float32 |
| Arrays | .npy .npz | float64 and signed/unsigned ints to 64 bit |
| Scientific | .fits .fit .fts, .dcm .dicom (+ folder as DICOM dataset), .nc .cdf (classic NetCDF), .czi, .nd2, .lif, .sdt | DICOM codecs: native, Deflated Explicit VR, RLE, JPEG Baseline, JPEG-LS, JPEG 2000, JPEG XL, lossless JPEG; CZI incl. JPEG XR, Zstd; SDT FLIM histograms |
| Standard images | .png .jpg .jpeg .webp .avif .bmp .ico .tga | 8-bit; PNG 8/16-bit |
| PNM family | .ppm .pgm .pbm | PBM shown as 8-bit |
| SGI | .rgb .rgba .sgi .bw | uncompressed and RLE |
| JPEG XL, JPEG XR, JPEG 2000 | .jxl; .jxr .wdp .hdp; .jp2 .jpf .jpx .j2k .j2c .jpc | native precision |
| Layered documents | .ora .kra .psd .psb .xcf .afphoto .af | saved previews, plus composed layers for ORA, Krita paint layers, XCF rasters, PSD cached layers; adjustments approximated, unsupported operations reported |
| Xenium bundles | .xenium | dedicated Xenium Viewer editor |

Not yet supported: NetCDF-4/HDF5, multi-file CZI sets, compressed ND2 frames, pre-2012 ND2 [doc]. Canvas cap 2^28 pixels (about 268 MP): larger images decode and keep values and statistics but cannot be displayed [doc].

## 4. UI features

Viewing and navigation
- Zoom In, Zoom Out, Reset Zoom commands; mouse wheel or trackpad (Option on macOS or Ctrl zooms by default), optional scrollToZoom plus drag to pan; double-click fits; Fit enlarges small images with hard pixel edges above 3x (fitUpscale) [package.json, doc].
- Paste Position: paste a position copied from another image to jump [doc commands].
- Page/series/channel/Z/time navigation: OME C/Z/T, multi-page TIFF pages, DICOM series and frames, CZI/ND2/LIF Z with arrow keys and channels with [ and ], sliders per axis with dye names, LIF S slider, SDT block selector, NetCDF variable selector, MPAS unstructured cell mesh view; configurable shared navigation keys (navigationShortcuts) [doc readme, settings].
- Open Image from URL (http and https only; up/down history inside the input) [code messages "Only http:// and https:// links can be opened.", "That does not look like a URL."].
- Open Folder as DICOM Dataset (groups series, removes duplicate SOP instances, orders slices spatially) [doc].
- Remote Cloud-Optimized GeoTIFF reads (docs/remote-cog-performance.md) [doc].

Rendering and display
- GPU rendering: WebGPU then WebGL2 then CPU fallback; setting gpuAcceleration (default true) [doc, settings].
- Normalization: Set Normalization Range, automatic min/max, integers as normalized float, percentile auto per channel [commands].
- Source gamma, target gamma, Set Brightness [commands].
- Apply Colormap (Pseudocolor) and Decode Colormap Image to Float; Revert to Original Image; Reset All Settings to Defaults [commands].
- Cycle No-Value (NaN) Color: Black, Fuchsia, Transparent [command].
- Toggle RGB as 24-bit Grayscale [command].
- Debayer (demosaic CFA): Malvar-He-Cutler, Bilinear, Nearest (use nearest if measuring) [docs/viewing.md].
- Color Picker mode: show modified or original values; status bar "Modified" / "Original" with eye icons [command toggleColorPickerMode, code text "$(eye) Modified"].
- Toggle Scale Bar; Toggle Cells; Channels panel toggle [commands].
- Histogram overlay (Ctrl/Cmd+H): linear or square-root scale, per-channel, hover shows bin range and count; status bar item with graph icon [docs, code "$(graph)"].
- Metadata panel (Ctrl/Cmd+M): File (path, size, format, dimensions, bit depth, channels), Statistics (min, max, mean, std), Tags (TIFF, GeoKeys, Exif, GPS) [docs/viewing.md].
- Pixel inspection: hover shows exact value in status bar; all channels for multichannel; GeoTIFF map coordinates under cursor [doc].
- Point clouds: Open as Point Cloud for suitable depth/XYZ data [command].
- Status bar items found in code: tiffVisualizer.histogram, tiffVisualizer.colorPickerMode, "$(layers) Layers", plus view-state items built from text variables [code].

Channels (microscopy)
- Composite mode (Fiji/Imaris style): per-channel checkbox, tint swatch, Solo, black/white range sliders on channel statistics, opacity, tint or colormap, Auto percentile range; named Groups with tri-state checkbox and Solo; filter channels; settings channels.autoComposite, autoOpenPanel, colorsByName, colorsByNumber, groups [docs/channels.md].

Measurement (Ctrl/Cmd+Shift+M)
- Panel tabs: Tools, ROIs, Results, Segment, Scale [docs/measure.md].
- Tools with keys: Select V, Rect R, Ellipse E, Polygon P, Freehand F, Line L (intensity profile), Polyline, Points N (counter markers), Wand W (preview), Brush B, Trace edge (livewire). Chips: Mask M, ROIs O, hold H hides overlays.
- Measurements: pixel count, area, perimeter, length, bounding box, fitted ellipse, Feret diameters and angle, circularity, aspect ratio, roundness, solidity, centroid and centre of mass, mean, StdDev, min, max, median, mode, skewness, kurtosis, integrated density and raw integrated density, non-finite sample count; derived columns, grouping, export; physical units from OME-TIFF or TIFF resolution tags; save/read ROI files, ImageJ ROI support (imagejRoi bundle) [docs, code messages "Could not save ROIs", "Could not read the ROI file"].
- Segment tab: thresholding and particle analysis.

Collections, comparison, layers
- Add Images to Collection (command palette, Explorer context; folders, paths, wildcard); collection overlay with prev/next and remove [doc].
- Select Image for Side-by-Side Compare and Compare Side by Side with Selected (native editor groups, full viewer each side); Open Comparison Gallery (Legacy Renderer) [commands].
- Layers view: Open Layers View, Add Image as Layer (+ button); blend modes Normal, Difference, Subtract, Add, Divide, Multiply, Screen, Overlay, Darken, Lighten, Exclusion; filters Levels, Curves, Exposure, Threshold, Posterize, Invert; groups, solo, inline rename, undo/redo; imported layered documents keep nested groups with compatibility badges; Layers and collections exclusive ("Layers are not available for a multi-image collection.") [docs/layers.md, code].
- Export...: PNG (rendered), OpenRaster, GIMP 3 XCF, Krita KRA, Photoshop PSD layer stacks; Copy Image; Copy Image Information (Ctrl/Cmd+Shift+I); measurement results export; Show Documentation (opens docs in markdown preview) [docs/export.md, commands].

Xenium and cell analysis
- Xenium Viewer: image channels, cell and nucleus outlines (Show Cells/Nucleus/Both/None), Colour by any table column with categories or range slider and histogram, click to select with multi-select, tile pyramid with 256 px tiles, fast Parquet reader; Transcripts section: gene list, groups, Min quality QV (default 20), dot size 50% to 600%, dot opacity; extra cell tables, boundaries, nucleus outlines via settings; cell overlays on ordinary images from TIFF label masks or Parquet boundaries and CSV/TSV tables [docs/xenium.md, settings].

Messages (code): "No image plane is available at that dataset position.", "OME BinaryOnly metadata reference is outside the image folder and was not opened.", "OME dataset opened with N unavailable plane mapping(s).", "Saved <path>", "Image information copied to clipboard", "Comparison cleared.", "No active TIFF Visualizer preview found. Please open an image first."
Localisation: package.nls.json present (single English file) [vsix listing].

## 5. Editing, save, limits

- Viewer, not an editor of source files. Writes only exports (PNG, ORA, XCF, KRA, PSD) and ROI files; confirmation message "Saved ..." and error "Could not write ...".
- Limits: 2^28 canvas pixels; images above 130 MP use a low-res image plus high-res visible region; setting experimentalRegionDecode for non-pyramidal images; GPU can be disabled [doc, settings].
- Performance docs include measured decode benchmarks (docs/performance-*.md).

## 6. Security and privacy

- Telemetry: none found in out/extension.js (grep for telemetry/Reporter empty) [code].
- Network: fetch is used for "Open Image from URL" and remote COG ranges (http and https only; extension rejects other schemes) [code messages, doc]. Webview CSP connect-src allows ${cspSource} https: http:, so any https/http host can be contacted from the webview [code].
- CSP: default-src 'none'; img-src data: blob: cspSource; script-src nonce + cspSource + 'wasm-unsafe-eval' + 'unsafe-eval'; worker-src blob:; style-src cspSource + nonce; connect-src cspSource https: http: [code out/extension.js].
- Workspace trust: untrustedWorkspaces supported true (the viewer treats images as data) [package.json].
- Hostile files: decoders are Rust compiled to WASM (memory safe, sandboxed in webview workers) plus JS libs for PSD, TGA, EXR; BinaryOnly OME metadata references outside the image folder are refused [code message].
- Medical notice: DICOM support is research only, not a medical device [doc readme].
- Python/REST/MCP client lives in the repo (packages/python), not in the vsix; it starts a private local browser viewer and does not remotely control VS Code or upload data [doc python-rest-mcp.md].
- SQL: not applicable.

## 7. Dependencies (package.json dependencies)

ag-psd ^31.0.2 (PSD parse), fflate ^0.8.3, geotiff ^2.1.3, pako ^2.1.0, parse-exr ^1.0.2, parse-hdr ^1.0.0, path-browserify ^1.0.1, tga-js ^1.1.1, tslib ^2.8.1, upng-js ^2.1.0, vscode-uri ^3.0.6; Rust crates compiled to WASM (tiff, lerc-reader, jpegxr, dicom-toolkit-jpeg2000, pure_jpegls, pure_jpegli, lzma-rs) and libjxl via jSquash; media/wasm: tiff-wasm.wasm (2.0 MB), codec-wasm.wasm, jxl-wasm.wasm, transcripts-wasm.wasm (8.0 MB total) [package.json, THIRD_PARTY_NOTICES.md, listing].

## 8. Known limitations and open issues

GitHub open issues (last line repo stats):

#28 [1c] Symlinks and sample_name path resolution
#27 [0c] Glob matching in sample_name patterns
stars=9 open_issues=3 pushed=2026-11-01T02:22:07Z license=MIT archived=false

Documented limitations: formats not yet supported (see section 3), 268 MP canvas cap, layered document operations approximated, "Standalone app, More platforms, Blog, Videos: coming soon" [doc readme]. Backlog is tracked in BACKLOG.md in the repo [doc].

## 9. Unusual or unique

- Broadest format list in the set (about 60 extensions) incl. scientific microscopy (CZI, ND2, LIF, SDT), DICOM, FITS, NetCDF, Xenium spatial transcriptomics.
- Quantitative measurement suite (ImageJ-style) inside VS Code.
- Layers view with blend modes and PSD/KRA/XCF/ORA export.
- Same engine on a website, JetBrains and Python/REST/MCP.
- Rust/WASM decoding with WebGPU rendering.
