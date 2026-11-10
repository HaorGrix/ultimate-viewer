/* Metadata editor panel for audio files (tags and cover picture) and pictures (JPEG EXIF, PNG text chunks, WebP EXIF and XMP).
 * Opt-in through the allowEditing setting (the host sets fileData.copyEditing). The original is never changed: the edited copy
 * goes through the export dialog after a confirmation that lists every change. The byte level work is in audioTagCore.js,
 * exifCore.js, pngTextCore.js and webpMetaCore.js. Loaded as a classic script (window.UVMetaEditUi). */
(function (root, factory) {
    root.UVMetaEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_BYTES = 256 * 1024 * 1024;
    const REQUIRED = ['UVTagsBytes', 'UVAudioTags', 'UVExifCore', 'UVPngText', 'UVWebpMeta'];
    const IMAGE_KIND = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp' };
    const COVER_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

    function create(ctx, win) {
        if (REQUIRED.some((name) => !win[name])) return null;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        const A = win.UVAudioTags;
        const ui = {};
        let built = false;
        let open = false;
        let epoch = 0;
        let awaiting = false;
        let form = null;
        let urls = [];
        let seq = 0;

        const el = (tag, props, children) => {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        };
        const kindOf = () => {
            const ext = String(fileData.ext).toLowerCase();
            if (A.EXTENSIONS.includes(ext)) return 'audio';
            return IMAGE_KIND[ext] || null;
        };
        const say = (text) => { ui.status.textContent = text; };
        const failure = (error) => say(error && error.name === 'TagError' ? t(error.message) : t('The metadata could not be handled: {reason}', { reason: error && error.message ? error.message : String(error) }));
        const blobUrl = (bytes, type) => { const u = win.URL.createObjectURL(new win.Blob([bytes], { type })); urls.push(u); return u; };
        function releaseUrls() { for (const u of urls.splice(0)) win.URL.revokeObjectURL(u); }
        function field(id, label, input) {
            input.id = id;
            return el('div', { className: 'meta-field' }, [el('label', { htmlFor: id, textContent: label }), input]);
        }
        const checkbox = (id, label, onChange) => {
            const input = el('input', { type: 'checkbox', id });
            input.addEventListener('change', () => onChange(input.checked));
            return { input, node: el('label', { className: 'meta-check', htmlFor: id }, [input, el('span', { textContent: label })]) };
        };
        const button = (label, id, primary) => el('button', { type: 'button', id, className: 'tb-btn' + (primary ? ' tb-primary' : ''), textContent: label });

        async function loadBytes() {
            if (fileData.bytes) return fileData.bytes;
            if (!fileData.resourceUri) throw new Error(t('The file content is not available.'));
            const response = await win.fetch(fileData.resourceUri);
            if (!response.ok) throw new Error(t('The file could not be read ({status}).', { status: String(response.status) }));
            const length = Number(response.headers.get('content-length') || 0);
            if (length > MAX_BYTES) throw new Error(t('The file is larger than 256 MB, which is the most this editor rewrites.'));
            const buffer = await response.arrayBuffer();
            if (buffer.byteLength > MAX_BYTES) throw new Error(t('The file is larger than 256 MB, which is the most this editor rewrites.'));
            return new win.Uint8Array(buffer);
        }

        // ---- audio form -------------------------------------------------------------------------
        function audioForm(bytes) {
            const ext = String(fileData.ext).toLowerCase();
            const info = A.read(ext, bytes);
            const inputs = {};
            const wrap = el('div', { className: 'meta-grid' });
            for (const name of info.capabilities.fields) {
                const input = name === 'comment' ? el('textarea', { rows: 2 }) : el('input', { type: 'text', autocomplete: 'off', spellcheck: false });
                input.value = info.tags[name];
                inputs[name] = input;
                wrap.append(field('meta-' + name, t(A.FIELD_LABELS[name]), input));
            }
            let picture; // undefined keep, null remove, { mime, data } replace
            const cover = el('div', { className: 'meta-cover' });
            const coverImg = el('img', { alt: t('Cover picture'), className: 'meta-cover-img hidden' });
            const coverNote = el('p', { className: 'meta-note' });
            const showCover = () => {
                const shown = picture === undefined ? info.picture : picture;
                if (shown) { coverImg.src = blobUrl(shown.data, shown.mime); coverImg.classList.remove('hidden'); coverNote.textContent = picture === undefined ? t('Cover picture in the file ({type}, {size} bytes).', { type: shown.mime, size: String(shown.data.length) }) : t('New cover picture ({type}, {size} bytes).', { type: shown.mime, size: String(shown.data.length) }); }
                else { coverImg.removeAttribute('src'); coverImg.classList.add('hidden'); coverNote.textContent = picture === null ? t('The cover picture will be removed.') : t('The file has no cover picture.'); }
            };
            if (info.capabilities.picture) {
                const pick = el('input', { type: 'file', accept: COVER_TYPES.join(','), className: 'hidden', id: 'meta-cover-file' });
                pick.setAttribute('aria-label', t('Choose a cover picture'));
                const replace = button(t('Replace cover'), 'meta-cover-replace');
                const remove = button(t('Remove cover'), 'meta-cover-remove');
                replace.addEventListener('click', () => pick.click());
                remove.addEventListener('click', () => { picture = null; showCover(); });
                pick.addEventListener('change', async () => {
                    const file = pick.files && pick.files[0];
                    pick.value = '';
                    if (!file) return;
                    if (!COVER_TYPES.includes(file.type)) { say(t('The cover must be a JPEG, PNG, GIF or WebP image.')); return; }
                    if (file.size > 16 * 1024 * 1024) { say(t('The cover picture is larger than 16 MB.')); return; }
                    picture = { mime: file.type, data: new win.Uint8Array(await file.arrayBuffer()) };
                    showCover();
                });
                cover.append(coverImg, coverNote, el('div', { className: 'meta-row' }, [replace, remove, pick]));
                showCover();
            }
            const notes = info.notes.map((n) => t(n));
            const node = el('div', {}, [el('p', { className: 'meta-note', textContent: t('{container} tags ({version}).', { container: info.container, version: info.version }) }), wrap, cover]);
            if (!info.editable) node.append(el('p', { className: 'meta-note', textContent: t('This tag version is not edited.') }));
            notes.forEach((n) => node.append(el('p', { className: 'meta-note', textContent: n })));
            return {
                node, canSave: info.editable,
                plan() {
                    const tags = {};
                    const lines = [];
                    for (const name of info.capabilities.fields) {
                        if (inputs[name].value !== info.tags[name]) { tags[name] = inputs[name].value; lines.push(t(A.FIELD_LABELS[name]) + ': ' + (info.tags[name] || t('(empty)')) + ' > ' + (inputs[name].value || t('(empty)'))); }
                    }
                    if (picture === null) lines.push(t('Cover picture: removed'));
                    else if (picture) lines.push(t('Cover picture: replaced'));
                    return {
                        lines, keep: [t('The audio data is copied byte for byte.'), t('Other tags and frames the editor does not show are kept.')],
                        apply: () => A.write(ext, bytes, { tags, picture }), name: A.saveName(fileData.name, ext), format: ext,
                    };
                },
            };
        }

        // ---- JPEG form --------------------------------------------------------------------------
        function jpegForm(bytes) {
            const E = win.UVExifCore;
            const info = E.read(bytes);
            const inputs = {};
            const table = el('table', { className: 'meta-table' }, [el('caption', { textContent: t('Metadata in this picture') })]);
            const head = el('tr', {}, ['Group', 'Tag', 'Value'].map((h) => el('th', { scope: 'col', textContent: t(h) })));
            table.append(el('thead', {}, [head]));
            const body = el('tbody');
            info.rows.slice(0, 600).forEach((r) => body.append(el('tr', {}, [el('td', { textContent: r.group }), el('td', { textContent: r.name }), el('td', { textContent: r.value })])));
            table.append(body);
            const scroll = el('div', { className: 'meta-scroll', tabIndex: 0 }, [table]);
            scroll.setAttribute('role', 'region');
            scroll.setAttribute('aria-label', t('EXIF tags'));
            const grid = el('div', { className: 'meta-grid' });
            const current = (key) => { const row = info.rows.find((r) => r.editable === key); return row ? row.value : ''; };
            for (const key of info.editable) {
                const input = el('input', { type: 'text', autocomplete: 'off', spellcheck: false, value: current(key) });
                if (/^DateTime/.test(key)) input.placeholder = '2024:05:17 14:30:00';
                inputs[key] = input;
                grid.append(field('meta-' + key, key.replace(/([a-z])([A-Z])/g, '$1 $2'), input));
            }
            const gps = checkbox('meta-gps', t('Remove the GPS location'), () => {});
            const all = checkbox('meta-all', t('Remove all metadata (EXIF, XMP, IPTC and comments)'), (on) => { Object.values(inputs).forEach((i) => { i.disabled = on; }); gps.input.disabled = on; });
            gps.input.disabled = !info.hasGps && !info.xmpHasGps;
            const notes = [];
            if (!info.hasExif) notes.push(t('This picture has no EXIF block. Saving text tags adds one.'));
            if (info.hasXmp) notes.push(t('The picture also carries an XMP block. It is kept unless you remove all metadata{gps}.', { gps: info.xmpHasGps ? t(' or remove the GPS location (it holds GPS data too)') : '' }));
            if (info.hasIptc) notes.push(t('The picture carries IPTC data. It is kept unless you remove all metadata.'));
            if (info.hasMakerNote) notes.push(t('Saving changed EXIF text drops the camera MakerNote.'));
            info.notes.forEach((n) => notes.push(t(n)));
            const node = el('div', {}, [scroll, grid, el('div', { className: 'meta-row' }, [gps.node, all.node])]);
            notes.forEach((n) => node.append(el('p', { className: 'meta-note', textContent: n })));
            return {
                node, canSave: true,
                plan() {
                    const set = {};
                    const lines = [];
                    if (all.input.checked) lines.push(t('Remove all metadata'));
                    else {
                        for (const key of info.editable) if (inputs[key].value !== current(key)) { set[key] = inputs[key].value; lines.push(key + ': ' + (current(key) || t('(empty)')) + ' > ' + (inputs[key].value || t('(empty)'))); }
                        if (gps.input.checked) lines.push(t('Remove the GPS location'));
                    }
                    return {
                        lines, keep: [t('The picture is not re-encoded: its pixel data is copied byte for byte.')],
                        apply: () => { const r = E.write(bytes, { set, removeGps: gps.input.checked, removeAll: all.input.checked }); form.extra = r.notes.map((n) => t(n)); return r.bytes; },
                        name: E.saveName(fileData.name, 'jpg'), format: 'jpg',
                    };
                },
            };
        }

        // ---- PNG form ---------------------------------------------------------------------------
        async function inflateStream(data, max) {
            if (!win.DecompressionStream) throw new Error(t('Compressed text cannot be decoded in this window.'));
            const stream = new win.DecompressionStream('deflate');
            const writer = stream.writable.getWriter();
            writer.write(data).then(() => writer.close()).catch(() => {});
            const reader = stream.readable.getReader();
            const parts = [];
            let total = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                total += value.length;
                if (total > max) { await reader.cancel(); throw new Error(t('The text is larger than 8 MB.')); }
                parts.push(value);
            }
            return win.UVTagsBytes.concat(parts);
        }
        async function readPng(bytes, P) {
            const jobs = [];
            P.read(bytes, (body, max, index) => { jobs.push({ body, max, index }); return new win.Uint8Array(0); });
            const done = new Map();
            for (const job of jobs) {
                try { done.set(job.index, await inflateStream(job.body, job.max)); } catch (error) { done.set(job.index, error); }
            }
            return P.read(bytes, (body, max, index) => { const r = done.get(index); if (r instanceof Error) throw r; return r; });
        }
        async function pngForm(bytes) {
            const P = win.UVPngText;
            const info = await readPng(bytes, P);
            const rows = info.entries.map((e) => ({ e, remove: false, keyword: el('input', { type: 'text', value: e.keyword, autocomplete: 'off', spellcheck: false }), text: el('textarea', { rows: 2, value: e.text === null ? '' : e.text, disabled: e.text === null }), del: null }));
            const list = el('div', { className: 'meta-chunks' });
            const added = [];
            const addRow = (row, label, deletable) => {
                const del = checkbox('meta-png-del-' + (seq++), t('Remove'), (on) => { row.remove = on; });
                row.del = del.input;
                row.keyword.setAttribute('aria-label', t('Keyword'));
                row.text.setAttribute('aria-label', t('Text of {keyword}', { keyword: label }));
                list.append(el('fieldset', { className: 'meta-chunk' }, [el('legend', { textContent: label }), el('div', { className: 'meta-row' }, [row.keyword, deletable ? del.node : el('span')]), row.text, row.e && row.e.note ? el('p', { className: 'meta-note', textContent: t(row.e.note) }) : el('span')]));
            };
            rows.forEach((row) => addRow(row, row.e.keyword + ' (' + row.e.chunk + ')', true));
            if (!rows.length) list.append(el('p', { className: 'meta-note', textContent: t('This picture has no text chunks.') }));
            const addBtn = button(t('Add text'), 'meta-png-add');
            addBtn.addEventListener('click', () => {
                const row = { e: null, remove: false, keyword: el('input', { type: 'text', autocomplete: 'off', spellcheck: false }), text: el('textarea', { rows: 2 }) };
                added.push(row);
                addRow(row, t('New text'), false);
                row.keyword.focus();
            });
            const all = checkbox('meta-png-all', t('Remove all text chunks'), () => {});
            const exif = checkbox('meta-png-exif', t('Remove the embedded EXIF chunk'), () => {});
            exif.input.disabled = !info.hasExif;
            const node = el('div', {}, [list, el('div', { className: 'meta-row' }, [addBtn, all.node, exif.node])]);
            info.other.forEach((o) => node.append(el('p', { className: 'meta-note', textContent: t('Other chunk: {type} ({size} bytes). Kept.', { type: o.type, size: String(o.size) }) })));
            info.notes.forEach((n) => node.append(el('p', { className: 'meta-note', textContent: t(n) })));
            return {
                node, canSave: true,
                plan() {
                    const replace = {};
                    const remove = [];
                    const lines = [];
                    if (all.input.checked) lines.push(t('Remove all text chunks'));
                    else {
                        for (const row of rows) {
                            if (row.remove) { remove.push(row.e.index); lines.push(t('Remove: {keyword}', { keyword: row.e.keyword })); } else if (row.e.text !== null && (row.keyword.value !== row.e.keyword || row.text.value !== row.e.text)) { replace[row.e.index] = { keyword: row.keyword.value, text: row.text.value }; lines.push(row.e.keyword + ': ' + row.e.text + ' > ' + row.text.value); }
                        }
                    }
                    const add = added.filter((r) => r.keyword.value !== '' || r.text.value !== '').map((r) => ({ keyword: r.keyword.value, text: r.text.value }));
                    add.forEach((a) => lines.push(t('Add: {keyword}', { keyword: a.keyword })));
                    if (exif.input.checked) lines.push(t('Remove the embedded EXIF chunk'));
                    return {
                        lines, keep: [t('The pixel data is copied byte for byte. New text is written uncompressed.')],
                        apply: () => P.write(bytes, { replace, remove, add, removeAllText: all.input.checked, removeExif: exif.input.checked }, info.entries),
                        name: P.saveName(fileData.name), format: 'png',
                    };
                },
            };
        }

        // ---- WebP form --------------------------------------------------------------------------
        function webpForm(bytes) {
            const W = win.UVWebpMeta;
            const info = W.read(bytes);
            const node = el('div', {});
            if (info.rows.length) {
                const body = el('tbody', {}, info.rows.slice(0, 600).map((r) => el('tr', {}, [el('td', { textContent: r.group }), el('td', { textContent: r.name }), el('td', { textContent: r.value })])));
                const table = el('table', { className: 'meta-table' }, [el('caption', { textContent: t('Metadata in this picture') }), body]);
                const scroll = el('div', { className: 'meta-scroll', tabIndex: 0 }, [table]);
                scroll.setAttribute('role', 'region');
                scroll.setAttribute('aria-label', t('EXIF tags'));
                node.append(scroll);
            }
            node.append(el('p', { className: 'meta-note', textContent: t('Chunks: {list}', { list: info.chunks.map((c) => c.id.trim() + ' (' + c.size + ')').join(', ') }) }));
            if (info.hasXmp) node.append(el('p', { className: 'meta-note', textContent: info.xmpPreview.slice(0, 300) }));
            if (!info.hasExif && !info.hasXmp) node.append(el('p', { className: 'meta-note', textContent: t('This picture has no EXIF or XMP metadata.') }));
            const exif = checkbox('meta-webp-exif', t('Remove EXIF'), () => {});
            const xmp = checkbox('meta-webp-xmp', t('Remove XMP'), () => {});
            exif.input.disabled = !info.hasExif;
            xmp.input.disabled = !info.hasXmp;
            node.append(el('div', { className: 'meta-row' }, [exif.node, xmp.node]));
            info.notes.forEach((n) => node.append(el('p', { className: 'meta-note', textContent: t(n) })));
            return {
                node, canSave: info.hasExif || info.hasXmp,
                plan() {
                    const lines = [];
                    if (exif.input.checked) lines.push(t('Remove EXIF'));
                    if (xmp.input.checked) lines.push(t('Remove XMP'));
                    return { lines, keep: [t('The picture chunks and the colour profile are copied byte for byte.')], apply: () => W.write(bytes, { removeExif: exif.input.checked, removeXmp: xmp.input.checked }), name: W.saveName(fileData.name), format: 'webp' };
                },
            };
        }

        // ---- panel ----------------------------------------------------------------------------------
        function build() {
            built = true;
            ui.toggle = button(t('Metadata'), 'meta-edit-toggle');
            ui.toggle.setAttribute('aria-pressed', 'false');
            ui.toggle.setAttribute('aria-controls', 'meta-edit');
            ui.toggle.title = t('Edit tags and metadata and save the result as a new file');
            ui.body = el('div', { className: 'meta-body' });
            ui.confirm = el('div', { className: 'meta-confirm hidden', role: 'alertdialog' });
            ui.confirm.setAttribute('aria-label', t('Confirm the changes'));
            ui.reset = button(t('Reset'), 'meta-edit-reset');
            ui.save = button(t('Save as new file'), 'meta-edit-save', true);
            ui.status = el('p', { className: 'meta-status', id: 'meta-edit-status' });
            ui.status.setAttribute('role', 'status');
            ui.actions = el('div', { className: 'meta-row' }, [ui.reset, ui.save]);
            ui.panel = el('div', { className: 'meta-edit hidden', id: 'meta-edit' }, [ui.body, ui.confirm, ui.actions, ui.status]);
            ui.panel.setAttribute('role', 'group');
            ui.panel.setAttribute('aria-label', t('Edit metadata'));
            ui.toggle.addEventListener('click', () => void (open ? close() : openPanel()));
            ui.reset.addEventListener('click', () => void openPanel());
            ui.save.addEventListener('click', () => requestSave());
            win.addEventListener('message', onHostMessage);
        }
        function place(kind) {
            if (kind === 'audio') {
                const pane = doc.getElementById('media-viewer');
                pane.append(ui.toggle, ui.panel);
            } else {
                const toggle = doc.getElementById('img-details-toggle');
                toggle.after(ui.toggle);
                doc.getElementById('image-viewer').querySelector('.pdf-controls').after(ui.panel);
            }
        }
        function close() {
            open = false;
            epoch++;
            form = null;
            releaseUrls();
            ui.panel.classList.add('hidden');
            ui.toggle.setAttribute('aria-pressed', 'false');
        }
        async function openPanel() {
            const my = ++epoch;
            const kind = kindOf();
            open = true;
            ui.panel.classList.remove('hidden');
            ui.toggle.setAttribute('aria-pressed', 'true');
            ui.confirm.classList.add('hidden');
            ui.body.textContent = '';
            releaseUrls();
            ui.save.disabled = true;
            say(t('Reading the file...'));
            try {
                const bytes = await loadBytes();
                if (my !== epoch) return;
                form = kind === 'audio' ? audioForm(bytes) : kind === 'jpeg' ? jpegForm(bytes) : kind === 'png' ? await pngForm(bytes) : webpForm(bytes);
                if (my !== epoch) return;
                ui.body.append(form.node);
                ui.save.disabled = !form.canSave;
                say('');
            } catch (error) {
                if (my === epoch) { form = null; failure(error); }
            }
        }
        function requestSave() {
            if (!open || !form || awaiting) return;
            let plan;
            try { plan = form.plan(); } catch (error) { failure(error); return; }
            if (!plan.lines.length) { say(t('Nothing has changed.')); return; }
            ui.confirm.textContent = '';
            const list = el('ul', { className: 'meta-changes' }, plan.lines.map((l) => el('li', { textContent: l })));
            const ok = button(t('Choose where to save'), 'meta-confirm-ok', true);
            const cancel = button(t('Back'), 'meta-confirm-cancel');
            ui.confirm.append(el('h3', { textContent: t('These changes will be saved in a new file') }), list, ...plan.keep.map((k) => el('p', { className: 'meta-note', textContent: k })),
                el('p', { className: 'meta-note', textContent: t('The original file is not changed.') }), el('div', { className: 'meta-row' }, [ok, cancel]));
            ui.confirm.classList.remove('hidden');
            ui.actions.classList.add('hidden');
            ok.focus();
            cancel.addEventListener('click', () => { ui.confirm.classList.add('hidden'); ui.actions.classList.remove('hidden'); ui.save.focus(); });
            ok.addEventListener('click', () => {
                ui.confirm.classList.add('hidden');
                ui.actions.classList.remove('hidden');
                void saveCopy(plan);
            });
        }
        async function saveCopy(plan) {
            ui.save.disabled = true;
            say(t('Writing the file...'));
            try {
                const bytes = plan.apply();
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                awaiting = true;
                ctx.postMessage({ type: 'exportFile', name: plan.name, format: plan.format, data: buffer }, [buffer]);
                const extra = form && form.extra ? ' ' + form.extra.join(' ') : '';
                say(t('Choose where to save the new file...') + extra);
            } catch (error) {
                failure(error);
            } finally {
                ui.save.disabled = !(form && form.canSave);
            }
        }
        function onHostMessage(event) {
            const message = event.data;
            if (!awaiting || !message || typeof message !== 'object') return;
            if (message.type === 'exportSaved') { awaiting = false; say(t('Saved {name}', { name: String(message.name || '') })); }
            else if (message.type === 'exportCancelled') { awaiting = false; say(t('Export cancelled.')); }
        }

        return {
            /** Shows the Metadata button for an editable file and puts the panel away. Called each time a media file or picture is drawn. */
            sync() {
                const kind = kindOf();
                const on = Boolean(kind) && fileData.copyEditing === true && !fileData.decrypted && (Boolean(fileData.bytes) || Boolean(fileData.resourceUri));
                if (!built) { if (!on) return; build(); }
                if (open) close();
                if (on) place(kind);
                ui.toggle.classList.toggle('hidden', !on);
                ui.panel.classList.add('hidden');
            },
            destroy() {
                if (!built) return;
                epoch++;
                open = false;
                form = null;
                releaseUrls();
                ui.panel.classList.add('hidden');
                ui.toggle.classList.add('hidden');
            },
        };
    }

    return { create };
});
