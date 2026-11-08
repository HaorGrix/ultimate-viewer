/* Undo and redo for the spreadsheet editor, with no DOM and no ExcelJS dependency.
 *
 * Cell edits are stored as small before/after deltas, so one edit costs a few bytes instead of a full workbook
 * write (about 1.4 s and 1.6 MB on a 50,000-row sheet). Operations that move cells (insert or delete a row or
 * column, merge) fall back to a whole-workbook snapshot, which is rare and bounded by a byte budget.
 *
 * Everything that changes the workbook runs through `exec`, one at a time and in order, so two quick edits can
 * never record their history out of order and a save never reads a half-restored workbook.
 *
 * Loaded as a classic script (window.UVSheetHistory) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSheetHistory = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DEFAULT_LIMIT = 50;
    const DEFAULT_SNAPSHOT_BUDGET = 64 * 1024 * 1024;
    const STYLE_KEYS = ['font', 'fill', 'alignment', 'border', 'numFmt', 'protection'];

    function cloneStyle(style) {
        const out = {};
        if (!style) return out;
        for (const key of STYLE_KEYS) if (style[key] !== undefined) out[key] = JSON.parse(JSON.stringify(style[key]));
        return out;
    }

    /** What an edit can change about a cell: its value and its style. Dates and rich values are kept by reference (never mutated in place). */
    function captureCell(cell) {
        return { value: cell.value, style: cloneStyle(cell.style) };
    }

    function restoreCell(cell, snap) {
        cell.value = snap.value;
        cell.style = cloneStyle(snap.style);
    }

    function sameCell(a, b) {
        return a.value === b.value && JSON.stringify(a.style) === JSON.stringify(b.style);
    }

    /**
     * @param {{ limit?: number, snapshotBudget?: number }} [options]
     */
    function createHistory(options) {
        const limit = (options && options.limit) || DEFAULT_LIMIT;
        const budget = (options && options.snapshotBudget) || DEFAULT_SNAPSHOT_BUDGET;
        let undoStack = [];
        let redoStack = [];
        let tail = Promise.resolve();
        let pending = 0;

        const snapshotBytes = (list) => list.reduce((sum, e) => sum + (e.type === 'snapshot' ? (e.before ? e.before.byteLength : 0) + (e.after ? e.after.byteLength : 0) : 0), 0);

        function trim() {
            while (undoStack.length > limit) undoStack.shift();
            while (undoStack.length > 1 && snapshotBytes(undoStack) > budget) undoStack.shift();
        }

        function push(entry) {
            undoStack.push(entry);
            redoStack = [];
            trim();
        }

        /**
         * Runs `fn` after everything queued before it. When nothing is running, `fn` starts at once (so a plain
         * cell edit finishes in the same turn as the click); otherwise it waits its turn. Failures reject the
         * returned promise but never block the queue.
         */
        function exec(fn) {
            let run;
            if (pending === 0) {
                try { run = Promise.resolve(fn()); } catch (error) { run = Promise.reject(error); }
            } else {
                run = tail.then(fn);
            }
            pending += 1;
            const settle = () => { pending -= 1; };
            tail = run.then(settle, settle);
            return run;
        }

        /**
         * Records a change to cells. Captures them, runs `mutate` (synchronously), captures them again and stores
         * the difference. Nothing is stored when nothing changed.
         * @param {number} sheet index of the worksheet
         * @param {{ row: number, col: number, cell: object }[]} targets
         * @param {() => void} mutate
         */
        function recordCells(sheet, targets, mutate) {
            const before = targets.map((t) => captureCell(t.cell));
            mutate();
            const changes = [];
            targets.forEach((t, i) => {
                const after = captureCell(t.cell);
                if (!sameCell(before[i], after)) changes.push({ row: t.row, col: t.col, before: before[i], after });
            });
            if (changes.length) push({ type: 'cells', sheet, changes });
        }

        /**
         * Records changes that were already applied, for a document that is not a workbook of cell objects (a large
         * CSV held as text). Each change is `{ row, col, before, after }`; the host's `applyCells` decides what the
         * values mean. Nothing is stored for an empty list.
         */
        function recordChanges(sheet, changes) {
            if (changes.length) push({ type: 'cells', sheet, changes });
        }

        /** Records a whole-workbook snapshot taken before a structural change. `snapshot` returns an ArrayBuffer. */
        async function recordSnapshot(snapshot) {
            push({ type: 'snapshot', before: await snapshot(), after: null });
        }

        /**
         * @param {{ applyCells: (entry: object, direction: 'before' | 'after') => void, snapshot: () => Promise<ArrayBuffer>, restore: (buffer: ArrayBuffer) => Promise<void> }} env
         * @returns {Promise<boolean>} whether anything was undone
         */
        async function undo(env) {
            const entry = undoStack[undoStack.length - 1];
            if (!entry) return false;
            if (entry.type === 'cells') {
                env.applyCells(entry, 'before');
            } else {
                entry.after = await env.snapshot();
                await env.restore(entry.before);
            }
            undoStack.pop();
            redoStack.push(entry);
            return true;
        }

        /** The mirror of `undo`. */
        async function redo(env) {
            const entry = redoStack[redoStack.length - 1];
            if (!entry) return false;
            if (entry.type === 'cells') env.applyCells(entry, 'after');
            else await env.restore(entry.after);
            redoStack.pop();
            undoStack.push(entry);
            return true;
        }

        function clear() {
            undoStack = [];
            redoStack = [];
        }

        return {
            exec, recordCells, recordChanges, recordSnapshot, undo, redo, clear,
            peekUndo: () => (undoStack.length ? undoStack[undoStack.length - 1].type : null),
            peekRedo: () => (redoStack.length ? redoStack[redoStack.length - 1].type : null),
            canUndo: () => undoStack.length > 0,
            canRedo: () => redoStack.length > 0,
            size: () => ({ undo: undoStack.length, redo: redoStack.length, snapshotBytes: snapshotBytes(undoStack) + snapshotBytes(redoStack) }),
        };
    }

    return { createHistory, captureCell, restoreCell, cloneStyle };
});
