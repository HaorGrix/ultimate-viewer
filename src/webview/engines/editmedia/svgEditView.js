/* SVG editor: the source on one side and a live preview on the other. The preview is the file drawn through an image element
 * made from a blob, the same way the plain image viewer draws it, so scripts, event handlers and outside links never run. The
 * page policy blocks them as well. Save writes the file in place with its own encoding, byte order mark and line breaks, like
 * other text types. Only offered when editing is allowed and the file is text of a size the editor handles; otherwise the plain
 * image viewer opens. Loaded as a classic script (window.UVSvgEditView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVSvgEditView = factory();
        if (root.UVRegistry) root.UVSvgEditView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DEBOUNCE_MS = 200;
    const REQUIRED = ['UVSvgEdit', 'UVTextCodec'];

    function createSvgEditView(ctx, win) {
        win.UVSkew.need(win, REQUIRED);
        const Core = win.UVSvgEdit;
        const Codec = win.UVTextCodec;
        const doc = win.document;
        const t = ctx.t;
        let url = null;
        let timer = null;
        let state = null;
        let nodes = null;

        const el = (tag, props, children) => {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        };

        function destroy() {
            if (timer) win.clearTimeout(timer);
            timer = null;
            if (url) win.URL.revokeObjectURL(url);
            url = null;
            const rootEl = doc.getElementById('svgedit-root');
            if (rootEl) rootEl.textContent = '';
            state = null;
            nodes = null;
        }

        function wellFormed(text) {
            const parsed = new win.DOMParser().parseFromString(text, 'image/svg+xml');
            const bad = parsed.getElementsByTagName('parsererror')[0];
            return bad ? String(bad.textContent || '').trim().split('\n')[0].slice(0, 240) : '';
        }

        function update() {
            const text = nodes.source.value;
            const problem = wellFormed(text);
            const found = Core.notes(Core.inspect(text)).map((n) => t(n));
            nodes.status.textContent = (problem ? t('The SVG has an error: {reason}', { reason: problem }) : t('The SVG is well formed.')) + (found.length ? ' ' + found.join(' ') : '');
            if (url) win.URL.revokeObjectURL(url);
            url = win.URL.createObjectURL(new win.Blob([text], { type: 'image/svg+xml' }));
            nodes.image.src = url;
            nodes.dirty.textContent = text === state.saved ? t('No changes') : t('Unsaved changes');
        }
        const schedule = () => {
            if (timer) win.clearTimeout(timer);
            timer = win.setTimeout(update, DEBOUNCE_MS);
        };

        async function render() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const info = Codec.detect(bytes);
            if (info.kind !== 'text') throw new Error(info.note);
            const split = Codec.splitBreaks(Codec.decode(bytes, info));
            state = { format: { encoding: info.encoding, bom: info.bom, lossy: info.lossy, breaks: split.breaks, dominant: split.dominant }, original: split.text, saved: split.text };
            ctx.showPane('svgedit-viewer');
            const source = el('textarea', { id: 'svgedit-source', className: 'svgedit-source', value: split.text, spellcheck: false, wrap: 'off' });
            source.setAttribute('aria-label', t('SVG source'));
            const image = el('img', { id: 'svgedit-image', alt: t('Preview of the SVG') });
            const status = el('p', { id: 'svgedit-status', className: 'svgedit-status' });
            status.setAttribute('role', 'status');
            const dirty = el('span', { id: 'svgedit-dirty', className: 'svgedit-note' });
            const reset = el('button', { type: 'button', id: 'svgedit-reset', className: 'tb-btn', textContent: t('Reset') });
            reset.addEventListener('click', () => { source.value = state.original; update(); });
            nodes = { source, image, status, dirty };
            const sourceBox = el('div', { className: 'svgedit-pane' }, [el('label', { htmlFor: 'svgedit-source', textContent: t('Source') }), source]);
            const previewBox = el('div', { className: 'svgedit-pane' }, [el('span', { textContent: t('Preview') }), el('div', { className: 'svgedit-preview' }, [image])]);
            const root = doc.getElementById('svgedit-root');
            root.append(el('div', { className: 'svgedit' }, [
                el('p', { className: 'svgedit-note', textContent: t('The preview is drawn like a picture: scripts, event handlers and links to other files are never run or loaded. Save writes this file.') }),
                el('div', { className: 'svgedit-panes' }, [sourceBox, previewBox]),
                el('div', { className: 'svgedit-bar' }, [reset, dirty]), status,
            ]));
            source.addEventListener('input', schedule);
            update();
        }

        function save() {
            if (!nodes) return;
            const text = nodes.source.value;
            if (text === state.saved) { ctx.postSave(ctx.fileData.bytes); return; }
            const bytes = Codec.encode(text, state.format);
            ctx.postSave(bytes);
            ctx.fileData.bytes = bytes;
            state.saved = text;
            nodes.dirty.textContent = t('No changes');
            nodes.status.textContent = t('Saved the SVG file.');
        }

        return { render, destroy, save };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createSvgEditView(ctx, getWin());
            return view;
        };
        /** Ours only for an editable SVG that is plain text and small enough; everything else keeps the image viewer. */
        const claim = (ctx) => {
            const win = getWin();
            const data = ctx.fileData;
            if (String(data.ext).toLowerCase() !== 'svg' || data.readOnly || data.decrypted || !data.bytes || !win.UVSvgEdit || !win.UVTextCodec) return null;
            if (data.bytes.length > win.UVSvgEdit.MAX_CHARS) return null;
            const info = win.UVTextCodec.detect(data.bytes);
            return info.kind === 'text' && win.UVSvgEdit.looksLikeSvg(win.UVTextCodec.decode(data.bytes, info)) ? 'svgedit' : null;
        };
        registry.register({
            id: 'svgedit',
            extensions: [],
            kinds: ['svgedit'],
            paneId: 'svgedit-viewer',
            toolbar: ['save'],
            claim,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            save: (ctx) => get(ctx).save(ctx),
            destroy: () => view && view.destroy(),
        });
    }

    return { createSvgEditView, registerWith };
});
