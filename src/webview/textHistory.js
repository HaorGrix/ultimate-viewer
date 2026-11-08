/* Undo and redo over whole-text snapshots, for the Markdown source editor and the Word editor (HTML text).
 * Loaded as a classic script (window.UVTextHistory) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTextHistory = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * The stack always holds the current text on top, so undo needs at least two entries.
     * @param {number} [limit] most snapshots kept
     */
    function createTextHistory(limit) {
        const max = limit || 50;
        let undoStack = [];
        let redoStack = [];

        return {
            /** Starts the history with the current text, unless it already has one. */
            seed(text) {
                if (undoStack.length === 0) {
                    undoStack = [text];
                    redoStack = [];
                }
            },
            /** Records a new state; a repeat of the top state is ignored. */
            push(text) {
                if (undoStack.length > 0 && undoStack[undoStack.length - 1] === text) return;
                undoStack.push(text);
                if (undoStack.length > max) undoStack.shift();
                redoStack = [];
            },
            /** The text to show after an undo, or null when there is nothing to undo. */
            undo() {
                if (undoStack.length <= 1) return null;
                redoStack.push(undoStack.pop());
                return undoStack[undoStack.length - 1];
            },
            /** The text to show after a redo, or null. */
            redo() {
                if (redoStack.length === 0) return null;
                const next = redoStack.pop();
                undoStack.push(next);
                return next;
            },
            isEmpty: () => undoStack.length === 0,
            reset() {
                undoStack = [];
                redoStack = [];
            },
        };
    }

    return { createTextHistory };
});
