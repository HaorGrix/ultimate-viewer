/* Image scanner (JPEG, PNG, GIF, WebP): metadata only. The picture itself is never analysed.
 *
 * Reports text in EXIF, XMP and IPTC fields (descriptions, comments, titles, keywords, user comments), JPEG and GIF comment blocks, PNG text chunks,
 * location data, large private chunks, and data stored after the end marker of the image (JPEG after EOI, PNG after IEND, GIF after its trailer,
 * WebP after the RIFF size). Text found in those places is run through the generic text scanners as a hidden carrier.
 *
 * Classic script (window.UVHiddenImage) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./textScan.js'));
    else root.UVHiddenImage = factory(root.UVHiddenCore, root.UVHiddenText);
})(typeof self !== 'undefined' ? self : this, function (Core, Text) {
    'use strict';

    const u16be = (b, i) => (b[i] << 8) | b[i + 1];
    const u32be = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const ascii = (b, from, to) => Array.from(b.subarray(from, to), (c) => String.fromCharCode(c)).join('');
    const latin1 = (b) => ascii(b, 0, b.length);

    const EXIF_TEXT = { 0x010e: 'ImageDescription', 0x013b: 'Artist', 0x8298: 'Copyright', 0x9286: 'UserComment', 0x9c9b: 'XPTitle', 0x9c9c: 'XPComment', 0x9c9d: 'XPAuthor', 0x9c9e: 'XPKeywords', 0x9c9f: 'XPSubject', 0xa430: 'CameraOwnerName', 0x0131: 'Software', 0x010f: 'Make', 0x0110: 'Model' };
    const DESCRIPTIVE = new Set(['ImageDescription', 'Artist', 'Copyright', 'UserComment', 'XPTitle', 'XPComment', 'XPAuthor', 'XPKeywords', 'XPSubject', 'CameraOwnerName']);
    const IPTC = { 5: 'Object name', 25: 'Keywords', 40: 'Special instructions', 55: 'Date created', 80: 'By-line', 90: 'City', 101: 'Country', 105: 'Headline', 110: 'Credit', 115: 'Source', 116: 'Copyright notice', 120: 'Caption', 122: 'Caption writer' };

    function sniffTrailing(bytes) {
        if (!bytes.length) return 'nothing';
        const head = ascii(bytes, 0, 8);
        if (head.startsWith('PK')) return 'a zip archive';
        if (head.startsWith('%PDF')) return 'a PDF';
        if (head.startsWith('MZ')) return 'a Windows program';
        if (head.startsWith('\x7fELF')) return 'a Linux program';
        if (head.startsWith('GIF8')) return 'a GIF image';
        if (head.startsWith('\x89PNG')) return 'a PNG image';
        if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'another JPEG image';
        if (head.startsWith('Rar!') || head.startsWith('7z')) return 'an archive';
        const sample = bytes.subarray(0, Math.min(bytes.length, 512));
        const printable = sample.filter((c) => c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127)).length;
        return printable / sample.length > 0.9 ? 'readable text' : 'binary data';
    }

    async function trailing(run, bytes, from, label) {
        let rest = bytes.subarray(from);
        let skip = 0;
        while (skip < rest.length && (rest[skip] === 0 || rest[skip] === 10 || rest[skip] === 13 || rest[skip] === 32)) skip++;
        rest = rest.subarray(skip);
        if (!rest.length) return;
        const kind = sniffTrailing(rest);
        const text = kind === 'readable text' ? latin1(rest.subarray(0, 4000)) : '';
        run.add({
            severity: 'warning', category: 'appended-data',
            where: 'End of file', location: { offset: from + skip },
            summary: Core.plural(rest.length, 'byte') + ' follow the ' + label + ' (' + kind + '). Image viewers ignore them.',
            excerpt: text || ascii(rest, 0, 64).replace(/[^\x20-\x7e]/g, '.'),
        });
        if (text) await Text.scanText(text, run, { where: 'End of file', location: { offset: from + skip }, hidden: true, label: 'after the end of the image' });
    }

    // ---- EXIF --------------------------------------------------------------------------------

    function decodeExifValue(b, tag, type, count, valueAt, little) {
        const size = { 1: 1, 2: 1, 3: 2, 4: 4, 7: 1 }[type] || 1;
        const total = size * count;
        if (total > 65536 || valueAt + total > b.length) return '';
        const raw = b.subarray(valueAt, valueAt + total);
        if (tag >= 0x9c9b && tag <= 0x9c9f) return new TextDecoder('utf-16le').decode(raw).replace(/\0+$/, '');
        if (tag === 0x9286) {
            const charset = ascii(raw, 0, 8);
            const body = raw.subarray(8);
            if (charset.startsWith('UNICODE')) return new TextDecoder(little ? 'utf-16le' : 'utf-16be').decode(body).replace(/\0+$/, '');
            return Core.decodeUtf8(body).replace(/\0+$/, '');
        }
        return Core.decodeUtf8(raw).replace(/\0+$/, '');
    }

    function parseExif(tiff) {
        const out = { fields: [], gps: false };
        if (tiff.length < 8) return out;
        const little = tiff[0] === 0x49;
        if (!(little || tiff[0] === 0x4d)) return out;
        const r16 = (i) => (little ? tiff[i] | (tiff[i + 1] << 8) : u16be(tiff, i));
        const r32 = (i) => (little ? (tiff[i] | (tiff[i + 1] << 8) | (tiff[i + 2] << 16) | (tiff[i + 3] << 24)) >>> 0 : u32be(tiff, i));
        const seen = new Set();
        const walk = (offset, depth) => {
            if (depth > 3 || offset + 2 > tiff.length || seen.has(offset)) return;
            seen.add(offset);
            const count = Math.min(r16(offset), 500);
            for (let i = 0; i < count; i++) {
                const at = offset + 2 + i * 12;
                if (at + 12 > tiff.length) break;
                const tag = r16(at);
                const type = r16(at + 2);
                const n = r32(at + 4);
                const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 7: 1 }[type] || 1) * n;
                const valueAt = size <= 4 ? at + 8 : r32(at + 8);
                if (tag === 0x8769) walk(r32(at + 8), depth + 1);
                else if (tag === 0x8825) out.gps = true;
                else if (EXIF_TEXT[tag]) {
                    const text = decodeExifValue(tiff, tag, type, n, valueAt, little).trim();
                    if (text) out.fields.push([EXIF_TEXT[tag], text]);
                }
            }
        };
        walk(r32(4), 0);
        return out;
    }

    async function reportExif(run, tiff, where, location) {
        const exif = parseExif(tiff);
        if (exif.fields.length) {
            run.add({ severity: exif.fields.some(([, v]) => v.length >= 200) ? 'warning' : 'info', category: 'image-metadata', where, location, summary: 'EXIF text fields: ' + exif.fields.map((f) => f[0]).join(', '), excerpt: exif.fields.map((f) => f[0] + ': ' + f[1]).join('; ') });
            for (const [name, value] of exif.fields) if (DESCRIPTIVE.has(name)) await Text.scanText(value, run, { where: where + ', ' + name, location, hidden: true, label: 'in EXIF ' + name });
        }
        if (exif.gps) run.add({ severity: 'info', category: 'image-metadata', where, location, summary: 'The image carries GPS location data', excerpt: '' });
    }

    async function reportXmp(run, text, where, location) {
        const plain = text.replace(/<\?[\s\S]*?\?>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        if (!plain) return;
        run.add({ severity: plain.length >= 400 ? 'warning' : 'info', category: 'image-metadata', where, location, summary: 'XMP metadata (' + Core.plural(plain.length, 'character') + ' of text)', excerpt: plain });
        await Text.scanText(plain, run, { where, location, hidden: true, label: 'in XMP metadata' });
    }

    // ---- JPEG --------------------------------------------------------------------------------

    async function scanJpeg(bytes, run) {
        let i = 2;
        let eoi = -1;
        let segments = 0;
        while (i + 4 <= bytes.length && segments++ < 5000) {
            if (bytes[i] !== 0xff) { i++; continue; }
            const marker = bytes[i + 1];
            if (marker === 0xff) { i++; continue; }
            if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
            if (marker === 0xd9) { eoi = i; break; }
            const length = u16be(bytes, i + 2);
            if (length < 2) { i += 2; continue; }
            const seg = bytes.subarray(i + 4, Math.min(bytes.length, i + 2 + length));
            const location = { offset: i };
            if (marker === 0xe1 && ascii(seg, 0, 6) === 'Exif\0\0') await reportExif(run, seg.subarray(6), 'EXIF block', location);
            else if (marker === 0xe1 && ascii(seg, 0, 28).startsWith('http://ns.adobe.com/xap/1.0/')) await reportXmp(run, Core.decodeUtf8(seg.subarray(29)), 'XMP block', location);
            else if (marker === 0xed && ascii(seg, 0, 13) === 'Photoshop 3.0') await reportIptc(run, seg.subarray(14), 'IPTC block', location);
            else if (marker === 0xfe) {
                const text = Core.decodeUtf8(seg).replace(/\0+$/, '');
                if (text.trim()) {
                    run.add({ severity: text.length >= 100 ? 'warning' : 'info', category: 'image-metadata', where: 'JPEG comment', location, summary: 'JPEG comment of ' + Core.plural(text.length, 'character'), excerpt: text });
                    await Text.scanText(text, run, { where: 'JPEG comment', location, hidden: true, label: 'in a JPEG comment' });
                }
            }
            i += 2 + length;
            if (marker === 0xda) {
                let j = i;
                while (j + 1 < bytes.length) {
                    if (bytes[j] === 0xff && bytes[j + 1] !== 0 && !(bytes[j + 1] >= 0xd0 && bytes[j + 1] <= 0xd7)) break;
                    j++;
                }
                i = j;
            }
            if (segments % 200 === 0) await run.tick();
        }
        if (eoi >= 0) await trailing(run, bytes, eoi + 2, 'end of the image');
        else run.cover({ notChecked: ['the JPEG has no end marker, so data after it could not be checked'] });
    }

    async function reportIptc(run, data, where, location) {
        const fields = [];
        let i = 0;
        let guard = 0;
        while (i + 12 <= data.length && guard++ < 200) {
            if (ascii(data, i, i + 4) !== '8BIM') break;
            const id = u16be(data, i + 4);
            const nameLen = data[i + 6];
            const nameEnd = i + 7 + nameLen + ((nameLen + 1) % 2);
            const size = u32be(data, nameEnd);
            const start = nameEnd + 4;
            if (id === 0x0404) {
                let p = start;
                while (p + 5 <= start + size && p + 5 <= data.length) {
                    if (data[p] !== 0x1c) break;
                    const record = data[p + 1];
                    const dataset = data[p + 2];
                    const len = u16be(data, p + 3);
                    if (record === 2 && IPTC[dataset] && p + 5 + len <= data.length) {
                        const text = Core.decodeUtf8(data.subarray(p + 5, p + 5 + len)).trim();
                        if (text) fields.push([IPTC[dataset], text]);
                    }
                    p += 5 + len;
                }
            }
            i = start + size + (size % 2);
        }
        if (!fields.length) return;
        run.add({ severity: fields.some(([, v]) => v.length >= 200) ? 'warning' : 'info', category: 'image-metadata', where, location, summary: 'IPTC text fields: ' + Array.from(new Set(fields.map((f) => f[0]))).join(', '), excerpt: fields.map((f) => f[0] + ': ' + f[1]).join('; ') });
        for (const [name, value] of fields) await Text.scanText(value, run, { where: where + ', ' + name, location, hidden: true, label: 'in IPTC ' + name });
    }

    // ---- PNG ---------------------------------------------------------------------------------

    async function scanPng(bytes, run, libs) {
        let i = 8;
        let chunks = 0;
        let iend = -1;
        while (i + 12 <= bytes.length && chunks++ < 20000) {
            const length = u32be(bytes, i);
            const type = ascii(bytes, i + 4, i + 8);
            const data = bytes.subarray(i + 8, Math.min(bytes.length, i + 8 + length));
            const location = { offset: i };
            if (type === 'IEND') { iend = i + 12 + length; break; }
            if (type === 'tEXt') {
                const nul = data.indexOf(0);
                if (nul > 0) await pngText(run, latin1(data.subarray(0, nul)), latin1(data.subarray(nul + 1)), location);
            } else if (type === 'zTXt') {
                const nul = data.indexOf(0);
                if (nul > 0) {
                    const text = Core.inflateCapped(libs && libs.fflate, data.subarray(nul + 2), 2 * 1024 * 1024, false);
                    if (text) await pngText(run, latin1(data.subarray(0, nul)), latin1(text), location);
                    else run.cover({ notChecked: ['a compressed PNG text chunk could not be unpacked'] });
                }
            } else if (type === 'iTXt') {
                const nul = data.indexOf(0);
                if (nul > 0 && nul + 3 < data.length) {
                    const compressed = data[nul + 1] === 1;
                    let at = nul + 3;
                    while (at < data.length && data[at] !== 0) at++;
                    at++;
                    while (at < data.length && data[at] !== 0) at++;
                    at++;
                    const body = data.subarray(Math.min(at, data.length));
                    const raw = compressed ? Core.inflateCapped(libs && libs.fflate, body, 2 * 1024 * 1024, false) : body;
                    if (raw) {
                        const keyword = latin1(data.subarray(0, nul));
                        if (keyword === 'XML:com.adobe.xmp') await reportXmp(run, Core.decodeUtf8(raw), 'PNG XMP chunk', location);
                        else await pngText(run, keyword, Core.decodeUtf8(raw), location);
                    } else run.cover({ notChecked: ['a compressed PNG text chunk could not be unpacked'] });
                }
            } else if (type === 'eXIf') await reportExif(run, data, 'PNG EXIF chunk', location);
            else if (/^[a-z]/.test(type) && !['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'hIST', 'pHYs', 'sPLT', 'tIME', 'acTL', 'fcTL', 'fdAT', 'oFFs', 'sCAL', 'pCAL', 'sTER', 'cICP', 'mDCV', 'cLLI'].includes(type) && length >= 1024) {
                run.add({ severity: 'warning', category: 'image-metadata', where: 'PNG chunk ' + type, location, summary: 'Private PNG chunk "' + type + '" of ' + Core.plural(length, 'byte'), excerpt: ascii(data, 0, 80).replace(/[^\x20-\x7e]/g, '.') });
            }
            i += 12 + length;
            if (chunks % 200 === 0) await run.tick();
        }
        if (iend >= 0) await trailing(run, bytes, iend, 'end of the image (IEND chunk)');
        else run.cover({ notChecked: ['the PNG has no IEND chunk, so data after it could not be checked'] });
    }

    async function pngText(run, keyword, text, location) {
        if (!text.trim()) return;
        const where = 'PNG text chunk "' + Core.clip(keyword, 40) + '"';
        run.add({ severity: text.length >= 200 ? 'warning' : 'info', category: 'image-metadata', where, location, summary: 'PNG text chunk "' + Core.clip(keyword, 40) + '" of ' + Core.plural(text.length, 'character'), excerpt: text });
        await Text.scanText(text, run, { where, location, hidden: true, label: 'in a PNG text chunk' });
    }

    // ---- GIF and WebP -------------------------------------------------------------------------

    async function scanGif(bytes, run) {
        if (bytes.length < 13) return;
        let i = 13;
        if (bytes[10] & 0x80) i += 3 * (1 << ((bytes[10] & 7) + 1));
        let blocks = 0;
        const skipSub = (at) => { let p = at; while (p < bytes.length && bytes[p] !== 0) p += bytes[p] + 1; return p + 1; };
        while (i < bytes.length && blocks++ < 20000) {
            const b = bytes[i];
            if (b === 0x3b) { await trailing(run, bytes, i + 1, 'end of the image (GIF trailer)'); return; }
            if (b === 0x21) {
                const label = bytes[i + 1];
                if (label === 0xfe) {
                    let p = i + 2;
                    let text = '';
                    while (p < bytes.length && bytes[p] !== 0) { text += latin1(bytes.subarray(p + 1, p + 1 + bytes[p])); p += bytes[p] + 1; }
                    if (text.trim()) {
                        run.add({ severity: text.length >= 100 ? 'warning' : 'info', category: 'image-metadata', where: 'GIF comment', location: { offset: i }, summary: 'GIF comment of ' + Core.plural(text.length, 'character'), excerpt: text });
                        await Text.scanText(text, run, { where: 'GIF comment', location: { offset: i }, hidden: true, label: 'in a GIF comment' });
                    }
                }
                i = skipSub(i + 2);
            } else if (b === 0x2c) {
                if (i + 10 > bytes.length) break;
                if (bytes[i + 9] & 0x80) i += 3 * (1 << ((bytes[i + 9] & 7) + 1));
                i = skipSub(i + 11);
            } else break;
            if (blocks % 200 === 0) await run.tick();
        }
        run.cover({ notChecked: ['the GIF has no trailer, so data after it could not be checked'] });
    }

    async function scanWebp(bytes, run) {
        if (bytes.length < 12) return;
        const size = (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0;
        const end = Math.min(bytes.length, size + 8);
        let i = 12;
        let n = 0;
        while (i + 8 <= end && n++ < 5000) {
            const type = ascii(bytes, i, i + 4);
            const length = (bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24)) >>> 0;
            const data = bytes.subarray(i + 8, Math.min(end, i + 8 + length));
            if (type === 'EXIF') await reportExif(run, ascii(data, 0, 6) === 'Exif\0\0' ? data.subarray(6) : data, 'WebP EXIF chunk', { offset: i });
            else if (type === 'XMP ') await reportXmp(run, Core.decodeUtf8(data), 'WebP XMP chunk', { offset: i });
            i += 8 + length + (length % 2);
        }
        if (end < bytes.length) await trailing(run, bytes, end, 'end of the image (RIFF size)');
    }

    async function scanImage(input, run) {
        run.scanner = 'image';
        const bytes = input.bytes;
        const kind = input.kind;
        if (kind === 'jpeg') await scanJpeg(bytes, run);
        else if (kind === 'png') await scanPng(bytes, run, input.libs);
        else if (kind === 'gif') await scanGif(bytes, run);
        else if (kind === 'webp') await scanWebp(bytes, run);
        run.cover({
            checked: ['EXIF, XMP and IPTC text fields', 'JPEG and GIF comments', 'PNG text chunks and large private chunks', 'GPS location presence', 'data after the end marker of the image'],
            notChecked: ['the picture itself: text drawn into the pixels, steganography and patterns in the image data', 'metadata of formats other than JPEG, PNG, GIF and WebP (TIFF, HEIC, AVIF, BMP, ICO)'],
        });
    }

    return { scanImage, parseExif, sniffTrailing };
});
