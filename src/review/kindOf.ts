import type { DocKind } from './port';

const BY_EXTENSION: Readonly<Record<string, DocKind>> = {
    pdf: 'pdf', docx: 'docx', dotx: 'docx', docm: 'docx', doc: 'doc', rtf: 'rtf', odt: 'odt', epub: 'epub', eml: 'eml',
    xlsx: 'xlsx', xlsm: 'xlsx', xltx: 'xlsx', xls: 'xls', ods: 'ods', csv: 'csv', tsv: 'tsv',
    pptx: 'pptx', pptm: 'pptx', ppsx: 'pptx', odp: 'odp',
    md: 'markdown', markdown: 'markdown', mdx: 'markdown', txt: 'text', log: 'text', text: 'text',
    json: 'json', jsonc: 'json', jsonl: 'json', ndjson: 'json', yaml: 'yaml', yml: 'yaml', xml: 'xml', svg: 'xml', html: 'html', htm: 'html', xhtml: 'html',
    ipynb: 'ipynb', drawio: 'drawio', dio: 'drawio',
    zip: 'zip', jar: 'zip', apk: 'zip', vsix: 'zip', tar: 'tar', tgz: 'gz', gz: 'gz', '7z': '7z',
    sqlite: 'sqlite', sqlite3: 'sqlite', db: 'sqlite', db3: 'sqlite',
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', bmp: 'image',
};

const CODE = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'php', 'swift', 'sh', 'bash', 'zsh', 'ps1', 'sql', 'css', 'scss', 'less', 'toml', 'ini', 'cfg', 'conf', 'env', 'lua', 'r', 'pl', 'dart', 'vue', 'svelte', 'gradle', 'tf', 'proto', 'graphql']);

const startsWith = (bytes: Uint8Array, magic: readonly number[]): boolean => bytes.length >= magic.length && magic.every((m, i) => bytes[i] === m);

/** The comparison family of a file: by its extension, except that a PDF, SQLite or picture header wins over a wrong extension. */
export function kindOf(name: string, bytes: Uint8Array): DocKind {
    const base = name.split(/[\\/]/).pop() ?? name;
    const lower = base.toLowerCase();
    const dot = lower.lastIndexOf('.');
    const ext = lower.endsWith('.tar.gz') ? 'tgz' : dot < 0 ? lower : lower.slice(dot + 1);
    if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
    if (startsWith(bytes, [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66])) return 'sqlite';
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) || startsWith(bytes, [0xff, 0xd8, 0xff]) || startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'image';
    return BY_EXTENSION[ext] ?? (CODE.has(ext) || lower === 'makefile' || lower === 'dockerfile' ? 'code' : 'binary');
}
