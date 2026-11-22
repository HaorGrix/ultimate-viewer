import * as vscode from 'vscode';
import { writeLocalOrRemote } from './writeTarget';
import type { ExportFormat } from './messages';

const FILTER_LABELS: Record<ExportFormat, string> = {
    html: 'HTML page',
    pdf: 'PDF document',
    docx: 'Word document',
    csv: 'CSV file',
    tsv: 'TSV file',
    xlsx: 'Excel workbook',
    svg: 'SVG image',
    json: 'JSON file',
    md: 'Markdown file',
    txt: 'Text file',
    jsonl: 'JSON Lines file',
    yaml: 'YAML file',
    toml: 'TOML file',
    xml: 'XML file',
    png: 'PNG image',
    jpg: 'JPEG image',
    webp: 'WebP image',
    avif: 'AVIF image',
    bmp: 'BMP image',
    zip: 'Zip archive',
    woff: 'WOFF font',
    ttf: 'TrueType font',
    otf: 'OpenType font',
    stl: 'STL mesh',
    obj: 'OBJ mesh',
    ply: 'PLY mesh',
    kml: 'KML map file',
    gpx: 'GPX track file',
    geojson: 'GeoJSON file',
    pem: 'PEM file',
    der: 'DER file',
    odt: 'OpenDocument text',
    rtf: 'Rich Text file',
    ods: 'OpenDocument spreadsheet',
    epub: 'EPUB e-book',
    sql: 'SQL script',
    tar: 'Tar archive',
    tgz: 'Gzip tar archive',
    gz: 'Gzip file',
    ico: 'Icon file',
    gif: 'GIF image',
    tiff: 'TIFF image',
    wav: 'WAV audio',
    ics: 'Calendar file',
    vcf: 'Contact file',
    mbox: 'Mailbox file',
    gltf: 'glTF model',
    glb: 'glTF binary model',
    srt: 'SubRip subtitles',
    vtt: 'WebVTT subtitles',
    bin: 'Binary file',
    ini: 'INI file',
    csr: 'Certificate request',
    hex: 'Intel HEX file',
    lrc: 'Lyrics file',
    ass: 'Advanced SubStation subtitles',
    sub: 'MicroDVD subtitles',
    aiff: 'AIFF audio',
    py: 'Python script',
    pptx: 'PowerPoint presentation',
    mp3: 'MP3 audio',
    flac: 'FLAC audio',
    m4a: 'M4A audio',
    ogg: 'Ogg audio',
    opus: 'Opus audio',
    mid: 'MIDI file',
    mp4: 'MP4 video',
    mov: 'QuickTime movie',
    webm: 'WebM video',
};

/** Chooses where an export goes. The editor's Save dialog by default; the real-editor tests replace it because they cannot click a dialog. */
export type ExportPicker = (suggested: vscode.Uri, format: ExportFormat) => PromiseLike<vscode.Uri | undefined>;

export const showSaveDialogFor: ExportPicker = (suggested, format) =>
    vscode.window.showSaveDialog({ defaultUri: suggested, filters: { [FILTER_LABELS[format]]: [saveFilterExtension(suggested, format)] }, saveLabel: 'Export' });

/** The Save dialog's extension filter. A raw binary copy keeps the original file's extension, so that is what it offers. */
function saveFilterExtension(suggested: vscode.Uri, format: ExportFormat): string {
    if (format !== 'bin') return format;
    const match = /\.([A-Za-z0-9_-]{1,16})$/.exec(suggested.path);
    return match ? match[1] : '*';
}

export type ExportOutcome = { type: 'exportSaved'; name: string } | { type: 'exportCancelled' } | { type: 'exportFailed'; message: string };

async function exists(uri: vscode.Uri): Promise<boolean> {
    try {
        await vscode.workspace.fs.stat(uri);
        return true;
    } catch {
        return false;
    }
}

/** The name offered in the Save dialog. When the file is already there the offer is "name (2).ext", then "(3)" and so on, so the dialog never starts on a name that would replace something. */
export async function freeSuggestion(suggested: vscode.Uri): Promise<vscode.Uri> {
    if (!(await exists(suggested))) return suggested;
    const name = suggested.path.split('/').pop() ?? '';
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let n = 2; n < 1000; n += 1) {
        const candidate = vscode.Uri.joinPath(suggested, '..', `${stem} (${n})${ext}`);
        if (!(await exists(candidate))) return candidate;
    }
    return suggested;
}

/** A plain sentence for a failed export. Nothing was written: the file is written whole or not at all. */
export function describeExportFailure(error: unknown, fileName: string): string {
    const code = (error as { code?: unknown } | null)?.code;
    switch (code) {
        case 'EACCES':
        case 'EPERM':
        case 'EROFS':
        case 'NoPermissions':
            return `${fileName} was not saved. The folder is read-only or you do not have permission to write there. Nothing was written. Choose another folder and try again.`;
        case 'ENOSPC':
        case 'EDQUOT':
            return `${fileName} was not saved because the disk is full. Nothing was written. Free some space and try again.`;
        case 'ENOENT':
            return `${fileName} was not saved because the folder is not there any more. Nothing was written. Choose another folder and try again.`;
        default:
            return `${fileName} was not saved. Nothing was written. ${error instanceof Error ? error.message : String(error)}`;
    }
}

/**
 * Asks the user where to put an exported file and writes it. The webview cannot download files itself, so every
 * export (Markdown to HTML, PDF or Word) comes through here. The suggested location is next to the source file (or in `folder` when one is given), under a name that is
 * free. The Save dialog asks before it replaces an existing file; a failed write is reported as exportFailed and leaves nothing behind.
 */
export async function saveExport(source: vscode.Uri, name: string, format: ExportFormat, data: Uint8Array, pick: ExportPicker = showSaveDialogFor, folder?: vscode.Uri): Promise<ExportOutcome> {
    const target = await pick(await freeSuggestion(folder ? vscode.Uri.joinPath(folder, name) : vscode.Uri.joinPath(source, '..', name)), format);
    if (!target) return { type: 'exportCancelled' };
    const saved = target.path.split('/').pop() ?? name;
    try {
        await writeLocalOrRemote(target, data);
    } catch (error) {
        return { type: 'exportFailed', message: describeExportFailure(error, saved) };
    }
    return { type: 'exportSaved', name: saved };
}
