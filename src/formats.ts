import { BINARY_VIEWER_EXTENSIONS, TEXT_ENGINE_EXTENSIONS, TEXT_VIEWER_EXTENSIONS } from './takeoverRules';

/** Extensions rendered by streaming a webview resource URI (no base64 in memory). */
export const STREAMED_EXTENSIONS: ReadonlySet<string> = new Set([
    'mp3', 'wav', 'mp4', 'mov', 'webm', 'ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr',
    'png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif', 'cur', 'apng',
    // pdf.js reads the file itself from this URL, so big PDFs are never copied through the extension host.
    'pdf',
]);

/** Media always streams: players need range requests and the files are large. */
export const ALWAYS_STREAMED_EXTENSIONS: ReadonlySet<string> = new Set(['mp3', 'wav', 'mp4', 'mov', 'webm', 'ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr']);

/**
 * Other streamable formats (PDF, images) are sent as bytes up to this size, so the
 * document's folder is not exposed to the webview. Above it they stream.
 */
export const STREAM_THRESHOLD_BYTES = 32 * 1024 * 1024;

/**
 * Only local and remote-workspace files can be streamed; virtual file systems are sent as bytes.
 * Streaming exposes the document's folder to the webview, so it is used only when needed.
 */
export function canStream(extension: string, scheme: string, sizeBytes: number): boolean {
    if (!STREAMED_EXTENSIONS.has(extension) || (scheme !== 'file' && scheme !== 'vscode-remote')) return false;
    return ALWAYS_STREAMED_EXTENSIONS.has(extension) || sizeBytes > STREAM_THRESHOLD_BYTES;
}

/** Formats the viewer can write back without changing their type. */
export const EDITABLE_EXTENSIONS: ReadonlySet<string> = new Set([
    'xlsx', 'csv', 'tsv', 'md', 'markdown', 'docx', 'pdf',
    'db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3', 'gpkg', 'sdb',
    'svg',
    'ipynb', 'mmd', 'mermaid', 'ics', 'vcf', 'eml', 'mbox', 'rss', 'atom', 'url', 'kml', 'gpx', 'afm', 'gcode',
]);

/**
 * Formats edited in the page and saved only as a new file through the export dialog (never over the original):
 * zip-family archives (archive editor), tarballs (tar editor) and common pixel images (image editor). Gated by the same allowEditing setting.
 */
export const COPY_EDIT_EXTENSIONS: ReadonlySet<string> = new Set([
    'zip', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'ear', 'aar',
    'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif',
    'parquet', 'parq', 'pq', 'arrow', 'feather', 'arrows', 'avro', 'jsonl', 'ndjson',
    'orc', 'dta', 'sav', 'rds',
    // Office editors: spreadsheet cells, Word-family text and slide text. Each saves a new .xlsx, .docx or .pptx.
    'xlsm', 'xltx', 'xltm', 'xls', 'xlsb', 'ods',
    'dotx', 'dotm', 'docm', 'odt', 'rtf', 'doc', 'wps', 'epub',
    'pptx', 'pptm', 'ppsx', 'potx',
    'tar', 'tgz', 'gz', 'txz', 'xz', 'tbz', 'tbz2', 'bz2', 'tzst', 'zst',
    'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aiff', 'opus',
    // Lossless cutting (trim, cut out, join, split, drop the sound): the original is never changed and the result is a new file.
    'mp4', 'mov', 'webm',
    'stl', 'ply', 'obj', 'glb', 'gltf',
    'cbz', 'kmz', 'ipa', 'appx', 'msix', 'egg', 'aab', 'gem',
    'ico', 'cur', 'icns', 'tif', 'tiff', 'pgm', 'ppm', 'pnm', 'apng', 'avif', 'heic', 'jxl', 'psd',
    'mid', 'midi',
]);

/** Binary registered types for which the hex view offers editing (when allowEditing is on). A file over 64 MB is refused at runtime by the hex editor. */
export const HEX_EDIT_EXTENSIONS: ReadonlySet<string> = BINARY_VIEWER_EXTENSIONS;

/** True when the hex editor may be offered: binary types and files with no registered type, never types a text editor shows. */
export function canHexEdit(extension: string, settings: { allowEditing: boolean }): boolean {
    return settings.allowEditing && (HEX_EDIT_EXTENSIONS.has(extension) || !(TEXT_VIEWER_EXTENSIONS.has(extension) || TEXT_ENGINE_EXTENSIONS.has(extension)));
}

/** True when the editors that save a new copy may be offered for this extension. */
export function canEditAsCopy(extension: string, settings: { allowEditing: boolean }): boolean {
    return settings.allowEditing && COPY_EDIT_EXTENSIONS.has(extension);
}

/**
 * PDFs larger than this open read-only. Annotating holds the file in the page, in the PDF worker and once more
 * while saving, so the cap keeps three copies of the file within a few hundred megabytes.
 */
export const MAX_PDF_EDIT_BYTES = 100 * 1024 * 1024;

/**
 * Formats where saving re-creates the file from what is on screen. PDF is not listed: pdf.js saves annotations as
 * an incremental update that appends to the original bytes, and the webview refuses to write a result that does
 * not start with every original byte (see verifyIncrementalSave in pdfAnnotateCore.js). Word is not listed: a save
 * replaces only word/document.xml inside the original package and writes the original bytes when nothing changed
 * (docxZip.js, docxModel.js; proven byte for byte in test/docxZip.test.js and test/e2e/word-edit.e2e.mjs).
 */
export const LOSSY_EXTENSIONS: ReadonlySet<string> = new Set(['xlsx']);

/** Formats whose rendering libraries need 'unsafe-eval' (ExcelJS). pdf.js runs with isEvalSupported off (CVE-2024-4367). */
const EVAL_EXTENSIONS: ReadonlySet<string> = new Set(['xlsx', 'xlsm', 'xltx', 'xltm', 'xls', 'ods', 'csv', 'tsv']);

/** Extensions that may be edited and saved for the given settings. */
export function isEditable(extension: string, settings: { allowEditing: boolean; editWordDocuments: boolean }): boolean {
    if (!settings.allowEditing || !(EDITABLE_EXTENSIONS.has(extension) || TEXT_ENGINE_EXTENSIONS.has(extension))) return false;
    return extension !== 'docx' || settings.editWordDocuments;
}

export function needsEval(extension: string): boolean {
    return EVAL_EXTENSIONS.has(extension);
}

export function extensionOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.');
    return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}
