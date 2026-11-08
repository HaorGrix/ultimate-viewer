/** Extensions rendered by streaming a webview resource URI (no base64 in memory). */
export const STREAMED_EXTENSIONS: ReadonlySet<string> = new Set([
    'mp3', 'wav', 'mp4', 'mov', 'webm',
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif',
    // pdf.js reads the file itself from this URL, so big PDFs are never copied through the extension host.
    'pdf',
]);

/** Only local and remote-workspace files can be streamed; virtual file systems are sent as bytes. */
export function canStream(extension: string, scheme: string): boolean {
    return STREAMED_EXTENSIONS.has(extension) && (scheme === 'file' || scheme === 'vscode-remote');
}

/** Formats the viewer can write back without changing their type. */
export const EDITABLE_EXTENSIONS: ReadonlySet<string> = new Set([
    'xlsx', 'csv', 'tsv', 'md', 'markdown', 'docx',
]);

/** Formats where saving re-creates the file from what is on screen. */
export const LOSSY_EXTENSIONS: ReadonlySet<string> = new Set(['docx', 'xlsx']);

/** Formats whose rendering libraries need 'unsafe-eval' (ExcelJS). pdf.js runs with isEvalSupported off (CVE-2024-4367). */
const EVAL_EXTENSIONS: ReadonlySet<string> = new Set(['xlsx', 'xls', 'ods', 'csv', 'tsv']);

/** Extensions that may be edited and saved for the given settings. */
export function isEditable(extension: string, settings: { allowEditing: boolean; editWordDocuments: boolean }): boolean {
    if (!settings.allowEditing || !EDITABLE_EXTENSIONS.has(extension)) return false;
    return extension !== 'docx' || settings.editWordDocuments;
}

export function needsEval(extension: string): boolean {
    return EVAL_EXTENSIONS.has(extension);
}

export function extensionOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.');
    return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}
