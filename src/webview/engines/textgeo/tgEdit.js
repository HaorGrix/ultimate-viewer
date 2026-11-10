/* Text and geo editors, interface. An Edit button joins the toolbar for notebooks, diagrams, calendars, contacts, mail, feeds,
 * link shortcuts, G-code, font metrics and geo files; mesh files get the same button for the mesh tools. The panel is built from
 * what a logic module's view() describes (fields, entries, actions), applies one change at a time to the open text, keeps a
 * history for Undo and Reset, shows the lines that would change, and saves in place (text types) or as a new file (meshes).
 * Text is set with textContent, never as HTML. Loaded as a classic script (window.UVTextGeoEdit). */
(function (root, factory) {
    root.UVTextGeoEdit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PAGE = 20;
    const HISTORY = 50;
    const REQUIRED = ['UVTgKit', 'UVTextCodec', 'UVTgNotebook', 'UVTgCal', 'UVTgMail', 'UVTgFeed', 'UVTgGeo', 'UVTgCode', 'UVTgMesh'];

    function modules(win) {
        const map = Object.create(null);
        const add = (mod, exts) => exts.forEach((e) => { map[e] = mod; });
        add(win.UVTgNotebook, win.UVTgNotebook.EXTENSIONS);
        add(win.UVTgCal, win.UVTgCal.EXTENSIONS);
        add(win.UVTgMail, win.UVTgMail.EXTENSIONS);
        add(win.UVTgFeed, win.UVTgFeed.EXTENSIONS);
        add(win.UVTgGeo, win.UVTgGeo.EXTENSIONS);
        add(win.UVTgCode, win.UVTgCode.EXTENSIONS);
        return map;
    }

    let session = null;

    function detach() {
        if (!session) return;
        session.destroy();
        session = null;
    }

    /** Called by the shell after a file is drawn. Adds the Edit button when this file type has an editor and editing is on. */
    function attach(ctx) {
        detach();
        const win = typeof window !== 'undefined' ? window : null;
        if (!win || REQUIRED.some((name) => !win[name])) return;
        const { fileData } = ctx;
        const ext = String(fileData.originalExt || '').toLowerCase();
        const text = modules(win)[ext];
        const mesh = win.UVTgMesh.EXTENSIONS.includes(ext);
        if (!fileData.bytes || (!text && !mesh)) return;
        if (text && fileData.readOnly) return;
        if (mesh && !fileData.copyEditing) return;
        session = create(ctx, win, ext, text || null);
    }

    function create(ctx, win, ext, mod) {
        const doc = win.document;
        const Kit = win.UVTgKit;
        const Codec = win.UVTextCodec;
        const Mesh = win.UVTgMesh;
        const { fileData } = ctx;
        const t = (key, vars) => ctx.t(key, vars);
        let listeners = [];
        let open = false;
        let page = 0;
        let showDiff = false;
        let original = '';
        let current = '';
        let history = [];
        let format = null;
        let dirty = false;
        let notified = false;
        let message = '';
        let isError = false;
        let warnings = [];
        let meshState = null;
        let awaitingExport = false;
        let codeTimer = 0;
        let previewStamp = 0;
        const ui = {};

        const el = (tag, props, children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => { if (k === 'text') node.textContent = v; else if (k === 'class') node.className = v; else node.setAttribute(k, v); });
            (children || []).forEach((c) => node.append(c));
            return node;
        };
        const on = (node, type, fn) => { node.addEventListener(type, fn); listeners.push([node, type, fn]); };
        const button = (label, fn, extra) => { const b = el('button', Object.assign({ type: 'button', class: 'tb-btn', text: label }, extra || {})); on(b, 'click', fn); return b; };
        const say = (text, error) => { message = text; isError = Boolean(error); if (ui.status) { ui.status.textContent = text; ui.status.setAttribute('role', error ? 'alert' : 'status'); } };

        // ---- state ---------------------------------------------------------------------------------
        if (mod) {
            const info = Codec.detect(fileData.bytes);
            if (info.kind !== 'text') return { destroy() {}, dirty: () => false, save: async () => false };
            original = Codec.decode(fileData.bytes, info);
            current = original;
            format = { encoding: info.encoding, bom: info.bom, breaks: new Uint8Array(0), dominant: 0 };
        } else {
            try { meshState = { loaded: Mesh.load(ext, fileData.bytes), ops: [] }; meshState.base = meshState.loaded.tris; meshState.tris = meshState.base; } catch (error) {
                meshState = { error: error instanceof Kit.EditError ? error.message : String(error && error.message) };
            }
        }

        function push(next) {
            history.push(current);
            if (history.length > HISTORY) history.shift();
            current = next;
            dirty = current !== original;
            if (dirty && !notified) { notified = true; ctx.postMessage({ type: 'contentChanged' }); }
        }

        function run(op) {
            const result = mod.apply(current, ext, op);
            if (!result.ok) { say(t(result.error), true); render(); return false; }
            warnings = result.warnings || [];
            if (result.text !== current) push(result.text);
            say(warnings.length ? '' : t('Change made. Save to write it to the file.'));
            render();
            return true;
        }

        // ---- form rendering ------------------------------------------------------------------------
        function controlFor(f, onChange, idBase) {
            const id = 'tge-' + idBase;
            let control;
            if (f.kind === 'select') {
                control = el('select', { id });
                f.options.forEach((o) => { const opt = el('option', { value: o, text: t(o) }); if (o === f.value) opt.selected = true; control.append(opt); });
            } else if (f.kind === 'textarea') { control = el('textarea', { id, rows: '4', spellcheck: 'false' }); control.value = f.value; } else { control = el('input', { id, type: 'text', autocomplete: 'off', spellcheck: 'false' }); control.value = f.value; }
            if (f.readOnly) control.setAttribute('readonly', 'readonly');
            else on(control, 'change', () => onChange(control.value));
            const wrap = el('div', { class: 'tge-field' }, [el('label', { for: id, text: t(f.label) }), control]);
            if (f.hint) wrap.append(el('span', { class: 'tge-note', text: t(f.hint) }));
            return wrap;
        }

        function actionButtons(actions, item) {
            const row = el('div', { class: 'tge-row' });
            (actions || []).forEach((a, n) => {
                let input = null;
                if (a.arg) {
                    const id = 'tge-arg-' + (item === null ? 'g' : item) + '-' + n;
                    input = el('input', { id, type: 'text', autocomplete: 'off', 'aria-label': t(a.arg.label), value: a.arg.value });
                    row.append(el('label', { for: id, class: 'tge-note', text: t(a.arg.label) }), input);
                }
                row.append(button(t(a.label), () => run({ type: 'action', id: a.id, item, args: input ? { [a.arg.key]: input.value } : undefined })));
            });
            return row;
        }

        function renderForm(view) {
            const body = el('div', { class: 'tge-body' });
            view.notes.forEach((n) => body.append(el('p', { class: 'tge-note', text: t(n) })));
            view.global.forEach((f, i) => body.append(controlFor(f, (v) => run({ type: 'set', item: null, key: f.key, value: v }), 'g' + i)));
            if (view.actions.length) body.append(actionButtons(view.actions, null));
            const pages = Math.max(1, Math.ceil(view.items.length / PAGE));
            page = Math.min(page, pages - 1);
            view.items.slice(page * PAGE, page * PAGE + PAGE).forEach((item, k) => {
                const index = page * PAGE + k;
                const box = el('fieldset', { class: 'tge-item' }, [el('legend', { text: t(item.title.replace(/ \d+.*$/, '')) + item.title.replace(/^[^\d]*/, ' ') })]);
                item.fields.forEach((f, n) => box.append(controlFor(f, (v) => run({ type: 'set', item: index, key: f.key, value: v }), index + '-' + n)));
                const row = actionButtons(item.actions, index);
                if (view.canMove) { row.append(button(t('Move up'), () => run({ type: 'move', item: index, dir: -1 })), button(t('Move down'), () => run({ type: 'move', item: index, dir: 1 }))); }
                if (view.canAdd) row.append(button(t('Insert after'), () => run({ type: 'add', item: index })));
                if (view.canDelete) row.append(button(t('Delete'), () => run({ type: 'delete', item: index })));
                box.append(row);
                body.append(box);
            });
            if (view.truncated) body.append(el('p', { class: 'tge-note', text: t('Only the first {n} entries are shown.', { n: view.items.length }) }));
            const nav = el('div', { class: 'tge-row' });
            if (pages > 1) {
                const prev = button(t('Previous page'), () => { page--; render(); });
                const next = button(t('Next page'), () => { page++; render(); });
                prev.disabled = page === 0; next.disabled = page >= pages - 1;
                nav.append(prev, el('span', { class: 'tge-note', text: t('Page {page} of {pages}', { page: page + 1, pages }) }), next);
            }
            if (view.canAdd) nav.append(button(t(view.addLabel), () => { if (run({ type: 'add' })) page = Math.floor((view.total) / PAGE); render(); }));
            body.append(nav);
            return body;
        }

        // ---- code rendering ------------------------------------------------------------------------
        function diagnosticsList(items) {
            const list = el('ul', { class: 'tge-diag', 'aria-label': t('Problems found') });
            if (!items.length) list.append(el('li', { text: t('No problems found.') }));
            items.forEach((d) => list.append(el('li', { text: t('Line {line}: {message}', { line: d.line, message: t(d.message) }) })));
            return list;
        }

        function gutterText(value) { const n = value.split('\n').length; let s = ''; for (let i = 1; i <= n; i++) s += i + '\n'; return s; }

        async function drawPreview(value, target, diagHost) {
            const stamp = ++previewStamp;
            const mermaid = win.mermaid;
            if (!mermaid || !win.DOMPurify) { target.textContent = t('The preview is not available in this view.'); return; }
            try {
                mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', logLevel: 'fatal', suppressErrorRendering: true, htmlLabels: false, flowchart: { htmlLabels: false } });
                const result = await mermaid.render('tge-mermaid-' + stamp, value);
                if (stamp !== previewStamp) return;
                target.innerHTML = win.DOMPurify.sanitize(result.svg, { USE_PROFILES: { svg: true, svgFilters: true } });
                target.setAttribute('role', 'img');
                target.setAttribute('aria-label', t('Diagram preview'));
            } catch (error) {
                if (stamp !== previewStamp) return;
                const reason = String(error && error.message ? error.message : error);
                const m = /line (\d+)/i.exec(reason);
                target.textContent = t('The diagram could not be drawn.');
                diagHost.append(el('li', { text: (m ? t('Line {line}: {message}', { line: m[1], message: reason.split('\n')[0] }) : reason.split('\n')[0]) }));
            }
        }

        function renderCode(view) {
            const wrap = el('div', { class: 'tge-code' });
            view.notes.forEach((n) => wrap.append(el('p', { class: 'tge-note', text: t(n) })));
            const gutter = el('pre', { class: 'tge-gutter', 'aria-hidden': 'true', text: gutterText(current) });
            const area = el('textarea', { id: 'tge-code', spellcheck: 'false', 'aria-label': t('Source text'), wrap: 'off' });
            area.value = current;
            on(area, 'scroll', () => { gutter.scrollTop = area.scrollTop; });
            const diag = el('div', {});
            const preview = view.preview ? el('div', { class: 'tge-preview', id: 'tge-preview' }) : null;
            const refresh = async (value) => {
                const result = mod.view(value, ext);
                diag.textContent = '';
                const list = diagnosticsList(result.ok ? result.diagnostics : [{ line: 1, message: result.error }]);
                diag.append(list);
                if (preview) await drawPreview(value, preview, list);
            };
            on(area, 'input', () => {
                gutter.textContent = gutterText(area.value);
                win.clearTimeout(codeTimer);
                codeTimer = win.setTimeout(() => {
                    const result = mod.apply(current, ext, { type: 'text', value: area.value });
                    if (!result.ok) { say(t(result.error), true); return; }
                    if (result.text !== current) push(result.text);
                    updateButtons();
                    void refresh(current);
                    say('');
                }, 150);
            });
            const wrapBox = el('div', { class: 'tge-code-wrap' }, [gutter, area]);
            wrap.append(preview ? el('div', { class: 'tge-code-split' }, [wrapBox, preview]) : wrapBox, diag);
            void refresh(current);
            return wrap;
        }

        // ---- mesh rendering ------------------------------------------------------------------------
        function renderMesh() {
            const body = el('div', { class: 'tge-body' });
            if (meshState.error) { body.append(el('p', { class: 'tge-status', role: 'alert', text: t(meshState.error) })); return body; }
            const s = Mesh.stats(meshState.tris);
            const fmt = (n) => String(Number(n.toFixed(6)));
            body.append(el('p', { class: 'tge-note', text: t('Saved as a new file. The original is not changed. Colours, materials and texture coordinates are not kept.') }));
            body.append(el('p', { class: 'tge-status', id: 'tge-mesh-stats', text: t('{triangles} triangles, {vertices} vertices, {duplicates} duplicate vertices. Size {x} x {y} x {z}.', { triangles: s.triangles, vertices: s.vertices, duplicates: s.duplicates, x: fmt(s.size[0]), y: fmt(s.size[1]), z: fmt(s.size[2]) }) }));
            const num = (id, label, value) => { const i = el('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', value }); return { i, node: el('div', { class: 'tge-field' }, [el('label', { for: id, text: t(label) }), i]) }; };
            const runMesh = (op) => {
                try {
                    const r = Mesh.apply(meshState.tris, op);
                    history.push(meshState.tris);
                    if (history.length > HISTORY) history.shift();
                    meshState.tris = r.tris; meshState.ops.push(op.type);
                    dirty = true;
                    if (!notified) notified = true;
                    warnings = r.warnings; say(t('Change made.'));
                } catch (error) { if (!(error instanceof Kit.EditError)) throw error; say(t(error.message), true); }
                render();
            };
            const sx = num('tge-sx', 'Scale X', '1'); const sy = num('tge-sy', 'Scale Y', '1'); const sz = num('tge-sz', 'Scale Z', '1');
            const uni = el('input', { id: 'tge-uniform', type: 'checkbox' });
            uni.checked = true;
            const uniLabel = el('label', { for: 'tge-uniform', text: t('Uniform (use X for all axes)') });
            body.append(el('fieldset', { class: 'tge-item' }, [el('legend', { text: t('Scale') }), sx.node, sy.node, sz.node, el('div', { class: 'tge-row' }, [uni, uniLabel]),
                button(t('Apply scale'), () => runMesh({ type: 'scale', x: sx.i.value, y: uni.checked ? sx.i.value : sy.i.value, z: uni.checked ? sx.i.value : sz.i.value }), { id: 'tge-apply-scale' })]));
            const rot = el('fieldset', { class: 'tge-item' }, [el('legend', { text: t('Rotate in 90 degree steps') })]);
            const rotRow = el('div', { class: 'tge-row' });
            ['x', 'y', 'z'].forEach((axis) => { rotRow.append(button(t('Rotate {axis} +90', { axis: axis.toUpperCase() }), () => runMesh({ type: 'rotate', axis, steps: 1 })), button(t('Rotate {axis} -90', { axis: axis.toUpperCase() }), () => runMesh({ type: 'rotate', axis, steps: -1 }))); });
            rot.append(rotRow);
            body.append(rot);
            const tx = num('tge-tx', 'Move X', '0'); const ty = num('tge-ty', 'Move Y', '0'); const tz = num('tge-tz', 'Move Z', '0');
            body.append(el('fieldset', { class: 'tge-item' }, [el('legend', { text: t('Move') }), tx.node, ty.node, tz.node, button(t('Apply move'), () => runMesh({ type: 'translate', x: tx.i.value, y: ty.i.value, z: tz.i.value }), { id: 'tge-apply-move' })]));
            const tol = num('tge-weld', 'Weld tolerance (0 keeps shape, only counts)', '0');
            body.append(el('fieldset', { class: 'tge-item' }, [el('legend', { text: t('Other tools') }), el('div', { class: 'tge-row' }, [button(t('Centre on origin'), () => runMesh({ type: 'center' }), { id: 'tge-center' }), button(t('Flip normals'), () => runMesh({ type: 'flip' }), { id: 'tge-flip' })]), tol.node,
                button(t('Weld vertices'), () => runMesh({ type: 'weld', tolerance: tol.i.value }), { id: 'tge-weld-go' })]));
            return body;
        }

        // ---- panel ---------------------------------------------------------------------------------
        function updateButtons() {
            if (!ui.save) return;
            ui.save.disabled = !dirty;
            ui.undo.disabled = history.length === 0;
            ui.reset.disabled = !dirty;
            ui.diff.disabled = !mod || !dirty;
            ui.title.textContent = dirty ? t('Edit (unsaved changes)') : t('Edit');
        }

        function diffBlock() {
            const Edit = win.UVTreeEditFormats;
            const pre = el('pre', { class: 'tge-diff', tabindex: '0', role: 'region', 'aria-label': t('Lines that would change') });
            if (!Edit || !Edit.lineDiff) { pre.textContent = t('The line preview is not available.'); return pre; }
            const d = Edit.lineDiff(original, current, {});
            pre.append(el('span', { text: t('{removed} lines removed, {added} lines added.', { removed: d.removed, added: d.added }) + '\n' }));
            d.lines.forEach((l) => pre.append(el('span', { class: l.kind === '+' ? 'tge-add' : l.kind === '-' ? 'tge-del' : '', text: l.kind + ' ' + l.text + '\n' })));
            if (d.truncated) pre.append(el('span', { text: t('...more lines not shown') + '\n' }));
            return pre;
        }

        function render() {
            if (!open) return;
            ui.content.textContent = '';
            if (mod) {
                const view = mod.view(current, ext);
                if (!view.ok) ui.content.append(el('p', { class: 'tge-status', role: 'alert', text: t(view.error) }));
                else ui.content.append(view.kind === 'code' ? renderCode(view) : renderForm(view));
            } else ui.content.append(renderMesh());
            warnings.forEach((w) => ui.content.append(el('p', { class: 'tge-note tge-warn', role: 'note', text: t(w) })));
            if (showDiff && mod) ui.content.append(diffBlock());
            ui.status.textContent = message;
            ui.status.setAttribute('role', isError ? 'alert' : 'status');
            if (!mod) { ui.diff.classList.add('hidden'); ui.formatBox.classList.remove('hidden'); }
            updateButtons();
        }

        function undo() {
            if (!history.length) return;
            if (mod) { current = history.pop(); dirty = current !== original; } else { meshState.tris = history.pop(); dirty = history.length > 0 || meshState.tris !== meshState.base; }
            warnings = []; say(t('Undone.'));
            render();
        }
        function reset() {
            history = []; warnings = []; dirty = false;
            if (mod) current = original; else { meshState.tris = meshState.base; meshState.ops = []; }
            say(t('Everything was reset to the file as opened.'));
            render();
        }

        async function save() {
            if (!dirty) return false;
            if (mod) {
                const bytes = Codec.encode(current, format);
                ctx.postSave(bytes);
                fileData.bytes = bytes;
                original = current;
                history = []; dirty = false; notified = false;
                say(t('Saved.'));
                render();
                return true;
            }
            try {
                const out = Mesh.write(meshState.tris, ui.format.value);
                const base = String(fileData.name || 'model').replace(/\.[^.]*$/, '');
                const buffer = out.data.buffer.slice(out.data.byteOffset, out.data.byteOffset + out.data.byteLength);
                awaitingExport = true;
                ctx.postMessage({ type: 'exportFile', name: base + '-edited.' + out.ext, format: ui.format.value === 'stl-ascii' ? 'stl' : ui.format.value, data: buffer }, [buffer]);
                say(t('Choose where to save the new file...'));
            } catch (error) { if (!(error instanceof Kit.EditError)) throw error; say(t(error.message), true); }
            return true;
        }

        function build() {
            ui.title = el('h2', { class: 'tge-title', text: t('Edit') });
            ui.undo = button(t('Undo'), undo, { id: 'tge-undo' });
            ui.reset = button(t('Reset'), reset, { id: 'tge-reset' });
            ui.diff = button(t('Preview changes'), () => { showDiff = !showDiff; ui.diff.setAttribute('aria-pressed', String(showDiff)); render(); }, { id: 'tge-diff', 'aria-pressed': 'false' });
            ui.save = button(mod ? t('Save') : t('Save as new file'), () => void save(), { id: 'tge-save' });
            ui.save.classList.add('tb-primary');
            ui.format = el('select', { id: 'tge-format', 'aria-label': t('File format') });
            Mesh.FORMATS.forEach((f) => ui.format.append(el('option', { value: f.format, text: f.label })));
            ui.formatBox = el('span', { class: 'hidden' }, [ui.format]);
            ui.close = button(t('Close'), () => toggle(false), { id: 'tge-close' });
            ui.status = el('p', { class: 'tge-status', id: 'tge-status', role: 'status' });
            ui.content = el('div', { class: 'tge-content' });
            ui.panel = el('section', { id: 'tge-panel', class: 'tge hidden', role: 'region', 'aria-label': t('Editor') }, [
                el('div', { class: 'tge-bar' }, [ui.title, ui.undo, ui.reset, ui.diff, ui.formatBox, ui.save, ui.close]), ui.status, ui.content]);
            (doc.getElementById('app-container') || doc.body).append(ui.panel);
            ui.toggle.setAttribute('aria-controls', 'tge-panel');
        }

        function toggle(force) {
            open = force === undefined ? !open : force;
            if (open && !ui.panel) build();
            ui.panel.classList.toggle('hidden', !open);
            ui.toggle.setAttribute('aria-pressed', String(open));
            if (open) { render(); ui.close.focus(); } else ui.toggle.focus();
        }

        ui.toggle = el('button', { id: 'tge-toggle', type: 'button', class: 'tb-btn', 'aria-pressed': 'false', text: t('Edit') });
        on(ui.toggle, 'click', () => toggle());
        const bar = doc.getElementById('toolbar-actions');
        if (bar) bar.insertBefore(ui.toggle, bar.firstChild);

        function onHostMessage(event) {
            const data = event && event.data;
            if (!data || data.type !== 'exported' || !awaitingExport) return;
            awaitingExport = false;
            say(data.ok === false ? t('The file was not saved.') : t('Saved the new file.'));
        }
        on(win, 'message', onHostMessage);

        function destroy() {
            win.clearTimeout(codeTimer);
            previewStamp++;
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            if (ui.toggle && ui.toggle.parentNode) ui.toggle.remove();
            if (ui.panel && ui.panel.parentNode) ui.panel.remove();
        }

        return { destroy, dirty: () => Boolean(mod) && dirty, save };
    }

    /** True when an edit session holds unsaved text changes that the shell's own Save must write. */
    function dirty() { return Boolean(session && session.dirty()); }
    async function save() { return session ? session.save() : false; }

    return { attach, detach, dirty, save };
});
