/* Viewer for machine-learning files (npy, npz, safetensors, gguf, onnx, tflite, mlmodel, pickle family, PyTorch). The
 * readers in mlDetect.js return a plain display model; this file only draws it: a title, notices (a security warning
 * for pickles), a summary list and tables with an optional filter. All file text is inserted as text, never as markup.
 * Classic script (window.UVMlView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVMlView = factory();
        if (root.UVRegistry) root.UVMlView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['npy', 'npz', 'safetensors', 'gguf', 'onnx', 'tflite', 'mlmodel', 'pkl', 'pickle', 'joblib', 'pth', 'pt', 'ckpt'];
    let sectionCounter = 0;

    /** Inflates raw deflate data through the browser, returning at most maxOut bytes (null when the browser cannot). */
    function makeInflate(win) {
        if (typeof win.DecompressionStream !== 'function') return null;
        return async (bytes, maxOut) => {
            const stream = new win.DecompressionStream('deflate-raw');
            const writer = stream.writable.getWriter();
            writer.write(bytes).catch(() => {});
            writer.close().catch(() => {});
            const reader = stream.readable.getReader();
            const chunks = [];
            let total = 0;
            try {
                while (total < maxOut) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    total += value.length;
                }
            } catch (error) {
                if (!total) throw error;
            } finally {
                reader.cancel().catch(() => {});
            }
            const out = new Uint8Array(Math.min(total, maxOut));
            let at = 0;
            for (const c of chunks) {
                const part = c.subarray(0, out.length - at);
                out.set(part, at);
                at += part.length;
                if (at >= out.length) break;
            }
            return out;
        };
    }

    function createMlView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('ml-root');
        let listeners = [];
        let epoch = 0;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k.startsWith('on')) { node.addEventListener(k.slice(2), v); listeners.push([node, k.slice(2), v]); } else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };

        function destroy() {
            epoch++;
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            const r = rootEl();
            if (r) r.textContent = '';
        }

        function notice(w) {
            const critical = w.level === 'critical';
            return el('p', { class: 'ml-notice ml-notice-' + w.level, role: critical ? 'alert' : 'note', text: t(w.text) });
        }

        function table(section, id) {
            const wrap = el('div', { class: 'ml-tablewrap', tabindex: '0', role: 'region', 'aria-label': t(section.title) });
            const tbl = el('table', { class: 'ml-table' });
            const head = el('tr');
            section.columns.forEach((c) => head.append(el('th', { scope: 'col', text: t(c) })));
            tbl.append(el('thead', {}, head));
            const body = el('tbody');
            const rows = section.rows.map((r) => {
                const tr = el('tr');
                r.forEach((cell) => tr.append(el('td', { text: String(cell) })));
                body.append(tr);
                return { tr, text: r.join(' ').toLowerCase() };
            });
            tbl.append(body);
            wrap.append(tbl);
            if (!section.filter || section.rows.length < 12) return [wrap];
            const status = el('p', { class: 'ml-count', role: 'status', id: id + '-count', text: t('{shown} of {total} rows', { shown: rows.length, total: rows.length }) });
            const input = el('input', {
                type: 'search', class: 'ml-filter', id: id + '-filter', 'aria-label': t('Filter {title}', { title: t(section.title) }), placeholder: t('Filter'),
                oninput: () => {
                    const q = input.value.trim().toLowerCase();
                    let shown = 0;
                    rows.forEach((r) => {
                        const on = !q || r.text.includes(q);
                        r.tr.hidden = !on;
                        if (on) shown++;
                    });
                    status.textContent = t('{shown} of {total} rows', { shown, total: rows.length });
                },
            });
            return [el('div', { class: 'ml-filterbar' }, input, status), wrap];
        }

        function draw(model) {
            const container = rootEl();
            const fileName = ctx.fileData.name || '';
            const head = el('header', { class: 'ml-head' }, el('h2', { class: 'ml-title', text: t(model.format) }), el('p', { class: 'ml-file', text: fileName }));
            container.append(head);
            const notices = el('div', { class: 'ml-notices' });
            model.warnings.slice().sort((a, b) => ['critical', 'warn', 'info'].indexOf(a.level) - ['critical', 'warn', 'info'].indexOf(b.level)).forEach((w) => notices.append(notice(w)));
            container.append(notices);

            const summaryId = 'ml-h-' + ++sectionCounter;
            const summary = el('div', { role: 'group', 'aria-labelledby': summaryId }, el('h3', { id: summaryId, text: t('Summary') }));
            const dl = el('dl', { class: 'ml-dl' });
            model.summary.forEach(([k, v]) => dl.append(el('dt', { text: t(k) }), el('dd', { text: v })));
            summary.append(dl);
            container.append(summary);

            model.sections.forEach((section) => {
                const id = 'ml-h-' + ++sectionCounter;
                const node = el('div', { role: 'group', 'aria-labelledby': id }, el('h3', { id, text: t(section.title) }));
                if (section.note) node.append(el('p', { class: 'ml-note', text: t(section.note) }));
                if (section.pre) node.append(el('pre', { class: 'ml-pre', tabindex: '0', 'aria-label': t(section.title), text: section.pre }));
                if (section.columns.length && section.rows.length) table(section, id).forEach((n) => node.append(n));
                else if (section.columns.length) node.append(el('p', { class: 'ml-note', text: t('Nothing to list.') }));
                container.append(node);
            });
        }

        async function render() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            win.UVSkew.need(win, ['UVMlDetect', 'UVMlBytes']);
            const mine = epoch;
            let model;
            try {
                model = await win.UVMlDetect.analyze(ctx.fileData.ext, bytes, makeInflate(win));
            } catch (error) {
                const message = error && error.message ? error.message : String(error);
                throw new Error(t('This file could not be read as a machine-learning file: {reason}', { reason: message.slice(0, 300) }), { cause: error });
            }
            if (mine !== epoch) return;
            ctx.showPane('ml-viewer');
            draw(model);
        }

        return { render, destroy };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createMlView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'ml',
            extensions: EXTENSIONS,
            kinds: ['ml'],
            claims: { extensions: EXTENSIONS, overKinds: ['binary', 'text', 'json', 'zip', 'gzip', 'xz', 'bzip2', 'zstd'] },
            paneId: 'ml-viewer',
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
        });
    }

    return { createMlView, makeInflate, registerWith, EXTENSIONS };
});
