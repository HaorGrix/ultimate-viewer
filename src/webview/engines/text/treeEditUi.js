/* Tree editing, interface: Edit value, Add and Delete for the selected row of a JSON, YAML, TOML, XML, property list, INI, .env or
 * .properties tree. A change is built by treeEditFormats.js and held back: the person sees the lines that would change and the plain statement of what is kept, then
 * applies or discards it. One change at a time, so a row never points at a place an earlier change moved. Applying updates the
 * open text and marks the file changed; it is written only when the person saves. Text is set with textContent, never as HTML.
 * Loaded as a classic script (window.UVTreeEditUi). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTreeEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const TYPE_NAMES = { string: 'text', number: 'number', boolean: 'boolean', null: 'null', object: 'object', array: 'array', datetime: 'date and time', element: 'element', attribute: 'attribute', text: 'text content' };

    /**
     * @param {Window} win the page's global object
     * @param {{t: Function, Edit: object, getText: () => string, getMode: () => string, onApply: (text: string) => void}} deps
     *   translation, the treeEditFormats.js module, the open text, the format of the open text ('json', 'yaml', 'xml', ...) and the apply callback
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
            const path = Edit.pathOf(getMode(), node);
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
                showReview(title, result);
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
            const info = Edit.rowInfo(getMode(), sel.node);
            if (info.setTypes.length === 0) { say(t(info.setMessage), true); return; }
            const current = info.setTypes.includes(sel.node.t) ? sel.node.t : info.setTypes[0];
            const initial = ['null', 'object', 'array'].includes(current) || sel.node.v === '(empty)' ? '' : sel.node.v;
            const f = valueFields(info.setTypes, current, initial);
            openForm(t('Edit value at {path}', { path: Edit.describe(getMode(), sel.node, sel.path) }), { nodes: f.nodes, first: f.value.disabled ? f.type : f.value, read: f.read },
                (v) => Edit.setValue(getText(), getMode(), sel.path, v));
        }

        function addEntry() {
            const sel = selection();
            if (!sel) return;
            const kind = getMode();
            const info = Edit.rowInfo(kind, sel.node);
            if (info.addTypes.length === 0) { say(t(info.addMessage), true); return; }
            const f = valueFields(info.addTypes, info.addTypes[0]);
            const key = el('input', { class: 'tb-input', type: 'text', autocomplete: 'off', spellcheck: 'false', size: '30' });
            const keyed = info.addTypes.some((type) => Edit.needsKey(kind, sel.node, type));
            const syncKey = () => { key.disabled = !Edit.needsKey(kind, sel.node, f.type.value); if (key.disabled) key.value = ''; };
            on(f.type, 'change', syncKey);
            syncKey();
            const place = Edit.describe(kind, sel.node, sel.path);
            const title = kind === 'xml' ? t('Add to {path}', { path: place }) : keyed ? t('Add a key to {path}', { path: place }) : t('Add an item to {path}', { path: place });
            openForm(title, { nodes: keyed ? [field(t('Key'), key), ...f.nodes] : f.nodes, first: keyed && !key.disabled ? key : f.value, read: () => Object.assign(f.read(), { key: key.value }) },
                (v) => Edit.addEntry(getText(), kind, sel.path, Edit.needsKey(kind, sel.node, v.type) ? v.key : '', { type: v.type, value: v.value }));
        }

        function deleteEntry() {
            const sel = selection();
            if (!sel) return;
            if (sel.path.length === 0 || !Edit.rowInfo(getMode(), sel.node).canDelete) { say(t('The whole document cannot be deleted.'), true); return; }
            const result = Edit.deleteEntry(getText(), getMode(), sel.path);
            if (!result.ok) { say(result.error, true); return; }
            showReview(t('Delete {path}', { path: Edit.describe(getMode(), sel.node, sel.path) }), result);
        }

        function showReview(title, change) {
            const before = getText();
            const diff = Edit.lineDiff(before, change.text, {});
            pending = change.text;
            setBusy(true);
            clearPanel();
            const lines = el('pre', { class: 'tree-edit-diff', tabindex: '0', role: 'region', 'aria-label': t('Lines that would change') });
            diff.lines.forEach((l) => lines.append(el('span', { class: 'tree-edit-line tree-edit-' + (l.kind === '+' ? 'add' : l.kind === '-' ? 'del' : 'ctx'), text: l.kind + ' ' + l.text + '\n' })));
            if (diff.truncated) lines.append(el('span', { class: 'tree-edit-line', text: t('...more lines not shown\n') }));
            const note = t(Edit.note(getMode()));
            const warnings = (change.warnings || []).map((w) => el('p', { class: 'tree-edit-note tree-edit-warn', role: 'note', text: t(w) }));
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
                lines, ...warnings, el('p', { class: 'tree-edit-note', text: note }), el('div', { class: 'code-group' }, apply, discard)));
            apply.focus();
        }

        /** Adds the edit tools above the tree inside `container` (after the tree was mounted there). */
        function mount(container, tree) {
            destroy();
            treeApi = tree;
            panel = el('div', { class: 'tree-edit-panel' });
            const edit = button(t('Edit value'), editValue, { title: t('Change the value of the selected row') });
            const add = button(t('Add'), addEntry, { title: t('Add a key or an item inside the selected object or array') });
            const del = button(t('Delete'), deleteEntry, { title: t('Delete the selected row') });
            buttons = [edit, add, del];
            bar = el('div', { class: 'tree-edit-bar', role: 'toolbar', 'aria-label': t('Edit tools') }, el('div', { class: 'code-group' }, edit, add, del));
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
