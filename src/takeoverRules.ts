/** Pure rules for deciding when a tab opened as plain text should be handed to the viewer. */

/** Formats a text editor cannot show at all. Always handed to the viewer. */
export const BINARY_VIEWER_EXTENSIONS: ReadonlySet<string> = new Set([
    'pdf', 'xlsx', 'xls', 'docx', 'pptx', 'odt',
    'dotx', 'dotm', 'docm', 'xlsm', 'xltx', 'xltm', 'pptm', 'ppsx', 'potx', 'ods', 'odp', 'epub', 'zip', 'tar', 'gz', 'tgz',
    '7z', 'rar', 'cab', 'xz', 'txz', 'bz2', 'tbz2', 'tbz', 'zst', 'tzst', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'ear', 'aar', 'crx', 'cbz', 'kmz', 'ipa', 'appx', 'msix', 'aab', 'egg',
    'mp3', 'wav', 'mp4', 'mov', 'webm', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'cur', 'apng',
    'ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr',
    'db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3', 'gpkg', 'sdb',
    'tif', 'tiff', 'psd', 'icns', 'ttf', 'otf', 'woff', 'woff2', 'ttc',
    'iso', 'img', 'dmg', 'snap', 'rpm', 'gem', 'msi', 'asar', 'pak', 'pkg', 'rdb', 'nib', 'scpt',
    'parquet', 'parq', 'pq', 'arrow', 'feather', 'arrows', 'avro',
    'doc', 'wps', 'ppt', 'pps', 'xlsb', 'ott', 'vsdx', 'pages', 'numbers', 'key', 'mobi', 'azw3', 'fb2', 'msg',
    'exe', 'dll', 'so', 'elf', 'o', 'dylib', 'a', 'lib', 'pdb', 'class', 'dex', 'wasm', 'pyc', 'core',
    'crdownload', 'crf', 'del', 'len', 'priors', 'stat', 'tab_i', 'nbc', 'nbi', 'keystream', 'ap_',
    'hdf5', 'h5', 'hdf', 'nc', 'netcdf', 'mat', 'fits',
    'der', 'p12', 'pfx', 'jks', 'gpg', 'pgp',
    'npy', 'npz', 'safetensors', 'gguf', 'onnx', 'tflite', 'mlmodel', 'pkl', 'pickle', 'joblib', 'pth', 'pt', 'ckpt',
    'dta', 'sav', 'sas7bdat', 'xpt', 'rds', 'rdata', 'rda', 'orc', 'duckdb', 'accdb', 'mdb',
    'sst', 'db-wal', 'db-shm', 'pfb', 'eot', 'icc', 'bcmap', 'dia', 'ani', 'torrent', 'lnk', 'jfif',
    'stl', 'obj', 'ply', 'pcd', 'gltf', 'glb', '3mf', 'dae', 'fbx', 'usd', 'usda', 'usdz', 'las', 'dxf', 'step', 'stp', 'iges', 'igs', 'dwg', 'blend', 'kml', 'gpx', 'shp', 'dbf', 'mbtiles',
    'tga', 'dds', 'ppm', 'pgm', 'pnm', 'hdr', 'exr', 'heic', 'heif', 'jxl', 'jp2', 'xcf', 'dng', 'raw', 'cr2', 'nef', 'arw', 'svgz', 'sketch', 'fig', 'xd', 'ai', 'eps', 'ps', 'mkv', 'avi', 'flv', 'm4v', '3gp', 'wmv', 'wma', 'mpeg', 'mpg', 'opus', 'midi', 'mid',
]);

/** Text formats the viewer renders nicely. Handed over only when the setting allows it. */
export const TEXT_VIEWER_EXTENSIONS: ReadonlySet<string> = new Set([
    'md', 'markdown', 'csv', 'tsv', 'jsonl', 'ndjson', 'svg', 'rtf', 'eml', 'drawio', 'dio', 'drawio.xml',
    'md', 'markdown', 'csv', 'tsv', 'svg', 'rtf', 'eml', 'ipynb', 'mmd', 'mermaid',
    'ics', 'vcf', 'mbox',
    'pem', 'crt', 'cer', 'csr', 'pub', 'asc', 'sops', 'age', 'jwt',
    'afm', 'tiktoken', 'gcode', 'url', 'atom', 'rss',
]);

/**
 * Text, code and configuration files the text engine opens on request ("Text and Code", priority "option").
 * The editor keeps these by default: they are never handed to the viewer by the takeover rules below. The same list is the
 * selector of the `ultimateViewer.text` custom editor in package.json and the extension list of the code viewer
 * (src/webview/engines/text/textTypes.js); test/textEngine.test.ts keeps the three identical.
 */
export const TEXT_ENGINE_EXTENSIONS: ReadonlySet<string> = new Set([
    'adoc', 'applescript', 'arff', 'asciidoc', 'ass', 'avsc', 'b64', 'bak', 'bat', 'bazel', 'bib', 'bnf', 'bpmn', 'bsd', 'bzl', 'c', 'cc',
    'cfg', 'cjs', 'cmake', 'coffee', 'conf', 'cpp', 'crontab', 'csh', 'css', 'cts', 'cu', 'cuh', 'def', 'diff', 'dockerfile', 'doctest', 'dot',
    'edgelist', 'ejs', 'entitlements', 'env', 'erb', 'err', 'excalidraw', 'f90', 'fish', 'g4', 'gcode', 'gdb', 'gemspec', 'geojson', 'gitignore',
    'go', 'gql', 'graphql', 'gv', 'gyp', 'h', 'har', 'hbs', 'hpp', 'html', 'http', 'iml', 'ini', 'interp', 'java', 'jinja', 'js', 'jsdoc',
    'json', 'json5', 'jsonc', 'jst', 'jsx', 'kt', 'kts', 'lark', 'ld', 'lgpl', 'license', 'lock', 'log', 'lrc', 'lua', 'mako', 'map', 'mdc',
    'edgelist', 'ejs', 'entitlements', 'env', 'erb', 'err', 'excalidraw', 'f90', 'fish', 'g4', 'gdb', 'gemspec', 'geojson', 'gitignore',
    'go', 'gql', 'graphql', 'gv', 'gyp', 'h', 'har', 'hbs', 'hpp', 'html', 'http', 'ics', 'iml', 'ini', 'interp', 'java', 'jinja', 'js', 'jsdoc',
    'json', 'json5', 'jsonc', 'jst', 'jsx', 'kt', 'kts', 'lark', 'ld', 'lgpl', 'license', 'lock', 'log', 'lrc', 'lua', 'mako', 'map', 'mbox', 'mdc',
    'mdown', 'mdx', 'mf', 'mjs', 'mobileconfig', 'mod', 'modulemap', 'mplstyle', 'mts', 'n3', 'njs', 'notice', 'nu', 'openapi', 'opml', 'org',
    'orig', 'owl', 'patch', 'pbxproj', 'pdl', 'php', 'pid', 'pl', 'plantuml', 'plist', 'po', 'pot', 'prisma', 'properties', 'proto', 'ps1', 'ps1xml',
    'psd1', 'psm1', 'ptx', 'puml', 'pxd', 'pxi', 'py', 'pyf', 'pyi', 'pyx', 'rb', 'rdf', 'rels', 'renv', 'rest', 'resx', 'rockspec', 'rs', 
    'rst', 'scss', 'sh', 'sha256', 'smali', 'sql', 'srt', 'strings', 'sub', 'svelte', 'swagger', 'swift', 'tex', 'textile', 'thrift', 'tmlanguage',
    'tmpl', 'toml', 'topojson', 'tpl', 'trace', 'ts', 'tsx', 'ttl', 'ttx', 'txt', 'url', 'vtt', 'webmanifest', 'wsdl', 'xcconfig', 'xcscheme',
    'tmpl', 'toml', 'topojson', 'tpl', 'trace', 'ts', 'tsx', 'ttl', 'ttx', 'txt', 'vcf', 'vtt', 'webmanifest', 'wsdl', 'xcconfig', 'xcscheme',
    'xib', 'xliff', 'xml', 'xrc', 'xsd', 'xsh', 'xsl', 'xslt', 'yaml', 'yml', 'zsh',
    'cpuprofile', 'heapprofile', 'heapsnapshot', 'htm', 'out',
]);

const ALLOWED_SCHEMES: ReadonlySet<string> = new Set(['file', 'vscode-remote', 'vscode-vfs', 'vscode-test-web', 'vscode-userdata']);

export interface TakeoverContext {
    extension: string;
    scheme: string;
    enabled: boolean;
    /** The user's `workbench.editorAssociations`: pattern -> editor id. */
    associations: Readonly<Record<string, string>>;
    /** Editor ids that belong to this extension. */
    ownViewTypes: readonly string[];
    fileName: string;
    /** True when the user just chose "Open as Text" for this file. */
    exempt: boolean;
}

/** True when an association pattern such as "*.md" or "**\/notes.md" names this file. */
export function associationMatches(pattern: string, fileName: string, extension: string): boolean {
    const p = pattern.toLowerCase();
    if (p.startsWith('*.')) return p.slice(2) === extension;
    const tail = p.replace(/^\*\*\//, '');
    return tail === fileName.toLowerCase();
}

/** Decides whether to reopen a text tab in the viewer. */
export function shouldTakeOver(ctx: TakeoverContext): boolean {
    if (!ctx.enabled || ctx.exempt) return false;
    if (TEXT_ENGINE_EXTENSIONS.has(ctx.extension)) return false;
    if (!ALLOWED_SCHEMES.has(ctx.scheme)) return false;
    // A draw.io file saved as name.drawio.xml has the extension xml, so the compound name decides.
    const extension = ctx.fileName.toLowerCase().endsWith('.drawio.xml') ? 'drawio.xml' : ctx.extension;
    const supported = BINARY_VIEWER_EXTENSIONS.has(extension) || TEXT_VIEWER_EXTENSIONS.has(extension);
    if (!supported) return false;
    // A deliberate choice in the user's settings always wins over this convenience.
    for (const [pattern, editor] of Object.entries(ctx.associations)) {
        if (associationMatches(pattern, ctx.fileName, extension) && !ctx.ownViewTypes.includes(editor)) return false;
    }
    return true;
}
