/* Hex editor logic with no DOM: parsing typed hex, the edit buffer (overwrite, insert, delete, fill, paste) with 100
 * undo steps, the change list, and the name of the saved copy. Every edit is one replace of a byte range, so undo and
 * redo store only the bytes that changed. Loaded as a classic script (window.UVHexEditCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHexEditCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIB = 1024 * 1024;
    const LIMITS = Object.freeze({
        /** Largest file the editor opens. Bigger files stay read-only. */
        maxBytes: 64 * MIB,
        /** Undo steps kept. */
        maxUndo: 100,
        /** Largest range one edit may replace, so 100 undo steps cannot hold gigabytes. */
        maxOpBytes: 16 * MIB,
        /** Bytes of a change shown in the list before it is cut with dots. */
        previewBytes: 8,
    });

    class EditError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'EditError';
            this.code = code;
        }
    }

    const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase());

    /** Bytes as "41 42 43", cut after `limit` bytes with "...". */
    function hexPreview(bytes, limit) {
        const shown = Array.from(bytes.subarray(0, limit), (b) => HEX[b]).join(' ');
        return bytes.length > limit ? shown + ' ... (' + bytes.length + ' bytes)' : shown;
    }

    /**
     * Reads typed or pasted hex: pairs of digits, with spaces, line breaks, commas, colons and "0x" prefixes ignored.
     * Throws EditError('empty' | 'not-hex' | 'odd-hex' | 'too-big').
     */
    function parseHexText(text, maxBytes) {
        const cap = maxBytes === undefined ? LIMITS.maxOpBytes : maxBytes;
        const cleaned = String(text).replace(/0x/gi, ' ').replace(/[\s,:;_-]+/g, '');
        if (cleaned.length === 0) throw new EditError('empty', 'Enter at least one byte.');
        if (!/^[0-9a-f]+$/i.test(cleaned)) throw new EditError('not-hex', 'Hex bytes use the digits 0 to 9 and A to F.');
        if (cleaned.length % 2 !== 0) throw new EditError('odd-hex', 'Enter whole bytes: two hex digits each.');
        if (cleaned.length / 2 > cap) throw new EditError('too-big', 'That is more bytes than one edit can change.');
        const out = new Uint8Array(cleaned.length / 2);
        for (let i = 0; i < out.length; i++) out[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
        return out;
    }

    /** One byte value for Fill, as hex ("FF", "0xFF") . */
    function parseByteValue(text) {
        const bytes = parseHexText(text, 1);
        if (bytes.length !== 1) throw new EditError('one-byte', 'Enter one byte: two hex digits.');
        return bytes[0];
    }

    /** The name of the saved copy: "dump.bin" becomes "dump-edited.bin"; a name with no extension keeps none. */
    function copyName(fileName) {
        // eslint-disable-next-line no-control-regex
        const clean = String(fileName || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '') || 'file';
        const dot = clean.lastIndexOf('.');
        const base = dot > 0 ? clean.slice(0, dot) : clean;
        const ext = dot > 0 ? clean.slice(dot) : '';
        return base.slice(0, 150) + '-edited' + ext.slice(0, 20);
    }

    /** Creates an edit buffer over a copy of `original`. The original array is never changed. */
    function createEditor(original, limits) {
        const max = Object.assign({}, LIMITS, limits);
        if (!(original instanceof Uint8Array)) throw new EditError('type', 'The file content is not bytes.');
        if (original.length === 0) throw new EditError('empty', 'An empty file has no bytes to edit.');
        if (original.length > max.maxBytes) throw new EditError('too-big', 'This file is larger than the editor limit.');
        let bytes = original.slice();
        let undoStack = [];
        let redoStack = [];
        let dropped = 0;

        /** Replaces bytes[offset, offset + deleteCount) with `insert`. In place when the length does not change. */
        function splice(offset, deleteCount, insert) {
            if (insert.length === deleteCount) {
                bytes.set(insert, offset);
                return;
            }
            const next = new Uint8Array(bytes.length - deleteCount + insert.length);
            next.set(bytes.subarray(0, offset), 0);
            next.set(insert, offset);
            next.set(bytes.subarray(offset + deleteCount), offset + insert.length);
            bytes = next;
        }

        function check(offset, deleteCount, insert) {
            if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes.length) throw new EditError('range', 'That offset is outside the file.');
            if (!Number.isSafeInteger(deleteCount) || deleteCount < 0 || offset + deleteCount > bytes.length) throw new EditError('range', 'That range is outside the file.');
            if (deleteCount > max.maxOpBytes || insert.length > max.maxOpBytes) throw new EditError('too-big', 'Change fewer bytes at a time.');
            const size = bytes.length - deleteCount + insert.length;
            if (size < 1) throw new EditError('empty', 'The file must keep at least one byte.');
            if (size > max.maxBytes) throw new EditError('too-big', 'The file would be larger than the editor limit.');
        }

        function record(kind, offset, deleteCount, insert, merge) {
            check(offset, deleteCount, insert);
            const last = undoStack[undoStack.length - 1];
            if (merge && last && last.kind === 'overwrite' && last.offset === offset && last.added.length === 1 && insert.length === 1 && deleteCount === 1) {
                bytes[offset] = insert[0];
                last.added = Uint8Array.of(insert[0]);
                redoStack = [];
                return last;
            }
            const op = { kind, offset, removed: bytes.slice(offset, offset + deleteCount), added: Uint8Array.from(insert) };
            splice(offset, deleteCount, op.added);
            undoStack.push(op);
            if (undoStack.length > max.maxUndo) { undoStack.shift(); dropped++; }
            redoStack = [];
            return op;
        }

        return {
            bytes: () => bytes,
            get length() { return bytes.length; },
            get dropped() { return dropped; },
            canUndo: () => undoStack.length > 0,
            canRedo: () => redoStack.length > 0,
            modified: () => undoStack.length > 0 || dropped > 0,
            /** Writes `data` from `offset`. Bytes past the end extend the file. `merge` folds a second hex digit into the last step. */
            overwrite(offset, data, merge) {
                const count = Math.min(data.length, Math.max(0, bytes.length - offset));
                return record('overwrite', offset, count, data, merge === true);
            },
            insert(offset, data) { return record('insert', offset, 0, data, false); },
            remove(offset, count) { return record('delete', offset, count, new Uint8Array(0), false); },
            fill(offset, count, value) {
                if (count > max.maxOpBytes) throw new EditError('too-big', 'Select fewer bytes to fill.');
                return record('fill', offset, count, new Uint8Array(count).fill(value & 0xff), false);
            },
            /** Undoes the last step. Returns { offset, length } of the range to select, or null. */
            undo() {
                const op = undoStack.pop();
                if (!op) return null;
                splice(op.offset, op.added.length, op.removed);
                redoStack.push(op);
                return { offset: op.offset, length: op.removed.length };
            },
            redo() {
                const op = redoStack.pop();
                if (!op) return null;
                splice(op.offset, op.removed.length, op.added);
                undoStack.push(op);
                return { offset: op.offset, length: op.added.length };
            },
            /** Forgets every change and goes back to the original bytes. */
            reset() {
                bytes = original.slice();
                undoStack = [];
                redoStack = [];
                dropped = 0;
            },
            /** The kept steps, oldest first, as plain data for the change list. Offsets are those at the time of the edit. */
            changes() {
                return undoStack.map((op, i) => ({
                    n: dropped + i + 1,
                    kind: op.kind,
                    offset: op.offset,
                    before: hexPreview(op.removed, max.previewBytes),
                    after: hexPreview(op.added, max.previewBytes),
                    removedLength: op.removed.length,
                    addedLength: op.added.length,
                }));
            },
        };
    }

    return { LIMITS, EditError, parseHexText, parseByteValue, copyName, hexPreview, createEditor };
});
