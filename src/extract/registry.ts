import { archiveExtractor } from './extractors/archive';
import { binaryExtractor } from './extractors/binary';
import { columnarExtractor } from './extractors/columnar';
import { csvExtractor } from './extractors/csv';
import { docxExtractor } from './extractors/docx';
import { drawioExtractor } from './extractors/drawio';
import { emlExtractor } from './extractors/eml';
import { epubExtractor } from './extractors/epub';
import { fontExtractor } from './extractors/font';
import { imageExtractor } from './extractors/image';
import { legacyDocExtractor } from './extractors/legacyDoc';
import { notebookExtractor } from './extractors/notebook';
import { odpExtractor, odtExtractor } from './extractors/odf';
import { pdfExtractor } from './extractors/pdf';
import { pptxExtractor } from './extractors/pptx';
import { rtfExtractor } from './extractors/rtf';
import { sheetExtractor } from './extractors/sheet';
import { sqliteExtractor } from './extractors/sqlite';
import { htmlExtractor, plainTextExtractor } from './extractors/text';
import type { Extractor } from './extractors/types';
import type { ExtractKind, Selector } from './types';

export const EXTRACTORS: Readonly<Record<ExtractKind, Extractor>> = {
    pdf: pdfExtractor, docx: docxExtractor, doc: legacyDocExtractor, rtf: rtfExtractor, odt: odtExtractor, epub: epubExtractor, eml: emlExtractor,
    xlsx: sheetExtractor, xls: sheetExtractor, ods: sheetExtractor, csv: csvExtractor, tsv: csvExtractor,
    pptx: pptxExtractor, odp: odpExtractor,
    markdown: plainTextExtractor, text: plainTextExtractor, code: plainTextExtractor, json: plainTextExtractor, yaml: plainTextExtractor, xml: plainTextExtractor, html: htmlExtractor,
    zip: archiveExtractor, tar: archiveExtractor, gz: archiveExtractor, '7z': archiveExtractor,
    sqlite: sqliteExtractor, image: imageExtractor, parquet: columnarExtractor, arrow: columnarExtractor, avro: columnarExtractor,
    ipynb: notebookExtractor, drawio: drawioExtractor, font: fontExtractor, binary: binaryExtractor,
};

type SelectorKey = keyof Selector;

/** Which selector fields each format honours. Others are reported as ignored. `lines` is always honoured. */
export const SELECTOR_SUPPORT: Readonly<Record<ExtractKind, readonly SelectorKey[]>> = {
    pdf: ['pages'], docx: ['table', 'rows'], doc: [], rtf: [], odt: ['table'], epub: ['pages'], eml: [],
    xlsx: ['sheet', 'range', 'rows'], xls: ['sheet', 'range', 'rows'], ods: ['sheet', 'range', 'rows'], csv: ['rows'], tsv: ['rows'],
    pptx: ['slides'], odp: ['slides'],
    markdown: [], text: [], code: [], json: [], yaml: [], xml: [], html: [],
    zip: ['entry'], tar: ['entry'], gz: ['entry'], '7z': [],
    sqlite: ['table', 'rows'], image: [], parquet: ['rows'], arrow: ['rows'], avro: ['rows'], ipynb: ['rows'], drawio: [], font: [], binary: [],
};
