/* Word 97 binary (.doc, .dot, .wps) text reader. Reads the file information block (FIB), the piece table in the CLX, and the text
 * the pieces point to. Paragraphs, table cells and page breaks are kept; headings, fonts, lists, images and headers are NOT decoded.
 * Encrypted files are reported, not read. Loaded as a classic script (window.UVWordBinary) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cfb.js'), require('./propSet.js'));
    else root.UVWordBinary = factory(root.UVCfb, root.UVPropSet);
})(typeof self !== 'undefined' ? self : this, function (Cfb, PropSet) {
    'use strict';

    const MAX_PIECES = 100000;
    const MAX_CHARS = 5000000;
    const MAX_PARAGRAPHS = 200000;

    const CP1252 = new TextDecoder('windows-1252');

    function readPieces(word, table, fcClx, lcbClx, ccp) {
        const tv = new DataView(table.buffer, table.byteOffset, table.byteLength);
        if (lcbClx === 0 || fcClx + lcbClx > table.length) throw new Error('The piece table (CLX) lies outside the file.');
        let at = fcClx;
        const end = fcClx + lcbClx;
        for (let guard = 0; at < end && table[at] === 1; guard++) {
            if (guard > 64) throw new Error('The piece table has too many formatting records.');
            at += 3 + tv.getUint16(at + 1, true);
        }
        if (at + 5 > end || table[at] !== 2) throw new Error('The piece table (CLX) is damaged.');
        const plcLength = tv.getUint32(at + 1, true);
        at += 5;
        if (at + plcLength > table.length) throw new Error('The piece table is cut off.');
        const pieceCount = Math.floor((plcLength - 4) / 12);
        if (pieceCount < 0 || pieceCount > MAX_PIECES) throw new Error('The piece table is too large to read safely.');
        const wv = new DataView(word.buffer, word.byteOffset, word.byteLength);
        const parts = [];
        let produced = 0;
        for (let i = 0; i < pieceCount && produced < ccp; i++) {
            const cpStart = tv.getUint32(at + i * 4, true);
            const cpEnd = tv.getUint32(at + (i + 1) * 4, true);
            const pcd = at + (pieceCount + 1) * 4 + i * 8;
            const fcRaw = tv.getUint32(pcd + 2, true);
            const compressed = (fcRaw & 0x40000000) !== 0;
            const fc = fcRaw & 0x3fffffff;
            const length = Math.min(cpEnd - cpStart, ccp - produced, MAX_CHARS - produced);
            if (cpEnd < cpStart || length <= 0) continue;
            if (compressed) {
                const from = Math.floor(fc / 2);
                if (from + length > word.length) throw new Error('A piece of text lies outside the file.');
                parts.push(CP1252.decode(word.subarray(from, from + length)));
            } else {
                if (fc + length * 2 > word.length) throw new Error('A piece of text lies outside the file.');
                let s = '';
                for (let c = 0; c < length; c++) s += String.fromCharCode(wv.getUint16(fc + c * 2, true));
                parts.push(s);
            }
            produced += length;
        }
        return parts.join('');
    }

    /** Splits the raw story text into paragraphs: field instructions are dropped, cell marks become tabs, row ends line breaks. */
    function toParagraphs(raw) {
        let text = '';
        let depth = 0;
        let hidden = 0;
        for (const ch of raw) {
            const code = ch.charCodeAt(0);
            if (code === 0x13) { depth++; hidden = depth; continue; }
            if (code === 0x14 && depth > 0 && hidden === depth) { hidden = 0; continue; }
            if (code === 0x15) { if (depth > 0) depth--; if (hidden > depth) hidden = 0; continue; }
            if (hidden > 0) continue;
            if (code === 0x07) { text += '\u0007'; continue; }
            if (code === 0x0b) { text += '\n'; continue; }
            if (code === 0x0c) { text += '\r\f\r'; continue; }
            if (code === 0x1e) { text += '-'; continue; }
            if (code === 0x1f) continue;
            if (code < 0x20 && code !== 0x0d && code !== 0x09 && code !== 0x0a) continue;
            text += ch;
        }
        const out = [];
        for (const line of text.split('\r')) {
            if (out.length >= MAX_PARAGRAPHS) break;
            if (line === '\f') { out.push({ type: 'break' }); continue; }
            if (line.includes('\u0007')) {
                const cells = line.split('\u0007');
                if (cells[cells.length - 1] === '') cells.pop();
                out.push({ type: 'cells', cells: cells.map((c) => c.trim()) });
            } else if (line.trim() !== '') out.push({ type: 'p', text: line });
        }
        // Consecutive cell lines are one table. A row ends with a lone cell mark, which looks like an empty cell, so the first
        // empty entry fixes the column count and the rest is cut into rows of that width (a table with empty cells is approximate).
        const blocks = [];
        for (const p of out) {
            if (p.type !== 'cells') { blocks.push(p); continue; }
            const last = blocks[blocks.length - 1];
            if (last && last.type === 'table') last.cells.push(...p.cells);
            else blocks.push({ type: 'table', cells: p.cells.slice() });
        }
        return blocks.map((b) => {
            if (b.type !== 'table') return b;
            const width = b.cells.indexOf('');
            if (width <= 0) return { type: 'table', rows: [b.cells.filter((c) => c !== '')] };
            const rows = [];
            for (let i = 0; i + width <= b.cells.length && rows.length < MAX_PARAGRAPHS; i += width + 1) rows.push(b.cells.slice(i, i + width));
            return { type: 'table', rows };
        });
    }

    function read(bytes) {
        const cfb = Cfb.open(bytes);
        const word = cfb.readByName('WordDocument');
        if (!word) throw new Error('This compound file has no WordDocument stream, so it is not a Word 97 binary document. Streams: ' + cfb.children(cfb.root).map((e) => e.name).slice(0, 12).join(', ') + '.');
        if (word.length < 0x9a + 8 * 34 || word[0] !== 0xec || word[1] !== 0xa5) throw new Error('The Word file information block is missing or too short.');
        const v = new DataView(word.buffer, word.byteOffset, word.byteLength);
        const flags = v.getUint16(0x0a, true);
        const notes = ['Headings, fonts, lists, images, headers and footers are not decoded; only the body text and tables are shown.'];
        if (flags & 0x0100) {
            return { title: '', meta: [], notes: ['This document is password protected (encrypted); its text is not decoded.'], paragraphs: [], blocks: [] };
        }
        const table = cfb.readByName((flags & 0x0200) ? '1Table' : '0Table');
        if (!table) throw new Error('The table stream the document points to is missing.');
        const csw = v.getUint16(32, true);
        const lwAt = 34 + csw * 2;
        const cslw = v.getUint16(lwAt, true);
        const ccpText = v.getUint32(lwAt + 2 + 3 * 4, true);
        const pairsAt = lwAt + 2 + cslw * 4 + 2;
        if (cslw < 4 || pairsAt + 34 * 8 > word.length) throw new Error('The Word file information block is damaged.');
        const fcClx = v.getUint32(pairsAt + 33 * 8, true);
        const lcbClx = v.getUint32(pairsAt + 33 * 8 + 4, true);
        const raw = readPieces(word, table, fcClx, lcbClx, ccpText);
        const blocks = toParagraphs(raw);
        const summary = cfb.readByName('\u0005SummaryInformation');
        let meta = [];
        try {
            meta = summary ? PropSet.readSummary(summary) : [];
        } catch {
            notes.push('The document properties could not be read.');
        }
        const titleRow = meta.find((r) => r[0] === 'Title');
        return { title: titleRow ? titleRow[1] : '', meta, notes, blocks, characters: raw.length };
    }

    return { read, toParagraphs };
});
