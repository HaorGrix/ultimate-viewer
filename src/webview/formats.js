/* Extra file-format parsers: content sniffing, RTF, EML, OpenDocument, EPUB, tar, gzip and hex dumps.
 * Pure functions only: bytes in, small structured results out. Nothing here touches the DOM or the
 * network. Loaded in the webview as a classic script (exposes window.UVFormats) and in Node tests
 * through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVFormats = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Inputs larger than this are refused (bytes). */
    const MAX_INPUT = 200 * 1024 * 1024;
    /** Largest decompressed gzip output (bytes). */
    const MAX_GUNZIP = 100 * 1024 * 1024;
    /** Largest single archive member the XML readers will inflate (bytes). */
    const MAX_XML_ENTRY = 50 * 1024 * 1024;
    /** Total inflated EPUB chapter text allowed (bytes). */
    const MAX_EPUB_TOTAL = 100 * 1024 * 1024;
    /** Archive entries, MIME parts, EPUB chapters and tar entries are limited to this many. */
    const MAX_ENTRIES = 5000;
    /** Nested elements beyond this depth are ignored by the XML reader. */
    const MAX_XML_DEPTH = 200;
    /** Nested RTF groups beyond this depth stop the parse. */
    const MAX_RTF_DEPTH = 200;
    /** Nested multipart messages beyond this depth are ignored. */
    const MAX_MIME_DEPTH = 10;
    /** Longest header value kept (characters). */
    const MAX_HEADER_VALUE = 20000;
    /** Spreadsheet limits. */
    const MAX_SHEETS = 256;
    const MAX_ROWS = 100000;
    const MAX_COLS = 1000;
    /** Bytes inspected when deciding whether a file is text. */
    const TEXT_SAMPLE = 65536;
    /** Largest hex dump slice (bytes). */
    const MAX_HEX_LENGTH = 1024 * 1024;

    // ---------------------------------------------------------------- shared helpers

    /**
     * Normalises input to a Uint8Array view and enforces the size cap.
     * @param {Uint8Array|ArrayBuffer} input
     * @returns {Uint8Array}
     */
    function toBytes(input) {
        let bytes;
        if (input instanceof ArrayBuffer) {
            bytes = new Uint8Array(input);
        } else if (ArrayBuffer.isView(input)) {
            bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        } else {
            throw new Error('Expected the file contents as bytes');
        }
        if (bytes.length > MAX_INPUT) {
            throw new Error('This file is larger than 200 MB and is too big to open here');
        }
        return bytes;
    }

    /** Maps bytes to a string one char per byte (binary-safe). */
    function latin1(bytes, start, end) {
        const from = start === undefined ? 0 : start;
        const to = end === undefined ? bytes.length : Math.min(end, bytes.length);
        const CHUNK = 8192;
        let out = '';
        for (let i = from; i < to; i += CHUNK) {
            out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, to)));
        }
        return out;
    }

    /** Maps a one-char-per-byte string back to bytes. */
    function fromLatin1(str) {
        const out = new Uint8Array(str.length);
        for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
        return out;
    }

    /**
     * Decodes bytes with a charset label. Without a label it tries strict UTF-8 and falls back to
     * Windows-1252. An unknown label is treated like no label.
     */
    function decodeBytes(bytes, label) {
        const name = label ? String(label).trim().toLowerCase() : '';
        if (name) {
            try {
                return new TextDecoder(name).decode(bytes);
            } catch {
                // An unknown charset label is treated like no label.
            }
        }
        try {
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
            return new TextDecoder('windows-1252').decode(bytes);
        }
    }

    function startsWithBytes(bytes, sig, offset) {
        const at = offset || 0;
        if (bytes.length < at + sig.length) return false;
        for (let i = 0; i < sig.length; i++) {
            if (bytes[at + i] !== sig[i]) return false;
        }
        return true;
    }

    /** Loads a zip with JSZip and enforces the entry cap. */
    async function loadZip(JSZip, bytes) {
        if (!JSZip || typeof JSZip.loadAsync !== 'function') {
            throw new Error('Zip support is not available in this editor');
        }
        let zip;
        try {
            zip = await JSZip.loadAsync(bytes);
        } catch (e) {
            throw new Error('This archive is damaged or is not a valid zip file', { cause: e });
        }
        if (Object.keys(zip.files).length > MAX_ENTRIES) {
            throw new Error('This archive has more than ' + MAX_ENTRIES + ' entries');
        }
        return zip;
    }

    /**
     * Inflates one zip member, rejecting as soon as the output passes maxBytes so a zip bomb
     * cannot exhaust memory.
     */
    function readZipBytes(file, maxBytes) {
        return new Promise(function (resolve, reject) {
            const chunks = [];
            let total = 0;
            const stream = file.internalStream('uint8array');
            stream.on('data', function (chunk) {
                total += chunk.length;
                if (total > maxBytes) {
                    stream.pause();
                    reject(new Error('An item inside this archive is too large to read'));
                    return;
                }
                chunks.push(chunk);
            });
            stream.on('error', function () {
                reject(new Error('An item inside this archive is damaged'));
            });
            stream.on('end', function () {
                const out = new Uint8Array(total);
                let at = 0;
                for (const chunk of chunks) {
                    out.set(chunk, at);
                    at += chunk.length;
                }
                resolve(out);
            });
            stream.resume();
        });
    }

    /**
     * Streams every member of a zip without keeping the output and rejects once the combined size
     * passes maxTotal. Libraries that inflate a whole archive (ExcelJS) are only called after this
     * passes, so a crafted zip cannot exhaust memory.
     * @throws {Error} if the archive is damaged, has too many entries or inflates past maxTotal.
     */
    async function assertZipBudget(JSZip, bytes, maxTotal) {
        const zip = await loadZip(JSZip, bytes);
        let total = 0;
        for (const file of Object.values(zip.files)) {
            if (file.dir) continue;
            await new Promise(function (resolve, reject) {
                const stream = file.internalStream('uint8array');
                stream.on('data', function (chunk) {
                    total += chunk.length;
                    if (total > maxTotal) {
                        stream.pause();
                        reject(new Error('This archive expands to more than ' + Math.round(maxTotal / (1024 * 1024)) + ' MB and is too big to open here'));
                    }
                });
                stream.on('error', function () { reject(new Error('An item inside this archive is damaged')); });
                stream.on('end', resolve);
                stream.resume();
            });
        }
    }

    /**
     * Reads at most maxBytes from the start of one zip member and stops inflating there, so previewing a huge
     * entry costs at most that much memory. truncated tells whether more data was left unread.
     */
    function readZipPrefix(file, maxBytes) {
        return new Promise(function (resolve, reject) {
            const chunks = [];
            let total = 0;
            let done = false;
            const stream = file.internalStream('uint8array');
            const finish = function (truncated) {
                if (done) return;
                done = true;
                stream.pause();
                const out = new Uint8Array(Math.min(total, maxBytes));
                let at = 0;
                for (const chunk of chunks) {
                    const room = out.length - at;
                    if (room <= 0) break;
                    out.set(chunk.length > room ? chunk.subarray(0, room) : chunk, at);
                    at += Math.min(chunk.length, room);
                }
                resolve({ bytes: out, truncated: truncated });
            };
            stream.on('data', function (chunk) {
                chunks.push(chunk);
                total += chunk.length;
                if (total >= maxBytes) finish(true);
            });
            stream.on('error', function () {
                if (!done) { done = true; reject(new Error('An item inside this archive is damaged')); }
            });
            stream.on('end', function () { finish(false); });
            stream.resume();
        });
    }

    /**
     * Decodes a text file and remembers how it was written, so saving can write it back the same way:
     * the byte order mark (UTF-8, UTF-16 LE or BE) and the dominant line ending.
     */
    function decodeTextFile(bytes) {
        let bom = 'none';
        let text;
        if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
            bom = 'utf-8';
            text = new TextDecoder('utf-8').decode(bytes.subarray(3));
        } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
            bom = 'utf-16le';
            text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
        } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
            bom = 'utf-16be';
            text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
        } else {
            text = decodeBytes(bytes);
        }
        const crlf = (text.match(/\r\n/g) || []).length;
        const lf = (text.match(/\n/g) || []).length - crlf;
        return { text: text, bom: bom, eol: crlf > lf ? '\r\n' : '\n' };
    }

    /** The reverse of decodeTextFile: applies the remembered line ending and byte order mark. */
    function encodeTextFile(text, format) {
        const bom = (format && format.bom) || 'none';
        const eol = (format && format.eol) || '\n';
        const body = text.replace(/\r\n/g, '\n');
        const normalised = eol === '\r\n' ? body.replace(/\n/g, '\r\n') : body;
        if (bom === 'utf-16le' || bom === 'utf-16be') {
            const little = bom === 'utf-16le';
            const out = new Uint8Array(2 + normalised.length * 2);
            out[0] = little ? 0xff : 0xfe;
            out[1] = little ? 0xfe : 0xff;
            for (let i = 0; i < normalised.length; i++) {
                const unit = normalised.charCodeAt(i);
                out[2 + i * 2] = little ? unit & 0xff : unit >> 8;
                out[3 + i * 2] = little ? unit >> 8 : unit & 0xff;
            }
            return out;
        }
        const utf8 = new TextEncoder().encode(normalised);
        if (bom !== 'utf-8') return utf8;
        const out = new Uint8Array(3 + utf8.length);
        out.set([0xef, 0xbb, 0xbf], 0);
        out.set(utf8, 3);
        return out;
    }

    async function readZipText(zip, path, maxBytes) {
        const file = zip.file(path);
        if (!file) return null;
        return decodeBytes(await readZipBytes(file, maxBytes), 'utf-8');
    }

    // ---------------------------------------------------------------- minimal XML reader

    const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

    function decodeXmlText(text) {
        if (text.indexOf('&') < 0) return text;
        return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,4});/g, function (all, body) {
            if (body[0] === '#') {
                const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
                return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
            }
            return Object.prototype.hasOwnProperty.call(XML_ENTITIES, body) ? XML_ENTITIES[body] : all;
        });
    }

    function parseAttributes(source) {
        const attrs = Object.create(null);
        const re = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let m;
        while ((m = re.exec(source)) !== null) {
            attrs[m[1]] = decodeXmlText(m[2] !== undefined ? m[2] : m[3]);
        }
        return attrs;
    }

    /**
     * Parses XML into a light tree of { name, attrs, children } with plain strings as text nodes.
     * Tolerant of damage, never expands custom entities, ignores elements nested deeper than 200.
     */
    function parseXml(src) {
        const rootNode = { name: '#root', attrs: Object.create(null), children: [] };
        const stack = [rootNode];
        let overflow = 0;
        let i = 0;
        const n = src.length;
        const top = function () {
            return stack[stack.length - 1];
        };
        while (i < n) {
            const lt = src.indexOf('<', i);
            if (lt < 0) {
                top().children.push(decodeXmlText(src.slice(i)));
                break;
            }
            if (lt > i) top().children.push(decodeXmlText(src.slice(i, lt)));
            if (src.startsWith('<!--', lt)) {
                const end = src.indexOf('-->', lt + 4);
                i = end < 0 ? n : end + 3;
                continue;
            }
            if (src.startsWith('<![CDATA[', lt)) {
                const end = src.indexOf(']]>', lt + 9);
                top().children.push(src.slice(lt + 9, end < 0 ? n : end));
                i = end < 0 ? n : end + 3;
                continue;
            }
            const next = src[lt + 1];
            if (next === '?' || next === '!') {
                const end = src.indexOf('>', lt);
                i = end < 0 ? n : end + 1;
                continue;
            }
            let j = lt + 1;
            let quote = '';
            while (j < n) {
                const c = src[j];
                if (quote) {
                    if (c === quote) quote = '';
                } else if (c === '"' || c === "'") {
                    quote = c;
                } else if (c === '>') {
                    break;
                }
                j++;
            }
            const inner = src.slice(lt + 1, j);
            i = j + 1;
            if (inner[0] === '/') {
                if (overflow > 0) overflow--;
                else if (stack.length > 1) stack.pop();
                continue;
            }
            const selfClosing = inner[inner.length - 1] === '/';
            const nameMatch = /^[^\s/]+/.exec(inner);
            if (!nameMatch) continue;
            if (stack.length >= MAX_XML_DEPTH) {
                if (!selfClosing) overflow++;
                continue;
            }
            const node = {
                name: nameMatch[0],
                attrs: parseAttributes(inner.slice(nameMatch[0].length, nameMatch[0].length + 65536)),
                children: [],
            };
            top().children.push(node);
            if (!selfClosing) stack.push(node);
        }
        return rootNode;
    }

    function isElement(node) {
        return typeof node !== 'string';
    }

    function localName(name) {
        const colon = name.indexOf(':');
        return colon < 0 ? name : name.slice(colon + 1);
    }

    /** Depth-first search for the first element whose local name matches. */
    function findElement(node, local) {
        for (const child of node.children) {
            if (!isElement(child)) continue;
            if (localName(child.name) === local) return child;
            const found = findElement(child, local);
            if (found) return found;
        }
        return null;
    }

    function findElements(node, local, out) {
        for (const child of node.children) {
            if (!isElement(child)) continue;
            if (localName(child.name) === local) out.push(child);
            findElements(child, local, out);
        }
        return out;
    }

    function plainText(node) {
        let out = '';
        for (const child of node.children) {
            out += isElement(child) ? plainText(child) : child;
        }
        return out;
    }

    // ---------------------------------------------------------------- describe

    const KINDS = {
        pdf: ['PDF document', true],
        zip: ['Zip archive', true],
        xlsx: ['Excel workbook', true],
        docx: ['Word document', true],
        pptx: ['PowerPoint presentation', true],
        odt: ['OpenDocument text', true],
        ods: ['OpenDocument spreadsheet', true],
        odp: ['OpenDocument presentation', true],
        epub: ['EPUB book', true],
        ole: ['Legacy Office file (.doc, .xls or .ppt)', false],
        rtf: ['Rich Text Format document', true],
        eml: ['Email message', true],
        tar: ['Tar archive', true],
        gzip: ['Gzip compressed file', true],
        '7z': ['7-Zip archive', true],
        rar: ['RAR archive', true],
        cab: ['Cabinet archive', true],
        xz: ['XZ compressed file', true],
        bzip2: ['Bzip2 compressed file', true],
        zstd: ['Zstandard compressed file', true],
        png: ['PNG image', true],
        jpeg: ['JPEG image', true],
        gif: ['GIF image', true],
        webp: ['WebP image', true],
        bmp: ['BMP image', true],
        ico: ['Icon image', true],
        avif: ['AVIF image', true],
        mp3: ['MP3 audio', true],
        wav: ['WAV audio', true],
        mp4: ['MP4 video', true],
        mov: ['QuickTime video', true],
        webm: ['WebM video', true],
        svg: ['SVG image', true],
        html: ['HTML document', true],
        json: ['JSON data', true],
        text: ['Text file', true],
        binary: ['Binary file', false],
    };

    /**
     * Describes a kind returned by sniff().
     * @param {string} kind
     * @returns {{label: string, canPreview: boolean}} English label (the viewer translates it) and
     *   whether the viewer can show a rendered preview. Unknown kinds are not previewable.
     */
    function describe(kind) {
        const entry = Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : null;
        return entry ? { label: entry[0], canPreview: entry[1] } : { label: 'Unknown file', canPreview: false };
    }

    // ---------------------------------------------------------------- sniff

    const OPENDOCUMENT_TYPES = {
        'application/vnd.oasis.opendocument.text': 'odt',
        'application/vnd.oasis.opendocument.spreadsheet': 'ods',
        'application/vnd.oasis.opendocument.presentation': 'odp',
    };

    function extensionOf(fileName) {
        const name = String(fileName || '');
        const dot = name.lastIndexOf('.');
        return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
    }

    /** Classifies a zip by its member names and mimetype entry. */
    async function sniffZip(bytes, JSZip) {
        if (!JSZip) return { kind: 'zip', confidence: 0.5 };
        let zip;
        try {
            zip = await loadZip(JSZip, bytes);
        } catch {
            return { kind: 'zip', confidence: 0.4 };
        }
        const mimeFile = zip.file('mimetype');
        if (mimeFile) {
            try {
                const mime = decodeBytes(await readZipBytes(mimeFile, 256), 'utf-8').trim();
                if (mime === 'application/epub+zip') return { kind: 'epub', confidence: 0.99 };
                if (Object.prototype.hasOwnProperty.call(OPENDOCUMENT_TYPES, mime)) {
                    return { kind: OPENDOCUMENT_TYPES[mime], confidence: 0.99 };
                }
            } catch {
                // An unreadable mimetype entry falls through to the member-name checks.
            }
        }
        if (zip.file('word/document.xml')) return { kind: 'docx', confidence: 0.98 };
        if (zip.file('xl/workbook.xml')) return { kind: 'xlsx', confidence: 0.98 };
        if (zip.file('ppt/presentation.xml')) return { kind: 'pptx', confidence: 0.98 };
        if (zip.file('META-INF/container.xml')) return { kind: 'epub', confidence: 0.9 };
        return { kind: 'zip', confidence: 0.95 };
    }

    /** Returns the container format for the ISO base media "ftyp" box, or null. */
    function sniffFtyp(bytes) {
        if (!startsWithBytes(bytes, [0x66, 0x74, 0x79, 0x70], 4)) return null;
        const brand = latin1(bytes, 8, 12);
        if (brand === 'avif' || brand === 'avis') return 'avif';
        if (brand === 'qt  ') return 'mov';
        if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') return 'm4a';
        if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return 'binary';
        return 'mp4';
    }

    /** True when every byte before `end` is a space, tab or line break (some generators put blank lines before %PDF-). */
    function isBlankBytes(bytes, end) {
        for (let i = 0; i < end; i++) {
            const b = bytes[i];
            if (b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) return false;
        }
        return true;
    }

    /** True when every byte before `end` could belong to a text file (tab, newline, printable ASCII, or UTF-8 text). */
    function isPlainTextBytes(bytes, end) {
        for (let i = 0; i < end; i++) {
            const b = bytes[i];
            if (b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b !== 0x7f)) continue;
            return false;
        }
        return true;
    }

    /** Magic-byte match for everything except zip. Returns a kind or null. */
    function sniffMagic(bytes) {
        const len = bytes.length;
        if (len >= 5) {
            const head = latin1(bytes, 0, Math.min(len, 1024));
            const at = head.indexOf('%PDF-');
            // The header may follow blank lines or a little binary junk, but plain text that merely mentions "%PDF-" is not a PDF.
            if (at === 0 || (at > 0 && (isBlankBytes(bytes, at) || !isPlainTextBytes(bytes, at)))) return 'pdf';
        }
        if (startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole';
        if (startsWithBytes(bytes, [0x7b, 0x5c, 0x72, 0x74, 0x66])) return 'rtf';
        if (startsWithBytes(bytes, [0x1f, 0x8b])) return 'gzip';
        if (startsWithBytes(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7z';
        if (startsWithBytes(bytes, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return 'rar';
        if (startsWithBytes(bytes, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return 'xz';
        if (startsWithBytes(bytes, [0x28, 0xb5, 0x2f, 0xfd])) return 'zstd';
        if (startsWithBytes(bytes, [0x4d, 0x53, 0x43, 0x46, 0, 0, 0, 0])) return 'cab';
        if (len >= 10 && startsWithBytes(bytes, [0x42, 0x5a, 0x68]) && bytes[3] >= 0x31 && bytes[3] <= 0x39 && startsWithBytes(bytes, [0x31, 0x41, 0x59, 0x26, 0x53, 0x59], 4)) return 'bzip2';
        if (startsWithBytes(bytes, [0x75, 0x73, 0x74, 0x61, 0x72], 257)) return 'tar';
        if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
        if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
        if (startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif';
        if (startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46])) {
            const form = latin1(bytes, 8, 12);
            if (form === 'WEBP') return 'webp';
            if (form === 'WAVE') return 'wav';
            return 'binary';
        }
        if (
            len >= 18 &&
            bytes[0] === 0x42 &&
            bytes[1] === 0x4d &&
            bytes[6] === 0 &&
            bytes[7] === 0 &&
            bytes[8] === 0 &&
            bytes[9] === 0 &&
            [12, 40, 52, 56, 64, 108, 124].indexOf(bytes[14]) >= 0 &&
            bytes[15] === 0 &&
            bytes[16] === 0 &&
            bytes[17] === 0
        ) {
            return 'bmp';
        }
        if (startsWithBytes(bytes, [0, 0, 1, 0]) && len >= 6 && (bytes[4] > 0 || bytes[5] > 0)) return 'ico';
        const ftyp = sniffFtyp(bytes);
        if (ftyp) return ftyp;
        if (startsWithBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return 'webm';
        if (startsWithBytes(bytes, [0x49, 0x44, 0x33])) return 'mp3';
        if (len >= 2 && bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2)) return 'mp3';
        return null;
    }

    /**
     * Decodes a leading sample as text. Returns the string, or null if it is not text: invalid UTF-8
     * (UTF-16 needs a byte order mark), a NUL byte in UTF-8 text, or 5% or more control characters.
     */
    function decodeTextSample(bytes) {
        const sample = bytes.subarray(0, TEXT_SAMPLE);
        let label = 'utf-8';
        if (startsWithBytes(sample, [0xff, 0xfe])) label = 'utf-16le';
        else if (startsWithBytes(sample, [0xfe, 0xff])) label = 'utf-16be';
        if (label === 'utf-8') {
            for (let i = 0; i < sample.length; i++) {
                if (sample[i] === 0) return null;
            }
        }
        let text;
        try {
            // stream:true tolerates a multi-byte character cut off by the sample boundary.
            text = new TextDecoder(label, { fatal: true }).decode(sample, { stream: true });
        } catch {
            return null;
        }
        let control = 0;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            if ((c < 0x20 && c !== 9 && c !== 10 && c !== 12 && c !== 13) || c === 0x7f) control++;
        }
        return control * 20 < Math.max(text.length, 1) ? text : null;
    }

    /** Refines a text file into svg, html, json, eml or plain text. */
    function sniffTextKind(text, ext) {
        const head = text.slice(0, 4096).replace(/^\uFEFF/, '').trimStart();
        const lower = head.slice(0, 1024).toLowerCase();
        if (lower.indexOf('<svg') >= 0 && (lower.startsWith('<svg') || lower.startsWith('<?xml') || lower.startsWith('<!doctype svg') || ext === 'svg')) {
            return { kind: 'svg', confidence: ext === 'svg' ? 0.95 : 0.85 };
        }
        if (lower.startsWith('<!doctype html') || lower.startsWith('<html')) return { kind: 'html', confidence: 0.9 };
        if (ext === 'html' || ext === 'htm') {
            return { kind: 'html', confidence: /<[a-z!][^>]*>/i.test(head) ? 0.8 : 0.5 };
        }
        if (ext === 'json') return { kind: 'json', confidence: 0.9 };
        const headerNames = (head.split(/\r?\n/, 40).join('\n').match(/^(from|to|subject|date|mime-version|message-id|received|return-path):/gim) || []).length;
        if (ext === 'eml' && headerNames >= 1) return { kind: 'eml', confidence: 0.9 };
        if (headerNames >= 3 && /^(from|received|return-path|mime-version|message-id):/im.test(head)) {
            return { kind: 'eml', confidence: 0.7 };
        }
        return { kind: 'text', confidence: 0.8 };
    }

    /**
     * Detects the file type from its content. Magic bytes always win over the file name; the name
     * only decides between text-like formats (svg, html, json, eml).
     * @param {Uint8Array} bytes File contents.
     * @param {string} [fileName] Name used to break ties between text formats.
     * @param {object} [JSZip] The JSZip library, needed to tell zip-based formats apart.
     * @returns {Promise<{kind: string, confidence: number}>} kind is one of pdf, zip, xlsx, docx,
     *   pptx, odt, ods, odp, epub, ole, rtf, eml, tar, gzip, 7z, rar, cab, xz, bzip2, zstd, png, jpeg, gif, webp, bmp, ico, avif,
     *   mp3, wav, mp4, mov, webm, svg, html, json, text, binary. HEIC/HEIF files report binary.
     */
    async function sniff(bytes, fileName, JSZip) {
        const data = toBytes(bytes);
        if (data.length === 0) return { kind: 'text', confidence: 0.5 };
        if (startsWithBytes(data, [0x50, 0x4b, 0x03, 0x04]) || startsWithBytes(data, [0x50, 0x4b, 0x05, 0x06])) {
            return sniffZip(data, JSZip);
        }
        const magic = sniffMagic(data);
        if (magic) return { kind: magic, confidence: magic === 'mp3' || magic === 'ico' || magic === 'tar' ? 0.9 : 0.98 };
        const text = decodeTextSample(data);
        if (text === null) return { kind: 'binary', confidence: 0.7 };
        return sniffTextKind(text, extensionOf(fileName));
    }

    // ---------------------------------------------------------------- RTF

    const RTF_SKIP_GROUPS = new Set([
        'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'listtable', 'listoverridetable',
        'rsidtbl', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'generator',
        'xmlnstbl', 'fldinst', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl',
        'footerr', 'footerf',
    ]);

    const RTF_SYMBOLS = {
        tab: '\t', cell: '\t', emdash: '—', endash: '–', bullet: '•',
        lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”',
        emspace: ' ', enspace: ' ', qmspace: ' ',
    };

    const RTF_BREAKS = new Set(['par', 'line', 'row', 'sect', 'page']);

    /**
     * Extracts plain paragraphs from an RTF document. Control words and font, colour, style, info
     * and picture groups are dropped; \par, \'xx and \uN are honoured. Code page is assumed to be
     * Windows-1252 for \'xx escapes.
     * @param {Uint8Array} bytes
     * @returns {{paragraphs: string[]}}
     * @throws {Error} if the input is not RTF or is over 200 MB.
     */
    function parseRtf(bytes) {
        const data = toBytes(bytes);
        const text = latin1(data);
        if (!/^\s*\{\\rtf/.test(text.slice(0, 64))) throw new Error('This file is not a Rich Text Format document');
        const cp1252 = new TextDecoder('windows-1252');
        const paragraphs = [];
        let line = '';
        const stack = [{ skip: false, uc: 1 }];
        let pendingSkip = 0;
        let i = 0;
        const n = text.length;

        const emit = function (str) {
            if (stack[stack.length - 1].skip) return;
            if (pendingSkip > 0) {
                pendingSkip--;
                return;
            }
            line += str;
        };

        while (i < n) {
            const c = text[i];
            if (c === '{') {
                if (stack.length >= MAX_RTF_DEPTH) break;
                const top = stack[stack.length - 1];
                stack.push({ skip: top.skip, uc: top.uc });
                i++;
            } else if (c === '}') {
                if (stack.length > 1) stack.pop();
                i++;
            } else if (c === '\\') {
                const next = text[i + 1];
                if (next === undefined) break;
                if (/[a-zA-Z]/.test(next)) {
                    let j = i + 1;
                    while (j < n && j - i <= 32 && /[a-zA-Z]/.test(text[j])) j++;
                    const word = text.slice(i + 1, j);
                    let param = null;
                    const paramMatch = /^-?\d{1,10}/.exec(text.slice(j, j + 12));
                    if (paramMatch) {
                        param = parseInt(paramMatch[0], 10);
                        j += paramMatch[0].length;
                    }
                    if (text[j] === ' ') j++;
                    i = j;
                    const top = stack[stack.length - 1];
                    if (RTF_SKIP_GROUPS.has(word)) {
                        top.skip = true;
                    } else if (word === 'uc') {
                        top.uc = param === null ? 1 : Math.max(0, param);
                    } else if (word === 'u' && param !== null) {
                        emit(String.fromCharCode(param < 0 ? param + 65536 : param));
                        if (!top.skip) pendingSkip = top.uc;
                    } else if (word === 'bin' && param !== null && param > 0) {
                        i += param;
                    } else if (RTF_BREAKS.has(word)) {
                        if (!top.skip) {
                            paragraphs.push(line);
                            line = '';
                        }
                    } else if (Object.prototype.hasOwnProperty.call(RTF_SYMBOLS, word)) {
                        emit(RTF_SYMBOLS[word]);
                    }
                } else if (next === "'") {
                    const hex = text.slice(i + 2, i + 4);
                    if (/^[0-9a-fA-F]{2}$/.test(hex)) {
                        emit(cp1252.decode(Uint8Array.of(parseInt(hex, 16))));
                        i += 4;
                    } else {
                        i += 2;
                    }
                } else if (next === '*') {
                    stack[stack.length - 1].skip = true;
                    i += 2;
                } else if (next === '\\' || next === '{' || next === '}') {
                    emit(next);
                    i += 2;
                } else if (next === '~') {
                    emit(' ');
                    i += 2;
                } else if (next === '_') {
                    emit('‑');
                    i += 2;
                } else if (next === '\n' || next === '\r') {
                    if (!stack[stack.length - 1].skip) {
                        paragraphs.push(line);
                        line = '';
                    }
                    i += 2;
                } else {
                    i += 2;
                }
            } else if (c === '\r' || c === '\n') {
                i++;
            } else {
                emit(c);
                i++;
            }
        }
        paragraphs.push(line);
        let first = 0;
        while (first < paragraphs.length && paragraphs[first].trim() === '') first++;
        let last = paragraphs.length;
        while (last > first && paragraphs[last - 1].trim() === '') last--;
        return { paragraphs: paragraphs.slice(first, last) };
    }

    // ---------------------------------------------------------------- EML

    function splitHeadBody(raw) {
        const m = /\r?\n\r?\n/.exec(raw);
        if (!m) return { head: raw, body: '' };
        return { head: raw.slice(0, m.index), body: raw.slice(m.index + m[0].length) };
    }

    /** Parses a header block into a map of lower-case names to the first raw value (unfolded). */
    function parseHeaderBlock(head) {
        const headers = Object.create(null);
        const lines = head.split(/\r?\n/);
        let name = null;
        let value = '';
        let count = 0;
        const flush = function () {
            if (name !== null && !(name in headers) && ++count <= MAX_ENTRIES) headers[name] = value.slice(0, MAX_HEADER_VALUE).trim();
            name = null;
            value = '';
        };
        for (const line of lines) {
            if (/^[ \t]/.test(line) && name !== null) {
                if (value.length < MAX_HEADER_VALUE) value += ' ' + line.trim();
                continue;
            }
            flush();
            const colon = line.indexOf(':');
            if (colon <= 0) continue;
            const candidate = line.slice(0, colon);
            if (/[\s\p{Cc}]/u.test(candidate)) continue;
            name = candidate.toLowerCase();
            value = line.slice(colon + 1);
        }
        flush();
        return headers;
    }

    function decodeQuotedPrintable(str, headerMode) {
        const out = new Uint8Array(str.length);
        let o = 0;
        for (let i = 0; i < str.length; i++) {
            const c = str.charCodeAt(i);
            if (c === 61) {
                if (str[i + 1] === '\r' && str[i + 2] === '\n') {
                    i += 2;
                    continue;
                }
                if (str[i + 1] === '\n') {
                    i += 1;
                    continue;
                }
                const hex = str.slice(i + 1, i + 3);
                if (/^[0-9a-fA-F]{2}$/.test(hex)) {
                    out[o++] = parseInt(hex, 16);
                    i += 2;
                    continue;
                }
            }
            out[o++] = headerMode && c === 95 ? 0x20 : c & 0xff;
        }
        return out.subarray(0, o);
    }

    function decodeBase64(str) {
        const clean = str.replace(/[^A-Za-z0-9+/]/g, '');
        const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
        let o = 0;
        const STEP = 1 << 20;
        try {
            for (let i = 0; i < clean.length; i += STEP) {
                let piece = clean.slice(i, i + STEP);
                const rem = piece.length % 4;
                if (rem === 1) piece = piece.slice(0, -1);
                else if (rem === 2) piece += '==';
                else if (rem === 3) piece += '=';
                const bin = atob(piece);
                for (let k = 0; k < bin.length; k++) out[o++] = bin.charCodeAt(k);
            }
        } catch {
            return out.subarray(0, o);
        }
        return out.subarray(0, o);
    }

    function decodeTransfer(body, encoding) {
        const enc = (encoding || '').trim().toLowerCase();
        if (enc === 'quoted-printable') return decodeQuotedPrintable(body, false);
        if (enc === 'base64') return decodeBase64(body);
        return fromLatin1(body);
    }

    /** Decodes RFC 2047 encoded words (=?charset?B|Q?text?=) in a header value. */
    function decodeHeaderValue(value) {
        let text = value;
        if (/[\x80-\xff]/.test(text)) {
            try {
                text = new TextDecoder('utf-8', { fatal: true }).decode(fromLatin1(text));
            } catch {
                // Not UTF-8: keep the single-byte reading.
            }
        }
        if (text.indexOf('=?') < 0) return text;
        text = text.replace(/(\?=)\s+(?==\?)/g, '$1');
        return text.replace(/=\?([^?\s]{1,40})\?([bBqQ])\?([^?\s]{0,2000})\?=/g, function (all, charset, kind, payload) {
            const star = charset.indexOf('*');
            const label = star < 0 ? charset : charset.slice(0, star);
            const bytes = kind.toLowerCase() === 'b' ? decodeBase64(payload) : decodeQuotedPrintable(payload, true);
            return decodeBytes(bytes, label);
        });
    }

    /** Splits "type/sub; a=b; c=\"d\"" into a lower-case value and a parameter map. */
    function parseStructured(raw) {
        const parts = [];
        let current = '';
        let quoted = false;
        for (const ch of raw || '') {
            if (ch === '"') quoted = !quoted;
            if (ch === ';' && !quoted) {
                parts.push(current);
                current = '';
            } else {
                current += ch;
            }
        }
        parts.push(current);
        const params = Object.create(null);
        for (let k = 1; k < parts.length; k++) {
            const eq = parts[k].indexOf('=');
            if (eq < 0) continue;
            let key = parts[k].slice(0, eq).trim().toLowerCase();
            let val = parts[k].slice(eq + 1).trim();
            if (val.length >= 2 && val[0] === '"' && val[val.length - 1] === '"') val = val.slice(1, -1);
            if (key[key.length - 1] === '*') {
                key = key.slice(0, -1);
                const m = /^([^']*)'[^']*'(.*)$/.exec(val);
                if (m) {
                    try {
                        val = decodeBytes(decodeQuotedPrintable(m[2].replace(/%/g, '='), false), m[1]);
                    } catch {
                        val = m[2];
                    }
                }
            }
            params[key] = val;
        }
        return { value: parts[0].trim().toLowerCase(), params: params };
    }

    function splitMultipart(body, boundary) {
        const delim = '--' + boundary;
        const parts = [];
        let start = -1;
        let pos = 0;
        while (pos <= body.length) {
            const idx = body.indexOf(delim, pos);
            if (idx < 0) break;
            pos = idx + delim.length;
            if (idx > 0 && body[idx - 1] !== '\n') continue;
            const closing = body.startsWith('--', pos);
            if (start >= 0) {
                let end = idx;
                if (body[end - 1] === '\n') end--;
                if (body[end - 1] === '\r') end--;
                parts.push(body.slice(start, Math.max(start, end)));
            }
            if (closing) {
                start = -1;
                break;
            }
            const eol = body.indexOf('\n', pos);
            if (eol < 0) {
                start = -1;
                break;
            }
            start = eol + 1;
            pos = start;
            if (parts.length >= MAX_ENTRIES) break;
        }
        if (start >= 0) parts.push(body.slice(start));
        return parts;
    }

    /** Removes every <tag ...>...</tag> block in linear time. */
    function removeBlocks(html, tag) {
        const lower = html.toLowerCase();
        let out = '';
        let pos = 0;
        for (;;) {
            const start = lower.indexOf('<' + tag, pos);
            if (start < 0) break;
            out += html.slice(pos, start);
            const close = lower.indexOf('</' + tag, start);
            const end = close < 0 ? -1 : html.indexOf('>', close);
            if (end < 0) {
                pos = html.length;
                break;
            }
            pos = end + 1;
        }
        return out + html.slice(pos);
    }

    function stripHtml(html) {
        return removeBlocks(removeBlocks(html, 'script'), 'style')
            .replace(/<br\s*\/?>|<\/p\s*>|<\/div\s*>/gi, '\n')
            .replace(/<[^<>]*>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&amp;/gi, '&')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    function walkMime(raw, depth, ctx) {
        if (++ctx.parts > MAX_ENTRIES) return;
        const split = splitHeadBody(raw);
        const headers = parseHeaderBlock(split.head);
        const type = parseStructured(headers['content-type'] || 'text/plain');
        if (type.value.startsWith('multipart/')) {
            if (depth >= MAX_MIME_DEPTH || !type.params.boundary) return;
            for (const part of splitMultipart(split.body, type.params.boundary)) {
                if (ctx.parts > MAX_ENTRIES) return;
                walkMime(part, depth + 1, ctx);
            }
            return;
        }
        const disposition = parseStructured(headers['content-disposition'] || '');
        const rawName = disposition.params.filename || type.params.name || '';
        const isText = type.value === 'text/plain' || type.value === 'text/html';
        const bytes = decodeTransfer(split.body, headers['content-transfer-encoding']);
        if (isText && !rawName && disposition.value !== 'attachment') {
            const decoded = decodeBytes(bytes, type.params.charset);
            if (type.value === 'text/html') ctx.html.push(decoded);
            else ctx.text.push(decoded);
            return;
        }
        ctx.attachments.push({
            name: rawName ? decodeHeaderValue(rawName) : 'unnamed',
            type: type.value,
            size: bytes.length,
        });
    }

    /**
     * Parses an RFC 5322 message with MIME multipart bodies, quoted-printable and base64 parts,
     * RFC 2047 encoded-word headers and utf-8 / single-byte charsets. Parts nest at most 10 deep
     * and at most 5000 parts are read. Attachment contents are measured, not returned.
     * @param {Uint8Array} bytes
     * @returns {{headers: {from: string, to: string, cc: string, subject: string, date: string},
     *   bodyText: string, bodyHtml: (string|null), attachments: {name: string, type: string, size: number}[]}}
     *   bodyHtml is UNSANITISED markup from the sender: the caller must sanitise it (DOMPurify)
     *   before inserting it into a page.
     * @throws {Error} if the input is over 200 MB.
     */
    function parseEml(bytes) {
        const data = toBytes(bytes);
        const raw = latin1(data);
        const ctx = { parts: 0, text: [], html: [], attachments: [] };
        const headers = parseHeaderBlock(splitHeadBody(raw).head);
        walkMime(raw, 0, ctx);
        const bodyHtml = ctx.html.length > 0 ? ctx.html.join('\n') : null;
        const bodyText = ctx.text.length > 0 ? ctx.text.join('\n\n') : bodyHtml ? stripHtml(bodyHtml) : '';
        const pick = function (name) {
            return headers[name] ? decodeHeaderValue(headers[name]) : '';
        };
        return {
            headers: { from: pick('from'), to: pick('to'), cc: pick('cc'), subject: pick('subject'), date: pick('date') },
            bodyText: bodyText,
            bodyHtml: bodyHtml,
            attachments: ctx.attachments,
        };
    }

    // ---------------------------------------------------------------- OpenDocument

    const ODF_SKIPPED = new Set(['text:tracked-changes', 'office:forms', 'presentation:notes', 'office:annotation']);

    /** Text of a paragraph-like element, honouring ODF space, tab and line-break elements. */
    function odfText(node) {
        let out = '';
        for (const child of node.children) {
            if (!isElement(child)) {
                out += child.replace(/\s+/g, ' ');
            } else if (child.name === 'text:s') {
                out += ' '.repeat(Math.min(parseInt(child.attrs['text:c'] || '1', 10) || 1, 1000));
            } else if (child.name === 'text:tab') {
                out += '\t';
            } else if (child.name === 'text:line-break') {
                out += '\n';
            } else if (!ODF_SKIPPED.has(child.name)) {
                out += odfText(child);
            }
        }
        return out;
    }

    function collectOdfParagraphs(node, out, skipClass) {
        for (const child of node.children) {
            if (!isElement(child) || ODF_SKIPPED.has(child.name)) continue;
            if (skipClass && child.attrs['presentation:class'] === skipClass) continue;
            if (child.name === 'text:p' || child.name === 'text:h') out.push(odfText(child));
            else collectOdfParagraphs(child, out, skipClass);
        }
        return out;
    }

    function repeatCount(node, attr, limit) {
        const n = parseInt(node.attrs[attr] || '1', 10);
        return Number.isFinite(n) && n > 0 ? Math.min(n, limit) : 1;
    }

    function parseOdsTable(table) {
        const rows = [];
        let pendingBlank = 0;
        const addRows = function (row, count) {
            for (let k = 0; k < count && rows.length < MAX_ROWS; k++) rows.push(row.slice());
        };
        const visit = function (node) {
            for (const child of node.children) {
                if (!isElement(child)) continue;
                if (child.name === 'table:table-row') {
                    const cells = [];
                    for (const cell of child.children) {
                        if (!isElement(cell) || (cell.name !== 'table:table-cell' && cell.name !== 'table:covered-table-cell')) continue;
                        const text = collectOdfParagraphs(cell, [], null).join('\n');
                        const repeat = repeatCount(cell, 'table:number-columns-repeated', MAX_COLS);
                        for (let k = 0; k < repeat && cells.length < MAX_COLS; k++) cells.push(text);
                    }
                    while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
                    const repeatRows = repeatCount(child, 'table:number-rows-repeated', MAX_ROWS);
                    if (cells.length === 0) {
                        pendingBlank += repeatRows;
                    } else {
                        addRows([], Math.min(pendingBlank, MAX_ROWS - rows.length));
                        pendingBlank = 0;
                        addRows(cells, repeatRows);
                    }
                } else if (child.name !== 'table:table') {
                    visit(child);
                }
            }
        };
        visit(table);
        return rows;
    }

    /**
     * Reads an OpenDocument text, spreadsheet or presentation (content.xml only). Spreadsheets are
     * limited to 256 sheets, 100000 rows and 1000 columns; formatting and formulas are ignored.
     * @param {object} JSZip The JSZip library.
     * @param {Uint8Array} bytes
     * @returns {Promise<{kind: ('odt'|'ods'|'odp'), paragraphs: string[], sheets: {name: string, rows: string[][]}[], slides: {title: string, paragraphs: string[]}[]}>}
     * @throws {Error} if the archive is damaged, over 200 MB, or has no content.xml.
     */
    async function parseOpenDocument(JSZip, bytes) {
        const zip = await loadZip(JSZip, toBytes(bytes));
        const xml = await readZipText(zip, 'content.xml', MAX_XML_ENTRY);
        if (xml === null) throw new Error('This file has no document content (content.xml is missing)');
        const tree = parseXml(xml);
        const body = findElement(tree, 'body');
        const result = { kind: 'odt', paragraphs: [], sheets: [], slides: [] };
        if (!body) return result;
        let mime = '';
        try {
            mime = ((await readZipText(zip, 'mimetype', 256)) || '').trim();
        } catch {
            // A missing or unreadable mimetype entry leaves the kind to the body element.
        }
        const kindByBody = body.children.some(function (c) { return isElement(c) && c.name === 'office:spreadsheet'; })
            ? 'ods'
            : body.children.some(function (c) { return isElement(c) && c.name === 'office:presentation'; })
            ? 'odp'
            : 'odt';
        result.kind = Object.prototype.hasOwnProperty.call(OPENDOCUMENT_TYPES, mime) ? OPENDOCUMENT_TYPES[mime] : kindByBody;
        if (result.kind === 'ods') {
            const spreadsheet = findElement(body, 'spreadsheet');
            const tables = spreadsheet ? spreadsheet.children.filter(function (c) { return isElement(c) && c.name === 'table:table'; }) : [];
            for (const table of tables.slice(0, MAX_SHEETS)) {
                result.sheets.push({ name: table.attrs['table:name'] || 'Sheet' + (result.sheets.length + 1), rows: parseOdsTable(table) });
            }
        } else if (result.kind === 'odp') {
            const pages = findElements(body, 'page', []).filter(function (p) { return p.name === 'draw:page'; });
            for (const page of pages.slice(0, MAX_ENTRIES)) {
                const titleNodes = [];
                const find = function (node) {
                    for (const child of node.children) {
                        if (!isElement(child) || child.name === 'presentation:notes') continue;
                        if (child.attrs['presentation:class'] === 'title') titleNodes.push(child);
                        else find(child);
                    }
                };
                find(page);
                const title = titleNodes.length > 0 ? collectOdfParagraphs(titleNodes[0], [], null).join(' ') : '';
                result.slides.push({
                    title: title || page.attrs['draw:name'] || 'Slide ' + (result.slides.length + 1),
                    paragraphs: collectOdfParagraphs(page, [], 'title'),
                });
            }
        } else {
            collectOdfParagraphs(body, result.paragraphs, null);
        }
        return result;
    }

    // ---------------------------------------------------------------- EPUB

    /** Resolves href against the folder of baseFile inside the zip; ".." never climbs above the root. */
    function resolveZipPath(baseFile, href) {
        let ref = href.split('#')[0].split('?')[0];
        try {
            ref = decodeURIComponent(ref);
        } catch {
            // Keep the raw reference when it is not valid percent-encoding.
        }
        const parts = ref.startsWith('/') ? [] : baseFile.split('/').slice(0, -1);
        for (const seg of ref.split('/')) {
            if (seg === '' || seg === '.') continue;
            if (seg === '..') parts.pop();
            else parts.push(seg);
        }
        return parts.join('/');
    }

    function extractBody(html) {
        const open = /<body[\s>]/i.exec(html);
        if (!open) return html;
        const tagEnd = html.indexOf('>', open.index);
        if (tagEnd < 0) return html;
        const close = html.toLowerCase().lastIndexOf('</body');
        return html.slice(tagEnd + 1, close > tagEnd ? close : undefined);
    }

    function findHeadingText(html) {
        const open = /<h[1-3][\s>]/i.exec(html);
        if (!open) return '';
        const tagEnd = html.indexOf('>', open.index);
        if (tagEnd < 0) return '';
        const close = html.indexOf('</h', tagEnd);
        const slice = html.slice(tagEnd + 1, close < 0 ? tagEnd + 301 : Math.min(close, tagEnd + 2001));
        return decodeXmlText(slice.replace(/<[^<>]*>/g, '')).replace(/\s+/g, ' ').trim();
    }

    /**
     * Reads an EPUB: title, author and chapters in OPF spine order with relative paths resolved.
     * Up to 5000 chapters and 100 MB of chapter text are read; missing spine files are skipped.
     * @param {object} JSZip The JSZip library.
     * @param {Uint8Array} bytes
     * @returns {Promise<{title: string, author: string, chapters: {title: string, html: string}[]}>}
     *   Each chapter html is the UNSANITISED body markup from the book: the caller must sanitise it
     *   (DOMPurify) before inserting it into a page.
     * @throws {Error} if the archive is damaged, over 200 MB, or has no readable chapters.
     */
    async function parseEpub(JSZip, bytes) {
        const zip = await loadZip(JSZip, toBytes(bytes));
        let opfPath = null;
        const container = await readZipText(zip, 'META-INF/container.xml', MAX_XML_ENTRY);
        if (container !== null) {
            const rootfile = findElement(parseXml(container), 'rootfile');
            if (rootfile && rootfile.attrs['full-path']) opfPath = resolveZipPath('', rootfile.attrs['full-path']);
        }
        if (!opfPath || !zip.file(opfPath)) {
            opfPath = Object.keys(zip.files).find(function (name) { return /\.opf$/i.test(name); }) || null;
        }
        if (!opfPath) throw new Error('This EPUB has no package file (.opf)');
        const opf = parseXml(await readZipText(zip, opfPath, MAX_XML_ENTRY));
        const titleNode = findElement(opf, 'title');
        const creatorNode = findElement(opf, 'creator');
        const manifest = Object.create(null);
        for (const item of findElements(opf, 'item', [])) {
            if (item.attrs.id && item.attrs.href) manifest[item.attrs.id] = item.attrs.href;
        }
        const chapters = [];
        let budget = MAX_EPUB_TOTAL;
        for (const ref of findElements(opf, 'itemref', [])) {
            if (chapters.length >= MAX_ENTRIES || budget <= 0) break;
            const href = manifest[ref.attrs.idref];
            if (!href) continue;
            const path = resolveZipPath(opfPath, href);
            const file = zip.file(path);
            if (!file) continue;
            let html;
            try {
                html = decodeBytes(await readZipBytes(file, Math.min(MAX_XML_ENTRY, budget)), 'utf-8');
            } catch {
                continue;
            }
            budget -= html.length;
            const content = extractBody(html);
            chapters.push({ title: findHeadingText(content) || 'Chapter ' + (chapters.length + 1), html: content });
        }
        if (chapters.length === 0) throw new Error('This EPUB has no readable chapters');
        return {
            title: titleNode ? plainText(titleNode).trim() : '',
            author: creatorNode ? plainText(creatorNode).trim() : '',
            chapters: chapters,
        };
    }

    // ---------------------------------------------------------------- tar

    function tarString(bytes, start, end) {
        let stop = start;
        while (stop < end && bytes[stop] !== 0) stop++;
        return new TextDecoder('utf-8').decode(bytes.subarray(start, stop));
    }

    function tarNumber(bytes, start, end) {
        if (bytes[start] & 0x80) {
            let value = bytes[start] & 0x7f;
            for (let i = start + 1; i < end; i++) value = value * 256 + bytes[i];
            return value;
        }
        const text = latin1(bytes, start, end).replace(/[\0 ]+$/, '').replace(/^[\0 ]+/, '');
        if (text === '') return 0;
        return /^[0-7]+$/.test(text) ? parseInt(text, 8) : NaN;
    }

    function tarChecksumOk(bytes, at) {
        const stored = tarNumber(bytes, at + 148, at + 156);
        if (Number.isNaN(stored)) return false;
        let sum = 0;
        for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : bytes[at + i];
        return sum === stored;
    }

    function isZeroBlock(bytes, at) {
        for (let i = 0; i < 512; i++) {
            if (bytes[at + i] !== 0) return false;
        }
        return true;
    }

    function parsePaxPath(bytes, start, end) {
        const overrides = {};
        let i = start;
        while (i < end) {
            let space = i;
            while (space < end && bytes[space] !== 0x20) space++;
            const length = parseInt(latin1(bytes, i, space), 10);
            if (!(length > 0) || i + length > end) break;
            const record = new TextDecoder('utf-8').decode(bytes.subarray(space + 1, i + length - 1));
            const eq = record.indexOf('=');
            if (eq > 0) overrides[record.slice(0, eq)] = record.slice(eq + 1);
            i += length;
        }
        return overrides;
    }

    /** Walks tar headers and returns entries with their data offsets. Stops quietly at damage. */
    function scanTar(bytes, maxEntries) {
        const entries = [];
        let at = 0;
        let longName = null;
        let paxName = null;
        let paxSize = null;
        while (at + 512 <= bytes.length && entries.length < maxEntries) {
            if (isZeroBlock(bytes, at)) break;
            if (!tarChecksumOk(bytes, at)) {
                if (entries.length === 0 && longName === null) throw new Error('This file is not a valid tar archive');
                break;
            }
            let size = tarNumber(bytes, at + 124, at + 136);
            if (Number.isNaN(size)) break;
            const flag = String.fromCharCode(bytes[at + 156] || 48);
            const dataStart = at + 512;
            const available = Math.max(0, Math.min(size, bytes.length - dataStart));
            if (flag === 'L') {
                longName = tarString(bytes, dataStart, dataStart + available);
            } else if (flag === 'x') {
                const pax = parsePaxPath(bytes, dataStart, dataStart + available);
                if (pax.path) paxName = pax.path;
                if (pax.size && /^\d+$/.test(pax.size)) paxSize = parseInt(pax.size, 10);
            } else if (flag !== 'g' && flag !== 'K') {
                let name = tarString(bytes, at, at + 100);
                if (startsWithBytes(bytes, [0x75, 0x73, 0x74, 0x61, 0x72], at + 257)) {
                    const prefix = tarString(bytes, at + 345, at + 500);
                    if (prefix) name = prefix + '/' + name;
                }
                if (longName !== null) name = longName;
                if (paxName !== null) name = paxName;
                if (paxSize !== null) size = paxSize;
                const isDir = flag === '5' || name.endsWith('/');
                const shown = isDir ? 0 : Math.max(0, Math.min(size, bytes.length - dataStart));
                entries.push({
                    name: name,
                    size: shown,
                    isDir: isDir,
                    mtime: tarNumber(bytes, at + 136, at + 148) * 1000,
                    offset: dataStart,
                    link: flag === '1' || flag === '2',
                });
                longName = null;
                paxName = null;
                paxSize = null;
            }
            at = dataStart + Math.ceil(size / 512) * 512;
        }
        return entries;
    }

    /**
     * Lists a POSIX ustar archive (GNU long names and pax path/size records included). Names are
     * returned exactly as stored, so "../" segments are NOT removed; callers must never use them as
     * file system paths. A truncated archive lists the entries that survive.
     * @param {Uint8Array} bytes
     * @param {{maxEntries?: number}} [options] maxEntries defaults to 5000 and cannot exceed it.
     * @returns {{name: string, size: number, isDir: boolean, mtime: number}[]} mtime is milliseconds
     *   since the epoch.
     * @throws {Error} if the first header is not a valid tar header or the input is over 200 MB.
     */
    function listTar(bytes, options) {
        const data = toBytes(bytes);
        const requested = options && Number.isFinite(options.maxEntries) ? options.maxEntries : MAX_ENTRIES;
        return scanTar(data, Math.max(0, Math.min(requested, MAX_ENTRIES))).map(function (e) {
            return { name: e.name, size: e.size, isDir: e.isDir, mtime: e.mtime };
        });
    }

    /**
     * Returns the contents of the first file called name, or null when it is absent, a directory
     * or a link. Data cut short by truncation is returned as far as it exists.
     * @param {Uint8Array} bytes
     * @param {string} name Exact entry name as listed by listTar().
     * @returns {Uint8Array|null}
     */
    function readTarEntry(bytes, name) {
        const data = toBytes(bytes);
        const entry = scanTar(data, MAX_ENTRIES).find(function (e) { return e.name === name && !e.isDir && !e.link; });
        return entry ? data.slice(entry.offset, entry.offset + entry.size) : null;
    }

    // ---------------------------------------------------------------- gzip

    /**
     * Decompresses gzip data with the platform DecompressionStream. Output over 100 MB is rejected.
     * @param {Uint8Array} bytes
     * @returns {Promise<Uint8Array>}
     * @throws {Error} Rejects when the data is corrupt, too large, or the editor has no
     *   DecompressionStream ("Gzip decompression is not available in this editor").
     */
    async function gunzip(bytes) {
        if (typeof DecompressionStream !== 'function') {
            throw new Error('Gzip decompression is not available in this editor');
        }
        const data = toBytes(bytes);
        const stream = new DecompressionStream('gzip');
        const writer = stream.writable.getWriter();
        // A write failure is reported again by the reader below, so it is not handled twice.
        writer.write(data).then(function () { return writer.close(); }).catch(function () {});
        const reader = stream.readable.getReader();
        const chunks = [];
        let total = 0;
        try {
            for (;;) {
                const step = await reader.read();
                if (step.done) break;
                total += step.value.length;
                if (total > MAX_GUNZIP) {
                    await reader.cancel();
                    throw new Error('The decompressed file is larger than 100 MB');
                }
                chunks.push(step.value);
            }
        } catch (e) {
            if (total > MAX_GUNZIP) throw e;
            throw new Error('This gzip file is damaged or incomplete', { cause: e });
        }
        const out = new Uint8Array(total);
        let at = 0;
        for (const chunk of chunks) {
            out.set(chunk, at);
            at += chunk.length;
        }
        return out;
    }

    // ---------------------------------------------------------------- hex dump

    function hex2(value) {
        return (value < 16 ? '0' : '') + value.toString(16);
    }

    /**
     * Formats bytes like `hexdump -C`: an 8-digit offset, 16 hex bytes in two groups of 8, and an
     * ASCII gutter between bars where non-printable bytes show as ".". Lines are joined with "\n".
     * @param {Uint8Array} bytes
     * @param {{offset?: number, length?: number}} [options] offset defaults to 0 and length to 512;
     *   both are clamped to the data and length to 1 MiB.
     * @returns {string} Empty string when the range is empty.
     */
    function hexDump(bytes, options) {
        const data = toBytes(bytes);
        const opts = options || {};
        const offset = Math.max(0, Math.min(Number.isFinite(opts.offset) ? Math.floor(opts.offset) : 0, data.length));
        const wanted = Number.isFinite(opts.length) ? Math.floor(opts.length) : 512;
        const end = offset + Math.max(0, Math.min(wanted, MAX_HEX_LENGTH, data.length - offset));
        const lines = [];
        for (let at = offset; at < end; at += 16) {
            const row = data.subarray(at, Math.min(at + 16, end));
            const cells = [];
            let gutter = '';
            for (let i = 0; i < 16; i++) {
                if (i < row.length) {
                    cells.push(hex2(row[i]));
                    gutter += row[i] >= 0x20 && row[i] < 0x7f ? String.fromCharCode(row[i]) : '.';
                } else {
                    cells.push('  ');
                }
            }
            const left = cells.slice(0, 8).join(' ');
            const right = cells.slice(8).join(' ');
            lines.push(at.toString(16).padStart(8, '0') + '  ' + left + '  ' + right + '  |' + gutter + '|');
        }
        return lines.join('\n');
    }

    return {
        sniff: sniff,
        parseRtf: parseRtf,
        parseEml: parseEml,
        assertZipBudget: assertZipBudget,
        readZipBytes: readZipBytes,
        readZipPrefix: readZipPrefix,
        decodeTextFile: decodeTextFile,
        encodeTextFile: encodeTextFile,
        parseOpenDocument: parseOpenDocument,
        parseEpub: parseEpub,
        listTar: listTar,
        readTarEntry: readTarEntry,
        gunzip: gunzip,
        hexDump: hexDump,
        describe: describe,
    };
});
