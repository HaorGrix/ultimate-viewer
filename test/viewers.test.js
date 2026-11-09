import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { bootViewer } from './bootViewer.js';

const require = createRequire(import.meta.url);
const Zip = require('../src/webview/zipView.js');
const Docx = require('../src/webview/docxEditView.js');
const Builtin = require('../src/webview/builtinViewers.js');
const Media = require('../src/webview/mediaView.js');
const Image = require('../src/webview/imageView.js');
const Formats = require('../src/webview/formats.js');

describe('archive helpers', () => {
    it('recognises previewable images and maps their types', () => {
        expect(Zip.isPreviewImage('a/b/pic.PNG')).toBe(true);
        expect(Zip.isPreviewImage('notes.txt')).toBe(false);
        expect(Zip.isPreviewImage('noext')).toBe(false);
        expect(['svg', 'png', 'gif', 'webp', 'jpg', 'jpeg'].map(Zip.imageMimeType)).toEqual(['image/svg+xml', 'image/png', 'image/gif', 'image/webp', 'image/jpeg', 'image/jpeg']);
    });

    it('indents tree rows by folder depth and sorts names', () => {
        expect([Zip.indentFor('a'), Zip.indentFor('a/b'), Zip.indentFor('a/b/c.txt')]).toEqual([6, 18, 30]);
        expect(Zip.sortedNames({ files: { 'b': 1, 'a/': 1, 'a/x': 1 } })).toEqual(['a/', 'a/x', 'b']);
    });

    it('caps text previews in characters and marks any cut', () => {
        const small = new TextEncoder().encode('hello');
        expect(Zip.previewText(small, false)).toBe('hello');
        expect(Zip.previewText(small, true)).toBe('hello\n\n--- PREVIEW TRUNCATED ---');
        const big = new TextEncoder().encode('x'.repeat(Zip.TEXT_PREVIEW_CHARS + 10));
        const out = Zip.previewText(big, false);
        expect(out.startsWith('x'.repeat(Zip.TEXT_PREVIEW_CHARS))).toBe(true);
        expect(out.endsWith('--- PREVIEW TRUNCATED ---')).toBe(true);
    });

    it('reads a bounded prefix and refuses an oversize entry, for real zip entries', async () => {
        const zip = new JSZip();
        zip.file('big.txt', 'a'.repeat(5000));
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        const entry = loaded.files['big.txt'];
        const prefix = await Zip.readEntryPrefix(Formats, entry, 100);
        expect(prefix.bytes.length).toBeLessThanOrEqual(100);
        expect(prefix.truncated).toBe(true);
        await expect(Zip.readEntryBytes(Formats, entry, 100)).rejects.toThrow();
        expect((await Zip.readEntryBytes(Formats, entry, 10000)).length).toBe(5000);
    });

    it('treats in-memory (tar style) entries the same way', async () => {
        const entry = { async: async () => new Uint8Array(50).fill(65) };
        const prefix = await Zip.readEntryPrefix(Formats, entry, 10);
        expect(prefix.bytes.length).toBe(10);
        expect(prefix.truncated).toBe(true);
        await expect(Zip.readEntryBytes(Formats, entry, 10)).rejects.toThrow(/too large/);
        expect((await Zip.readEntryBytes(Formats, entry, 100)).length).toBe(50);
    });
});

describe('Word helpers', () => {
    it('fits a page to the available width and never enlarges it', () => {
        expect(Docx.fitScale(1000, 500)).toBe(0.5);
        expect(Docx.fitScale(500, 1000)).toBe(1);
        expect(Docx.fitScale(0, 1000)).toBe(1);
    });
    it('reads page widths in pixels and points', () => {
        expect(Docx.pageWidthPx('816px')).toBe(816);
        expect(Docx.pageWidthPx('612pt')).toBeCloseTo(816, 0);
        expect(Docx.pageWidthPx('')).toBe(0);
        expect(Docx.pageWidthPx('auto')).toBe(0);
        expect(Docx.pageWidthPx('-5px')).toBe(0);
    });
    it('maps toolbar buttons to run properties and disables the ones that cannot be saved faithfully', () => {
        expect(Docx.FORMATS.bold).toBe('b');
        expect(Docx.ALIGNS['align-justify']).toBe('justify');
        expect(Docx.UNSUPPORTED).toContain('list-check');
        expect(Docx.UNSUPPORTED).not.toContain('bold');
    });
});

describe('PDF pre-check', () => {
    it('needs at least one object near the start', () => {
        expect(Builtin.hasPdfObjects(new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj'))).toBe(true);
        expect(Builtin.hasPdfObjects(new TextEncoder().encode('%PDF-1.4 just some text'))).toBe(false);
    });
});

describe('media helpers', () => {
    it('maps types', () => {
        expect(Media.mediaMimeType('mp3')).toBe('audio/mp3');
        expect(Media.mediaMimeType('xyz')).toBe('application/octet-stream');
        expect(Media.imageMimeType('svg')).toBe('image/svg+xml');
        expect(Media.isVideo('webm')).toBe(true);
        expect(Media.isVideo('mp3')).toBe(false);
    });

    it('maps the added audio and image types', () => {
        expect(['ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr'].map(Media.mediaMimeType)).toEqual(['audio/ogg', 'audio/flac', 'audio/mp4', 'audio/aac', 'audio/aiff', 'audio/amr']);
        for (const ext of ['ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr']) expect(Media.isVideo(ext)).toBe(false);
        expect([Media.imageMimeType('cur'), Media.imageMimeType('apng')]).toEqual(['image/x-icon', 'image/apng']);
    });

    const bytes = (...parts) => Uint8Array.from(parts.flat());
    const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
    const pad = new Array(16).fill(0);

    it('recognises audio files by their first bytes', () => {
        expect(Media.detectAudio(bytes(ascii('OggS'), pad), 'ogg')).toBe('ogg');
        expect(Media.detectAudio(bytes(ascii('fLaC'), pad), 'flac')).toBe('flac');
        expect(Media.detectAudio(bytes(ascii('FORM'), [0, 0, 0, 0], ascii('AIFF'), pad), 'aiff')).toBe('aiff');
        expect(Media.detectAudio(bytes(ascii('FORM'), [0, 0, 0, 0], ascii('AIFC'), pad), 'aif')).toBe('aiff');
        expect(Media.detectAudio(bytes(ascii('#!AMR'), pad), 'amr')).toBe('amr');
    });

    it('treats an AAC stream as audio only when the name says aac', () => {
        const adts = bytes([0xff, 0xf1, 0x50, 0x80], pad);
        expect(Media.detectAudio(adts, 'aac')).toBe('aac');
        expect(Media.detectAudio(adts, 'bin')).toBeNull();
    });

    it('does not call other binary data audio', () => {
        expect(Media.detectAudio(bytes(new Array(32).fill(7)), 'ogg')).toBeNull();
        expect(Media.detectAudio(bytes(ascii('OggS')), 'ogg')).toBeNull();
        expect(Media.detectAudio(null, 'ogg')).toBeNull();
    });

    it('recognises a Windows cursor only by a cursor header and the name cur', () => {
        const cur = bytes([0, 0, 2, 0, 1, 0], pad);
        expect(Media.detectCursor(cur, 'cur')).toBe('cur');
        expect(Media.detectCursor(cur, 'bin')).toBeNull();
        expect(Media.detectCursor(bytes([0, 0, 1, 0, 1, 0], pad), 'cur')).toBeNull();
        expect(Media.detectCursor(bytes([0, 0, 2, 0, 0, 0], pad), 'cur')).toBeNull();
    });
});

/** A jsdom page with the media view created directly, blob URLs counted and the image library replaced by a recorder. */
function mediaPage() {
    const { window } = bootViewer();
    const live = new Set();
    let n = 0;
    window.URL.createObjectURL = () => { const u = 'blob:test/' + n++; live.add(u); return u; };
    window.URL.revokeObjectURL = (u) => live.delete(u);
    window.HTMLMediaElement.prototype.pause = () => undefined;
    window.HTMLMediaElement.prototype.load = () => undefined;
    const attaches = [];
    window.UVImage = {
        ...window.UVImage,
        attach: (stage, img, onChange) => {
            const controls = { fits: 0, destroyed: 0, zooms: [], fit() { this.fits += 1; onChange(1); }, setZoom(z) { this.zooms.push(z); }, zoomIn() {}, zoomOut() {}, actual() {}, getZoom: () => 2, destroy() { this.destroyed += 1; } };
            attaches.push(controls);
            return controls;
        },
        readExif: () => ({}), formatExif: () => [],
    };
    const fallbacks = [];
    const panes = [];
    const fileData = { name: 'a.png', ext: 'png', bytes: new Uint8Array([1, 2, 3]), resourceUri: null, readOnly: false };
    const ctx = { fileData, t: (k) => k, showPane: (id) => panes.push(id), showFallback: async (err, kind) => { fallbacks.push([err.message, kind]); }, postMessage: () => undefined };
    const view = Media.createMediaView(ctx, window);
    return { window, live, attaches, fallbacks, panes, fileData, view };
}

describe('media viewer memory', () => {
    it('revokes the image URL when another image replaces it', () => {
        const { live, view } = mediaPage();
        view.renderImage();
        expect(live.size).toBe(1);
        view.renderImage();
        expect(live.size).toBe(1);
        view.destroy();
        expect(live.size).toBe(0);
    });

    it('revokes audio and video URLs when the viewer is replaced', () => {
        const { live, view, fileData } = mediaPage();
        Object.assign(fileData, { name: 'a.mp3', ext: 'mp3' });
        view.renderMedia();
        Object.assign(fileData, { name: 'b.mp4', ext: 'mp4' });
        view.renderMedia();
        expect(live.size).toBe(1);
        view.destroy();
        expect(live.size).toBe(0);
    });

    it('releases everything when the image cannot be drawn, then shows the preview', () => {
        const { window, live, attaches, fallbacks, view } = mediaPage();
        view.renderImage();
        window.document.getElementById('image-preview').onerror();
        expect(live.size).toBe(0);
        expect(attaches[0].destroyed).toBe(1);
        expect(fallbacks).toEqual([['The browser could not draw this image.', 'png']]);
    });

    it('releases everything when the player fails', () => {
        const { window, live, fallbacks, view, fileData } = mediaPage();
        Object.assign(fileData, { name: 'a.mp3', ext: 'mp3' });
        view.renderMedia();
        window.document.querySelector('audio').dispatchEvent(new window.Event('error'));
        expect(live.size).toBe(0);
        expect(fallbacks[0][0]).toBe('The player could not play this file.');
    });

    it('does not make a URL for streamed files', () => {
        const { live, view, fileData } = mediaPage();
        Object.assign(fileData, { bytes: null, resourceUri: 'https://stream.test/a.png' });
        view.renderImage();
        expect(live.size).toBe(0);
    });
});

describe('image viewer re-init', () => {
    it('fits the new image when it loads, and does not stack load handlers across re-inits', () => {
        const { window, attaches, view } = mediaPage();
        const img = window.document.getElementById('image-preview');
        for (let i = 0; i < 3; i++) view.renderImage();
        expect(attaches).toHaveLength(3);
        expect(attaches.slice(0, 2).every((c) => c.destroyed === 1)).toBe(true);
        img.onload();
        expect(attaches[2].fits).toBe(1);
        expect(attaches[0].fits).toBe(0);
        expect(attaches[1].fits).toBe(0);
    });

    it('clears the previous image first so the controls wait for the new one', () => {
        const { window, view } = mediaPage();
        const img = window.document.getElementById('image-preview');
        img.setAttribute('src', 'blob:old');
        view.renderImage();
        expect(img.getAttribute('src')).toMatch(/^blob:test\//);
    });

    it('applies a remembered zoom after the image has loaded and fitted', () => {
        const { window, attaches, view } = mediaPage();
        view.renderImage();
        view.restoreImageState({ zoom: 3 });
        expect(attaches[0].zooms).toEqual([]);
        window.document.getElementById('image-preview').onload();
        expect(attaches[0].fits).toBe(1);
        expect(attaches[0].zooms).toEqual([3]);
        expect(view.captureImageState()).toEqual({ zoom: 2 });
    });
});

describe('image controls', () => {
    it('detach their load listener when destroyed', () => {
        const listeners = new Map();
        const img = {
            complete: false, naturalWidth: 0, style: {},
            addEventListener: (type, fn) => listeners.set(type + fn.name, fn),
            removeEventListener: (type, fn) => listeners.delete(type + fn.name),
        };
        const stage = { addEventListener() {}, removeEventListener() {}, clientWidth: 100, clientHeight: 100 };
        const controls = Image.attach(stage, img, () => undefined);
        expect(listeners.size).toBe(1);
        controls.destroy();
        expect(listeners.size).toBe(0);
        controls.setZoom(2);
        expect(controls.getZoom()).toBe(2);
    });
});
