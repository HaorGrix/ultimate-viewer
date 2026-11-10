/* Notebook (.ipynb) editor logic: edit the source of a cell, change its type, insert, delete and move cells, clear one or all
 * outputs and edit the metadata title. Nothing is ever executed. The JSON is parsed, changed in place and written again with the
 * indent and final line break it had, so unknown keys and the nbformat numbers stay as they were. No DOM.
 * view(text) describes the form; apply(text, op) returns { ok, text, warnings } or { ok: false, error }. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tgKit.js'));
    else root.UVTgNotebook = factory(root.UVTgKit);
})(typeof self !== 'undefined' ? self : this, function (Kit) {
    'use strict';

    const { fail, ok, guard, field } = Kit;
    const EXTENSIONS = ['ipynb'];
    const TYPES = ['code', 'markdown', 'raw'];

    function load(text) {
        Kit.checkSize(text);
        let nb;
        try { nb = JSON.parse(text); } catch (error) { fail('The notebook is not valid JSON: ' + error.message); }
        if (!nb || typeof nb !== 'object' || Array.isArray(nb) || !Array.isArray(nb.cells)) fail('This is not a notebook with a list of cells.');
        if (!Number.isInteger(nb.nbformat) || nb.nbformat < 4) fail('Only notebook format 4 and newer can be edited.');
        if (nb.cells.length > Kit.LIMITS.maxItems * 5) fail('The notebook has too many cells to edit.');
        for (const cell of nb.cells) if (!cell || typeof cell !== 'object' || Array.isArray(cell)) fail('A cell in this notebook is not an object.');
        const m = /^\{\r?\n([ \t]+)"/.exec(text);
        const indent = m ? m[1] : text.trimStart().startsWith('{\n') ? ' ' : 1;
        return { nb, indent, eol: Kit.eolOf(text), final: /\n\s*$/.test(text) };
    }

    function dump(state) {
        let out = JSON.stringify(state.nb, null, state.indent);
        if (state.eol === '\r\n') out = out.replace(/\n/g, '\r\n');
        return state.final ? out + state.eol : out;
    }

    const sourceOf = (cell) => (Array.isArray(cell.source) ? cell.source.join('') : typeof cell.source === 'string' ? cell.source : '');
    const linesKeepEnds = (s) => (s === '' ? [] : s.match(/[^\n]*\n|[^\n]+$/g));
    const titleOf = (nb) => (nb.metadata && typeof nb.metadata.title === 'string' ? nb.metadata.title : '');

    function view(text) {
        return guard(() => {
            const { nb } = load(text);
            const shown = nb.cells.slice(0, Kit.LIMITS.maxItems);
            return {
                ok: true, kind: 'form', canAdd: true, canDelete: true, canMove: true, addLabel: 'Add code cell',
                notes: ['Cells are never run. Outputs are kept unless you clear them.'],
                global: [field('title', 'Notebook title (metadata)', titleOf(nb))],
                actions: [{ id: 'clear-all', label: 'Clear all outputs' }],
                total: nb.cells.length, truncated: nb.cells.length > shown.length,
                items: shown.map((cell, i) => {
                    const type = TYPES.includes(cell.cell_type) ? cell.cell_type : 'raw';
                    const outputs = Array.isArray(cell.outputs) ? cell.outputs.length : 0;
                    return {
                        title: 'Cell ' + (i + 1) + ' (' + type + (type === 'code' ? ', ' + outputs + ' outputs' : '') + ')',
                        fields: [
                            field('cell_type', 'Type', type, { kind: 'select', options: TYPES }),
                            field('source', 'Source', sourceOf(cell), { kind: 'textarea' }),
                        ],
                        actions: type === 'code' && outputs ? [{ id: 'clear-output', label: 'Clear output' }] : [],
                    };
                }),
            };
        });
    }

    function newCell(state, type) {
        const cell = { cell_type: type, metadata: {}, source: [] };
        if (type === 'code') { cell.execution_count = null; cell.outputs = []; }
        if (state.nb.nbformat_minor >= 5) {
            const used = new Set(state.nb.cells.map((c) => c.id));
            let id;
            do { id = Kit.randomId(8); } while (used.has(id));
            cell.id = id;
        }
        return cell;
    }

    function apply(text, ext, op) {
        return guard(() => {
            const state = load(text);
            const { nb } = state;
            const warnings = [];
            const index = () => {
                if (!Number.isInteger(op.item) || op.item < 0 || op.item >= nb.cells.length) fail('That cell does not exist.');
                return op.item;
            };
            switch (op.type) {
                case 'set': {
                    if (op.item === null || op.item === undefined) {
                        if (op.key !== 'title') fail('That field cannot be edited.');
                        const title = Kit.lineValue(op.value, 'The title');
                        if (nb.metadata === undefined) nb.metadata = {};
                        if (!nb.metadata || typeof nb.metadata !== 'object' || Array.isArray(nb.metadata)) fail('The notebook metadata is not an object.');
                        if (title === '') delete nb.metadata.title; else nb.metadata.title = title;
                        break;
                    }
                    const cell = nb.cells[index()];
                    if (op.key === 'source') {
                        const value = Kit.textValue(op.value, 'The source').replace(/\r\n?/g, '\n');
                        cell.source = typeof cell.source === 'string' ? value : linesKeepEnds(value) || [];
                    } else if (op.key === 'cell_type') {
                        if (!TYPES.includes(op.value)) fail('Choose code, markdown or raw.');
                        if (op.value === cell.cell_type) break;
                        if (op.value === 'code') { cell.outputs = []; cell.execution_count = null; } else if (cell.cell_type === 'code') {
                            if ((Array.isArray(cell.outputs) && cell.outputs.length) || cell.execution_count) warnings.push('The outputs and the run count of the cell were removed.');
                            delete cell.outputs; delete cell.execution_count;
                        }
                        cell.cell_type = op.value;
                    } else fail('That field cannot be edited.');
                    break;
                }
                case 'add': {
                    if (nb.cells.length >= Kit.LIMITS.maxItems * 5) fail('The notebook has too many cells.');
                    const at = Number.isInteger(op.item) ? Math.min(op.item + 1, nb.cells.length) : nb.cells.length;
                    nb.cells.splice(at, 0, newCell(state, 'code'));
                    break;
                }
                case 'delete': nb.cells.splice(index(), 1); break;
                case 'move': {
                    const i = index();
                    const j = i + (op.dir < 0 ? -1 : 1);
                    if (j < 0 || j >= nb.cells.length) fail('The cell cannot move further.');
                    [nb.cells[i], nb.cells[j]] = [nb.cells[j], nb.cells[i]];
                    break;
                }
                case 'action':
                    if (op.id === 'clear-all') {
                        for (const c of nb.cells) if (c.cell_type === 'code') { c.outputs = []; c.execution_count = null; }
                    } else if (op.id === 'clear-output') {
                        const c = nb.cells[index()];
                        if (c.cell_type !== 'code') fail('Only code cells have outputs.');
                        c.outputs = []; c.execution_count = null;
                    } else fail('Unknown action.');
                    break;
                default: fail('Unknown change.');
            }
            const out = dump(state);
            return ok(out, warnings);
        });
    }

    return { EXTENSIONS, view, apply };
});
