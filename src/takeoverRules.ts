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
    'riv', 'binlog', 'ytd', 'nex', 'sna', 's7dcl', 'udt',
    'cff', 'swiftmodule', 'swiftdoc', 'swiftdeps', 'rsc', 'zi',
    'bin', 'dat', 'hex', 'msgpack', 'pb', 'pcap', 'pcapng', 'pcm', 'deflate', 'gzip', 'lzma', 'dic', 'dump',
    'stl', 'obj', 'ply', 'pcd', 'gltf', 'glb', '3mf', 'dae', 'fbx', 'usd', 'usda', 'usdz', 'las', 'dxf', 'step', 'stp', 'iges', 'igs', 'dwg', 'blend', 'kml', 'gpx', 'shp', 'dbf', 'mbtiles',
    'tga', 'dds', 'ppm', 'pgm', 'pnm', 'hdr', 'exr', 'heic', 'heif', 'jxl', 'jp2', 'xcf', 'dng', 'raw', 'cr2', 'nef', 'arw', 'svgz', 'sketch', 'fig', 'xd', 'ai', 'eps', 'ps', 'mkv', 'avi', 'flv', 'm4v', '3gp', 'wmv', 'wma', 'mpeg', 'mpg', 'opus', 'midi', 'mid',
    'dcm', 'nii', 'nii.gz', 'tck', 'splat', 'gsplat', 'babylon', 'bbmodel',
]);

/** Text formats the viewer renders nicely. Handed over only when the setting allows it. */
export const TEXT_VIEWER_EXTENSIONS: ReadonlySet<string> = new Set([
    'md', 'markdown', 'csv', 'tsv', 'jsonl', 'ndjson', 'svg', 'rtf', 'eml', 'drawio', 'dio', 'drawio.xml',
    'ipynb', 'mmd', 'mermaid',
    'ics', 'vcf', 'mbox',
    'pem', 'crt', 'cer', 'csr', 'pub', 'asc', 'sops', 'age', 'jwt',
    'afm', 'tiktoken', 'gcode', 'url', 'atom', 'rss',
]);

/**
 * Text, code and configuration files the text engine offers ("Text and Code", priority "option": VS Code's own editor stays the default and the person opts in through "Open With").
 * VS Code picks that custom editor itself, so the takeover rules below never reopen these tabs; the switch button goes to the normal editor. The same list is the
 * selector of the `ultimateViewer.text` custom editor in package.json and the extension list of the code viewer
 * (src/webview/engines/text/textTypes.js); test/textEngine.test.ts keeps the three identical.
 */
export const TEXT_ENGINE_EXTENSIONS: ReadonlySet<string> = new Set([
    'adoc', 'applescript', 'arff', 'asciidoc', 'ass', 'asy', 'avsc', 'axaml', 'b64', 'bak', 'bat', 'bazel', 'bib', 'bnf', 'bpmn',
    'bsd', 'bzl', 'c', 'cc', 'cfg', 'cjs', 'cmake', 'coffee', 'conf', 'cpp', 'cpuprofile', 'crontab', 'csh', 'csproj', 'css',
    'cts', 'cu', 'cuh', 'def', 'diff', 'dockerfile', 'doctest', 'dot', 'dtsx', 'edgelist', 'ejs', 'entitlements', 'env', 'erb',
    'err', 'excalidraw', 'f90', 'fish', 'fsproj', 'g4', 'gdb', 'gemspec', 'geojson', 'gitignore', 'go', 'gql', 'graphql', 'gv',
    'gyp', 'h', 'har', 'hbs', 'heapprofile', 'heapsnapshot', 'hpp', 'htm', 'html', 'http', 'hurl', 'iml', 'ini', 'interp',
    'java', 'jinja', 'js', 'jsdoc', 'json', 'json5', 'jsonc', 'jst', 'jsx', 'kerml', 'kt', 'kts', 'lark', 'ld', 'lgpl',
    'license', 'lock', 'log', 'lottie', 'lrc', 'lua', 'mako', 'map', 'mdc', 'mdown', 'mdx', 'mf', 'mjs', 'mobileconfig', 'mod',
    'modulemap', 'mplstyle', 'mts', 'n3', 'njs', 'notice', 'nu', 'openapi', 'opml', 'org', 'orig', 'out', 'owl', 'patch',
    'pbxproj', 'pdl', 'php', 'pid', 'pl', 'plantuml', 'plist', 'po', 'pot', 'prisma', 'properties', 'props', 'proto', 'ps1',
    'ps1xml', 'psd1', 'psm1', 'ptx', 'puml', 'pxd', 'pxi', 'py', 'pyf', 'pyi', 'pyx', 'qmd', 'rb', 'rdf', 'rels', 'renv', 'rest',
    'resx', 'rmd', 'rockspec', 'rs', 'rst', 'scad', 'scss', 'sdf', 'sh', 'sha256', 'sln', 'smali', 'sql', 'srt', 'strings',
    'sub', 'svelte', 'swagger', 'swift', 'sysml', 'targets', 'tex', 'textile', 'thrift', 'tmlanguage', 'tmpl', 'tmx', 'toml',
    'topojson', 'tpl', 'trace', 'ts', 'tsbuildinfo', 'tsx', 'ttl', 'ttx', 'txt', 'vbproj', 'vcxproj', 'vtt', 'vue',
    'webmanifest', 'wsdl', 'xaml', 'xcconfig', 'xcscheme', 'xib', 'xliff', 'xml', 'xrc', 'xsd', 'xsh', 'xsl', 'xslt', 'yaml',
    'yml', 'zsh',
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
    /** The ids of every custom editor the installed extensions provide. When it is given, an association to an editor that is not in it is ignored (the editor was uninstalled or never existed); when it is left out, every association is taken to be real. */
    installedEditors?: ReadonlySet<string>;
}

/** What to do with a tab that was opened as plain text: reopen it in this extension's viewer, or in another editor the person chose for that kind of file. */
export type TakeoverDecision = { to: 'viewer' } | { to: 'editor'; editor: string };

/** True when an association pattern such as "*.md" or "**\/notes.md" names this file. */
export function associationMatches(pattern: string, fileName: string, extension: string): boolean {
    const p = pattern.toLowerCase();
    if (p.startsWith('*.')) return p.slice(2) === extension;
    const tail = p.replace(/^\*\*\//, '');
    return tail === fileName.toLowerCase();
}

/**
 * Decides what to do with a tab that was opened as plain text, or null to leave it alone.
 *
 * A file that cannot be shown as text (a PDF, a spreadsheet, a picture) is never left as raw bytes: it goes to the editor
 * the person chose for it in `workbench.editorAssociations` when that editor is installed, and to this viewer otherwise (an
 * association to an editor that is gone must not leave a screen of binary characters). A file that is legitimately text (CSV,
 * Markdown) is left alone when the person chose another editor, and so is any file they sent to the plain text editor on purpose.
 */
export function decideTakeover(ctx: TakeoverContext): TakeoverDecision | null {
    if (!ctx.enabled || ctx.exempt) return null;
    if (TEXT_ENGINE_EXTENSIONS.has(ctx.extension)) return null;
    if (!ALLOWED_SCHEMES.has(ctx.scheme)) return null;
    // A draw.io file saved as name.drawio.xml has the extension xml, and name.nii.gz has gz, so the compound name decides.
    const lowerName = ctx.fileName.toLowerCase();
    const extension = lowerName.endsWith('.drawio.xml') ? 'drawio.xml' : lowerName.endsWith('.nii.gz') ? 'nii.gz' : ctx.extension;
    const binary = BINARY_VIEWER_EXTENSIONS.has(extension);
    if (!binary && !TEXT_VIEWER_EXTENSIONS.has(extension)) return null;
    // A deliberate choice in the user's settings always wins over this convenience.
    for (const [pattern, editor] of Object.entries(ctx.associations)) {
        if (!associationMatches(pattern, ctx.fileName, extension) || ctx.ownViewTypes.includes(editor)) continue;
        if (editor === 'default') return null;
        if (ctx.installedEditors && !ctx.installedEditors.has(editor)) continue;
        return binary ? { to: 'editor', editor } : null;
    }
    return { to: 'viewer' };
}

/** True when a text tab should be reopened in this extension's viewer. */
export function shouldTakeOver(ctx: TakeoverContext): boolean {
    return decideTakeover(ctx)?.to === 'viewer';
}
