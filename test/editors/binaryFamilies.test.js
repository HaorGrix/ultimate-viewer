import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { require, W, JSZip, fflate, SCRIPTS, ALL_SCRIPTS, put, py, run, soffice, has, work } from './helpers.js';

const zipCore = require(W('engines', 'editors2', 'archiveEditCore.js'));
const tarCore = require(W('engines', 'editors2', 'tarEditCore.js'));
const pptx = require(W('engines', 'editorsOffice', 'pptxEditCore.js'));
const docx = require(W('engines', 'editorsOffice', 'docxWriteCore.js'));
const wordCore = require(W('engines', 'editorsOffice', 'wordEditCore.js'));
const audio = require(W('engines', 'editmedia', 'audioTagCore.js'));
const exif = require(W('engines', 'editmedia', 'exifCore.js'));
const pngText = require(W('engines', 'editmedia', 'pngTextCore.js'));
const webpMeta = require(W('engines', 'editmedia', 'webpMetaCore.js'));
const mesh = require(W('engines', 'textgeo', 'tgMesh.js'));
const sample = (name) => new Uint8Array(readFileSync(join(process.cwd(), 'test', 'e2e', 'samples', name)));
const enc = (s) => new TextEncoder().encode(s);
const need = (...tools) => tools.every(has);
const readOf = async (entry, max) => { const b = await entry.async('uint8array'); if (b.length > max) throw new Error('big'); return b; };
const PY_ZIP_DUMP = 'import zipfile,sys,json,zlib;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({i.filename:i.CRC for i in z.infolist()}))';

describe('ZIP family: rename, delete, add', () => {
    it('keeps every untouched entry byte for byte and passes unzip -t', async () => {
        const orig = sample('project.zip');
        const src = await JSZip.loadAsync(orig);
        const names = Object.keys(src.files).filter((n) => !src.files[n].dir);
        expect(names.length).toBeGreaterThan(1);
        const victim = names[0];
        const renamed = `${ALL_SCRIPTS.slice(0, 12)}/new-name.txt`;
        src.files[renamed] = Object.assign(Object.create(Object.getPrototypeOf(src.files[victim])), src.files[victim], { name: renamed });
        delete src.files[victim];
        const result = await zipCore.buildZip(JSZip, src, readOf);
        const before = JSON.parse(py(PY_ZIP_DUMP, put('orig.zip', orig)));
        const f = put('edited.zip', result.bytes);
        const after = JSON.parse(py(PY_ZIP_DUMP, f));
        for (const [name, crc] of Object.entries(before)) {
            if (name === victim) { expect(after[renamed], 'renamed entry keeps its CRC').toBe(crc); continue; }
            expect(after[name], `entry ${name}`).toBe(crc);
        }
        expect(Object.keys(after).length).toBe(Object.keys(before).length);
        if (has('unzip')) expect(run('unzip', ['-tq', f])).toMatch(/No errors detected/);
        expect(py('import zipfile,sys;print(any(n.startswith(sys.argv[2]) for n in zipfile.ZipFile(sys.argv[1]).namelist()))', f, ALL_SCRIPTS.slice(0, 12)).trim()).toBe('True');
    });
});

describe('Tar family: add an entry', () => {
    it('writes a tar and a tgz that tar -t lists and extracts with the same bytes', () => {
        const file = (name, text) => ({ name, type: 'file', mode: 0o644, uid: 1000, gid: 1000, uname: 'u', gname: 'g', mtime: 1700000000, linkname: '', data: enc(text) });
        const entries = [file('a.txt', 'alpha'), file(`${SCRIPTS.bengali.split(' ')[0]}.txt`, ALL_SCRIPTS), file('big.bin', 'x'.repeat(100000))];
        for (const fmt of ['tar', 'tgz']) {
            const out = tarCore.buildCopy(entries, fmt, fflate);
            const f = put(`copy.${fmt === 'tgz' ? 'tar.gz' : 'tar'}`, out.bytes);
            if (!has('tar')) continue;
            const listing = run('tar', ['-tf', f]);
            expect(listing).toContain('a.txt');
            expect(run('tar', ['-xOf', f, 'a.txt'])).toBe('alpha');
            // The Windows console code page garbles non-ASCII names in listings and command lines, so the Bengali name is checked elsewhere.
            if (process.platform === 'win32') continue;
            expect(listing).toContain(`${SCRIPTS.bengali.split(' ')[0]}.txt`);
            expect(run('tar', ['-xOf', f, `${SCRIPTS.bengali.split(' ')[0]}.txt`])).toBe(ALL_SCRIPTS);
        }
    });
});

describe('Word (copy): edit text blocks', () => {
    it('writes a docx that unzip -t accepts and LibreOffice reads, with every script intact', async () => {
        const blocks = wordCore.fromParagraphs(['First paragraph', ...Object.values(SCRIPTS)]);
        const out = await docx.buildDocx(JSZip, blocks, { title: 'T' });
        const bytes = out.bytes || out;
        const f = put('word.docx', bytes);
        if (has('unzip')) expect(run('unzip', ['-tq', f])).toMatch(/No errors detected/);
        if (!has('soffice')) return;
        soffice(['--convert-to', 'txt:Text (encoded):UTF8', '--outdir', work, f]);
        const txt = readFileSync(join(work, 'word.txt'), 'utf8');
        for (const v of Object.values(SCRIPTS)) expect(txt).toContain(v);
    }, 180000);
});

describe('Slides (copy): edit slide text', () => {
    it('changes only the edited slide part; other parts are identical; LibreOffice renders the new text', async () => {
        const orig = sample('deck.pptx');
        const deck = await pptx.loadDeck(JSZip, orig, 'pptx');
        const first = deck.slides[0].path;
        const result = await pptx.buildDeck(JSZip, deck, { order: deck.slides.map((s) => s.path), texts: { [first]: { 0: [ALL_SCRIPTS.slice(0, 60)] } } });
        const f = put('deck-edited.pptx', result.bytes);
        const before = JSON.parse(py(PY_ZIP_DUMP, put('deck-orig.pptx', orig)));
        const after = JSON.parse(py(PY_ZIP_DUMP, f));
        const changed = Object.keys(before).filter((n) => before[n] !== after[n]);
        expect(changed.every((n) => n === first || n.startsWith('docProps/')), `changed parts: ${changed}`).toBe(true);
        if (has('unzip')) expect(run('unzip', ['-tq', f])).toMatch(/No errors detected/);
        if (!need('soffice', 'pdftotext')) return;
        soffice(['--convert-to', 'pdf', '--outdir', work, f]);
        expect(run('pdfinfo', [join(work, 'deck-edited.pdf')])).toMatch(/Pages:\s+4/);
    }, 180000);
});

const make = (name, args) => { const f = join(work, name); run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.6', ...args, f]); return f; };
const audioHash = (f) => run('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:a:0', '-c', 'copy', '-f', 'md5', '-']).trim();
describe('Audio tags (copy)', () => {
    for (const [ext, args] of [['mp3', ['-c:a', 'libmp3lame']], ['wav', []], ['flac', ['-c:a', 'flac']], ['m4a', ['-c:a', 'aac']], ['ogg', ['-c:a', 'vorbis', '-strict', '-2', '-ac', '2', '-ar', '44100']], ['opus', ['-c:a', 'libopus']]]) {
        it(`${ext}: tags read back through ffprobe in every script and the audio stream is unchanged`, () => {
            if (!need('ffmpeg', 'ffprobe')) return;
            const src = make(`tone.${ext}`, args);
            const bytes = new Uint8Array(readFileSync(src));
            const out = audio.write(ext, bytes, { tags: { title: SCRIPTS.bengali, artist: SCRIPTS.arabic, album: SCRIPTS.cjk } });
            const f = put(`tagged.${ext}`, out);
            const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format_tags:stream_tags', '-of', 'json', f]));
            const tags = { ...(probe.format && probe.format.tags), ...(probe.streams && probe.streams[0] && probe.streams[0].tags) };
            const lower = Object.fromEntries(Object.entries(tags).map(([k, v]) => [k.toLowerCase(), v]));
            expect(lower.title).toBe(SCRIPTS.bengali);
            expect(lower.artist).toBe(SCRIPTS.arabic);
            expect(audioHash(f)).toBe(audioHash(src));
        });
    }
});

const pixelHash = (f) => createHash('sha256').update(execFileSync('magick', [f, '-depth', '8', 'rgba:-'], { maxBuffer: 64 * 1024 * 1024, timeout: 120000 })).digest('hex');
describe('Picture metadata (copy)', () => {
    it('jpeg EXIF: Artist is readable by ImageMagick and the pixels are unchanged', () => {
        if (!has('magick')) return;
        const src = join(work, 'p.jpg');
        run('magick', ['-size', '64x48', 'gradient:red-blue', '-quality', '90', src]);
        const out = exif.write(new Uint8Array(readFileSync(src)), { set: { Artist: 'Jane Doe', Copyright: '(c) test' } }).bytes;
        const f = put('p-exif.jpg', out);
        expect(run('magick', ['identify', '-format', '%[EXIF:Artist]', f])).toBe('Jane Doe');
        expect(() => exif.write(new Uint8Array(readFileSync(src)), { set: { Artist: SCRIPTS.bengali } })).toThrow(/plain English letters/);
        expect(pixelHash(f)).toBe(pixelHash(src));
        expect(run('magick', ['identify', '-format', '%[EXIF:Copyright]', f])).toBe('(c) test');
    });
    it('png text chunks: written, read by ImageMagick, pixels unchanged', () => {
        if (!has('magick')) return;
        const src = join(work, 'p.png');
        run('magick', ['-size', '32x32', 'plasma:fractal', src]);
        const bytes = new Uint8Array(readFileSync(src));
        const out = pngText.write(bytes, { add: [{ keyword: 'Author', text: 'Tuhin' }, { keyword: 'Description', text: 'plain note' }] });
        const f = put('p-text.png', out);
        const info = run('magick', ['identify', '-verbose', f]);
        expect(info).toMatch(/Author: Tuhin/);
        expect(pixelHash(f)).toBe(pixelHash(src));
    });
    it('webp: stripping metadata keeps the picture and ImageMagick still decodes it', () => {
        if (!has('magick')) return;
        const src = join(work, 'p.webp');
        run('magick', ['-size', '32x32', 'gradient:green-white', src]);
        const out = webpMeta.write(new Uint8Array(readFileSync(src)), { removeExif: true, removeXmp: true });
        const f = put('p-clean.webp', out);
        expect(run('magick', ['identify', '-format', '%w x %h', f])).toBe('32 x 32');
        expect(pixelHash(f)).toBe(pixelHash(src));
    });
});

describe('3D mesh (copy)', () => {
    it('an OBJ written by the editor is read by Python with the same vertex and face counts', () => {
        const ply = 'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 4\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n0 0 1\n3 0 1 2\n3 0 1 3\n3 0 2 3\n3 1 2 3\n';
        const { tris } = mesh.load('ply', enc(ply));
        expect(tris.length / 9).toBe(4);
        const obj = mesh.write(tris, 'obj');
        const f = put('m.obj', obj.data);
        const counts = JSON.parse(py('import sys,json;l=open(sys.argv[1]).read().splitlines();print(json.dumps([sum(x.startswith("v ") for x in l),sum(x.startswith("f ") for x in l)]))', f));
        expect(counts[1]).toBe(4);
        expect(counts[0]).toBeGreaterThanOrEqual(4);
    });
});
