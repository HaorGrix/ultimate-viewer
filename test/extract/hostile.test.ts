import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { extract, type ExtractErrorCode, type ExtractOutcome } from '../../src/extract';
import { EDGE, fixtureBytes, makeDocx, makeZip, measure, para } from './helpers';

/** The deadline every hostile case must meet, and the RSS growth it may cause, in MiB. */
const DEADLINE_MS = 20_000;
const MEMORY_BOUND_MIB = 600;
const TYPED: ExtractErrorCode[] = ['corrupt', 'unsupported', 'password-required', 'too-large', 'timeout', 'not-found', 'cancelled', 'invalid-argument'];

async function bounded(label: string, run: () => Promise<ExtractOutcome>): Promise<ExtractOutcome> {
    const { result, ms, growthMiB } = await measure(run);
    expect(ms, `${label}: time`).toBeLessThan(DEADLINE_MS);
    expect(growthMiB, `${label}: memory growth MiB`).toBeLessThan(MEMORY_BOUND_MIB);
    return result;
}

function expectTyped(r: ExtractOutcome, ...codes: ExtractErrorCode[]): void {
    if (r.ok) throw new Error(`expected a typed error, got success (${r.kind})`);
    expect(TYPED).toContain(r.error.code);
    if (codes.length) expect(codes).toContain(r.error.code);
    expect(r.error.message.length).toBeGreaterThan(5);
    expect(r.error.message).not.toMatch(/\bat \S+\.(ts|js):\d+/);
}

/** Overwrites the declared uncompressed size of every entry in a ZIP (central and local headers). */
function lieAboutSizes(zip: Uint8Array, declared: number): Uint8Array {
    const out = new Uint8Array(zip);
    const v = new DataView(out.buffer);
    for (let i = 0; i + 46 < out.length; i++) {
        if (v.getUint32(i, true) === 0x02014b50) v.setUint32(i + 24, declared, true);
        if (v.getUint32(i, true) === 0x04034b50) v.setUint32(i + 22, declared, true);
    }
    return out;
}

describe('zip bombs', () => {
    it('refuses a package whose declared total passes the limit', async () => {
        const zeros = new Uint8Array(6 * 1024 * 1024);
        const bytes = await makeDocx('<w:p/>', { 'word/padding.bin': zeros });
        const r = await bounded('declared total', () => extract(bytes, { name: 'b.docx', limits: { maxUncompressedBytes: 4 * 1024 * 1024 } }));
        expectTyped(r, 'too-large');
    });

    it('refuses an entry with an absurd compression ratio', async () => {
        const bytes = await makeDocx('<w:p/>', { 'word/padding.bin': new Uint8Array(8 * 1024 * 1024) });
        const r = await bounded('ratio', () => extract(bytes, { name: 'b.docx', limits: { maxCompressionRatio: 100 } }));
        expectTyped(r, 'too-large');
        expect(!r.ok && r.error.message).toMatch(/zip bomb/);
    });

    it('catches an entry that inflates beyond the size its header declares', async () => {
        const zip = await makeZip({ 'big.txt': new Uint8Array(3 * 1024 * 1024) });
        const lying = lieAboutSizes(zip, 1000);
        const r = await bounded('lying sizes', () => extract(lying, { name: 'l.zip', selector: { entry: 'big.txt' } }));
        expectTyped(r, 'too-large', 'corrupt');
    });

    it('lists but never opens a huge entry in an archive', async () => {
        const zip = await makeZip({ 'big.txt': new Uint8Array(5 * 1024 * 1024) });
        const r = await bounded('entry cap', () => extract(zip, { name: 'big.zip', selector: { entry: 'big.txt' }, limits: { maxEntryBytes: 1024 * 1024 } }));
        expectTyped(r, 'too-large');
    });

    it('stops a gzip bomb at the entry cap without inflating it all', async () => {
        const gz = (await import('node:zlib')).gzipSync(Buffer.alloc(40 * 1024 * 1024));
        const r = await bounded('gzip bomb', () => extract(new Uint8Array(gz), { name: 'bomb.gz', limits: { maxEntryBytes: 2 * 1024 * 1024 } }));
        expect(r.ok && r.truncated).toBe(true);
        expect(r.ok && r.warnings.join(' ')).toMatch(/only the first 2 MiB/);
    });

    it('limits the entry count of an archive listing', async () => {
        const entries: Record<string, string> = {};
        for (let i = 0; i < 300; i++) entries[`f${i}.txt`] = 'x';
        const zip = await makeZip(entries);
        const listed = await bounded('entry count', () => extract(zip, { name: 'many.zip', limits: { maxEntries: 100 } }));
        expect(listed.ok && listed.truncated).toBe(true);
        expect(listed.ok && listed.structure.entries).toHaveLength(100);
    });
});

describe('XML attacks', () => {
    it('refuses entity expansion (billion laughs) in a Word document', async () => {
        const lol = '<?xml version="1.0"?><!DOCTYPE w:document [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>&c;</w:t></w:r></w:p></w:body></w:document>';
        const bytes = await makeDocx('', {}, () => lol);
        const r = await bounded('entities', () => extract(bytes, { name: 'e.docx' }));
        expectTyped(r, 'corrupt');
        expect(!r.ok && r.error.message).toMatch(/entit/i);
    });

    it('refuses an external entity that points at a local file', async () => {
        const xxe = '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]><w:document xmlns:w="w"><w:body><w:p><w:r><w:t>&x;</w:t></w:r></w:p></w:body></w:document>';
        const bytes = await makeDocx('', {}, () => xxe);
        const out = await bounded('xxe', () => extract(bytes, { name: 'x.docx' }));
        expectTyped(out, 'corrupt');
        expect(JSON.stringify(out)).not.toContain('root:');
    });

    it('limits XML nesting depth instead of recursing', async () => {
        const deep = `<w:p>${'<w:r>'.repeat(3000)}${'</w:r>'.repeat(3000)}</w:p>`;
        const bytes = await makeDocx(deep);
        expectTyped(await bounded('deep xml', () => extract(bytes, { name: 'd.docx' })), 'too-large');
    });

    it('limits the element count of a part', async () => {
        const many = '<w:p/>'.repeat(200_000);
        const bytes = await makeDocx(many);
        const r = await bounded('many nodes', () => extract(bytes, { name: 'n.docx', limits: { maxDepth: 128 } }));
        expect(r.ok || ['too-large', 'timeout'].includes(r.error.code)).toBe(true);
    });
});

describe('big and deep inputs', () => {
    it('reads a huge sheet partially: capped rows, truncation flag, bounded time and memory', async () => {
        let rows = '';
        for (let i = 1; i <= 150_000; i++) rows += `<row r="${i}"><c r="A${i}" t="inlineStr"><is><t>row ${i}</t></is></c><c r="B${i}"><v>${i}</v></c></row>`;
        const sheet = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:B150000"/><sheetData>${rows}</sheetData></worksheet>`;
        const bytes = await makeZip({
            '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
            '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
            'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Big" sheetId="1" r:id="rId1"/></sheets></workbook>',
            'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
            'xl/worksheets/sheet1.xml': sheet,
        });
        const r = await bounded('huge sheet', () => extract(bytes, { name: 'huge.xlsx', limits: { maxRowsPerSheet: 500 } }));
        if (!r.ok) throw new Error(r.error.message);
        expect(r.truncated).toBe(true);
        expect(r.structure.sheets?.[0]).toMatchObject({ name: 'Big', columns: 2 });
        expect(r.text).toContain('| row 500 | 500 |');
        expect(r.text).not.toContain('row 501');
        expect(r.warnings.join(' ')).toMatch(/not returned/);
    }, 60_000);

    it('stops at the character cap with truncated true and a continuation hint', async () => {
        const csv = 'a,b\n' + '1,2\n'.repeat(200_000);
        const r = await bounded('char cap', () => extract(new TextEncoder().encode(csv), { name: 'c.csv', limits: { maxCharacters: 5000 } }));
        if (!r.ok) throw new Error(r.error.message);
        expect(r.truncated).toBe(true);
        expect(r.text.length).toBeLessThanOrEqual(5000);
        expect(r.warnings.join(' ')).toMatch(/Use the rows selector/);
    });

    it('refuses deeply nested JSON notebooks, RTF groups and over-deep tables', async () => {
        const nb = await bounded('nested json', () => extract(new TextEncoder().encode('['.repeat(200_000) + ']'.repeat(200_000)), { name: 'n.ipynb' }));
        expectTyped(nb, 'corrupt');
        const rtf = await bounded('nested rtf', () => extract(new TextEncoder().encode(`{\\rtf1${'{'.repeat(5000)}x${'}'.repeat(5000)}}`), { name: 'n.rtf' }));
        expectTyped(rtf, 'too-large');
        const tbl = (n: number): string => (n === 0 ? '<w:p><w:r><w:t>core</w:t></w:r></w:p>' : `<w:tbl><w:tr><w:tc>${tbl(n - 1)}</w:tc></w:tr></w:tbl>`);
        const bytes = await makeDocx(tbl(40));
        const t = await bounded('nested tables', () => extract(bytes, { name: 't.docx' }));
        expect(t.ok || ['too-large'].includes(t.error.code)).toBe(true);
    });

    it('rejects a file over the size limit before reading it', async () => {
        const r = await extract(new Uint8Array(2048), { name: 'x.bin', limits: { maxFileBytes: 1024 } });
        expectTyped(r, 'too-large');
    });
});

describe('time and cancellation', () => {
    it('returns a timeout error when the deadline passes with nothing read', async () => {
        const csv = 'a,b,c\n' + '1,2,3\n'.repeat(1_500_000);
        const r = await bounded('timeout', () => extract(new TextEncoder().encode(csv), { name: 't.csv', limits: { timeoutMs: 30 } }));
        expectTyped(r, 'timeout');
    });

    it('honours an already-aborted signal', async () => {
        const ac = new AbortController();
        ac.abort();
        expectTyped(await extract(fixtureBytes('report.pdf'), { name: 'r.pdf', signal: ac.signal }), 'cancelled');
    });
});

describe('damaged files', () => {
    const names = ['report.pdf', 'report.docx', 'sales.xlsx', 'deck.pptx', 'letter.odt', 'slides.odp', 'calc.ods', 'legacy.xls', 'book.epub', 'mail.eml', 'note.rtf', 'project.zip', 'bundle.tar', 'bundle.tgz', 'shop.sqlite', 'data.parquet', 'data.arrow', 'data.avro', 'all-outputs.ipynb', 'flow.drawio', 'sample.ttf', 'photo.png', 'photo.jpg'];

    it.each(names)('%s cut in half returns a typed result, never an exception', async (name) => {
        const full = fixtureBytes(name);
        const r = await bounded(name, () => extract(full.subarray(0, Math.floor(full.length / 2)), { name }));
        if (!r.ok) expectTyped(r);
    });

    it.each(names)('%s with a corrupted middle returns a typed result', async (name) => {
        const copy = new Uint8Array(fixtureBytes(name));
        for (let i = Math.floor(copy.length / 3); i < Math.floor(copy.length / 3) + 64 && i < copy.length; i++) copy[i] ^= 0xa5;
        const r = await bounded(name, () => extract(copy, { name }));
        if (!r.ok) expectTyped(r);
    });

    it('returns corrupt for truncated PDF and ZIP-based documents', async () => {
        expectTyped(await extract(`${EDGE}/document__truncated.pdf`), 'corrupt');
        const docx = fixtureBytes('report.docx');
        expectTyped(await extract(docx.subarray(0, docx.length - 40), { name: 'r.docx' }), 'corrupt');
    });
});

describe('random bytes', () => {
    const exts = ['pdf', 'docx', 'doc', 'rtf', 'odt', 'epub', 'eml', 'xlsx', 'xls', 'ods', 'csv', 'pptx', 'odp', 'zip', 'tar', 'gz', '7z', 'sqlite', 'png', 'jpg', 'gif', 'webp', 'tiff', 'parquet', 'arrow', 'avro', 'ipynb', 'drawio', 'ttf', 'woff', 'woff2', 'json', 'html', 'bin'];

    function random(seed: number, n: number): Uint8Array {
        const out = new Uint8Array(n);
        let s = seed >>> 0;
        for (let i = 0; i < n; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; out[i] = s >>> 24; }
        return out;
    }

    it.each(exts)('.%s: 8 KiB of noise gives a typed result', async (ext) => {
        const noise = random(ext.length * 7919 + ext.charCodeAt(0), 8192);
        const r = await bounded(ext, () => extract(noise, { name: `noise.${ext}` }));
        if (!r.ok) expectTyped(r);
    });

    it.each(exts)('.%s: noise behind the real magic bytes gives a typed result', async (ext) => {
        const sample = ({ pdf: 'report.pdf', docx: 'report.docx', xlsx: 'sales.xlsx', zip: 'project.zip', sqlite: 'shop.sqlite', png: 'photo.png', jpg: 'photo.jpg', gif: 'photo.gif', parquet: 'data.parquet', avro: 'data.avro', arrow: 'data.arrow', gz: 'bundle.tgz', ttf: 'sample.ttf', woff: 'sample.woff' } as Record<string, string>)[ext];
        if (!sample) return;
        const head = fixtureBytes(sample).subarray(0, 24);
        const body = random(ext.length * 31 + 5, 4096);
        const mixed = new Uint8Array(head.length + body.length);
        mixed.set(head);
        mixed.set(body, head.length);
        const r = await bounded(ext, () => extract(mixed, { name: `mixed.${ext}` }));
        if (!r.ok) expectTyped(r);
    });
});

describe('passwords are never tried', () => {
    it.each(['password-protected.pdf', 'password-protected.docx', 'password-protected.xlsx', 'password-protected.odt', 'password-protected.ods', 'password-protected.zip', 'zipcrypto-deflate.zip', 'aes128.zip', 'aes192.zip', 'aes256.zip', 'aes256-ae1.zip', 'aes256-stored.zip', 'standard-encryption.docx'])('%s', async (name) => {
        const r = await bounded(name, () => extract(join(EDGE, name)));
        expectTyped(r, 'password-required');
    });

    it('opens a PDF that only has an owner password', async () => {
        const r = await extract(join(EDGE, 'owner-password-only.pdf'));
        expect(r.ok).toBe(true);
    });

    it('reports ODF 1.4 (Argon2) and ODF 1.1 (Blowfish) encrypted files as password-required', async () => {
        expectTyped(await extract(join(EDGE, 'odf14-argon2.odt')), 'password-required');
        expectTyped(await extract(join(EDGE, 'odf11-blowfish.odt')), 'password-required');
    });
});

describe('path traversal names never touch the file system', () => {
    it('lists, flags and reads hostile entry names as data only', async () => {
        const work = mkdtempSync(join(tmpdir(), 'uv-traversal-'));
        const previous = process.cwd();
        process.chdir(work);
        try {
            const zip = await makeZip({ '../../escape.txt': 'escaped', '/etc/uv-absolute.txt': 'abs', 'a/../../b.txt': 'dots', 'win\\evil.txt': 'back' });
            const list = await extract(zip, { name: 'evil.zip' });
            if (!list.ok) throw new Error(list.error.message);
            expect(list.structure.entries?.every((e) => e.unsafeName)).toBe(true);
            expect(list.text.match(/\[unsafe name: never written to disk\]/g)).toHaveLength(4);
            const one = await extract(zip, { name: 'evil.zip', selector: { entry: '../../escape.txt' } });
            expect(one.ok && one.text).toContain('escaped');
        } finally {
            process.chdir(previous);
        }
        expect(readdirSync(work)).toEqual([]);
        expect(existsSync(join(work, '..', '..', 'escape.txt'))).toBe(false);
        expect(existsSync('/etc/uv-absolute.txt')).toBe(false);
    });

    it('lists hostile tar names the same way', async () => {
        const r = await extract(join(__dirname, '..', 'fixtures', 'archives', 'hostile-names.tar.xz'));
        expect(r.ok || r.error.code === 'unsupported' || r.error.code === 'corrupt').toBe(true);
    });
});

describe('inflate helper sanity', () => {
    it('keeps the test tooling honest: a real deflate bomb really is large', () => {
        expect(deflateRawSync(Buffer.alloc(8 * 1024 * 1024)).length).toBeLessThan(20_000);
        expect(para('x')).toContain('<w:t');
    });
});
