/* Converters for pictures the viewers can already draw and for media containers: TIFF, PSD, ICNS, DDS, EXR, HDR and APNG to
 * PNG, JPEG or WebP; HEIC, HEIF, JXL, JP2 and AVIF to the same when the editor's own browser engine decodes them; a Report
 * (JSON or text) for AVI, MKV, FLV, MP4, MOV, WebM, WMV and MIDI; MIDI notes to JSON or CSV; a first-frame PNG and a 3 x 3
 * contact sheet for MP4, MOV and WebM when the page's video element can play the file; the header cards of a FITS file as JSON.
 * Decoding reuses the viewers' own code (UVImgDecode, UVImgFormats, UVMediaMeta, UVSciFits and the utif2 and ag-psd libraries
 * loaded from the extension). Everything the browser does (canvas, video, library loading) sits behind a small "host" object so
 * Node tests can replace it. Every file is hostile input: byte, pixel, time and frame caps are checked before any allocation.
 * Nothing is fetched from the network. Classic script (window.UVRasterConvert); registers itself in window.UVConvertGroups. */
(function (root, factory) {
    const mod = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = mod;
    else {
        root.UVRasterConvert = mod;
        root.UVConvertGroups = Array.isArray(root.UVConvertGroups) ? root.UVConvertGroups : [];
        root.UVConvertGroups.push({ global: 'UVRasterConvert' });
    }
})(typeof self !== 'undefined' ? self : this, function (root) {
    'use strict';

    const LIMITS = Object.freeze({
        MAX_PIXELS: 50 * 1000 * 1000,
        MAX_BYTES: 256 * 1024 * 1024,
        MAX_PROBE_BYTES: 64 * 1024 * 1024,
        SHEET_COLUMNS: 3,
        SHEET_FRAMES: 9,
        TILE_WIDTH: 480,
        SHEET_GAP: 4,
        VIDEO_LOAD_MS: 15000,
        SEEK_MS: 5000,
        VIDEO_TOTAL_MS: 40000,
    });

    const isNode = typeof module === 'object' && module.exports;
    const lazy = (name, path) => () => {
        const m = isNode ? require(path) : root[name];
        if (!m) throw new ConvertError('missing', 'A part of the editor that this conversion needs is not loaded.');
        return m;
    };
    const Dec = lazy('UVImgDecode', '../image/imgDecode.js');
    const Fmt = lazy('UVImgFormats', '../../imgFormats.js');
    const Meta = lazy('UVMediaMeta', '../media/mediaMeta.js');
    const Fits = lazy('UVSciFits', '../sci/sciFits.js');

    class ConvertError extends Error { constructor(code, message) { super(message); this.name = 'ConvertError'; this.code = code; } }
    const fail = (message, code) => { throw new ConvertError(code || 'invalid', message); };
    const lower = (e) => String(e || '').toLowerCase();

    const DECODED = Object.freeze(['tif', 'tiff', 'psd', 'icns', 'dds', 'exr', 'hdr', 'apng']);
    const BROWSER = Object.freeze(['heic', 'heif', 'jxl', 'jp2', 'avif']);
    const MIME = Object.freeze({ heic: 'image/heic', heif: 'image/heif', jxl: 'image/jxl', jp2: 'image/jp2', avif: 'image/avif', apng: 'image/png' });
    const REPORTS = Object.freeze(['avi', 'mkv', 'flv', 'mp4', 'mov', 'webm', 'wmv', 'mid', 'midi']);
    const MIDI = Object.freeze(['mid', 'midi']);
    const VIDEO = Object.freeze({ mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' });
    const FITS = Object.freeze(['fits', 'fit', 'fts']);

    const PICTURE_TARGETS = Object.freeze([
        { format: 'png', label: 'PNG picture (.png)' },
        { format: 'jpg', label: 'JPEG picture (.jpg)' },
        { format: 'webp', label: 'WebP picture (.webp)' },
    ]);
    const MIME_OUT = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' });

    // ---------------------------------------------------------------- host (browser services)

    function canvasOf(w, h) {
        if (typeof root.OffscreenCanvas === 'function') return new root.OffscreenCanvas(w, h);
        const canvas = root.document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        return canvas;
    }

    async function canvasBlob(canvas, mime) {
        const blob = typeof canvas.convertToBlob === 'function' ? await canvas.convertToBlob({ type: mime, quality: 0.92 })
            : await new Promise((resolve) => canvas.toBlob(resolve, mime, 0.92));
        if (!blob) fail('This editor could not write the picture.', 'encode');
        if (blob.type !== mime) fail('This editor cannot write ' + mime.slice(6).toUpperCase() + ' pictures.', 'unsupported');
        return new Uint8Array(await blob.arrayBuffer());
    }

    const browserHost = {
        async encode(rgba, width, height, mime) {
            const canvas = canvasOf(width, height);
            canvas.getContext('2d').putImageData(new root.ImageData(rgba, width, height), 0, 0);
            return canvasBlob(canvas, mime);
        },
        /** Decodes picture bytes with the browser's own decoder. Refuses pictures over the pixel cap. */
        async decodeImage(bytes, mime) {
            if (typeof root.createImageBitmap !== 'function') fail('This editor cannot decode this kind of picture.', 'unsupported');
            let bitmap;
            try { bitmap = await root.createImageBitmap(new root.Blob([bytes], { type: mime })); } catch { return fail('This editor cannot decode this kind of picture.', 'unsupported'); }
            try {
                if (bitmap.width * bitmap.height > LIMITS.MAX_PIXELS) fail('The picture is ' + bitmap.width + ' x ' + bitmap.height + ' pixels, larger than the ' + LIMITS.MAX_PIXELS / 1e6 + ' megapixel limit.', 'too-large');
                const canvas = canvasOf(bitmap.width, bitmap.height);
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(bitmap, 0, 0);
                const px = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
                return { width: px.width, height: px.height, rgba: px.data };
            } finally { if (bitmap.close) bitmap.close(); }
        },
        async loadLib(file, global) {
            if (root[global]) return root[global];
            await new Promise((resolve, reject) => {
                const el = root.document.createElement('script');
                el.src = new root.URL((root.__uvLibBase || 'libs/') + file, root.location.href).href;
                el.onload = resolve;
                el.onerror = () => reject(new ConvertError('missing', 'A decoder library could not be loaded.'));
                root.document.head.appendChild(el);
            });
            if (!root[global]) fail('A decoder library could not be loaded.', 'missing');
            return root[global];
        },
        /** Prepares ag-psd to draw into the page's canvas. */
        async loadPsd() {
            const lib = await this.loadLib('ag-psd.min.js', 'AgPsd');
            lib.initializeCanvas((w, h) => canvasOf(w, h), undefined, (w, h) => new root.ImageData(w, h));
            return lib;
        },
        canPlayVideo(mime) {
            if (!root.document || typeof root.document.createElement !== 'function') return false;
            try { return root.document.createElement('video').canPlayType(mime) !== ''; } catch { return false; }
        },
        /** Returns { width, height, frames: [Uint8ClampedArray] }; `fractions` are positions in 0..1 (0 means the first picture). */
        async captureFrames(bytes, mime, fractions, maxWidth) {
            const video = root.document.createElement('video');
            video.muted = true;
            video.preload = 'auto';
            video.playsInline = true;
            const url = root.URL.createObjectURL(new root.Blob([bytes], { type: mime }));
            const started = Date.now();
            const left = (cap) => Math.max(1, Math.min(cap, LIMITS.VIDEO_TOTAL_MS - (Date.now() - started)));
            const wait = (event, ms, message) => new Promise((resolve, reject) => {
                const timer = root.setTimeout(() => { cleanup(); reject(new ConvertError('timeout', message)); }, ms);
                const ok = () => { cleanup(); resolve(); };
                const bad = () => { cleanup(); reject(new ConvertError('unsupported', 'This editor cannot play this video, so no pictures can be taken from it.')); };
                const cleanup = () => { root.clearTimeout(timer); video.removeEventListener(event, ok); video.removeEventListener('error', bad); };
                video.addEventListener(event, ok);
                video.addEventListener('error', bad);
            });
            try {
                video.src = url;
                await wait('loadeddata', left(LIMITS.VIDEO_LOAD_MS), 'The video took too long to open.');
                const vw = video.videoWidth;
                const vh = video.videoHeight;
                if (!vw || !vh) fail('The video has no picture track this editor can show.', 'unsupported');
                if (vw * vh > LIMITS.MAX_PIXELS) fail('The video frame is larger than the ' + LIMITS.MAX_PIXELS / 1e6 + ' megapixel limit.', 'too-large');
                const width = Math.min(vw, maxWidth);
                const height = Math.max(1, Math.round(vh * width / vw));
                const canvas = canvasOf(width, height);
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                const frames = [];
                for (const fraction of fractions) {
                    if (fraction > 0 && Number.isFinite(video.duration)) {
                        const at = Math.min(video.duration * fraction, Math.max(0, video.duration - 0.05));
                        const seeked = wait('seeked', left(LIMITS.SEEK_MS), 'Moving to a point in the video took too long.');
                        video.currentTime = at;
                        await seeked;
                    }
                    ctx.drawImage(video, 0, 0, width, height);
                    frames.push(new Uint8ClampedArray(ctx.getImageData(0, 0, width, height).data));
                }
                return { width, height, frames };
            } finally {
                video.removeAttribute('src');
                video.load();
                root.URL.revokeObjectURL(url);
            }
        },
    };

    let host = browserHost;
    /** Replaces browser services (Node tests). Pass nothing to restore the real ones. */
    function setHost(replacement) { host = replacement || browserHost; probes = new WeakMap(); }

    // ---------------------------------------------------------------- picture decoding

    const apngFrames = (bytes) => {
        let pos = 8;
        for (let n = 0; n < 4096 && pos + 12 <= bytes.length; n++) {
            const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
            const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
            if (type === 'acTL' && pos + 16 <= bytes.length) return ((bytes[pos + 8] << 24) | (bytes[pos + 9] << 16) | (bytes[pos + 10] << 8) | bytes[pos + 11]) >>> 0;
            if (type === 'IDAT' || type === 'IEND') return 1;
            pos += 12 + len;
        }
        return 1;
    };

    async function decodeTiff(bytes, notes) {
        const F = Fmt();
        if (bytes.length > F.MAX_TIFF_BYTES) fail('The TIFF is larger than the ' + Math.round(F.MAX_TIFF_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        if (!F.isTiff(bytes)) fail('This is not a TIFF file.');
        const UTIF = await host.loadLib('utif2.min.js', 'UTIF');
        const buffer = bytes.slice().buffer;
        const ifds = UTIF.decode(buffer);
        if (!ifds || !ifds.length) fail('No picture was found in the TIFF.');
        const ifd = ifds[0];
        const width = ifd.t256 && ifd.t256[0];
        const height = ifd.t257 && ifd.t257[0];
        const bad = F.checkPixels(width, height, LIMITS.MAX_PIXELS);
        if (bad) fail(bad, 'too-large');
        UTIF.decodeImage(buffer, ifd);
        const rgba = UTIF.toRGBA8(ifd);
        if (ifds.length > 1) notes.push('The TIFF has ' + ifds.length + ' pages. Only the first page is converted.');
        notes.push('If the TIFF holds more than 8 bits per colour, the extra detail is lost.');
        return { width: ifd.width, height: ifd.height, rgba: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, ifd.width * ifd.height * 4) };
    }

    async function decodePsd(bytes, notes) {
        const F = Fmt();
        if (bytes.length > F.MAX_PSD_BYTES) fail('The PSD is larger than the ' + Math.round(F.MAX_PSD_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const header = F.readPsdHeader(bytes);
        if (header.error) fail(header.error);
        const lib = await host.loadPsd();
        const psd = lib.readPsd(bytes, { skipLayerImageData: true, skipThumbnail: true, skipLinkedFilesData: true, useImageData: true, logMissingFeatures: false });
        const image = psd.imageData;
        if (!image || !image.data) fail('This file has no merged image. Save it again in Photoshop with Maximize Compatibility on.');
        notes.push('The result is the merged picture. Layers, masks, text, adjustment layers, guides and colour profile are not kept.');
        return { width: image.width, height: image.height, rgba: new Uint8ClampedArray(image.data.buffer.slice(image.data.byteOffset, image.data.byteOffset + image.width * image.height * 4)) };
    }

    async function decodeIcns(bytes, notes) {
        const F = Fmt();
        if (bytes.length > F.MAX_ICNS_BYTES) fail('The ICNS file is larger than the ' + Math.round(F.MAX_ICNS_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const parsed = F.parseIcns(bytes);
        if (parsed.error) fail(parsed.error);
        const entries = F.icnsEntries(bytes, parsed);
        const entry = entries.find((e) => !e.problem);
        if (!entry) fail(entries.length && entries[0].problem ? entries[0].problem : 'No icon in the file can be drawn.');
        notes.push('Only the largest icon (' + F.icnsLabel(entry) + ') is converted; the other sizes are left out.');
        if (entry.format === 'png') return host.decodeImage(bytes.subarray(entry.chunk.offset, entry.chunk.offset + entry.chunk.length), 'image/png');
        return F.decodeIcnsRaw(bytes, entry);
    }

    async function decodePicture(ext, bytes, notes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        if (ext === 'tif' || ext === 'tiff') return decodeTiff(bytes, notes);
        if (ext === 'psd') return decodePsd(bytes, notes);
        if (ext === 'icns') return decodeIcns(bytes, notes);
        if (ext === 'dds' || ext === 'exr' || ext === 'hdr') {
            const out = await Dec().decode(ext, bytes);
            if (out.error) fail(out.error);
            if (ext === 'dds') notes.push('Only the largest picture of the DDS is converted; smaller mip levels, cube faces and array slices are left out.');
            if (ext === 'exr' || ext === 'hdr') notes.push('The picture was tone mapped with automatic exposure and stored in 8 bits per colour, so its high dynamic range is lost.');
            return out;
        }
        if (ext === 'apng') {
            const frames = apngFrames(bytes);
            if (frames > 1) notes.push('The animation has ' + frames + ' frames. Only the first frame is converted.');
            return host.decodeImage(bytes, MIME.apng);
        }
        if (BROWSER.includes(ext)) return host.decodeImage(bytes, MIME[ext]);
        return fail('Files of this type cannot be converted here.', 'unsupported');
    }

    /** Puts transparent areas on white (JPEG has no transparency). Returns a new array and whether any pixel was see-through. */
    function flattenOnWhite(rgba, count) {
        const out = new Uint8ClampedArray(count * 4);
        let seen = false;
        for (let i = 0; i < count * 4; i += 4) {
            const a = rgba[i + 3];
            if (a !== 255) seen = true;
            out[i] = Math.round((rgba[i] * a + 255 * (255 - a)) / 255);
            out[i + 1] = Math.round((rgba[i + 1] * a + 255 * (255 - a)) / 255);
            out[i + 2] = Math.round((rgba[i + 2] * a + 255 * (255 - a)) / 255);
            out[i + 3] = 255;
        }
        return { data: out, seen };
    }

    async function encodePicture(px, format, notes) {
        const { width, height } = px;
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > LIMITS.MAX_PIXELS) fail('The picture size is not valid or is over the ' + LIMITS.MAX_PIXELS / 1e6 + ' megapixel limit.', 'too-large');
        if (!px.rgba || px.rgba.length < width * height * 4) fail('The picture data is cut short.');
        let rgba = px.rgba;
        if (format === 'jpg') {
            const flat = flattenOnWhite(rgba, width * height);
            rgba = flat.data;
            if (flat.seen) notes.push('Transparent areas were filled with white because JPEG cannot hold transparency.');
            notes.push('JPEG compresses with some loss of detail.');
        } else if (format === 'webp') notes.push('The WebP is saved with lossy compression (quality 92), so some detail is lost.');
        const data = await host.encode(rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba), width, height, MIME_OUT[format]);
        return { ok: true, ext: format, data, warnings: notes };
    }

    async function convertPicture(ext, format, bytes) {
        const notes = ['Metadata such as EXIF, colour profiles and comments is not carried over.'];
        const px = await decodePicture(ext, bytes, notes);
        return encodePicture(px, format, notes);
    }

    // ---------------------------------------------------------------- media reports

    const csvCell = (v) => /[",\r\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);

    function scanMedia(bytes) {
        const M = Meta();
        const kind = M.sniff(bytes);
        if (!kind) fail('This file is not a media container this editor can read.');
        const info = M.scan(kind, bytes);
        if (!info.ok) fail(info.error || 'The file could not be read.');
        return info;
    }

    function reportJson(info) {
        return JSON.stringify({
            container: info.container,
            durationSeconds: info.duration,
            properties: info.rows.map(([name, value]) => ({ name, value })),
            tracks: info.tracks,
            tags: info.tags.map(([name, value]) => ({ name, value })),
        }, null, 2) + '\n';
    }

    function reportText(info) {
        const lines = [];
        for (const [name, value] of info.rows) lines.push(name + ': ' + value);
        lines.push('', 'Tracks: ' + info.tracks.length);
        info.tracks.forEach((t, i) => lines.push('  ' + (i + 1) + '. ' + [t.kind, t.codec, t.detail].filter(Boolean).join(' | ')));
        lines.push('', 'Tags: ' + info.tags.length);
        for (const [name, value] of info.tags) lines.push('  ' + name + ': ' + value);
        return lines.join('\n') + '\n';
    }

    const REPORT_NOTES = ['Only the header information is read. The audio and picture data are not decoded or kept.'];

    function convertReport(format, bytes) {
        const info = scanMedia(bytes);
        const text = format === 'report-json' ? reportJson(info) : reportText(info);
        return { ok: true, ext: format === 'report-json' ? 'json' : 'txt', data: new TextEncoder().encode(text), warnings: REPORT_NOTES.slice() };
    }

    function midiDivision(bytes) { return bytes.length >= 14 ? (bytes[12] << 8) | bytes[13] : 0; }

    function convertMidi(format, bytes) {
        const info = scanMedia(bytes);
        if (!info.notes) fail('This file is not a MIDI file.');
        const notes = info.notes;
        const cap = notes.length;
        const notesNote = 'Only the note events the reader keeps (up to ' + cap + ' here) are written. Controller, pitch bend and system messages are not included.';
        if (format === 'midi-csv') {
            const lines = ['track,tick,note,velocity,duration'];
            for (const n of notes) lines.push([n.track + 1, n.start, n.note, n.velocity, n.end - n.start].map(csvCell).join(','));
            return { ok: true, ext: 'csv', data: new TextEncoder().encode(lines.join('\n') + '\n'), warnings: [notesNote, 'Times are in ticks. Use the ticks per quarter note from the JSON conversion to turn them into seconds.'] };
        }
        const tempo = info.rows.find((r) => r[0] === 'Tempo');
        const json = {
            container: info.container,
            ticksPerQuarterNote: midiDivision(bytes),
            tempo: tempo ? tempo[1] : null,
            durationSeconds: info.duration,
            tracks: info.tracks,
            tags: info.tags.map(([name, value]) => ({ name, value })),
            notes: notes.map((n) => ({ track: n.track + 1, channel: n.channel + 1, note: n.note, name: info.noteName(n.note), startTick: n.start, endTick: n.end, startSeconds: n.startSec, endSeconds: n.endSec, velocity: n.velocity })),
        };
        return { ok: true, ext: 'json', data: new TextEncoder().encode(JSON.stringify(json, null, 2) + '\n'), warnings: [notesNote, 'Only the first tempo is listed; the notes carry their own times in seconds.'] };
    }

    // ---------------------------------------------------------------- video frames

    /** Tiles equally sized RGBA frames into a grid with a dark gap. Pure. */
    function composeSheet(frames, width, height, columns, gap) {
        const rows = Math.ceil(frames.length / columns);
        const sw = columns * width + (columns + 1) * gap;
        const sh = rows * height + (rows + 1) * gap;
        if (sw * sh > LIMITS.MAX_PIXELS) fail('The contact sheet would be larger than the pixel limit.', 'too-large');
        const out = new Uint8ClampedArray(sw * sh * 4);
        for (let i = 0; i < out.length; i += 4) { out[i] = 24; out[i + 1] = 24; out[i + 2] = 24; out[i + 3] = 255; }
        frames.forEach((frame, index) => {
            const ox = gap + (index % columns) * (width + gap);
            const oy = gap + Math.floor(index / columns) * (height + gap);
            for (let y = 0; y < height; y++) out.set(frame.subarray(y * width * 4, (y + 1) * width * 4), ((oy + y) * sw + ox) * 4);
        });
        return { width: sw, height: sh, rgba: out };
    }

    async function convertVideo(ext, format, bytes) {
        if (bytes.length > LIMITS.MAX_BYTES) fail('The video is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const mime = VIDEO[ext];
        if (format === 'frame-png') {
            const shot = await host.captureFrames(bytes, mime, [0], 4096);
            const res = await encodePicture({ width: shot.width, height: shot.height, rgba: shot.frames[0] }, 'png', []);
            res.warnings = ['The picture is the first frame the editor can show, at the video size (at most 4096 pixels wide). Sound and the rest of the video are left out.'];
            return res;
        }
        const fractions = Array.from({ length: LIMITS.SHEET_FRAMES }, (_, i) => (i + 0.5) / LIMITS.SHEET_FRAMES);
        const shots = await host.captureFrames(bytes, mime, fractions, LIMITS.TILE_WIDTH);
        const sheet = composeSheet(shots.frames, shots.width, shots.height, LIMITS.SHEET_COLUMNS, LIMITS.SHEET_GAP);
        const res = await encodePicture(sheet, 'png', []);
        res.warnings = ['The sheet shows ' + shots.frames.length + ' pictures taken at equal steps through the video, each at most ' + LIMITS.TILE_WIDTH + ' pixels wide. The exact frame may differ slightly from the time asked for.'];
        return res;
    }

    // ---------------------------------------------------------------- FITS header

    function convertFits(bytes) {
        const parsed = Fits().parseFits(bytes);
        const json = {
            format: 'FITS',
            hdus: parsed.root.children.map((hdu, index) => ({
                index,
                name: hdu.name,
                type: hdu.dtype,
                axes: hdu.dims,
                cards: hdu.attrs.map((a) => ({ keyword: a.name, value: a.value })),
                notes: hdu.notes,
            })),
            notes: parsed.notes,
        };
        const warnings = ['Only the header cards are written. The picture and table data are not converted.'];
        if (parsed.truncated) warnings.push('The file has more items than the reader lists, so the list is cut short.');
        for (const n of parsed.notes) warnings.push(n);
        return { ok: true, ext: 'json', data: new TextEncoder().encode(JSON.stringify(json, null, 2) + '\n'), warnings };
    }

    // ---------------------------------------------------------------- menu

    /** What the browser engine can decode, by file: one probe per open file, answered on a later menu build. */
    let probes = new WeakMap();
    function browserSupports(ext, bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > LIMITS.MAX_PROBE_BYTES) return false;
        const known = probes.get(bytes);
        if (known !== undefined) return known === true;
        probes.set(bytes, 'pending');
        void (async () => {
            try { await host.decodeImage(bytes, MIME[ext]); probes.set(bytes, true); } catch { probes.set(bytes, false); }
        })();
        return false;
    }

    function targetsFor(ext, bytes) {
        const e = lower(ext);
        const out = [];
        if (DECODED.includes(e) || (BROWSER.includes(e) && browserSupports(e, bytes))) out.push(...PICTURE_TARGETS);
        if (REPORTS.includes(e)) out.push({ format: 'report-json', label: 'Report (JSON)' }, { format: 'report-txt', label: 'Report (text)' });
        if (MIDI.includes(e)) out.push({ format: 'midi-json', label: 'MIDI notes (JSON)' }, { format: 'midi-csv', label: 'MIDI notes (CSV)' });
        if (VIDEO[e] && host.canPlayVideo(VIDEO[e])) out.push({ format: 'frame-png', label: 'First frame (PNG)' }, { format: 'sheet-png', label: 'Contact sheet of 9 frames (PNG)' });
        if (FITS.includes(e)) out.push({ format: 'fits-json', label: 'Header cards (JSON)' });
        return out;
    }

    /** Resolves to { ok: true, ext, data, warnings } or { ok: false, error: { message } }. Never rejects. */
    async function convert(ext, format, bytes) {
        try {
            const e = lower(ext);
            if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
            if (bytes.length > LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
            if (PICTURE_TARGETS.some((t) => t.format === format) && (DECODED.includes(e) || BROWSER.includes(e))) return await convertPicture(e, format, bytes);
            if ((format === 'report-json' || format === 'report-txt') && REPORTS.includes(e)) return convertReport(format, bytes);
            if ((format === 'midi-json' || format === 'midi-csv') && MIDI.includes(e)) return convertMidi(format, bytes);
            if ((format === 'frame-png' || format === 'sheet-png') && VIDEO[e]) return await convertVideo(e, format, bytes);
            if (format === 'fits-json' && FITS.includes(e)) return convertFits(bytes);
            return fail(DECODED.concat(BROWSER, REPORTS, FITS).includes(e) ? 'Choose a different target format.' : 'Files of this type cannot be converted here.', 'unsupported');
        } catch (error) {
            const message = error instanceof ConvertError ? error.message : 'The file is damaged or could not be converted.';
            return { ok: false, error: { message } };
        }
    }

    return { LIMITS, ConvertError, targetsFor, convert, setHost, composeSheet, flattenOnWhite, apngFrames };
});
