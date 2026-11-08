/* Word test documents written with JSZip and hand-made XML, shared by the unit tests and the browser tests.
 * `richDocx()` has a header, footer, comment, tracked changes, a table, a footnote, a hyperlink, a field, a
 * text-box-free section break and an embedded picture; `realSample()` builds the report.docx that
 * scripts/make-samples.mjs writes. Loaded in Node only (CommonJS). */
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const JSZip = require('jszip');

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const run = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (inner, pPr = '', attrs = '') => `<w:p${attrs}>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;

/** Paragraph ids used by the tests to find paragraphs again after an edit. */
const BODY = [
  para(run('Quarterly report', '<w:b/><w:sz w:val="36"/>'), '<w:pStyle w:val="Heading1"/>', ' w14:paraId="0A000001" w14:textId="77777777"'),
  para(run('Hello ', '<w:b/>') + run('wor') + run('ld', '<w:i/>') + run(' and more text'), '', ' w14:paraId="0A000002"'),
  para('<w:r><w:t>Before</w:t></w:r><w:r><w:tab/><w:t>after tab</w:t><w:br/><w:t>second line</w:t></w:r>'),
  para(run('Tom &amp; Jerry &lt;3 "quotes" &amp; apostrophes'), '<w:jc w:val="center"/>'),
  para(run('  leading and trailing  ')),
  '<w:p/>',
  para(run('বাংলা অনুচ্ছেদ: ভিউয়ার ইউনিকোড দেখাতে পারে। 😀')),
  para('<w:ins w:id="1" w:author="Ann" w:date="2026-01-01T00:00:00Z"><w:r><w:t>Inserted by Ann</w:t></w:r></w:ins>' + '<w:del w:id="2" w:author="Bob" w:date="2026-01-02T00:00:00Z"><w:r><w:delText>Deleted by Bob</w:delText></w:r></w:del>'),
  para('<w:commentRangeStart w:id="0"/>' + run('Commented text') + '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>'),
  para(run('Footnote here') + '<w:r><w:footnoteReference w:id="2"/></w:r>'),
  para('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'),
  para('<w:hyperlink r:id="rId9"><w:r><w:t>A link</w:t></w:r></w:hyperlink>'),
  '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid>'
    + '<w:tr><w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>' + para(run('Region')) + '</w:tc><w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>' + para(run('Total')) + '</w:tc></w:tr>'
    + '<w:tr><w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>' + para(run('North')) + '</w:tc><w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>' + para(run('220')) + '</w:tc></w:tr></w:tbl>',
  para(run('Last paragraph')),
];

const SECT = '<w:sectPr><w:headerReference w:type="default" r:id="rId5"/><w:footerReference w:type="default" r:id="rId6"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';

const DOCUMENT_XML = `${DECL}<w:document ${W}><w:body>${BODY.join('')}${SECT}</w:body></w:document>`;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const PARTS = {
  '[Content_Types].xml': `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/></Types>`,
  '_rels/.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
  'word/_rels/document.xml.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/comments" Target="comments.xml"/><Relationship Id="rId3" Type="${REL}/footnotes" Target="footnotes.xml"/><Relationship Id="rId4" Type="${REL}/image" Target="media/pixel.png"/><Relationship Id="rId5" Type="${REL}/header" Target="header1.xml"/><Relationship Id="rId6" Type="${REL}/footer" Target="footer1.xml"/><Relationship Id="rId9" Type="${REL}/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>`,
  'word/styles.xml': `${DECL}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style></w:styles>`,
  'word/header1.xml': `${DECL}<w:hdr ${W}>${para(run('HEADER-MARKER Confidential'))}</w:hdr>`,
  'word/footer1.xml': `${DECL}<w:ftr ${W}>${para(run('FOOTER-MARKER Page footer'))}</w:ftr>`,
  'word/comments.xml': `${DECL}<w:comments ${W}><w:comment w:id="0" w:author="Reviewer" w:date="2026-01-03T00:00:00Z" w:initials="R">${para(run('COMMENT-MARKER please check'))}</w:comment></w:comments>`,
  'word/footnotes.xml': `${DECL}<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1">${para('<w:r><w:separator/></w:r>')}</w:footnote><w:footnote w:type="continuationSeparator" w:id="0">${para('<w:r><w:continuationSeparator/></w:r>')}</w:footnote><w:footnote w:id="2">${para('<w:r><w:footnoteRef/></w:r>' + run(' FOOTNOTE-MARKER the note'))}</w:footnote></w:footnotes>`,
  'docProps/core.xml': `${DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Rich fixture</dc:title></cp:coreProperties>`,
};

/** A package with header, footer, comment, tracked changes, table, footnote, picture and mixed compression. */
async function richDocx(documentXml = DOCUMENT_XML) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', PARTS['[Content_Types].xml'], { compression: 'DEFLATE' });
  zip.file('_rels/.rels', PARTS['_rels/.rels'], { compression: 'DEFLATE' });
  zip.file('word/document.xml', documentXml, { compression: 'DEFLATE' });
  for (const name of ['word/_rels/document.xml.rels', 'word/styles.xml', 'word/header1.xml', 'word/footer1.xml', 'word/comments.xml', 'word/footnotes.xml']) {
    zip.file(name, PARTS[name], { compression: 'DEFLATE' });
  }
  zip.file('word/media/pixel.png', PNG, { compression: 'STORE' });
  zip.file('docProps/core.xml', PARTS['docProps/core.xml'], { compression: 'STORE' });
  return zip.generateAsync({ type: 'nodebuffer' });
}

let sample = null;
/** The report.docx that scripts/make-samples.mjs writes, built once per process. */
function realSample() {
  if (!sample) {
    const dir = mkdtempSync(join(tmpdir(), 'uv-word-samples-'));
    execFileSync(process.execPath, [join(__dirname, '..', '..', 'scripts', 'make-samples.mjs'), dir], { stdio: 'ignore' });
    sample = readFileSync(join(dir, 'report.docx'));
  }
  return sample;
}

module.exports = { richDocx, realSample, DOCUMENT_XML, BODY, PARTS, run, para, W, DECL };
