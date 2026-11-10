/* A small, safe .docx writer for the Word-family text editor: headings, paragraphs (bold, italic), bullet and numbered
 * list items, and tables of text. It writes fixed parts from fixed templates and puts the person's text through XML
 * escaping, so nothing in the text can add markup. Pure: JSZip is passed in.
 * Loaded as a classic script (window.UVDocxWriteCore) and in Node tests through module.exports.
 *
 * A block is one of:
 *   { type: 'heading', level: 1-6, text }
 *   { type: 'para', text, bold?, italic? }
 *   { type: 'list', ordered?, text }
 *   { type: 'table', rows: string[][] }
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./officeXml.js'));
    else root.UVDocxWriteCore = factory(root.UVOfficeXml);
})(typeof self !== 'undefined' ? self : this, function (X) {
    'use strict';

    const { OfficeError } = X;
    const LIMITS = Object.freeze({ maxBlocks: 200000, maxTextChars: 2000000, maxTableRows: 20000, maxTableCols: 200, maxTotalChars: 50000000 });
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

    const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + '<Default Extension="xml" ContentType="application/xml"/>'
        + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
        + '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
        + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
        + '</Types>';

    const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
        + '</Relationships>';

    const DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>'
        + '</Relationships>';

    const HEADING_SIZES = [32, 26, 24, 22, 22, 22];

    function stylesXml() {
        let headings = '';
        HEADING_SIZES.forEach((size, i) => {
            headings += '<w:style w:type="paragraph" w:styleId="Heading' + (i + 1) + '"><w:name w:val="heading ' + (i + 1) + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>'
                + '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="' + i + '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + size + '"/></w:rPr></w:style>';
        });
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ' + NS + '>'
            + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>'
            + '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
            + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
            + headings
            + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>'
            + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
            + '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>'
            + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => '<w:' + side + ' w:val="single" w:sz="4" w:space="0" w:color="808080"/>').join('')
            + '</w:tblBorders></w:tblPr></w:style></w:styles>';
    }

    function numberingXml() {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ' + NS + '>'
            + '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#8226;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
            + '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
            + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>';
    }

    /** Runs for text: tabs and line breaks become real elements, everything else is escaped text. */
    function runs(text, bold, italic) {
        const props = (bold ? '<w:b/>' : '') + (italic ? '<w:i/>' : '');
        const rPr = props ? '<w:rPr>' + props + '</w:rPr>' : '';
        let out = '';
        const lines = X.cleanXmlText(text).replace(/\r\n?/g, '\n').split('\n');
        lines.forEach((line, i) => {
            if (i > 0) out += '<w:r>' + rPr + '<w:br/></w:r>';
            line.split('\t').forEach((piece, j) => {
                if (j > 0) out += '<w:r>' + rPr + '<w:tab/></w:r>';
                if (piece !== '') out += '<w:r>' + rPr + '<w:t xml:space="preserve">' + X.escapeText(piece) + '</w:t></w:r>';
            });
        });
        return out;
    }

    function paragraph(style, numId, text, bold, italic) {
        const pPr = (style ? '<w:pStyle w:val="' + style + '"/>' : '') + (numId ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + numId + '"/></w:numPr>' : '');
        return '<w:p>' + (pPr ? '<w:pPr>' + pPr + '</w:pPr>' : '') + runs(text, bold, italic) + '</w:p>';
    }

    function table(rows) {
        if (!Array.isArray(rows) || rows.length === 0 || rows.length > LIMITS.maxTableRows) throw new OfficeError('table', 'A table needs between 1 and ' + LIMITS.maxTableRows + ' rows.');
        const cols = Math.max(1, ...rows.map((r) => (Array.isArray(r) ? r.length : 0)));
        if (cols > LIMITS.maxTableCols) throw new OfficeError('table', 'A table can have at most ' + LIMITS.maxTableCols + ' columns.');
        const width = Math.floor(9000 / cols);
        let xml = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>' + '<w:gridCol w:w="' + width + '"/>'.repeat(cols) + '</w:tblGrid>';
        for (const row of rows) {
            xml += '<w:tr>';
            for (let c = 0; c < cols; c++) {
                const cell = Array.isArray(row) && row[c] !== undefined ? String(row[c]) : '';
                xml += '<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/></w:tcPr>' + paragraph('', 0, cell, false, false) + '</w:tc>';
            }
            xml += '</w:tr>';
        }
        // A paragraph must follow a table that ends the body or sits next to another table.
        return xml + '</w:tbl>';
    }

    /** The body XML for blocks. Throws OfficeError for a malformed block or a document over the limits. */
    function bodyXml(blocks) {
        if (!Array.isArray(blocks)) throw new OfficeError('blocks', 'The document content is not a list.');
        if (blocks.length > LIMITS.maxBlocks) throw new OfficeError('too-many', 'The document has more than ' + LIMITS.maxBlocks + ' blocks.');
        let chars = 0;
        let xml = '';
        let previous = '';
        for (const block of blocks) {
            if (!block || typeof block !== 'object') throw new OfficeError('blocks', 'A block is not an object.');
            const text = typeof block.text === 'string' ? block.text : '';
            if (text.length > LIMITS.maxTextChars) throw new OfficeError('too-long', 'A paragraph is longer than ' + LIMITS.maxTextChars + ' characters.');
            chars += text.length;
            if (block.type === 'table') {
                if (previous === 'table') xml += paragraph('', 0, '', false, false);
                xml += table(block.rows);
                (block.rows || []).forEach((r) => (r || []).forEach((c) => { chars += String(c).length; }));
            } else if (block.type === 'heading') {
                const level = Math.min(6, Math.max(1, Math.trunc(Number(block.level)) || 1));
                xml += paragraph('Heading' + level, 0, text, false, false);
            } else if (block.type === 'list') {
                xml += paragraph('ListParagraph', block.ordered ? 2 : 1, text, false, false);
            } else if (block.type === 'para') {
                xml += paragraph('', 0, text, block.bold === true, block.italic === true);
            } else {
                throw new OfficeError('blocks', 'A block has an unknown type.');
            }
            previous = block.type;
            if (chars > LIMITS.maxTotalChars) throw new OfficeError('too-long', 'The document is larger than the limit.');
        }
        if (previous === 'table' || xml === '') xml += paragraph('', 0, '', false, false);
        return xml;
    }

    function coreXml(title) {
        const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            + '<dc:title>' + X.escapeText(title || '') + '</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">' + now + '</dcterms:created></cp:coreProperties>';
    }

    /** Builds the .docx bytes for blocks. */
    async function buildDocx(JSZip, blocks, options) {
        const zip = new JSZip();
        const body = bodyXml(blocks);
        zip.file('[Content_Types].xml', CONTENT_TYPES);
        zip.file('_rels/.rels', ROOT_RELS);
        zip.file('word/_rels/document.xml.rels', DOC_RELS);
        zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + NS + '><w:body>' + body
            + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
        zip.file('word/styles.xml', stylesXml());
        zip.file('word/numbering.xml', numberingXml());
        zip.file('docProps/core.xml', coreXml(options && options.title));
        return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    }

    return { LIMITS, OfficeError, buildDocx, bodyXml };
});
