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
};

/** Chooses where an export goes. The editor's Save dialog by default; the real-editor tests replace it because they cannot click a dialog. */
export type ExportPicker = (suggested: vscode.Uri, format: ExportFormat) => PromiseLike<vscode.Uri | undefined>;

const showSaveDialogFor: ExportPicker = (suggested, format) =>
    vscode.window.showSaveDialog({ defaultUri: suggested, filters: { [FILTER_LABELS[format]]: [saveFilterExtension(suggested, format)] }, saveLabel: 'Export' });

/** The Save dialog's extension filter. A raw binary copy keeps the original file's extension, so that is what it offers. */
function saveFilterExtension(suggested: vscode.Uri, format: ExportFormat): string {
    if (format !== 'bin') return format;
    const match = /\.([A-Za-z0-9_-]{1,16})$/.exec(suggested.path);
    return match ? match[1] : '*';
}

export type ExportOutcome = { type: 'exportSaved'; name: string } | { type: 'exportCancelled' };

/**
 * Asks the user where to put an exported file and writes it. The webview cannot download files itself, so every
 * export (Markdown to HTML, PDF or Word) comes through here. The suggested location is next to the source file.
 */
export async function saveExport(source: vscode.Uri, name: string, format: ExportFormat, data: Uint8Array, pick: ExportPicker = showSaveDialogFor): Promise<ExportOutcome> {
    const target = await pick(vscode.Uri.joinPath(source, '..', name), format);
    if (!target) return { type: 'exportCancelled' };
    await writeLocalOrRemote(target, data);
    const saved = target.path.split('/').pop() ?? name;
    return { type: 'exportSaved', name: saved };
}
