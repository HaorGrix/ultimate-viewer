/* The pack converter group: archive repack and decompression, text encoding and line endings, byte encodings (base64, hex dump,
 * Intel HEX, S-record), extra key and certificate conversions, and log, HAR and packet capture exports. This file only decides
 * which conversions each extension offers and routes a conversion to the module that does the work (UVPackArchive,
 * UVPackText, UVPackKeys, UVPackLogs). Registered with window.UVConvertGroups (see convertExtras.js).
 *
 * targetsFor(ext) returns [{ format, label }]; convert(ext, format, bytes) returns a promise of { ok: true, ext, data, warnings }
 * or { ok: false, error: { message } } and never rejects. Classic script (window.UVPackConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./packArchive.js'), require('./packText.js'), require('./packKeys.js'), require('./packLogs.js'));
    else {
        root.UVPackConvert = factory(root.UVPackArchive, root.UVPackText, root.UVPackKeys, root.UVPackLogs);
        (root.UVConvertGroups = root.UVConvertGroups || []).push({ global: 'UVPackConvert' });
    }
})(typeof self !== 'undefined' ? self : this, function (Archive, Text, Keys, Logs) {
    'use strict';

    const ARCHIVE_LABELS = { zip: 'ZIP (.zip)', tar: 'TAR (.tar)', tgz: 'Gzip-compressed TAR (.tgz)' };
    const BINARY_SOURCES = ['bin', 'dat', 'raw'];
    const SREC_SOURCES = ['s19', 's28', 's37', 'srec', 'mot', 'sre'];
    const HEXDUMP_SOURCES = ['xxd', 'hexdump', 'hexdmp'];
    /** Types that hold secrets: never offered the byte encodings, which would copy a private key into a plain text file. */
    const SECRET_SOURCES = ['key', 'p8', 'pk8', 'ppk', 'pfx', 'p12', 'jks', 'keystore', 'kdbx', 'kdb', 'gpg', 'pgp', 'asc', 'age', 'sops'];
    const PRIVATE_SCAN_BYTES = 16 * 1024 * 1024;
    const PRIVATE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/;

    const ENCODING_ORDER = ['utf8', 'utf8bom', 'utf16le', 'utf16be', 'latin1', 'cp1252'];

    function textTargets() {
        const out = [];
        for (const eol of ['lf', 'crlf']) {
            for (const enc of ENCODING_ORDER) out.push({ format: 'text-' + enc + '-' + eol, label: Text.ENCODINGS[enc] + ', ' + Text.EOLS[eol] + ' line endings' });
        }
        return out;
    }

    /** The conversions offered for a file extension. */
    function targetsFor(ext) {
        const from = String(ext || '').toLowerCase();
        const out = [];
        const add = (format, label) => out.push({ format, label });
        if (Archive.REPACK_SOURCES.includes(from)) {
            for (const f of ['zip', 'tar', 'tgz']) {
                if (f !== from && !(from === 'gz' && f === 'tgz')) add(f, ARCHIVE_LABELS[f]);
            }
        }
        if (Archive.SINGLE_SOURCES.includes(from)) add('decompress', 'the decompressed file');
        if (BINARY_SOURCES.includes(from) || Text.TEXT_SOURCES.includes(from)) add('gz', 'Gzip (.gz)');
        if (Text.TEXT_SOURCES.includes(from)) for (const t of textTargets()) add(t.format, t.label);
        if (!SECRET_SOURCES.includes(from) && from !== 'b64' && from !== 'base64') {
            add('base64', 'Base64 text (.txt)');
            add('base64-wrapped', 'Base64 text, lines of 76 characters (.txt)');
            add('hexdump', 'Hex dump text (.txt)');
        }
        if (from === 'b64' || from === 'base64') add('from-base64', 'the original file (decoded Base64)');
        if (HEXDUMP_SOURCES.includes(from)) add('from-hexdump', 'the original file (bytes from the hex dump)');
        if (from === 'hex') add('hex-binary', 'raw binary file (.bin)');
        if (SREC_SOURCES.includes(from)) add('hex-binary', 'raw binary file (.bin)');
        if (BINARY_SOURCES.includes(from)) add('to-ihex', 'Intel HEX (.hex)');
        if (from === 'pub') { add('ssh-to-pem', 'PEM public key (from OpenSSH)'); add('pem-to-ssh', 'OpenSSH public key line (from PEM)'); }
        if (from === 'pem') { add('pem-to-ssh', 'OpenSSH public key line'); add('split-certs', 'one PEM file per certificate (.zip)'); }
        if (from === 'crt' || from === 'cer') add('split-certs', 'one PEM file per certificate (.zip)');
        if (from === 'jwt') add('jwt-json', 'decoded JSON (.json)');
        if (from === 'log') add('log-csv', 'CSV (timestamp, level, message)');
        if (from === 'har') { add('har-csv', 'CSV (url, method, status, time, size)'); add('har-json', 'JSON summary'); }
        if (from === 'pcap' || from === 'pcapng') add('pcap-csv', 'CSV packet summary');
        return out;
    }

    function refuseSecrets(bytes) {
        const head = bytes.length > PRIVATE_SCAN_BYTES ? bytes.subarray(0, PRIVATE_SCAN_BYTES) : bytes;
        if (PRIVATE.test(new TextDecoder('latin1').decode(head))) {
            throw new Archive.PackError('This file holds a private key. FileGrix never converts or exports private keys.', 'private-key');
        }
    }

    function isIntelHex(bytes) {
        const head = new TextDecoder('latin1').decode(bytes.subarray(0, 64)).replace(/^[\s.]+/, '');
        return /^:[0-9A-Fa-f]{2}/.test(head);
    }

    async function run(from, format, bytes, options) {
        const text = /^text-(utf8|utf8bom|utf16le|utf16be|latin1|cp1252)-(lf|crlf)$/.exec(format);
        if (text) {
            const converted = Text.convertText(bytes, { encoding: text[1], eol: text[2] });
            const ext = Text.KEEP_EXT[from] || 'txt';
            if (ext === 'txt' && from !== 'txt') converted.warnings.push('The save dialog offers this file type as .txt, so rename the result to .' + from + ' if you need to.');
            return { data: converted.data, ext, warnings: converted.warnings };
        }
        switch (format) {
            case 'zip': case 'tar': case 'tgz': return Archive.repack(from, format, bytes, options);
            case 'decompress': return Archive.decompress(from, bytes, options);
            case 'gz': return Archive.compress(bytes, options);
            case 'base64': refuseSecrets(bytes); return Object.assign(Text.toBase64(bytes, 0), { ext: 'txt' });
            case 'base64-wrapped': refuseSecrets(bytes); return Object.assign(Text.toBase64(bytes, 76), { ext: 'txt' });
            case 'hexdump': refuseSecrets(bytes); return Object.assign(Text.toHexDump(bytes), { ext: 'txt' });
            case 'from-base64': return Object.assign(Text.fromBase64(bytes), { ext: 'bin' });
            case 'from-hexdump': return Object.assign(Text.fromHexDump(bytes), { ext: 'bin' });
            case 'hex-binary':
                if (SREC_SOURCES.includes(from)) return Object.assign(Text.srecToBinary(bytes), { ext: 'bin' });
                return Object.assign(isIntelHex(bytes) ? Text.intelHexToBinary(bytes) : Text.fromHexDump(bytes), { ext: 'bin' });
            case 'to-ihex': return Object.assign(Text.binaryToIntelHex(bytes), { ext: 'hex' });
            case 'ssh-to-pem': return Keys.sshToPem(bytes);
            case 'pem-to-ssh': return Keys.pemToSsh(bytes);
            case 'split-certs': return Keys.splitBundle(bytes);
            case 'jwt-json': return Keys.jwtToJson(bytes);
            case 'log-csv': return Logs.logToCsv(bytes);
            case 'har-csv': return Logs.harToCsv(bytes);
            case 'har-json': return Logs.harToJson(bytes);
            case 'pcap-csv': return Logs.pcapToCsv(bytes);
            default: throw new Archive.PackError('Choose a different target format.', 'unsupported');
        }
    }

    const KNOWN_ERRORS = [Archive.PackError, Text.TextPackError, Keys.KeyPackError, Logs.LogPackError];

    /** Converts file bytes. `options` is for tests only (limits). Never rejects. */
    async function convert(ext, format, bytes, options) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!targetsFor(from).some((t) => t.format === format)) throw new Archive.PackError('Choose a different target format.', 'unsupported');
            const done = await run(from, format, bytes, options);
            return { ok: true, ext: done.ext, data: done.data, warnings: done.warnings || [] };
        } catch (error) {
            if (KNOWN_ERRORS.some((E) => error instanceof E)) return { ok: false, error: { code: error.code, message: error.message } };
            return { ok: false, error: { code: 'internal', message: 'The conversion failed unexpectedly.' } };
        }
    }

    return { targetsFor, convert };
});
