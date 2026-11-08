import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const lib = (name) => require('../src/webview/libs/' + name);
const ExcelJS = lib('exceljs.min.js');
const XLSX = lib('xlsx.full.min.js');
const UVFormats = require('../src/webview/formats.js');
const IO = require('../src/webview/sheetIO.js');
const deps = { ExcelJS, XLSX, JSZip, UVFormats };
const bytes = (text) => new TextEncoder().encode(text);

describe('loadWorkbook', () => {
    it('reads CSV into one sheet and remembers the BOM and line ending', async () => {
        const { workbook, textFormat } = await IO.loadWorkbook(deps, 'csv', bytes('﻿a,b\r\n1,"x,y"\r\n'));
        expect(workbook.worksheets).toHaveLength(1);
        expect(IO.getAoa(workbook.worksheets[0])).toEqual([['a', 'b'], ['1', 'x,y']]);
        expect(textFormat).toEqual({ bom: 'utf-8', eol: '\r\n' });
    });

    it('reads TSV with tabs', async () => {
        const { workbook } = await IO.loadWorkbook(deps, 'tsv', bytes('a\tb\n1\t2\n'));
        expect(IO.getAoa(workbook.worksheets[0])).toEqual([['a', 'b'], ['1', '2']]);
    });

    it('reads an xlsx written by ExcelJS, keeping both sheets', async () => {
        const wb = new ExcelJS.Workbook();
        wb.addWorksheet('One').addRows([[1, 2]]);
        wb.addWorksheet('Two').addRows([['x']]);
        const buffer = new Uint8Array(await wb.xlsx.writeBuffer());
        const { workbook, textFormat } = await IO.loadWorkbook(deps, 'xlsx', buffer);
        expect(workbook.worksheets.map((s) => s.name)).toEqual(['One', 'Two']);
        expect(textFormat).toBeNull();
    });

    it('falls back to SheetJS when ExcelJS cannot read a workbook', async () => {
        const sheet = XLSX.utils.aoa_to_sheet([['p', 'q'], [3, 4]]);
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, 'S');
        const xls = new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'biff8' }));
        const { workbook } = await IO.loadWorkbook(deps, 'xls', xls);
        expect(IO.getAoa(workbook.worksheets[0])).toEqual([['p', 'q'], ['3', '4']]);
    });
});

describe('writing text', () => {
    it('quotes CSV fields and keeps TSV tabs', () => {
        const aoa = [['a', 'b,c'], ['say "hi"', 'x\ny']];
        const csv = IO.encodeDelimited(aoa, XLSX, ',');
        expect(csv).toBe('a,"b,c"\n"say ""hi""","x\ny"');
        const tsv = IO.encodeDelimited([['a', 'b'], ['1', '2']], XLSX, '\t');
        expect(tsv).toBe('a\tb\n1\t2');
    });

    it('round-trips CSV through load and encode', async () => {
        const text = 'name,note\nAda,"likes, commas"\nBob,"""quoted"""';
        const { workbook } = await IO.loadWorkbook(deps, 'csv', bytes(text));
        expect(IO.encodeDelimited(IO.getAoa(workbook.worksheets[0]), XLSX, ',')).toBe(text);
    });
});

describe('planSave', () => {
    it('writes each saveable kind in its own format', () => {
        expect(IO.planSave('csv', 'csv', 1)).toEqual({ format: 'csv' });
        expect(IO.planSave('tsv', 'tsv', 1)).toEqual({ format: 'tsv' });
        expect(IO.planSave('xlsx', 'xlsx', 3)).toEqual({ format: 'xlsx' });
        expect(IO.planSave('xls', 'xls', 1)).toEqual({ format: 'xlsx' });
        expect(IO.planSave('ods', 'ods', 1)).toEqual({ format: 'none' });
    });

    it('saves a .csv file that is really a spreadsheet as CSV when it has one sheet, and says so', () => {
        const plan = IO.planSave('csv', 'xlsx', 1);
        expect(plan.format).toBe('csv');
        expect(plan.warning).toMatch(/named \.csv/);
        expect(IO.planSave('tsv', 'ods', 1).format).toBe('tsv');
    });

    it('refuses to drop sheets when a .csv file is a multi-sheet spreadsheet', () => {
        const plan = IO.planSave('csv', 'xlsx', 2);
        expect(plan.format).toBe('refuse');
        expect(plan.warning).toMatch(/2 sheets/);
    });
});
