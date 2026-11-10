/* Information viewer for files the editor cannot draw or play in full: HEIC/HEIF, JPEG 2000, JPEG XL, GIMP XCF, camera RAW, EPS/PostScript,
 * Sketch, Adobe XD and Figma files (their metadata and any embedded preview), and the media containers mkv, avi, flv, wmv, wma, m4v, 3gp,
 * mpeg, mpg, opus and midi (duration, tracks, codecs and tags). It plays only what the browser can play (m4v, opus, MPEG audio) and shows
 * a piano roll and note list for MIDI. The readers are in imgMeta.js and mediaMeta.js; everything from a file is inserted as text.
 * Loaded as a classic script (window.UVInfoView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVInfoView = factory();
        if (root.UVRegistry) root.UVInfoView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const IMAGE_KINDS = { heic: 'heif', heif: 'heif', jp2: 'jp2', jxl: 'jxl', xcf: 'xcf', dng: 'raw', raw: 'raw', cr2: 'raw', nef: 'raw', arw: 'raw', eps: 'postscript', ps: 'postscript', ai: 'postscript', sketch: 'sketch', xd: 'xd', fig: 'fig' };
    const MEDIA_EXT = ['mkv', 'avi', 'flv', 'm4v', '3gp', 'wmv', 'wma', 'mpeg', 'mpg', 'opus', 'midi', 'mid'];
    const MEDIA_KIND = { matroska: 'mkv', avi: 'avi', flv: 'flv', asf: 'asf', iso: 'isobmff', opus: 'opus', midi: 'midi', mpeg: 'mpeg' };
    const MEDIA_READER = { mkv: 'matroska', avi: 'avi', flv: 'flv', asf: 'asf', isobmff: 'iso', opus: 'opus', midi: 'midi', mpeg: 'mpeg' };
    const MAX_TEXT_BYTES = 256 * 1024;
    const MAX_NOTE_ROWS = 1000;
    const MAX_DRAWN_NOTES = 50000;
    const MAX_FILE_BYTES = 512 * 1024 * 1024;

    function createInfoView(ctx, win) {
        const doc = win.document;
        const t = ctx.t;
        const urls = [];
        let media = null;
        let epoch = 0;
        /** Note table, transpose, tempo, quantise and save-as-new-MIDI controls; absent when the editor scripts are not loaded (older cached pages). */
        const midiEdit = win.UVMidiEditUi && win.UVMidiEditCore ? win.UVMidiEditUi.create(ctx, win) : null;

        const rootEl = () => doc.getElementById('xinfo-root');
        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => { if (k === 'class') node.className = v; else if (k === 'text') node.textContent = v; else node.setAttribute(k, v); });
            children.forEach((c) => node.append(c));
            return node;
        };
        const blobUrl = (blob) => { const u = win.URL.createObjectURL(blob); urls.push(u); return u; };

        function destroy() {
            epoch++;
            if (midiEdit) midiEdit.destroy();
            if (media) { media.pause(); media.removeAttribute('src'); media.load(); media = null; }
            for (const u of urls.splice(0)) win.URL.revokeObjectURL(u);
            const r = rootEl();
            if (r) r.textContent = '';
        }

        function section(title) {
            const id = 'xinfo-h-' + title.toLowerCase().replace(/[^a-z]+/g, '-');
            const h = el('h2', { class: 'xinfo-h', id, text: t(title) });
            const box = el('div', { class: 'xinfo-section', role: 'group', 'aria-labelledby': id }, h);
            return box;
        }

        function dl(rows) {
            const list = el('dl', { class: 'xinfo-dl' });
            rows.forEach(([k, v]) => list.append(el('dt', { text: t(k) }), el('dd', { text: String(v) })));
            return list;
        }

        function table(label, head, rows) {
            const tbl = el('table', { class: 'xinfo-table', 'aria-label': t(label) });
            const tr = el('tr');
            head.forEach((h) => tr.append(el('th', { scope: 'col', text: t(h) })));
            tbl.append(el('thead', {}, tr));
            const body = el('tbody');
            rows.forEach((r) => { const row = el('tr'); r.forEach((c) => row.append(el('td', { text: String(c) }))); body.append(row); });
            tbl.append(body);
            return el('div', { class: 'xinfo-scroll', tabindex: '0', role: 'region', 'aria-label': t(label) }, tbl);
        }

        function rgbaBlob(width, height, rgba) {
            const canvas = doc.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const g = canvas.getContext('2d');
            g.putImageData(new win.ImageData(rgba, width, height), 0, 0);
            return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        }

        function previewImage(blob, label) {
            const img = el('img', { class: 'xinfo-preview', alt: label, src: blobUrl(blob) });
            img.addEventListener('error', () => { img.replaceWith(el('p', { class: 'xinfo-note', role: 'status', text: t('The embedded preview could not be drawn by the browser.') })); });
            return img;
        }

        const imageMime = (b) => (b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : null);

        /** Builds the model for an image-like file: { rows, note, preview, sections } */
        async function imageModel(kind) {
            const M = win.UVImgMeta;
            const bytes = ctx.fileData.bytes;
            const ext = ctx.fileData.ext;
            const model = { rows: [], note: '', preview: null, previewLabel: '', sections: [], text: '' };
            if (kind === 'heif' || kind === 'jp2' || kind === 'jxl') {
                const r = kind === 'heif' ? M.scanHeif(bytes) : kind === 'jp2' ? M.scanJp2(bytes) : M.scanJxl(bytes);
                if (r.ok === false) throw new Error(r.error);
                model.rows = r.rows.concat(r.exif ? r.exif.rows : []);
                const jpeg = r.previewJpeg;
                if (jpeg) { model.preview = new win.Blob([jpeg], { type: 'image/jpeg' }); model.previewLabel = 'Embedded thumbnail from the picture data'; }
                model.note = jpeg ? t('The main picture needs a codec the editor does not include, so only the embedded thumbnail is shown.') : t('The picture needs a codec the editor does not include. Only the file details are shown.');
            } else if (kind === 'xcf') {
                const r = M.scanXcf(bytes);
                if (!r.ok) throw new Error(r.error);
                model.rows = r.rows;
                if (r.layers.length) model.sections.push({ title: 'Layers', node: table('Layers', ['Name', 'Width', 'Height'], r.layers.map((l) => [l.name, l.width, l.height])) });
                model.note = t('GIMP does not store a merged picture in the file. Layers are listed, not drawn.');
            } else if (kind === 'raw') {
                const r = M.scanRaw(bytes, ext);
                model.rows = r.rows;
                if (r.preview) { model.preview = new win.Blob([r.preview], { type: 'image/jpeg' }); model.previewLabel = 'Embedded JPEG preview'; }
                model.note = t('The sensor data is not decoded. The embedded JPEG preview, when the camera stored one, is shown.');
            } else if (kind === 'postscript') {
                const r = M.scanPostScript(bytes);
                model.rows = r.rows;
                if (r.preview) { model.preview = await rgbaBlob(r.preview.width, r.preview.height, r.preview.rgba); model.previewLabel = 'Preview bitmap stored in the file'; }
                const slice = bytes.subarray(r.textStart, Math.min(r.textEnd, r.textStart + MAX_TEXT_BYTES));
                model.text = new win.TextDecoder('latin1').decode(slice);
                model.textNote = r.textEnd - r.textStart > MAX_TEXT_BYTES ? t('Only the first 256 KB of the PostScript text is shown.') : '';
                model.note = t('PostScript is shown as text. It is not run, so the drawing itself is not rendered.');
            } else {
                let r;
                if (kind === 'fig' && bytes.length > 8 && String.fromCharCode(...bytes.subarray(0, 8)) === 'fig-kiwi') {
                    const k = M.scanFigKiwi(bytes);
                    r = { ok: true, rows: k.rows, items: [], preview: null };
                } else if (kind === 'fig' && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
                    throw new Error(t('This is not a Figma file. It may be an older drawing format with the same extension.'));
                } else r = await M.readDesignZip(win.JSZip, bytes, kind);
                if (!r.ok) throw new Error(r.error);
                model.rows = r.rows;
                if (r.items.length) model.sections.push({ title: 'Pages and artboards', node: table('Pages and artboards', ['Kind', 'Name', 'Detail'], r.items.map((i) => [i.group, i.name, i.detail])) });
                const mime = r.preview ? imageMime(r.preview) : null;
                if (mime) { model.preview = new win.Blob([r.preview], { type: mime }); model.previewLabel = 'Preview stored in the file'; }
                model.note = t('Layers and shapes are not drawn. The preview image, when the file stores one, is shown.');
            }
            return model;
        }

        function playerFor(kind, scan) {
            const ext = ctx.fileData.ext;
            let mime = null;
            let tag = 'audio';
            if (kind === 'opus') mime = 'audio/ogg; codecs=opus';
            else if (kind === 'mpeg' && scan.playable) mime = scan.playable;
            else if (kind === 'isobmff' && ext === 'm4v') { mime = 'video/mp4'; tag = 'video'; }
            if (!mime) return null;
            const bytes = ctx.fileData.bytes;
            const src = bytes ? blobUrl(new win.Blob([bytes], { type: mime })) : ctx.fileData.resourceUri;
            if (!src) return null;
            const node = el(tag, { class: 'xinfo-player', controls: '', preload: 'metadata', 'aria-label': t('Player'), src });
            node.addEventListener('error', () => {
                node.replaceWith(el('p', { class: 'xinfo-note', role: 'status', text: t('The browser cannot play this stream. The details come from the file header.') }));
            });
            media = node;
            return node;
        }

        /** Piano roll drawn on a canvas, with colours read from the theme tokens. */
        function pianoRoll(scan) {
            const notes = scan.notes.slice(0, MAX_DRAWN_NOTES);
            if (!notes.length) return el('p', { class: 'xinfo-note', text: t('This MIDI file has no notes.') });
            let low = 127;
            let high = 0;
            notes.forEach((n) => { low = Math.min(low, n.note); high = Math.max(high, n.note); });
            const span = high - low + 1;
            const rowH = Math.max(4, Math.min(12, Math.floor(360 / span)));
            const duration = Math.max(scan.duration || 0.1, 0.1);
            const width = Math.round(Math.min(8000, Math.max(600, duration * 60)));
            const height = span * rowH + 8;
            const canvas = el('canvas', { class: 'xinfo-roll', width: String(width), height: String(height), role: 'img', 'aria-label': t('Piano roll of {n} notes, {low} to {high}', { n: scan.notes.length, low: scan.noteName(low), high: scan.noteName(high) }) });
            const g = canvas.getContext('2d');
            const style = win.getComputedStyle(doc.documentElement);
            const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
            g.fillStyle = token('--uv-surface', '#222');
            g.fillRect(0, 0, width, height);
            g.fillStyle = token('--uv-accent', '#4af');
            for (const n of notes) {
                const x = (n.startSec / duration) * (width - 4) + 2;
                const w = Math.max(2, ((n.endSec - n.startSec) / duration) * (width - 4));
                g.fillRect(x, 4 + (high - n.note) * rowH, w, Math.max(2, rowH - 1));
            }
            return el('div', { class: 'xinfo-scroll', tabindex: '0', role: 'region', 'aria-label': t('Piano roll') }, canvas);
        }

        async function mediaModel(kind) {
            const bytes = ctx.fileData.bytes;
            const scan = win.UVMediaMeta.scan(MEDIA_READER[kind], bytes);
            if (!scan.ok) throw new Error(scan.error);
            const model = { rows: scan.rows, note: '', sections: [], scan };
            if (scan.tracks.length) model.sections.push({ title: 'Tracks', node: table('Tracks', ['Type', 'Codec', 'Details'], scan.tracks.map((tr) => [tr.kind, tr.codec, tr.detail])) });
            if (scan.tags.length) model.sections.push({ title: 'Tags', node: dl(scan.tags) });
            const player = playerFor(kind, scan);
            if (player) model.sections.unshift({ title: 'Player', node: player });
            else if (kind === 'midi') {
                model.sections.push({ title: 'Piano roll', node: pianoRoll(scan) });
                if (scan.notes.length) {
                    const shown = scan.notes.slice(0, MAX_NOTE_ROWS);
                    model.sections.push({ title: 'Notes', node: table('Notes', ['Time (s)', 'Note', 'Length (s)', 'Channel', 'Velocity'], shown.map((n) => [n.startSec.toFixed(2), scan.noteName(n.note), (n.endSec - n.startSec).toFixed(2), n.channel + 1, n.velocity])) });
                }
                model.note = t('The editor has no synthesizer, so MIDI is shown, not played.');
            } else model.note = t('The browser does not play this format. The details are read from the file header, nothing is decoded.');
            return model;
        }

        async function renderKind(kind, isMedia) {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            win.UVSkew.need(win, ['UVImgMeta', 'UVMediaMeta']);
            ctx.showPane('xinfo-viewer');
            const mine = ++epoch;
            const container = rootEl();
            if (bytes.length > MAX_FILE_BYTES) throw new Error(t('This file is larger than the viewer opens.'));
            const model = isMedia ? await mediaModel(kind) : await imageModel(kind);
            if (mine !== epoch) return;
            container.append(el('h1', { class: 'xinfo-title', text: ctx.fileData.name || '' }));
            if (model.note) container.append(el('p', { class: 'xinfo-note', role: 'status', text: model.note }));
            if (model.preview) container.append(previewImage(model.preview, t(model.previewLabel)));
            const details = section('Details');
            details.append(dl(model.rows.concat([['File size', win.UVImgMeta ? win.UVImgMeta.formatBytes(bytes.length) : bytes.length + ' B']])));
            container.append(details);
            for (const s of model.sections) { const box = section(s.title); box.append(s.node); container.append(box); }
            if (isMedia && kind === 'midi' && midiEdit) {
                const editor = midiEdit.build(bytes);
                if (editor) { const box = section('Edit notes'); box.append(editor); container.append(box); }
            }
            if (model.text) {
                const box = section('PostScript text');
                if (model.textNote) box.append(el('p', { class: 'xinfo-note', text: model.textNote }));
                box.append(el('pre', { class: 'xinfo-pre', tabindex: '0', 'aria-label': t('PostScript text'), text: model.text }));
                container.append(box);
            }
            container.scrollTop = 0;
        }

        return { renderImage: (kind) => renderKind(kind, false), renderMedia: (kind) => renderKind(kind, true), destroy };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createInfoView(ctx, getWin());
            return view;
        };
        const common = { paneId: 'xinfo-viewer', destroy: () => view && view.destroy(), extensionFor: (kind, current) => current };
        const imageKinds = [...new Set(Object.values(IMAGE_KINDS))];
        const claimImage = (ctx) => {
            const b = ctx.fileData.bytes;
            const kind = IMAGE_KINDS[ctx.fileData.ext];
            if (!b || !kind || b.length < 4) return null;
            if ((kind === 'sketch' || kind === 'xd') && !(b[0] === 0x50 && b[1] === 0x4b)) return null;
            if (kind === 'xcf' && String.fromCharCode(...b.subarray(0, 9)) !== 'gimp xcf ') return null;
            // A PDF-compatible .ai file goes to the PDF viewer by its content, so only PostScript based ones are claimed here.
            if (ctx.fileData.ext === 'ai' && b[0] === 0x25 && b[1] === 0x50) return null;
            return kind;
        };
        registry.register(Object.assign({
            id: 'x-image-info',
            extensions: Object.keys(IMAGE_KINDS),
            kinds: imageKinds,
            claim: claimImage,
            detect: claimImage,
            detectText: claimImage,
            render: (ctx) => get(ctx).renderImage(ctx.kind),
        }, common));
        const claimMedia = (ctx) => {
            const b = ctx.fileData.bytes;
            if (!b || !MEDIA_EXT.includes(ctx.fileData.ext)) return null;
            const sniffed = getWin().UVMediaMeta.sniff(b);
            const kind = sniffed ? MEDIA_KIND[sniffed] : null;
            // The names of these containers decide which family may claim a file: a .wma is ASF, a .opus is Ogg, and so on.
            return kind || null;
        };
        registry.register(Object.assign({
            id: 'x-media-info',
            extensions: MEDIA_EXT,
            kinds: Object.values(MEDIA_KIND),
            claim: claimMedia,
            detect: claimMedia,
            render: (ctx) => get(ctx).renderMedia(ctx.kind),
        }, common));
    }

    return { createInfoView, registerWith, IMAGE_KINDS, MEDIA_EXT, MEDIA_KIND };
});
