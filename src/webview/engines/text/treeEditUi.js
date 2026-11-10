/* Tree editing, interface: Edit value, Add and Delete for the selected row of a JSON, JSON with comments or JSON5 tree. A change is
 * built by treeEdit.js and held back: the person sees the lines that would change and the plain statement of what is kept, then
 * applies or discards it. One change at a time, so a row never points at a place an earlier change moved. Applying updates the
 * open text and marks the file changed; it is written only when the person saves. Text is set with textContent, never as HTML.
 * Loaded as a classic script (window.UVTreeEditUi). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTreeEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const SCALARS = ['string', 'number', 'boolean', 'null'];
    const ADDABLE = ['string', 'number', 'boolean', 'null', 'object', 'array'];
    const TYPE_NAMES = { string: 'text', number: 'number', boolean: 'boolean', null: 'null', object: 'object', array: 'array' };

    /**
     * @param {Window} win the page's global object
     * @param {{t: Function, Edit: object, getText: () => string, getMode: () => string, onApply: (text: string) => void}} deps
     *   translation, the treeEdit.js module, the open text, the reader mode ('json', 'jsonc', 'json5') and the apply callback
     */
    function create(win, deps) {
        const doc = win.document;
        const { t, Edit, getText, getMode, onApply } = deps;
        let listeners = [];
        let bar = null;
        let panel = null;
        let treeApi = null;
        let pending = null;
        let buttons = null;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };
        const on = (node, type, fn) => { node.addEventListener(type, fn); listeners.push([node, type, fn]); };
        const button = (text, fn, extra) => {
            const b = el('button', Object.assign({ type: 'button', class: 'tb-btn', text }, extra || {}));
            on(b, 'click', fn);
            return b;
        };

        function say(message, isError) {
            panel.textContent = '';
            panel.append(el('p', { class: 'tree-edit-msg', role: isError ? 'alert' : 'status', text: message }));
        }

        function clearPanel() { panel.textContent = ''; }

        function setBusy(on_) { buttons.forEach((b) => { b.disabled = on_; }); }

        /** The selected row as { node, path }, or null with a message shown. */
        function selection() {
            const node = treeApi.selected();
            if (!node) { say(t('Select a row first.'), true); return null; }
            const path = Edit.pathKeys(node);
            if (!path) { say(t('That row cannot be edited.'), true); return null; }
            return { node, path };
        }

        function field(label, control) {
            const id = 'tree-edit-' + Math.random().toString(36).slice(2, 8);
            control.setAttribute('id', id);
            return el('div', { class: 'tree-edit-field' }, el('label', { for: id, text: label }), control);
        }

        function typeSelect(types, current) {
            const select = el('select', { class: 'tb-input' });
            types.forEach((type) => {
                const option = el('option', { value: type, text: t(TYPE_NAMES[type]) });
                if (type === current) option.selected = true;
                select.append(option);
            });
            return select;
        }

        /** Shows the form for one kind of change; `build(values)` runs the pure edit and returns its result. */
        function openForm(title, fields, build) {
            clearPanel();
            const error = el('p', { class: 'tree-edit-msg', role: 'alert' });
            const form = el('form', { class: 'tree-edit-form', 'aria-label': title }, el('p', { class: 'tree-edit-title', text: title }), ...fields.nodes, error);
            const stage = el('button', { type: 'submit', class: 'tb-btn', text: t('Review change') });
            const cancel = button(t('Cancel'), () => { clearPanel(); treeApi.focus(); });
            form.append(el('div', { class: 'code-group' }, stage, cancel));
            on(form, 'submit', (event) => {
                event.preventDefault();
                const result = build(fields.read());
                if (!result.ok) { error.textContent = result.error; return; }
                showReview(title, result.text);
            });
            panel.append(form);
            fields.first.focus();
        }

        function valueFields(types, current, initial) {
            const type = typeSelect(types, current);
            const value = el('input', { class: 'tb-input', type: 'text', autocomplete: 'off', spellcheck: 'false', size: '30' });
            if (initial !== undefined) value.value = initial;
            const sync = () => { value.disabled = ['null', 'object', 'array'].includes(type.value); if (value.disabled) value.value = ''; };
            on(type, 'change', sync);
            sync();
            return { type, value, nodes: [field(t('Type'), type), field(t('Value'), value)], read: () => ({ type: type.value, value: value.value }) };
        }

        function editValue() {
            const sel = selection();
            if (!sel) return;
            if (sel.node.c !== null && (sel.node.t === 'object' || sel.node.t === 'array')) { say(t('Choose a text, number, boolean or null row. To change an object or array, add or delete rows inside it.'), true); return; }
            if (!SCALARS.includes(sel.node.t)) { say(t('That row cannot be edited.'), true); return; }
            if (sel.node.tr) { say(t('This value is long and is only partly shown. Edit it in Code mode.'), true); return; }
            const current = sel.node.t;
            const f = valueFields(SCALARS, current, current === 'string' || current === 'number' || current === 'boolean' ? sel.node.v : '');
            openForm(t('Edit value at {path}', { path: Edit.describePath(sel.path) }), { nodes: f.nodes, first: f.value.disabled ? f.type : f.value, read: f.read },
                (v) => Edit.setValue(getText(), getMode(), sel.path, v));
        }

        function addEntry() {
            const sel = selection();
            if (!sel) return;
            if (sel.node.t !== 'object' && sel.node.t !== 'array') { say(t('Select an object or an array to add to.'), true); return; }
            const isObject = sel.node.t === 'object';
            const f = valueFields(ADDABLE, 'string');
            const key = el('input', { class: 'tb-input', type: 'text', autocomplete: 'off', spellcheck: 'false', size: '30' });
            const nodes = isObject ? [field(t('Key'), key), ...f.nodes] : f.nodes;
            openForm(isObject ? t('Add a key to {path}', { path: Edit.describePath(sel.path) }) : t('Add an item to {path}', { path: Edit.describePath(sel.path) }),
                { nodes, first: isObject ? key : f.value, read: () => Object.assign(f.read(), { key: key.value }) },
                (v) => Edit.addEntry(getText(), getMode(), sel.path, isObject ? v.key : '', { type: v.type, value: v.value }));
        }

        function deleteEntry() {
            const sel = selection();
            if (!sel) return;
            if (sel.path.length === 0) { say(t('The whole document cannot be deleted.'), true); return; }
            const result = Edit.deleteEntry(getText(), getMode(), sel.path);
            if (!result.ok) { say(result.error, true); return; }
            showReview(t('Delete {path}', { path: Edit.describePath(sel.path) }), result.text);
        }

        function showReview(title, newText) {
            const before = getText();
            const diff = Edit.lineDiff(before, newText, {});
            pending = newText;
            setBusy(true);
            clearPanel();
            const lines = el('pre', { class: 'tree-edit-diff', tabindex: '0', role: 'region', 'aria-label': t('Lines that would change') });
            diff.lines.forEach((l) => lines.append(el('span', { class: 'tree-edit-line tree-edit-' + (l.kind === '+' ? 'add' : l.kind === '-' ? 'del' : 'ctx'), text: l.kind + ' ' + l.text + '\n' })));
            if (diff.truncated) lines.append(el('span', { class: 'tree-edit-line', text: t('...more lines not shown\n') }));
            const note = getMode() === 'json'
                ? t('Only the changed value is rewritten. The rest of the file stays exactly as it is. The change is applied to the open text; save the file to write it to disk.')
                : t('Only the changed value is rewritten. Comments, spacing and the other values stay exactly as they are. The change is applied to the open text; save the file to write it to disk.');
            const apply = button(t('Apply change'), () => {
                const text = pending;
                pending = null;
                setBusy(false);
                clearPanel();
                onApply(text);
            });
            const discard = button(t('Discard'), () => { pending = null; setBusy(false); clearPanel(); treeApi.focus(); });
            panel.append(el('div', { class: 'tree-edit-review', role: 'group', 'aria-label': t('Review change') },
                el('p', { class: 'tree-edit-title', text: title }),
                el('p', { class: 'tree-edit-summary', role: 'status', text: t('{removed} lines removed, {added} lines added.', { removed: diff.removed, added: diff.added }) }),
                lines, el('p', { class: 'tree-edit-note', text: note }), el('div', { class: 'code-group' }, apply, discard)));
            apply.focus();
        }

        /** Adds the edit tools above the tree inside `container` (after the tree was mounted there). */
        function mount(container, tree, supported) {
            destroy();
            treeApi = tree;
            panel = el('div', { class: 'tree-edit-panel' });
            if (!supported) {
                bar = el('p', { class: 'tree-edit-note', role: 'note', text: t('Editing values in the tree works for JSON, JSON with comments and JSON5. For other formats use Code mode, which keeps comments and layout.') });
                container.insertBefore(bar, container.firstChild);
                return;
            }
            const edit = button(t('Edit value'), editValue, { title: t('Change the value of the selected row') });
            const add = button(t('Add'), addEntry, { title: t('Add a key or an item inside the selected object or array') });
            const del = button(t('Delete'), deleteEntry, { title: t('Delete the selected row') });
            buttons = [edit, add, del];
            bar = el('div', { class: 'tree-bar tree-edit-bar', role: 'toolbar', 'aria-label': t('Edit tools') }, el('div', { class: 'code-group' }, edit, add, del));
            container.insertBefore(panel, container.firstChild);
            container.insertBefore(bar, container.firstChild);
        }

        function destroy() {
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            if (bar && bar.parentNode) bar.remove();
            if (panel && panel.parentNode) panel.remove();
            bar = null;
            panel = null;
            treeApi = null;
            pending = null;
            buttons = null;
        }

        return { mount, destroy };
    }

    return { create };
});
