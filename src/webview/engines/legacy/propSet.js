/* Reader for the OLE property set streams ("SummaryInformation") that .doc, .ppt and .xls files carry: title, author and dates.
 * Every offset is bounds checked and the property count is capped. Loaded as a classic script (window.UVPropSet) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPropSet = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const NAMES = { 2: 'Title', 3: 'Subject', 4: 'Author', 5: 'Keywords', 6: 'Comments', 8: 'Last saved by', 12: 'Created', 13: 'Last saved', 14: 'Pages', 15: 'Words' };
    const MAX_PROPS = 64;

    function decodeAnsi(bytes, codePage) {
        try {
            return new TextDecoder(codePage === 65001 ? 'utf-8' : 'windows-' + codePage).decode(bytes);
        } catch {
            return new TextDecoder('windows-1252').decode(bytes);
        }
    }

    function fileTime(low, high) {
        const ms = (high * 4294967296 + low) / 10000 - 11644473600000;
        if (!Number.isFinite(ms) || ms < 0 || ms > 8.64e15) return '';
        return new Date(ms).toISOString().replace('T', ' ').replace(/:\d\d\.\d+Z$/, ' UTC');
    }

    /** Reads the first section of a property set stream into [label, value] rows; unknown or unreadable entries are skipped. */
    function readSummary(bytes) {
        const rows = [];
        if (!bytes || bytes.length < 48) return rows;
        const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const sectionOffset = v.getUint32(44, true);
        if (sectionOffset + 8 > bytes.length) return rows;
        const count = Math.min(v.getUint32(sectionOffset + 4, true), MAX_PROPS);
        let codePage = 1252;
        const props = [];
        for (let i = 0; i < count; i++) {
            const at = sectionOffset + 8 + i * 8;
            if (at + 8 > bytes.length) break;
            props.push([v.getUint32(at, true), sectionOffset + v.getUint32(at + 4, true)]);
        }
        const cp = props.find(([id]) => id === 1);
        if (cp && cp[1] + 8 <= bytes.length) codePage = v.getUint16(cp[1] + 4, true) || 1252;
        for (const [id, at] of props) {
            if (!NAMES[id] || at + 8 > bytes.length) continue;
            const type = v.getUint16(at, true);
            if (type === 30 || type === 31) {
                const length = v.getUint32(at + 4, true);
                const unit = type === 31 ? 2 : 1;
                if (length === 0 || at + 8 + length * unit > bytes.length) continue;
                const raw = bytes.subarray(at + 8, at + 8 + length * unit);
                const text = (type === 31 ? new TextDecoder('utf-16le').decode(raw) : decodeAnsi(raw, codePage)).replace(/\0+$/, '').trim();
                if (text) rows.push([NAMES[id], text]);
            } else if (type === 64 && at + 12 <= bytes.length) {
                const stamp = fileTime(v.getUint32(at + 4, true), v.getUint32(at + 8, true));
                if (stamp) rows.push([NAMES[id], stamp]);
            } else if (type === 3 && at + 8 <= bytes.length) {
                const n = v.getInt32(at + 4, true);
                if (n > 0) rows.push([NAMES[id], String(n)]);
            }
        }
        return rows;
    }

    return { readSummary };
});
