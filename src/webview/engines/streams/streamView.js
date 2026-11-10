/* Viewer registration for bin, dat, dic, dump, hex, msgpack, pb, pcap, pcapng, pcm, gzip, deflate and lzma. The parsers
 * return the small-format model that UVMiscView draws; this file adds the pieces that need the page: an "Open as hex"
 * button, a paged text or hex preview of a byte stream (the decompressed gzip content, or the raw start of a deflate or
 * LZMA file) and the raw PCM view with changeable settings, a waveform and a player. Files are claimed by extension
 * through the registry `claim` hook, so a gzip stream or a text file is not sent to another viewer first.
 * Loaded as a classic script (window.UVStreamView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVStreamView = factory();
        if (root.UVRegistry && root.UVMiscView) root.UVStreamView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const FORMATS = [
        { id: 'bin', lib: 'UVStreamInspect', parse: 'inspect', label: 'Binary file' },
        { id: 'dat', lib: 'UVStreamInspect', parse: 'inspect', label: 'Data file' },
        { id: 'dic', lib: 'UVStreamInspect', parse: 'inspect', label: 'Dictionary file' },
        { id: 'dump', lib: 'UVStreamInspect', parse: 'inspect', label: 'Dump file' },
        { id: 'hex', lib: 'UVStreamRecords', parse: 'parseHexFile', label: 'Intel HEX or S-record file' },
        { id: 'msgpack', lib: 'UVStreamMsgpack', parse: 'parseMsgpack', label: 'MessagePack file' },
        { id: 'pb', lib: 'UVStreamProtobuf', parse: 'parseProtobuf', label: 'Protocol Buffers file' },
        { id: 'pcap', lib: 'UVStreamPcap', parse: 'parsePcap', label: 'Packet capture' },
        { id: 'pcapng', lib: 'UVStreamPcap', parse: 'parsePcap', label: 'Packet capture' },
        { id: 'pcm', label: 'Raw PCM audio' },
        { id: 'gzip', label: 'gzip file', stream: 'decompressed' },
        { id: 'deflate', lib: 'UVStreamCompressed', parse: 'deflateModel', label: 'Deflate stream', stream: 'raw' },
        { id: 'lzma', lib: 'UVStreamCompressed', parse: 'lzmaModel', label: 'LZMA stream', stream: 'raw' },
    ];

    const kindOf = (id) => 'stream-' + id;

    function registerWith(registry, getWin) {
        const win = getWin();
        const doc = win.document;
        let miscView = null;
        let urls = [];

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
        const rootEl = () => doc.getElementById('misc-root');

        function destroy() {
            if (miscView) { miscView.destroy(); miscView = null; }
            urls.forEach((u) => win.URL.revokeObjectURL(u));
            urls = [];
            const r = rootEl();
            if (r) r.textContent = '';
        }

        function hexButton(ctx) {
            const button = el('button', { type: 'button', class: 'tb-btn', text: ctx.t('Open as hex') });
            button.addEventListener('click', () => { if (ctx.openHex) ctx.openHex(); });
            return button;
        }

        /** A paged text or hex view of `bytes`, limited to the first megabyte. */
        function preview(ctx, bytes, modes, heading, intro) {
            const t = ctx.t;
            const dump = win.UVStreamDump;
            const section = el('section', { class: 'misc-section', 'aria-labelledby': 'stream-preview-h' });
            section.append(el('h3', { id: 'stream-preview-h', text: t(heading) }));
            if (intro) section.append(el('p', { class: 'misc-note', text: t(intro) }));
            const bar = el('div', { class: 'stream-actions', role: 'group', 'aria-label': t('Preview options') });
            const pre = el('pre', { class: 'misc-pre', tabindex: '0', 'aria-label': t('Preview of the bytes') });
            const status = el('p', { class: 'misc-status', role: 'status' });
            const prev = el('button', { type: 'button', class: 'tb-btn', text: t('Previous page') });
            const next = el('button', { type: 'button', class: 'tb-btn', text: t('Next page') });
            let mode = modes[0]; let page = 0;
            const pages = dump.pageCount(bytes.length);
            const draw = () => {
                const start = page * dump.PAGE;
                const end = Math.min(start + dump.PAGE, bytes.length, dump.LIMIT);
                pre.textContent = bytes.length ? (mode === 'hex' ? dump.hexLines(bytes, start, end) : dump.textOf(bytes, start, end)) : t('There are no bytes to show.');
                status.textContent = t('Page {page} of {pages}, bytes {from} to {to} of {total}.', { page: page + 1, pages, from: start, to: Math.max(start, end - 1), total: bytes.length })
                    + (bytes.length > dump.LIMIT ? ' ' + t('Only the first 1 MB can be paged here; use Open as hex for the rest.') : '');
                prev.disabled = page === 0;
                next.disabled = page >= pages - 1;
            };
            modes.forEach((m) => {
                const b = el('button', { type: 'button', class: 'tb-btn', 'aria-pressed': m === mode ? 'true' : 'false', text: m === 'hex' ? t('Show as hex') : t('Show as text') });
                b.addEventListener('click', () => { mode = m; page = 0; bar.querySelectorAll('button[aria-pressed]').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); draw(); });
                bar.append(b);
            });
            prev.addEventListener('click', () => { page = Math.max(0, page - 1); draw(); });
            next.addEventListener('click', () => { page = Math.min(pages - 1, page + 1); draw(); });
            bar.append(prev, next);
            section.append(bar, status, pre);
            draw();
            return section;
        }

        function failure(ctx, format, error) {
            ctx.showPane('misc-viewer');
            const container = rootEl();
            container.append(el('h2', { class: 'misc-title', text: ctx.t(format.label) }));
            const reason = error instanceof RangeError ? ctx.t('The file ends before the structure it describes is complete.') : ctx.t(String(error && error.message ? error.message : error));
            container.append(el('p', { class: 'misc-error', role: 'alert', text: ctx.t('This file could not be read as {type}: {reason}', { type: ctx.t(format.label), reason }) }));
            container.append(el('div', { class: 'stream-actions' }, hexButton(ctx)));
        }

        async function renderModel(ctx, format, run) {
            const shim = { document: doc, UVRegistry: win.UVRegistry, UVStreamRun: { run } };
            if (miscView) miscView.destroy();
            miscView = win.UVMiscView.createMiscView(ctx, shim);
            await miscView.render({ id: format.id, module: 'UVStreamRun', parse: 'run', label: format.label });
        }

        // ---- raw PCM ----------------------------------------------------------------------------------------------

        function renderPcm(ctx) {
            const t = ctx.t;
            const P = win.UVStreamPcm;
            const bytes = ctx.fileData.bytes;
            ctx.showPane('misc-viewer');
            const container = rootEl();
            let settings = P.normalise(P.DEFAULTS);
            const controls = el('div', { class: 'stream-actions', role: 'group', 'aria-label': t('PCM settings') });
            const select = (id, label, options, current) => {
                const s = el('select', { id });
                options.forEach((o) => s.append(el('option', { value: String(o), text: String(o) })));
                s.value = String(current);
                controls.append(el('label', { for: id, text: t(label) }), s);
                return s;
            };
            const rate = select('stream-pcm-rate', 'Sample rate (Hz)', P.RATES, settings.rate);
            const channels = select('stream-pcm-channels', 'Channels', [1, 2, 4, 6, 8], settings.channels);
            const bits = select('stream-pcm-bits', 'Bit depth', [8, 16, 24, 32], settings.bits);
            const facts = el('dl', { class: 'misc-dl' });
            const canvas = el('canvas', { class: 'stream-wave', width: '1000', height: '160', role: 'img' });
            const audio = el('audio', { controls: 'controls', 'aria-label': t('Play the audio with the settings above') });
            const status = el('p', { class: 'misc-status', role: 'status' });
            container.append(el('h2', { class: 'misc-title', text: t('Raw PCM audio') }),
                el('p', { class: 'misc-note', text: t('A raw PCM file has no header, so the settings below are assumptions. Change them until the sound and the waveform look right. Samples are read as little-endian; 8-bit is unsigned, the others are signed.') }),
                controls, facts, canvas, audio, status, el('div', { class: 'stream-actions' }, hexButton(ctx)));
            if (urls.length) { urls.forEach((u) => win.URL.revokeObjectURL(u)); urls = []; }

            const draw = () => {
                settings = P.normalise({ rate: Number(rate.value), channels: Number(channels.value), bits: Number(bits.value) });
                const d = P.describe(bytes.length, settings);
                facts.textContent = '';
                [['Size', String(bytes.length) + ' bytes'], ['Frames', String(d.frames)], ['Duration', d.seconds.toFixed(3) + ' s'],
                    ['Bytes left over', d.leftover ? d.leftover + ' (not a whole frame, ignored)' : '0']].forEach(([k, v]) => facts.append(el('dt', { text: t(k) }), el('dd', { text: v })));
                const g = canvas.getContext('2d');
                const style = win.getComputedStyle(doc.documentElement);
                const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
                g.fillStyle = token('--uv-surface', '#222');
                g.fillRect(0, 0, canvas.width, canvas.height);
                g.fillStyle = token('--uv-accent', '#4af');
                const mid = canvas.height / 2;
                P.peaks(bytes, settings, canvas.width).forEach(([lo, hi], x) => g.fillRect(x, mid - hi * mid, 1, Math.max(1, (hi - lo) * mid)));
                canvas.setAttribute('aria-label', t('Waveform of the first channel, {seconds} seconds', { seconds: d.seconds.toFixed(2) }));
                const wav = P.toWav(bytes, settings);
                if (urls.length) { win.URL.revokeObjectURL(urls[0]); urls = []; }
                if (wav) { const url = win.URL.createObjectURL(new win.Blob([wav], { type: 'audio/wav' })); urls.push(url); audio.src = url; audio.hidden = false; } else { audio.removeAttribute('src'); audio.hidden = true; }
                status.textContent = d.frames ? (d.truncated ? t('Only the first 64 MB is drawn and played.') : '') : t('The file is shorter than one frame under these settings.');
            };
            [rate, channels, bits].forEach((s) => s.addEventListener('change', draw));
            draw();
        }

        // ---- registration -----------------------------------------------------------------------------------------

        async function render(ctx, format) {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            if (format.id === 'pcm') { renderPcm(ctx); return; }
            const lib = win[format.lib || 'UVStreamCompressed'];
            let inflated = null;
            let run;
            if (format.id === 'gzip') {
                let problem = null;
                try { inflated = await win.UVFormats.gunzip(bytes); } catch (error) { problem = String(error && error.message ? error.message : error); }
                run = (b) => win.UVStreamCompressed.gzipModel(b, inflated, problem);
            } else run = (b) => lib[format.parse](b, ctx.fileData.name);
            try {
                await renderModel(ctx, format, run);
            } catch (error) {
                failure(ctx, format, error);
                return;
            }
            const container = rootEl();
            const bar = el('div', { class: 'stream-actions' }, hexButton(ctx));
            container.append(bar);
            if (format.stream === 'decompressed' && inflated) container.append(preview(ctx, inflated, ['text', 'hex'], 'Decompressed content', 'The decompressed bytes shown as text or as hex, one page at a time.'));
            else if (format.stream === 'raw') container.append(preview(ctx, bytes, ['hex'], 'First bytes', 'Not decoded. The compressed bytes as stored, the first 1 MB at most.'));
        }

        FORMATS.forEach((format) => {
            const kind = kindOf(format.id);
            const claim = (ctx) => (ctx.fileData.ext === format.id ? kind : null);
            registry.register({
                id: kind,
                extensions: [format.id],
                kinds: [kind],
                paneId: 'misc-viewer',
                claim,
                detect: claim,
                detectText: claim,
                extensionFor: (k, current) => current,
                render: (ctx) => render(ctx, format),
                destroy,
            });
        });
    }

    return { registerWith, FORMATS, kindOf };
});
