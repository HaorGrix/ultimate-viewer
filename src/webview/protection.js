/* Recognises files whose content is locked, before any viewer is tried, so the person is told what is going on
 * instead of seeing an empty document. Loaded as a classic script (window.UVProtection) and in Node for tests.
 *
 *   UVProtection.detect(JSZip, bytes, fileName) -> Promise<null | { family, app, message }>
 *
 * - Encrypted Word, Excel and PowerPoint files (Office 2007 and later) are wrapped in an old-style container whose
 *   directory holds the streams "EncryptionInfo" and "EncryptedPackage".
 * - Encrypted OpenDocument files are still zip files, but META-INF/manifest.xml carries encryption-data for the
 *   parts, so content.xml is unreadable bytes. Without this check they open as "This document has no text."
 * - A file with a database extension that does not start with the SQLite header is shown as such: SQLCipher files
 *   look like random bytes from the first byte.
 * PDF passwords are handled by the PDF viewer itself, which can ask for the password. For Office, OpenDocument and zip
 * locks the shell asks for the password (passwordFlow.js) and shows these messages only when the person cancels.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVProtection = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    const SQLITE_MAGIC = 'SQLite format 3\u0000';
    const MAX_MANIFEST_BYTES = 1024 * 1024;
    const ODF_EXTENSIONS = new Set(['odt', 'ods', 'odp', 'odg', 'odf', 'ott', 'ots', 'otp', 'fodt']);
    const DATABASE_EXTENSIONS = new Set(['db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3']);
    const OFFICE_APPS = { doc: 'Word document', docx: 'Word document', xls: 'Excel workbook', xlsx: 'Excel workbook', ppt: 'PowerPoint presentation', pptx: 'PowerPoint presentation' };

    function startsWith(bytes, magic) {
        if (bytes.length < magic.length) return false;
        for (let i = 0; i < magic.length; i++) if (bytes[i] !== magic[i]) return false;
        return true;
    }

    /** True when the UTF-16LE text appears anywhere in the bytes. The container directory stores names this way. */
    function containsUtf16(bytes, text) {
        const needle = [];
        for (let i = 0; i < text.length; i++) needle.push(text.charCodeAt(i) & 0xff, text.charCodeAt(i) >> 8);
        const last = bytes.length - needle.length;
        outer: for (let i = 0; i <= last; i++) {
            if (bytes[i] !== needle[0]) continue;
            for (let j = 1; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
            return true;
        }
        return false;
    }

    function extensionOf(name) {
        const dot = String(name).lastIndexOf('.');
        return dot < 0 ? '' : String(name).slice(dot + 1).toLowerCase();
    }

    /** Detection on bytes only, for the container formats that need no zip reader. */
    function detectOffice(bytes, name) {
        if (!startsWith(bytes, OLE_MAGIC)) return null;
        if (!containsUtf16(bytes, 'EncryptedPackage') || !containsUtf16(bytes, 'EncryptionInfo')) return null;
        const app = OFFICE_APPS[extensionOf(name)] || 'Office file';
        return {
            family: 'office',
            app,
            message: 'This {app} is password-protected and no password was entered. Reopen the file to try again, open it with the app that made it, or save an unprotected copy to view it here.',
        };
    }

    async function detectOpenDocument(JSZip, bytes, name) {
        if (!JSZip || bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
        if (!ODF_EXTENSIONS.has(extensionOf(name))) return null;
        let zip;
        try {
            zip = await JSZip.loadAsync(bytes);
        } catch {
            return null;
        }
        const manifest = zip.file('META-INF/manifest.xml');
        if (!manifest) return null;
        const declared = manifest._data && typeof manifest._data.uncompressedSize === 'number' ? manifest._data.uncompressedSize : 0;
        if (declared > MAX_MANIFEST_BYTES) return null;
        let text;
        try {
            text = await manifest.async('string');
        } catch {
            return null;
        }
        if (text.length > MAX_MANIFEST_BYTES || !/<manifest:encryption-data\b/.test(text)) return null;
        return {
            family: 'opendocument',
            app: 'OpenDocument file',
            message: 'This {app} is password-protected and no password was entered. Reopen the file to try again, open it with LibreOffice or another app, or save an unprotected copy to view it here.',
        };
    }

    /**
     * True when any entry of a zip file is encrypted: bit 0 of the general purpose flag in a central directory
     * record. Only the directory is read, so a large archive costs a few milliseconds.
     */
    function zipHasEncryptedEntries(bytes) {
        if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let end = -1;
        for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
            if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
        }
        if (end < 0) return false;
        const count = view.getUint16(end + 10, true);
        let at = view.getUint32(end + 16, true);
        for (let n = 0; n < count && at + 46 <= bytes.length; n++) {
            if (view.getUint32(at, true) !== 0x02014b50) return false;
            if (view.getUint16(at + 8, true) & 1) return true;
            at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
        }
        return false;
    }

    function detectEncryptedZip(bytes) {
        if (!zipHasEncryptedEntries(bytes)) return null;
        return {
            family: 'zip',
            app: 'zip archive',
            message: 'This {app} is password-protected and no password was entered. Reopen the file to try again, or extract it with the password in another app to view the files here.',
        };
    }

    function detectDatabaseMismatch(bytes, name) {
        if (!DATABASE_EXTENSIONS.has(extensionOf(name))) return null;
        if (bytes.length === 0) return null;
        let head = '';
        for (let i = 0; i < Math.min(16, bytes.length); i++) head += String.fromCharCode(bytes[i]);
        if (head === SQLITE_MAGIC) return null;
        return {
            family: 'database',
            app: 'file with a database extension',
            message: 'This {app} does not start with the SQLite header. It may be encrypted (for example with SQLCipher), a different kind of database, or damaged.',
        };
    }

    /** @returns {Promise<null | { family: string, app: string, message: string }>} */
    async function detect(JSZip, bytes, fileName) {
        if (!bytes || bytes.length === 0) return null;
        return detectOffice(bytes, fileName) || (await detectOpenDocument(JSZip, bytes, fileName)) || detectEncryptedZip(bytes) || detectDatabaseMismatch(bytes, fileName);
    }

    return { detect, detectOffice, detectOpenDocument, detectEncryptedZip, detectDatabaseMismatch, containsUtf16, zipHasEncryptedEntries };
});
