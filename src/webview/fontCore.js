/* Pure logic for the font viewer: detection, size caps, the WOFF2 header reader, metadata formatting, Unicode block
 * names, code point descriptions and the window math for the glyph grid. No DOM, no opentype.js.
 * Loaded as a classic script (window.UVFontCore) and in Node tests through module.exports. The font is hostile
 * input: every string here is returned as plain text for the caller to insert with textContent. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVFontCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Fonts above this size are refused before anything parses them. */
    const MAX_FONT_BYTES = 64 * 1024 * 1024;
    /** A font file cannot hold more glyphs than a 16-bit count; a claim above this is damage. */
    const MAX_GLYPHS = 65535;
    /** Most code points read from a character map. */
    const MAX_CHARS = 200000;
    /** Longest name or licence string shown. */
    const MAX_TEXT = 5000;

    const ascii = (bytes, start, end) => {
        let out = '';
        for (let i = start; i < end && i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
        return out;
    };

    /** The container kind by magic number: 'ttf', 'otf', 'woff', 'woff2', 'ttc' or null. */
    function detectFont(bytes) {
        if (!bytes || bytes.length < 12) return null;
        const sig = ascii(bytes, 0, 4);
        if (sig === 'wOFF') return 'woff';
        if (sig === 'wOF2') return 'woff2';
        if (sig === 'ttcf') return 'ttc';
        if (sig === 'OTTO') return 'otf';
        if (sig === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return 'ttf';
        return null;
    }

    /** Reads the WOFF2 header and table directory, which are not compressed. Returns null when the header is damaged. */
    function readWoff2Header(bytes) {
        if (!bytes || bytes.length < 48 || ascii(bytes, 0, 4) !== 'wOF2') return null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const numTables = view.getUint16(12);
        if (numTables === 0 || numTables > 1000) return null;
        return {
            flavor: ascii(bytes, 4, 8) === 'OTTO' ? 'CFF' : 'TrueType',
            length: view.getUint32(8),
            numTables,
            totalSfntSize: view.getUint32(16),
            version: `${view.getUint16(24)}.${view.getUint16(26)}`,
        };
    }

    /** Clamps text from the font: no control characters, length-capped. */
    function cleanText(value) {
        if (typeof value !== 'string') return '';
        // eslint-disable-next-line no-control-regex
        const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
        return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + '...' : text;
    }

    const BLOCKS = [
        [0x0000, 0x007f, 'Basic Latin'], [0x0080, 0x00ff, 'Latin-1 Supplement'], [0x0100, 0x017f, 'Latin Extended-A'],
        [0x0180, 0x024f, 'Latin Extended-B'], [0x0250, 0x02af, 'IPA Extensions'], [0x02b0, 0x02ff, 'Spacing Modifier Letters'],
        [0x0300, 0x036f, 'Combining Diacritical Marks'], [0x0370, 0x03ff, 'Greek and Coptic'], [0x0400, 0x04ff, 'Cyrillic'],
        [0x0530, 0x058f, 'Armenian'], [0x0590, 0x05ff, 'Hebrew'], [0x0600, 0x06ff, 'Arabic'], [0x0900, 0x097f, 'Devanagari'],
        [0x0980, 0x09ff, 'Bengali'], [0x0a00, 0x0a7f, 'Gurmukhi'], [0x0e00, 0x0e7f, 'Thai'], [0x10a0, 0x10ff, 'Georgian'],
        [0x1100, 0x11ff, 'Hangul Jamo'], [0x1e00, 0x1eff, 'Latin Extended Additional'], [0x1f00, 0x1fff, 'Greek Extended'],
        [0x2000, 0x206f, 'General Punctuation'], [0x2070, 0x209f, 'Superscripts and Subscripts'], [0x20a0, 0x20cf, 'Currency Symbols'],
        [0x2100, 0x214f, 'Letterlike Symbols'], [0x2190, 0x21ff, 'Arrows'], [0x2200, 0x22ff, 'Mathematical Operators'],
        [0x2300, 0x23ff, 'Miscellaneous Technical'], [0x2500, 0x257f, 'Box Drawing'], [0x25a0, 0x25ff, 'Geometric Shapes'],
        [0x2600, 0x26ff, 'Miscellaneous Symbols'], [0x2700, 0x27bf, 'Dingbats'], [0x3000, 0x303f, 'CJK Symbols and Punctuation'],
        [0x3040, 0x309f, 'Hiragana'], [0x30a0, 0x30ff, 'Katakana'], [0x4e00, 0x9fff, 'CJK Unified Ideographs'], [0xac00, 0xd7af, 'Hangul Syllables'],
        [0xe000, 0xf8ff, 'Private Use Area'], [0xfb00, 0xfb4f, 'Alphabetic Presentation Forms'], [0xfe70, 0xfeff, 'Arabic Presentation Forms-B'],
        [0xff00, 0xffef, 'Halfwidth and Fullwidth Forms'], [0x1f300, 0x1f5ff, 'Miscellaneous Symbols and Pictographs'], [0x1f600, 0x1f64f, 'Emoticons'],
    ];

    function unicodeBlock(cp) {
        const hit = BLOCKS.find(([lo, hi]) => cp >= lo && cp <= hi);
        return hit ? hit[2] : 'Other';
    }

    function utf8Bytes(cp) {
        if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '';
        const bytes = [];
        if (cp < 0x80) bytes.push(cp);
        else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
        else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    }

    const hex = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');

    /** Rows describing one code point: [label, value]. */
    function codePointRows(cp, glyphName, glyphIndex) {
        const rows = [['Code point', hex(cp)], ['Decimal', String(cp)], ['Block', unicodeBlock(cp)], ['UTF-8', utf8Bytes(cp)]];
        if (glyphIndex !== undefined) rows.push(['Glyph index', String(glyphIndex)]);
        if (glyphName) rows.push(['Glyph name', cleanText(glyphName)]);
        return rows;
    }

    /** The text drawn for a code point, or a placeholder dot for ones that must not be inserted raw. */
    function displayChar(cp) {
        if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0) || (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff) return '·';
        return String.fromCodePoint(cp);
    }

    const FEATURE_NAMES = {
        liga: 'Standard ligatures', clig: 'Contextual ligatures', dlig: 'Discretionary ligatures', kern: 'Kerning', smcp: 'Small capitals',
        c2sc: 'Capitals to small capitals', onum: 'Oldstyle figures', lnum: 'Lining figures', tnum: 'Tabular figures', pnum: 'Proportional figures',
        frac: 'Fractions', ordn: 'Ordinals', sups: 'Superscript', subs: 'Subscript', zero: 'Slashed zero', calt: 'Contextual alternates',
        ccmp: 'Glyph composition', locl: 'Localised forms', mark: 'Mark positioning', mkmk: 'Mark to mark', init: 'Initial forms',
        medi: 'Medial forms', fina: 'Final forms', rlig: 'Required ligatures', ss01: 'Stylistic set 1', ss02: 'Stylistic set 2',
        cv01: 'Character variant 1', case: 'Case-sensitive forms', salt: 'Stylistic alternates', swsh: 'Swash',
    };

    function featureLabel(tag) {
        const clean = cleanText(String(tag)).slice(0, 4);
        return FEATURE_NAMES[clean] ? `${clean} - ${FEATURE_NAMES[clean]}` : clean;
    }

    /**
     * Turns what opentype.js read into rows. `info` is a plain object (see fontView.js `collectInfo`), all fields optional.
     * Returns [[label, value]], skipping empty values.
     */
    function infoRows(info) {
        const rows = [];
        const add = (label, value) => { const v = cleanText(value === undefined || value === null ? '' : String(value)); if (v) rows.push([label, v]); };
        add('Family', info.family);
        add('Style', info.style);
        add('Full name', info.fullName);
        add('PostScript name', info.postScriptName);
        add('Version', info.version);
        add('Designer', info.designer);
        add('Manufacturer', info.manufacturer);
        add('Copyright', info.copyright);
        add('Trademark', info.trademark);
        add('Licence', info.license);
        add('Licence URL', info.licenseUrl);
        add('Description', info.description);
        add('Format', info.format);
        add('Glyphs', info.glyphCount);
        add('Characters mapped', info.charCount);
        add('Units per em', info.unitsPerEm);
        add('Ascender', info.ascender);
        add('Descender', info.descender);
        add('Line gap', info.lineGap);
        add('Cap height', info.capHeight);
        add('x-height', info.xHeight);
        add('Weight class', info.weightClass);
        add('Variable axes', info.axes && info.axes.length ? info.axes.map((a) => `${a.tag} ${a.min}-${a.max}`).join(', ') : '');
        return rows;
    }

    /** Safe CSS number list for a variation setting, for example `"wght" 700, "wdth" 90`. Tags are checked, values clamped. */
    function variationSettings(axes, values) {
        return axes
            .filter((a) => /^[A-Za-z0-9 ]{4}$/.test(a.tag) && Number.isFinite(values[a.tag]))
            .map((a) => `"${a.tag}" ${Math.min(a.max, Math.max(a.min, values[a.tag]))}`)
            .join(', ');
    }

    /** Rows and rows-per-viewport for a windowed grid. */
    function windowRange(scrollTop, viewportHeight, rowHeight, rowCount, overscan = 2) {
        const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
        const last = Math.min(rowCount - 1, Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan);
        return { first, last };
    }
    const columnsFor = (width, cellWidth) => Math.max(1, Math.floor(width / cellWidth));

    return {
        MAX_FONT_BYTES, MAX_GLYPHS, MAX_CHARS, MAX_TEXT, BLOCKS,
        detectFont, readWoff2Header, cleanText, unicodeBlock, utf8Bytes, hex, codePointRows, displayChar, featureLabel, infoRows,
        variationSettings, windowRange, columnsFor,
    };
});
