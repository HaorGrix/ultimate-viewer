import { asciiAt, looksLikeText, startsWith } from './bytes';
import type { ExtractKind } from './types';

const EXT: Record<string, ExtractKind> = {
    pdf: 'pdf', docx: 'docx', dotx: 'docx', docm: 'docx', dotm: 'docx', doc: 'doc', dot: 'doc', rtf: 'rtf', odt: 'odt', ott: 'odt', epub: 'epub', eml: 'eml',
    xlsx: 'xlsx', xlsm: 'xlsx', xltx: 'xlsx', xltm: 'xlsx', xls: 'xls', ods: 'ods', csv: 'csv', tsv: 'tsv',
    pptx: 'pptx', pptm: 'pptx', potx: 'pptx', ppsx: 'pptx', odp: 'odp',
    md: 'markdown', markdown: 'markdown', mdx: 'markdown', txt: 'text', log: 'text', text: 'text',
    json: 'json', jsonc: 'json', jsonl: 'json', ndjson: 'json', yaml: 'yaml', yml: 'yaml', xml: 'xml', svg: 'xml', html: 'html', htm: 'html', xhtml: 'html',
    zip: 'zip', jar: 'zip', apk: 'zip', vsix: 'zip', ear: 'zip', aar: 'zip', crx: 'zip', cbz: 'zip', kmz: 'zip', ipa: 'zip', appx: 'zip', msix: 'zip', aab: 'zip', egg: 'zip', tar: 'tar', tgz: 'gz', gz: 'gz', '7z': '7z',
    sqlite: 'sqlite', sqlite3: 'sqlite', db: 'sqlite', db3: 'sqlite',
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', bmp: 'image', tif: 'image', tiff: 'image', ico: 'image', avif: 'image', heic: 'image',
    parquet: 'parquet', parq: 'parquet', pq: 'parquet', arrow: 'arrow', arrows: 'arrow', feather: 'arrow', ipc: 'arrow', avro: 'avro', ipynb: 'ipynb', drawio: 'drawio', dio: 'drawio',
    ttf: 'font', otf: 'font', woff: 'font', woff2: 'font', ttc: 'font',
};

const CODE = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'php', 'swift', 'sh', 'bash', 'zsh', 'ps1', 'sql', 'css', 'scss', 'less', 'toml', 'ini', 'cfg', 'conf', 'env', 'lua', 'r', 'pl', 'dart', 'vue', 'svelte', 'gradle', 'makefile', 'dockerfile', 'tf', 'proto', 'graphql']);

export function extensionOf(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? name;
    const lower = base.toLowerCase();
    if (lower === 'makefile' || lower === 'dockerfile') return lower;
    if (lower.endsWith('.tar.gz')) return 'tgz';
    const i = lower.lastIndexOf('.');
    return i < 0 ? '' : lower.slice(i + 1);
}

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** True for an OLE compound file (legacy .doc/.xls/.ppt, and the wrapper around password-protected OOXML). */
export function isOle(bytes: Uint8Array): boolean {
    return startsWith(bytes, OLE);
}

function sniffMagic(bytes: Uint8Array): ExtractKind | undefined {
    if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) return 'zip';
    if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7z';
    if (startsWith(bytes, [0x1f, 0x8b])) return 'gz';
    if (asciiAt(bytes, 0, 15) === 'SQLite format 3') return 'sqlite';
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) || startsWith(bytes, [0xff, 0xd8, 0xff]) || asciiAt(bytes, 0, 3) === 'GIF' || (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') || asciiAt(bytes, 0, 2) === 'BM') return 'image';
    if (asciiAt(bytes, 0, 4) === 'PAR1') return 'parquet';
    if (asciiAt(bytes, 0, 6) === 'ARROW1') return 'arrow';
    if (startsWith(bytes, [0x4f, 0x62, 0x6a, 0x01])) return 'avro';
    if (asciiAt(bytes, 0, 5) === '{\\rtf') return 'rtf';
    if (isOle(bytes)) return 'doc';
    if (asciiAt(bytes, 257, 5) === 'ustar') return 'tar';
    if (asciiAt(bytes, 0, 4) === 'wOFF' || asciiAt(bytes, 0, 4) === 'wOF2' || asciiAt(bytes, 0, 4) === 'OTTO' || asciiAt(bytes, 0, 4) === 'true' || startsWith(bytes, [0, 1, 0, 0])) return 'font';
    return undefined;
}

/** Picks the format from the extension first, then from magic bytes. A mismatch is resolved in favour of the content. */
export function detectKind(name: string, bytes: Uint8Array, forced?: ExtractKind): ExtractKind {
    if (forced) return forced;
    const ext = extensionOf(name);
    const byExt = EXT[ext] ?? (CODE.has(ext) ? 'code' : undefined);
    const magic = sniffMagic(bytes);
    if (byExt) {
        const zipLike: ExtractKind[] = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'zip'];
        if (magic === 'pdf' && byExt !== 'pdf') return 'pdf';
        if (magic === 'zip' && !zipLike.includes(byExt) && byExt !== 'doc') return 'zip';
        if (byExt === 'doc' && magic !== 'doc' && magic !== undefined) return magic;
        if ((byExt === 'image' || byExt === 'font') && magic && magic !== byExt) return magic;
        return byExt;
    }
    if (magic) return magic;
    return looksLikeText(bytes) ? 'text' : 'binary';
}
