/* Media conversions for the Convert menu: audio to WAV or AIFF, pictures to ICO, GIF, BMP, TIFF and PDF, subtitles between
 * SRT, VTT, LRC, ASS and MicroDVD, and 3D models between glTF, GLB, OBJ, STL and PLY. This file joins the pure modules
 * (mediaAudioCore, mediaImageCore, mediaSubtitleCore, mediaGltfCore) to the page: it decodes audio with the page's Web Audio
 * decoder and pictures with createImageBitmap and a canvas, then hands the numbers to the writers. Nothing is fetched and
 * nothing leaves the page. A format key may carry options after a colon, for example "wav:rate=16000,mono=1,start=2,end=9".
 * Classic script (window.UVMediaConvert); registers itself in window.UVConvertGroups. */
(function (root, factory) {
    const mod = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = mod;
    else {
        root.UVMediaConvert = mod;
        root.UVConvertGroups = Array.isArray(root.UVConvertGroups) ? root.UVConvertGroups : [];
        root.UVConvertGroups.push({ global: 'UVMediaConvert' });
    }
})(typeof self !== 'undefined' ? self : this, function (root) {
    'use strict';

    const dep = (name, path) => (typeof module === 'object' && module.exports ? require(path) : root[name]);
    const Audio = dep('UVMediaAudioCore', './mediaAudioCore.js');
    const Img = dep('UVMediaImageCore', './mediaImageCore.js');
    const Subs = dep('UVMediaSubtitleCore', './mediaSubtitleCore.js');
    const Gltf = dep('UVMediaGltfCore', './mediaGltfCore.js');
    const Mesh = dep('UVMeshConvert', './meshConvert.js');
    const MediaCore = dep('UVConvertMediaCore', '../../convertMediaCore.js');

    const AUDIO_NATIVE = Object.freeze(['wav', 'aiff', 'aif']);
    const AUDIO_WEB = Object.freeze(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'amr', 'wma']);
    const IMAGES = Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'ico']);
    const MIME = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif', ico: 'image/x-icon' });
    const MESH_SOURCES = Object.freeze(['stl', 'obj', 'ply']);

    class MediaError extends Error { constructor(code, message) { super(message); this.name = 'MediaError'; this.code = code; } }
    const fail = (message, code) => { throw new MediaError(code || 'invalid', message); };
    const lower = (e) => String(e || '').toLowerCase();

    // ---------------------------------------------------------------- audio

    const WAV_TARGETS = Object.freeze([
        { format: 'wav', label: 'WAV, 16-bit PCM (.wav)' },
        { format: 'wav:mono=1', label: 'WAV, mono (.wav)' },
        { format: 'wav:rate=16000,mono=1', label: 'WAV, mono, 16000 Hz (.wav)' },
        { format: 'wav:rate=8000,mono=1', label: 'WAV, mono, 8000 Hz (.wav)' },
        { format: 'wav:rate=22050', label: 'WAV, 22050 Hz (.wav)' },
        { format: 'wav:rate=44100', label: 'WAV, 44100 Hz (.wav)' },
        { format: 'wav:rate=48000', label: 'WAV, 48000 Hz (.wav)' },
    ]);

    async function decodeWeb(bytes, ext) {
        const Ctx = root.OfflineAudioContext || root.webkitOfflineAudioContext;
        const sorry = 'This editor cannot decode ' + ext + ' audio.';
        if (typeof Ctx !== 'function') fail(sorry, 'unsupported');
        let buffer;
        try { buffer = await new Ctx(1, 1, 44100).decodeAudioData(bytes.slice().buffer); } catch { return fail(sorry, 'unsupported'); }
        if (buffer.length * buffer.numberOfChannels > Audio.LIMITS.MAX_SAMPLES) fail('The audio is longer than the ' + Math.round(Audio.LIMITS.MAX_SAMPLES / 1e6) + ' million sample conversion limit.', 'too-large');
        const channels = [];
        for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(Float32Array.from(buffer.getChannelData(c)));
        return { sampleRate: buffer.sampleRate, channels };
    }

    async function convertAudio(ext, target, bytes) {
        const colon = target.indexOf(':');
        const kind = colon < 0 ? target : target.slice(0, colon);
        if (kind !== 'wav' && kind !== 'aiff') fail('Choose a different target format.', 'unsupported');
        const opts = Audio.parseOptions(colon < 0 ? '' : target.slice(colon + 1));
        if (bytes.length > Audio.LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(Audio.LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const notes = [];
        let audio;
        if (ext === 'wav') audio = Audio.parseWav(bytes);
        else if (ext === 'aiff' || ext === 'aif') audio = Audio.parseAiff(bytes);
        else audio = await decodeWeb(bytes, ext);
        const before = audio;
        audio = Audio.process(audio, opts);
        if (opts.mono && before.channels.length > 1) notes.push('The channels were mixed into one, so left and right are no longer separate.');
        if (opts.rate && opts.rate !== before.sampleRate) notes.push('The sample rate changed from ' + before.sampleRate + ' to ' + opts.rate + ' Hz with simple resampling, which can slightly dull high sounds.');
        if (opts.start !== undefined || opts.end !== undefined) notes.push('The audio was trimmed to the chosen start and end times.');
        if (!AUDIO_NATIVE.includes(ext)) notes.push('The sound was decoded from a compressed file and is now uncompressed, so the file is much larger. Tags and cover art are not kept.');
        else notes.push('Tags and other extra chunks are not kept. The samples are rounded to 16 bits.');
        const data = kind === 'wav' ? Audio.writeWav(audio.channels, audio.sampleRate) : Audio.writeAiff(audio.channels, audio.sampleRate);
        return { ok: true, ext: kind, data, warnings: notes };
    }

    // ---------------------------------------------------------------- pictures

    function newCanvas(w, h) {
        if (typeof root.OffscreenCanvas === 'function') return new root.OffscreenCanvas(w, h);
        const canvas = root.document.createElement('canvas'); canvas.width = w; canvas.height = h; return canvas;
    }
    async function canvasPng(canvas) {
        const blob = typeof canvas.convertToBlob === 'function' ? await canvas.convertToBlob({ type: 'image/png' })
            : await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) fail('The picture could not be encoded.', 'internal');
        return new Uint8Array(await blob.arrayBuffer());
    }

    async function decodeImage(bytes, ext) {
        const limit = MediaCore.checkBytes(bytes);
        if (!limit.ok) fail(limit.error, 'too-large');
        let bitmap;
        try { bitmap = await root.createImageBitmap(new root.Blob([bytes], { type: MIME[ext] || 'application/octet-stream' })); } catch { return fail('This editor cannot decode this picture.', 'unsupported'); }
        const check = MediaCore.checkPixels(bitmap.width, bitmap.height);
        if (!check.ok) { bitmap.close(); fail(check.error, 'too-large'); }
        return bitmap;
    }

    function readPixels(bitmap) {
        const canvas = newCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bitmap, 0, 0);
        const px = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        return { width: px.width, height: px.height, data: px.data };
    }

    async function iconPng(bitmap, size) {
        const canvas = newCanvas(size, size);
        const ctx = canvas.getContext('2d');
        const scale = Math.min(size / bitmap.width, size / bitmap.height);
        const w = Math.max(1, Math.round(bitmap.width * scale)); const h = Math.max(1, Math.round(bitmap.height * scale));
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
        return canvasPng(canvas);
    }

    const ICO_SETS = Object.freeze({ ico: Img.ICO_SIZES, 'ico-small': [16, 32, 48] });

    async function convertImage(ext, target, bytes) {
        const bitmap = await decodeImage(bytes, ext);
        try {
            const notes = [];
            if (ext === 'gif') notes.push('Only the first picture of the GIF is converted; animation is lost.');
            if (ICO_SETS[target]) {
                const sizes = ICO_SETS[target];
                const entries = [];
                for (const size of sizes) entries.push({ size, png: await iconPng(bitmap, size) });
                if (bitmap.width !== bitmap.height) notes.push('The picture is not square, so it is fitted inside each icon with empty space around it.');
                if (Math.max(bitmap.width, bitmap.height) < Math.max(...sizes)) notes.push('The picture is smaller than the largest icon size, so it was enlarged and looks soft there.');
                return { ok: true, ext: 'ico', data: Img.writeIco(entries), warnings: notes };
            }
            if (target === 'pdf') {
                const orientation = (ext === 'jpg' || ext === 'jpeg') ? Img.jpegOrientation(bytes) : 1;
                const info = (ext === 'jpg' || ext === 'jpeg') && orientation === 1 ? Img.jpegInfo(bytes) : null;
                if (info) {
                    notes.push('The JPEG is stored in the PDF as it is, without a second compression.');
                    return { ok: true, ext: 'pdf', data: await Img.writePdf([{ width: info.width, height: info.height, jpeg: bytes }]), warnings: notes };
                }
                const px = readPixels(bitmap);
                notes.push('The picture is stored in the PDF without loss, so the PDF can be larger than the original file.');
                return { ok: true, ext: 'pdf', data: await Img.writePdf([{ width: px.width, height: px.height, rgba: px.data }]), warnings: notes };
            }
            const px = readPixels(bitmap);
            let alpha = false;
            for (let i = 3; i < px.data.length; i += 4) if (px.data[i] !== 255) { alpha = true; break; }
            if (target === 'bmp-24') {
                if (alpha) notes.push('BMP with 24 bits has no transparency; transparent areas were filled with white.');
                return { ok: true, ext: 'bmp', data: Img.writeBmp(px, 24), warnings: notes };
            }
            if (target === 'bmp-32') return { ok: true, ext: 'bmp', data: Img.writeBmp(px, 32), warnings: notes.concat(['Some programs ignore the transparency in a 32-bit BMP.']) };
            if (target === 'tiff') return { ok: true, ext: 'tiff', data: Img.writeTiff(px), warnings: notes.concat(['The TIFF is not compressed, so it is much larger than the original file. Metadata such as camera details is not kept.']) };
            if (target === 'gif') {
                const gif = Img.writeGif(px);
                notes.push('GIF holds at most 256 colours' + (gif.transparent ? ', and a pixel is either fully see-through or solid' : '') + ', so photographs lose detail.');
                return { ok: true, ext: 'gif', data: gif.data, warnings: notes };
            }
            return fail('Choose a different target format.', 'unsupported');
        } finally { bitmap.close(); }
    }

    // ---------------------------------------------------------------- 3D

    async function convertModel(ext, target, bytes) {
        if (target !== 'gltf' && target !== 'glb') fail('Choose a different target format.', 'unsupported');
        if (ext === 'gltf' || ext === 'glb') {
            if (ext === target) fail('Choose a different target format.', 'unsupported');
            const r = ext === 'gltf' ? Gltf.gltfToGlb(bytes) : Gltf.glbToGltf(bytes);
            return { ok: true, ext: target, data: r.data, warnings: r.notes };
        }
        if (bytes.length > Mesh.LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(Mesh.LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        const notes = new Set();
        const tris = Mesh.readMesh(ext, bytes, notes);
        const r = Gltf.trianglesToGltf(tris, target === 'glb');
        r.notes.forEach((n) => notes.add(n));
        return { ok: true, ext: target, data: r.data, warnings: Array.from(notes) };
    }

    // ---------------------------------------------------------------- public API

    /** The targets a source extension can become, as [{ format, label, ext }]. Empty for other extensions. */
    function targetsFor(ext) {
        const e = lower(ext);
        const out = [];
        if (AUDIO_NATIVE.includes(e) || AUDIO_WEB.includes(e)) {
            for (const t of WAV_TARGETS) out.push({ format: t.format, label: t.label, ext: 'wav' });
            if (e === 'wav') out.push({ format: 'aiff', label: 'AIFF, 16-bit (.aiff)', ext: 'aiff' });
        }
        if (IMAGES.includes(e)) {
            if (e !== 'ico') out.push({ format: 'ico', label: 'Icon with 6 sizes (.ico)', ext: 'ico' }, { format: 'ico-small', label: 'Icon with 3 sizes (.ico)', ext: 'ico' });
            if (e !== 'gif') out.push({ format: 'gif', label: 'GIF, first frame (.gif)', ext: 'gif' });
            if (e !== 'bmp') out.push({ format: 'bmp-24', label: 'BMP, 24-bit (.bmp)', ext: 'bmp' }, { format: 'bmp-32', label: 'BMP, 32-bit with transparency (.bmp)', ext: 'bmp' });
            out.push({ format: 'tiff', label: 'TIFF, uncompressed (.tiff)', ext: 'tiff' }, { format: 'pdf', label: 'PDF, one page (.pdf)', ext: 'pdf' });
        }
        for (const t of Subs.targetsFor(e)) out.push(t);
        if (e === 'gltf') out.push({ format: 'glb', label: 'GLB (.glb)', ext: 'glb' });
        else if (e === 'glb') out.push({ format: 'gltf', label: 'glTF (.gltf)', ext: 'gltf' });
        else if (MESH_SOURCES.includes(e)) out.push({ format: 'glb', label: 'GLB (.glb)', ext: 'glb' }, { format: 'gltf', label: 'glTF (.gltf)', ext: 'gltf' });
        return out;
    }

    /** Converts bytes. Returns a promise of { ok: true, ext, data, warnings } or { ok: false, error: { code, message } }. Never rejects. */
    async function convert(ext, target, bytes) {
        try {
            if ([Audio, Img, Subs, Gltf, Mesh, MediaCore].some((d) => !d)) fail('FileGrix was updated and this window still has the old version. Reload the window and try again.', 'skew');
            const e = lower(ext);
            if (!(bytes instanceof Uint8Array)) fail('The file has no data to convert.');
            if (AUDIO_NATIVE.includes(e) || AUDIO_WEB.includes(e)) return await convertAudio(e, String(target), bytes);
            if (!targetsFor(e).some((t) => t.format === target)) fail(IMAGES.includes(e) || Subs.SOURCES.includes(e) || e === 'gltf' || e === 'glb' || MESH_SOURCES.includes(e) ? 'Choose a different target format.' : 'Files of this type cannot be converted here.', 'unsupported');
            if (IMAGES.includes(e)) return await convertImage(e, target, bytes);
            if (Subs.SOURCES.includes(e)) return Subs.convert(e, target, bytes);
            return await convertModel(e, target, bytes);
        } catch (err) {
            if (err instanceof RangeError) return { ok: false, error: { code: 'too-large', message: 'The file is too large to convert here.' } };
            if (err && typeof err.code === 'string' && typeof err.message === 'string' && /Error$/.test(err.name)) return { ok: false, error: { code: err.code, message: err.message } };
            return { ok: false, error: { code: 'internal', message: 'The conversion failed unexpectedly.' } };
        }
    }

    return { targetsFor, convert };
});
