import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../src/webview/engines/editorsData/tableEditCore.js');

const text = (value) => {
    const model = Core.createModel({ columns: [{ name: 'v', type: typeof value === 'number' ? 'int32' : 'string' }], rows: [[value]] });
    const out = Core.serialize(model, 'csv');
    const body = typeof out === 'string' ? out : out.text !== undefined ? out.text : new TextDecoder().decode(out.bytes || out);
    return body.split(/\r?\n/)[1];
};

describe('CSV output of the data editor', () => {
    it('keeps text from being read as a spreadsheet formula', () => {
        for (const bad of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx']) expect(text(bad).replace(/"/g, '')).toBe("'" + bad);
    });
    it('leaves ordinary text and negative numbers alone', () => {
        expect(text('hello')).toBe('hello');
        expect(text(-5)).toBe('-5');
    });
});
