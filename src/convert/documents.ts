/** Pure rules for turning an extracted document into a Markdown or plain text file. No editor or file access. */

/* eslint-disable no-control-regex -- file names are checked for control characters on purpose */
export type DocumentTarget = 'md' | 'txt';
export type DocumentDestination = 'save' | 'open';

const LOSS: Record<string, readonly string[]> = {
    pdf: ['Images, drawings and page layout (columns, positions, fonts) are lost.', 'Pages that are scanned pictures have no text and come out empty.'],
    docx: ['Images, text box positions, fonts, colours and page layout are lost.', 'Comments and tracked changes are kept as marked text.'],
    sheet: ['Only the shown cell text is kept: formulas become their values, and formatting, charts and images are lost.', 'Each sheet becomes one table. Rows or columns past the limits are cut.'],
    pptx: ['Images, shapes, animations and slide design are lost.', 'Text is kept slide by slide, with speaker notes.'],
    epub: ['Images, fonts and styling are lost. Chapters keep their order.'],
    html: ['Scripts, styles, images and page layout are dropped. Only the readable text and its structure remain.'],
    eml: ['Attachments and inline images are not included.', 'Formatting is reduced to text.'],
};

const GROUP: Record<string, string> = {
    pdf: 'pdf', docx: 'docx', xlsx: 'sheet', xls: 'sheet', ods: 'sheet', csv: 'sheet', tsv: 'sheet',
    pptx: 'pptx', epub: 'epub', html: 'html', htm: 'html', eml: 'eml',
};

/** True when the Convert to Markdown button applies to this extension. */
export function isConvertibleDocument(ext: string): boolean {
    return Object.prototype.hasOwnProperty.call(GROUP, ext.toLowerCase());
}

/** The honest list of what a conversion loses for this extension, shown before anything is written. */
export function lossNotes(ext: string, target: DocumentTarget): string[] {
    const group = GROUP[ext.toLowerCase()];
    if (!group) return [];
    const notes = [...LOSS[group]];
    if (target === 'txt') notes.push('Headings, lists and tables are flattened to plain lines.');
    return notes;
}

/** Strips Markdown syntax the extractors emit (headings, emphasis, links, table rules) to plain lines. */
export function markdownToPlain(markdown: string): string {
    const out: string[] = [];
    for (const raw of markdown.split(/\r?\n/)) {
        if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(raw) && raw.includes('|')) continue;
        let line = raw.replace(/^#{1,6}\s+/, '');
        if (/^\s*\|.*\|\s*$/.test(line)) line = line.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\([|\\])/g, '$1')).join('\t');
        line = line.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_m, text: string, url: string) => (text === url || text === '' ? url : `${text} (${url})`));
        line = line.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/g, '$1').replace(/`([^`]+)`/g, '$1');
        out.push(line);
    }
    return out.join('\n');
}

/** The text of the output file for a target. Always ends with one newline. */
export function renderOutput(text: string, target: DocumentTarget): string {
    const body = target === 'txt' ? markdownToPlain(text) : text;
    return body.replace(/\s+$/, '') + '\n';
}

/** Output file name: the source name without its extension, then .md or .txt. */
export function outputName(sourceName: string, target: DocumentTarget): string {
    const base = sourceName.replace(/\.[^./\\]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 150);
    return `${base || 'document'}.${target}`;
}
