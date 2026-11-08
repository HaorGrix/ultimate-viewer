import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const H = require('../src/webview/sheetHistory.js');
const ExcelJS = require('../src/webview/libs/exceljs.min.js');

/** A tiny worksheet: cells are objects created on demand, like ExcelJS. */
function fakeSheet() {
    const cells = new Map();
    const cell = (r, c) => {
        const key = r + ':' + c;
        if (!cells.has(key)) cells.set(key, { value: null, style: {} });
        return cells.get(key);
    };
    return { cell, getRow: (r) => ({ getCell: (c) => cell(r, c) }) };
}

function envFor(ws) {
    return {
        applyCells(entry, direction) {
            entry.changes.forEach((ch) => H.restoreCell(ws.cell(ch.row, ch.col), ch[direction]));
        },
        snapshot: async () => new ArrayBuffer(8),
        restore: async () => undefined,
    };
}

const target = (ws, row, col) => ({ row, col, cell: ws.cell(row, col) });

describe('cell deltas', () => {
    it('undoes and redoes a value change and a style change', async () => {
        const ws = fakeSheet();
        const h = H.createHistory();
        const env = envFor(ws);
        h.recordCells(0, [target(ws, 1, 1)], () => { ws.cell(1, 1).value = 'a'; });
        h.recordCells(0, [target(ws, 1, 1)], () => { ws.cell(1, 1).style = { font: { bold: true } }; });
        expect(ws.cell(1, 1).style).toEqual({ font: { bold: true } });
        await h.undo(env);
        expect(ws.cell(1, 1).style).toEqual({});
        expect(ws.cell(1, 1).value).toBe('a');
        await h.undo(env);
        expect(ws.cell(1, 1).value).toBeNull();
        expect(await h.undo(env)).toBe(false);
        await h.redo(env);
        await h.redo(env);
        expect(ws.cell(1, 1).value).toBe('a');
        expect(ws.cell(1, 1).style).toEqual({ font: { bold: true } });
        expect(await h.redo(env)).toBe(false);
    });

    it('stores nothing when nothing changed, and a new edit clears redo', async () => {
        const ws = fakeSheet();
        const h = H.createHistory();
        h.recordCells(0, [target(ws, 1, 1)], () => { ws.cell(1, 1).value = null; });
        expect(h.canUndo()).toBe(false);
        h.recordCells(0, [target(ws, 1, 1)], () => { ws.cell(1, 1).value = 1; });
        await h.undo(envFor(ws));
        expect(h.canRedo()).toBe(true);
        h.recordCells(0, [target(ws, 1, 1)], () => { ws.cell(1, 1).value = 2; });
        expect(h.canRedo()).toBe(false);
    });

    it('restores a whole range in one step, keeping date values by identity', async () => {
        const ws = fakeSheet();
        const date = new Date('2024-01-01T00:00:00Z');
        ws.cell(1, 1).value = date;
        const h = H.createHistory();
        const range = [target(ws, 1, 1), target(ws, 1, 2), target(ws, 2, 1)];
        h.recordCells(0, range, () => range.forEach((t) => { t.cell.value = 'x'; }));
        await h.undo(envFor(ws));
        expect(ws.cell(1, 1).value).toBe(date);
        expect(ws.cell(1, 2).value).toBeNull();
        expect(h.size().undo).toBe(0);
    });

    it('keeps at most the limit, dropping the oldest', async () => {
        const ws = fakeSheet();
        const h = H.createHistory({ limit: 3 });
        for (let i = 1; i <= 5; i++) h.recordCells(0, [target(ws, 1, 1)], () => { ws.cell(1, 1).value = i; });
        expect(h.size().undo).toBe(3);
        const env = envFor(ws);
        await h.undo(env); await h.undo(env); await h.undo(env);
        expect(ws.cell(1, 1).value).toBe(2);
        expect(await h.undo(env)).toBe(false);
    });
});

describe('snapshots', () => {
    it('captures before a structural change and swaps states on undo and redo', async () => {
        let state = 'v1';
        const env = { applyCells() {}, snapshot: async () => state, restore: async (s) => { state = s; } };
        const h = H.createHistory();
        await h.recordSnapshot(env.snapshot);
        state = 'v2';
        await h.undo(env);
        expect(state).toBe('v1');
        await h.redo(env);
        expect(state).toBe('v2');
        await h.undo(env);
        expect(state).toBe('v1');
    });

    it('drops the oldest entries when snapshots exceed the byte budget, but keeps the newest', async () => {
        const h = H.createHistory({ snapshotBudget: 100 });
        for (let i = 0; i < 5; i++) await h.recordSnapshot(async () => new ArrayBuffer(60));
        expect(h.size().undo).toBe(1);
        expect(h.size().snapshotBytes).toBe(60);
    });
});

describe('ordering', () => {
    it('runs queued work in order even when an earlier step is slower', async () => {
        const h = H.createHistory();
        const order = [];
        const slow = h.exec(async () => { await new Promise((r) => setTimeout(r, 20)); order.push('slow snapshot'); });
        const fast = h.exec(async () => { order.push('fast edit'); });
        await Promise.all([slow, fast]);
        expect(order).toEqual(['slow snapshot', 'fast edit']);
    });

    it('starts at once when idle, so a plain edit finishes in the same turn', () => {
        const h = H.createHistory();
        let ran = false;
        void h.exec(() => { ran = true; });
        expect(ran).toBe(true);
    });

    it('keeps going after a failure and reports it to that caller only', async () => {
        const h = H.createHistory();
        const bad = h.exec(async () => { throw new Error('boom'); });
        const good = h.exec(async () => 'ok');
        await expect(bad).rejects.toThrow('boom');
        await expect(good).resolves.toBe('ok');
        await expect(h.exec(() => { throw new Error('sync boom'); })).rejects.toThrow('sync boom');
        await expect(h.exec(() => 'after')).resolves.toBe('after');
    });

    it('records two quick structural edits in the order they were made, which the old snapshot code did not', async () => {
        // The old code pushed each snapshot without waiting. A big snapshot taken first could finish after a small one
        // taken second, so undo then went back to the wrong state. Here the delays are reversed on purpose.
        const h = H.createHistory();
        let state = 'state0';
        const delays = { state0: 30, state1: 1 };
        const snapshot = async () => { const s = state; await new Promise((r) => setTimeout(r, delays[s])); return s; };
        const edit1 = h.exec(async () => { await h.recordSnapshot(snapshot); state = 'state1'; });
        const edit2 = h.exec(async () => { await h.recordSnapshot(snapshot); state = 'state2'; });
        await Promise.all([edit1, edit2]);
        const restored = [];
        const env = { applyCells() {}, snapshot: async () => state, restore: async (s) => { state = s; restored.push(s); } };
        await h.undo(env);
        await h.undo(env);
        expect(restored).toEqual(['state1', 'state0']);
    });
});

describe('cost on a large sheet (real ExcelJS)', () => {
    it('records a cell edit in well under a millisecond-scale budget compared with a workbook write', async () => {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Big');
        const rows = [];
        for (let r = 0; r < 20000; r++) rows.push([r, 'name ' + r, r * 1.5, new Date(2020, 0, 1 + (r % 300))]);
        ws.addRows(rows);
        const h = H.createHistory();

        const startDelta = performance.now();
        for (let i = 1; i <= 50; i++) {
            const cell = ws.getRow(10000 + i).getCell(2);
            h.recordCells(0, [{ row: 10000 + i, col: 2, cell }], () => { cell.value = 'edit ' + i; });
        }
        const deltaMs = performance.now() - startDelta;

        const startSnapshot = performance.now();
        await wb.xlsx.writeBuffer();
        const snapshotMs = performance.now() - startSnapshot;

        expect(h.size().undo).toBe(50);
        expect(h.size().snapshotBytes).toBe(0);
        // 50 delta edits must cost far less than ONE snapshot (the old code took 50 of them).
        expect(deltaMs).toBeLessThan(snapshotMs);
        const env = { applyCells(entry, d) { entry.changes.forEach((ch) => H.restoreCell(ws.getRow(ch.row).getCell(ch.col), ch[d])); }, snapshot: async () => null, restore: async () => undefined };
        for (let i = 0; i < 50; i++) await h.undo(env);
        expect(ws.getRow(10001).getCell(2).value).toBe('name 10000');
    }, 60000);
});
