/** Pure rules for the "Choose File Types" command: which extensions belong to which family, and what the editor associations must become. */

export interface TypeFamily {
    id: string;
    /** English name shown in the picker (translated through vscode.l10n). */
    label: string;
    extensions: readonly string[];
}

/** Every extension the main editor registers, grouped. A unit test checks the groups cover package.json exactly once. */
export const TYPE_FAMILIES: readonly TypeFamily[] = [
    { id: 'pdf', label: 'PDF', extensions: ['pdf'] },
    { id: 'word', label: 'Word and OpenDocument text', extensions: ['docx', 'dotx', 'dotm', 'docm', 'odt', 'rtf'] },
    { id: 'spreadsheet', label: 'Spreadsheets and CSV', extensions: ['xlsx', 'xlsm', 'xltx', 'xltm', 'xls', 'ods', 'csv', 'tsv'] },
    { id: 'presentation', label: 'Presentations', extensions: ['pptx', 'pptm', 'ppsx', 'potx', 'odp'] },
    { id: 'markdown', label: 'Markdown and Mermaid', extensions: ['md', 'markdown', 'mmd', 'mermaid'] },
    { id: 'ebook-email', label: 'E-books and email', extensions: ['epub', 'eml'] },
    { id: 'images', label: 'Images', extensions: ['png', 'apng', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'cur', 'avif', 'tif', 'tiff', 'psd', 'icns', 'jfif'] },
    { id: 'audio-video', label: 'Audio and video', extensions: ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr', 'mp4', 'mov', 'webm'] },
    {
        id: 'archives',
        label: 'Archives',
        extensions: ['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'cab', 'xz', 'txz', 'bz2', 'tbz2', 'tbz', 'zst', 'tzst', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'ear', 'aar', 'crx', 'cbz', 'kmz', 'ipa', 'appx', 'msix', 'aab', 'egg'],
    },
    { id: 'databases', label: 'SQLite databases', extensions: ['db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3', 'gpkg', 'sdb'] },
    { id: 'columnar', label: 'Columnar and line data (Parquet, Arrow, Avro, JSONL)', extensions: ['parquet', 'parq', 'pq', 'arrow', 'feather', 'arrows', 'avro', 'jsonl', 'ndjson'] },
    { id: 'packages', label: 'Packages and disk images', extensions: ['iso', 'img', 'dmg', 'snap', 'rpm', 'gem', 'msi', 'asar', 'pak', 'pkg', 'rdb', 'nib', 'scpt'] },
    { id: 'statistics-databases', label: 'Statistics and database files (Stata, SPSS, SAS, R, ORC, DuckDB, Access)', extensions: ['dta', 'sav', 'sas7bdat', 'xpt', 'rds', 'rdata', 'rda', 'orc', 'duckdb', 'accdb', 'mdb'] },
    { id: 'fonts', label: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2', 'ttc'] },
    {
        id: 'legacy-documents',
        label: 'Legacy Office, e-books, Visio, iWork, mail, calendars and contacts',
        extensions: ['doc', 'wps', 'ppt', 'pps', 'xlsb', 'ott', 'vsdx', 'pages', 'numbers', 'key', 'mobi', 'azw3', 'fb2', 'msg', 'ics', 'vcf', 'mbox'],
    },
    {
        id: 'binaries',
        label: 'Executables, libraries and other binary files',
        extensions: ['exe', 'dll', 'so', 'elf', 'o', 'dylib', 'a', 'lib', 'pdb', 'class', 'dex', 'wasm', 'pyc', 'core', 'crdownload', 'crf', 'del', 'len', 'priors', 'stat', 'tab_i', 'nbc', 'nbi', 'keystream', 'ap_'],
    },
    { id: 'scientific', label: 'Scientific arrays (HDF5, NetCDF, MATLAB, FITS)', extensions: ['hdf5', 'h5', 'hdf', 'nc', 'netcdf', 'mat', 'fits'] },
    { id: 'certificates-keys', label: 'Certificates and keys', extensions: ['pem', 'crt', 'cer', 'csr', 'der', 'p12', 'pfx', 'jks', 'pub', 'gpg', 'pgp', 'asc', 'sops', 'age', 'jwt'] },
    { id: 'machine-learning', label: 'Machine-learning files (NumPy, ONNX, GGUF, safetensors, pickle, PyTorch)', extensions: ['npy', 'npz', 'safetensors', 'gguf', 'onnx', 'tflite', 'mlmodel', 'pkl', 'pickle', 'joblib', 'pth', 'pt', 'ckpt'] },
    { id: 'small-artefacts', label: 'Compiler and font artefacts (CFF, Swift modules, unidentified resource files)', extensions: ['cff', 'swiftmodule', 'swiftdoc', 'swiftdeps', 'rsc', 'zi'] },
    { id: 'bin6-formats', label: 'Animation, build log, game and snapshot files', extensions: ['riv', 'binlog', 'ytd', 'nex', 'sna', 's7dcl', 'udt'] },
    { id: 'streams', label: 'Binary streams (raw binary, Intel HEX, MessagePack, Protobuf, packet captures, raw PCM, compressed streams)', extensions: ['bin', 'dat', 'hex', 'msgpack', 'pb', 'pcap', 'pcapng', 'pcm', 'deflate', 'gzip', 'lzma', 'dic', 'dump'] },
    { id: 'small-formats', label: 'Small formats (fonts, profiles, logs, shortcuts, feeds)', extensions: ['sst', 'db-wal', 'db-shm', 'pfb', 'afm', 'eot', 'icc', 'bcmap', 'dia', 'ani', 'tiktoken', 'gcode', 'torrent', 'lnk', 'url', 'atom', 'rss'] },
    { id: 'models-3d', label: '3D models, point clouds and CAD', extensions: ['stl', 'obj', 'ply', 'pcd', 'gltf', 'glb', '3mf', 'dae', 'fbx', 'usd', 'usda', 'usdz', 'las', 'dxf', 'step', 'stp', 'iges', 'igs', 'dwg', 'blend'] },
    { id: 'maps', label: 'Maps and GIS (KML, GPX, Shapefile, MBTiles)', extensions: ['kml', 'gpx', 'shp', 'dbf', 'mbtiles'] },
    { id: 'images-extra', label: 'More image formats (TGA, DDS, HDR, EXR, HEIC, camera RAW)', extensions: ['tga', 'dds', 'ppm', 'pgm', 'pnm', 'hdr', 'exr', 'heic', 'heif', 'jxl', 'jp2', 'xcf', 'dng', 'raw', 'cr2', 'nef', 'arw', 'svgz'] },
    { id: 'design-files', label: 'Design files (Sketch, Figma, XD, Illustrator, EPS)', extensions: ['sketch', 'fig', 'xd', 'ai', 'eps', 'ps'] },
    { id: 'media-containers', label: 'More audio and video containers', extensions: ['mkv', 'avi', 'flv', 'm4v', '3gp', 'wmv', 'wma', 'mpeg', 'mpg', 'opus', 'midi', 'mid'] },
    { id: 'medical-3d-scenes', label: 'Medical images and 3D scenes (DICOM, NIfTI, tractography, Gaussian splats, Babylon.js, Blockbench)', extensions: ['dcm', 'nii', 'nii.gz', 'tck', 'splat', 'gsplat', 'babylon', 'bbmodel'] },
    { id: 'diagrams-notebooks', label: 'Diagrams and notebooks', extensions: ['drawio', 'dio', 'drawio.xml', 'ipynb'] },
];

/** The editor id the host uses for its own text editor. */
export const TEXT_EDITOR_ID = 'default';

export type Associations = Readonly<Record<string, string>>;

const patternOf = (extension: string): string => `*.${extension}`;

/** The families whose every extension is currently sent to the text editor by `workbench.editorAssociations`. */
export function optedOutFamilies(associations: Associations): string[] {
    return TYPE_FAMILIES.filter((f) => f.extensions.every((e) => associations[patternOf(e)] === TEXT_EDITOR_ID)).map((f) => f.id);
}

export interface OptOutPlan {
    /** The full associations object to write. Entries that are not ours are kept untouched. */
    next: Record<string, string>;
    /** Patterns that will be set to the text editor. */
    added: string[];
    /** Patterns whose text-editor entry will be removed. */
    removed: string[];
}

/**
 * What `workbench.editorAssociations` must become so that exactly the families in `wanted` use the text editor.
 * Only entries whose value is the text editor are ever removed, and only for extensions we register, so a choice the
 * person made for another editor is never overwritten.
 */
export function planOptOut(current: Associations, wanted: readonly string[]): OptOutPlan {
    const next: Record<string, string> = { ...current };
    const added: string[] = [];
    const removed: string[] = [];
    for (const family of TYPE_FAMILIES) {
        const out = wanted.includes(family.id);
        for (const extension of family.extensions) {
            const pattern = patternOf(extension);
            if (out) {
                // A pattern the person already sent to another editor is theirs; it is left alone.
                if (next[pattern] !== undefined) continue;
                next[pattern] = TEXT_EDITOR_ID;
                added.push(pattern);
            } else if (!out && next[pattern] === TEXT_EDITOR_ID) {
                delete next[pattern];
                removed.push(pattern);
            }
        }
    }
    return { next, added, removed };
}

export type EditorChoice = 'text' | 'filegrix';

export interface ChoicePlan {
    next: Record<string, string>;
    pattern: string;
    /** The editor the pattern was sent to before, or undefined when there was no entry. */
    before: string | undefined;
    /** The editor the pattern is sent to afterwards, or undefined when the entry is removed. */
    after: string | undefined;
}

/**
 * What `workbench.editorAssociations` must become so that one extension always opens in the text editor or in FileGrix.
 * This is an explicit choice for one pattern, so an existing entry for it is replaced (the confirmation shows before and after).
 * For an extension FileGrix registers as its default, "FileGrix" removes the entry; for any other extension it names the "any file" editor.
 */
export function planExtensionChoice(current: Associations, extension: string, choice: EditorChoice, registered: readonly string[], anyViewType: string): ChoicePlan {
    const pattern = patternOf(extension);
    const next: Record<string, string> = { ...current };
    const before = current[pattern];
    let after: string | undefined;
    if (choice === 'text') after = TEXT_EDITOR_ID;
    else if (!registered.includes(extension)) after = anyViewType;
    if (after === undefined) delete next[pattern];
    else next[pattern] = after;
    return { next, pattern, before, after };
}
