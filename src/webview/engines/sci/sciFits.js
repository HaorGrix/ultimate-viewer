/* FITS reader: walks the HDU list (2880-byte blocks of 80-character header cards), shows every header card (up to a
 * limit), the shape and type of images with their first pixel values, and the columns of ASCII and binary tables.
 * Table cell values, random-groups data and BSCALE/BZERO scaling are not applied or decoded; the raw first image
 * values are shown and the scaling cards are listed. Pure code. Loaded as a classic script (window.UVSciFits) and
 * through require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./sciBytes.js'));
    else root.UVSciFits = factory(root.UVSciBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const { LIMITS, SciError } = B;
    const BLOCK = 2880;
    const MAX_HEADER_BLOCKS = 200;
    const MAX_COLUMNS = 200;
    const KINDS = { INT: { 8: ['uint', 1], 16: ['int', 2], 32: ['int', 4], 64: ['int', 8] } };

    const isFits = (bytes) => bytes.length >= 30 && B.text(bytes, 0, 9, false) === 'SIMPLE  =';

    /** One 80-byte card as { key, value, comment, raw } where value is a string, a number, a boolean or null. */
    function parseCard(bytes, pos) {
        const line = B.text(bytes, pos, 80, false);
        const key = line.slice(0, 8).trim();
        if (key === 'COMMENT' || key === 'HISTORY' || key === '' || line[8] !== '=' || line[9] !== ' ') return { key, value: null, comment: line.slice(8).trim(), raw: line };
        const rest = line.slice(10);
        const t = rest.trimStart();
        if (t.startsWith("'")) {
            let i = 1;
            let s = '';
            while (i < t.length) {
                if (t[i] === "'") {
                    if (t[i + 1] === "'") { s += "'"; i += 2; continue; }
                    break;
                }
                s += t[i++];
            }
            const after = t.slice(i + 1);
            const slash = after.indexOf('/');
            return { key, value: s.trimEnd(), comment: slash >= 0 ? after.slice(slash + 1).trim() : '', raw: line };
        }
        const slash = t.indexOf('/');
        const val = (slash >= 0 ? t.slice(0, slash) : t).trim();
        const comment = slash >= 0 ? t.slice(slash + 1).trim() : '';
        if (val === 'T') return { key, value: true, comment, raw: line };
        if (val === 'F') return { key, value: false, comment, raw: line };
        const num = Number(val.replace(/[dD]/, 'e'));
        return { key, value: val !== '' && Number.isFinite(num) ? num : (val || null), comment, raw: line };
    }

    function cardText(c) {
        if (c.value === null) return B.cleanText(c.comment);
        return B.cleanText(typeof c.value === 'string' ? c.value : String(c.value)) + (c.comment ? '  / ' + B.cleanText(c.comment, 100) : '');
    }

    function parseFits(bytes) {
        if (!isFits(bytes)) throw new SciError('This is not a FITS file (the SIMPLE card is missing).');
        const budget = new B.Budget();
        const root = B.makeNode('group', '');
        const notes = [];
        let pos = 0;
        let index = 0;
        while (pos + BLOCK <= bytes.length || (pos < bytes.length && index === 0)) {
            if (index >= LIMITS.maxHdus) { notes.push('The file has more than ' + LIMITS.maxHdus + ' HDUs; the rest are not listed.'); break; }
            budget.tick();
            const cards = [];
            let ended = false;
            let blocks = 0;
            let q = pos;
            while (!ended && blocks < MAX_HEADER_BLOCKS && q + BLOCK <= bytes.length) {
                for (let i = 0; i < 36; i++) {
                    const c = parseCard(bytes, q + i * 80);
                    if (c.key === 'END') { ended = true; break; }
                    cards.push(c);
                }
                q += BLOCK;
                blocks++;
            }
            if (!ended) { notes.push(index === 0 ? 'The header of the first HDU is not terminated.' : 'HDU ' + index + ' has a header that is not terminated, so listing stopped.'); break; }
            const get = (k) => { const c = cards.find((x) => x.key === k); return c ? c.value : undefined; };
            const bitpix = get('BITPIX');
            const naxis = get('NAXIS');
            if (!Number.isInteger(bitpix) || ![8, 16, 32, 64, -32, -64].includes(bitpix) || !Number.isInteger(naxis) || naxis < 0 || naxis > 999) {
                notes.push('HDU ' + index + ' has an invalid BITPIX or NAXIS, so listing stopped.');
                break;
            }
            const axes = [];
            for (let i = 1; i <= naxis; i++) {
                const v = get('NAXIS' + i);
                if (!Number.isInteger(v) || v < 0) { notes.push('HDU ' + index + ' has an invalid NAXIS' + i + ', so listing stopped.'); break; }
                axes.push(v);
            }
            if (axes.length !== naxis) break;
            const xt = get('XTENSION');
            const primary = index === 0;
            const type = primary ? 'Primary image' : xt === 'IMAGE' ? 'Image' : xt === 'TABLE' ? 'ASCII table' : xt === 'BINTABLE' ? 'Binary table' : 'Extension ' + B.cleanText(String(xt), 20);
            const gcount = Number.isInteger(get('GCOUNT')) ? get('GCOUNT') : 1;
            const pcount = Number.isInteger(get('PCOUNT')) ? get('PCOUNT') : 0;
            const groups = primary && get('GROUPS') === true;
            const elems = naxis === 0 ? 0 : groups ? B.countOf(axes.slice(1)) : B.countOf(axes);
            const dataBytes = naxis === 0 ? 0 : (Math.abs(bitpix) / 8) * (primary && !groups ? 1 : gcount) * (elems + (primary && !groups ? 0 : pcount));
            if (!Number.isFinite(dataBytes)) { notes.push('HDU ' + index + ' declares an impossible data size, so listing stopped.'); break; }
            const dataAt = q;
            const nextAt = dataAt + Math.ceil(dataBytes / BLOCK) * BLOCK;
            if (!budget.takeNode()) { notes.push('The file has more than ' + LIMITS.maxNodes + ' items; the rest are not listed.'); break; }
            const extname = get('EXTNAME');
            const node = B.makeNode('hdu', 'HDU ' + index + (typeof extname === 'string' && extname ? ': ' + extname : primary ? ': primary' : ''));
            node.dtype = type;
            node.dims = axes;
            node.rows.push(['Type', type], ['BITPIX', String(bitpix) + (bitpix > 0 ? ' (' + (bitpix === 8 ? 'unsigned 8-bit' : 'signed ' + bitpix + '-bit') + ' integers)' : ' (' + -bitpix + '-bit floating point)')], ['Data size', dataBytes + ' bytes']);
            for (const c of cards.slice(0, LIMITS.maxCards)) node.attrs.push({ name: B.cleanText(c.key || '(blank)', 20), type: '', value: cardText(c), dims: null });
            if (cards.length > LIMITS.maxCards) node.notes.push('The header has ' + cards.length + ' cards; only the first ' + LIMITS.maxCards + ' are listed.');
            if (get('BSCALE') !== undefined || get('BZERO') !== undefined) node.notes.push('BSCALE and BZERO are listed but not applied: the values shown are the stored numbers.');
            if (dataAt + dataBytes > bytes.length) node.notes.push('The file ends inside the data of this HDU (the file looks cut short).');
            else if (naxis > 0 && (primary || xt === 'IMAGE') && !groups && elems > 0) {
                const [kind, size] = bitpix < 0 ? ['float', -bitpix / 8] : KINDS.INT[bitpix];
                node.preview = { values: B.decodeNumbers(bytes, dataAt, elems, kind, size, false), total: elems };
            } else if (xt === 'TABLE' || xt === 'BINTABLE') {
                const nfields = get('TFIELDS');
                node.rows.push(['Rows', String(axes[1] === undefined ? 0 : axes[1])], ['Row width', (axes[0] === undefined ? 0 : axes[0]) + ' bytes']);
                if (Number.isInteger(nfields) && nfields >= 0) {
                    for (let i = 1; i <= Math.min(nfields, MAX_COLUMNS); i++) {
                        if (!budget.takeNode()) break;
                        const col = B.makeNode('column', String(get('TTYPE' + i) === undefined ? 'column ' + i : get('TTYPE' + i)));
                        col.dtype = String(get('TFORM' + i) === undefined ? '' : get('TFORM' + i));
                        if (get('TUNIT' + i) !== undefined) col.rows.push(['Unit', B.cleanText(String(get('TUNIT' + i)), 40)]);
                        if (get('TDIM' + i) !== undefined) col.rows.push(['Dimensions', B.cleanText(String(get('TDIM' + i)), 40)]);
                        node.children.push(col);
                    }
                    if (nfields > MAX_COLUMNS) node.notes.push('The table has ' + nfields + ' columns; only the first ' + MAX_COLUMNS + ' are listed.');
                }
                node.notes.push('Table cell values are not decoded.');
            } else if (groups) node.notes.push('Random-groups data is not decoded.');
            root.children.push(node);
            index++;
            pos = nextAt;
        }
        B.assignPaths(root, null);
        const first = root.children[0];
        return {
            format: 'FITS',
            title: 'FITS',
            summary: [['Format', 'FITS'], ['HDUs', String(root.children.length)], ['First HDU', first ? first.dtype + (first.dims.length ? ', ' + B.dimsText(first.dims) : ', no data') : 'none']],
            notes,
            root,
            truncated: budget.nodesExceeded,
        };
    }

    return { parseFits, isFits, parseCard };
});
