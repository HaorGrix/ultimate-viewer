/* Audio, video and image viewers. Files over the size limit arrive as a streaming URL; smaller ones as bytes that
 * are wrapped in a blob URL. Every blob URL made here is released when the viewer is replaced or fails.
 * The zoom and pan logic is in imageView.js. Loaded as a classic script (window.UVMediaView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVMediaView = factory();
        if (root.UVRegistry) root.UVMediaView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm'];
    const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr'];
    const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg', 'cur', 'apng'];
    const MEDIA_MIME = {
        mp3: 'audio/mp3', wav: 'audio/wav', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
        ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', aiff: 'audio/aiff', amr: 'audio/amr',
    };
    const IMAGE_MIME = { svg: 'image/svg+xml', png: 'image/png', apng: 'image/apng', gif: 'image/gif', webp: 'image/webp', cur: 'image/x-icon', ico: 'image/x-icon' };

    const ascii = (bytes, from, to) => String.fromCharCode.apply(null, Array.from(bytes.subarray(from, to)));

    /**
     * Names the audio kind of a file whose type UVFormats.sniff does not know, from its first bytes. AAC streams (ADTS)
     * have only a weak signature, so they also need the file name to say so.
     */
    function detectAudio(bytes, ext) {
        if (!bytes || bytes.length < 12) return null;
        if (ascii(bytes, 0, 4) === 'OggS') return 'ogg';
        if (ascii(bytes, 0, 4) === 'fLaC') return 'flac';
        if (ascii(bytes, 0, 4) === 'FORM' && /^AIF[FC]$/.test(ascii(bytes, 8, 12))) return 'aiff';
        if (ascii(bytes, 0, 5) === '#!AMR') return 'amr';
        if (ext === 'aac' && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return 'aac';
        return null;
    }

    /** Names a Windows cursor (.cur): an icon directory whose type field is 2. The name must say cur because the signature is shared with other binary files. */
    function detectCursor(bytes, ext) {
        if (ext !== 'cur' || !bytes || bytes.length < 6) return null;
        return bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 2 && bytes[3] === 0 && (bytes[4] > 0 || bytes[5] > 0) ? 'cur' : null;
    }

    const mediaMimeType = (ext) => MEDIA_MIME[ext] || 'application/octet-stream';
    const imageMimeType = (ext) => IMAGE_MIME[ext] || 'image/jpeg';
    const isVideo = (ext) => VIDEO_EXTENSIONS.includes(ext);

    /** Builds the media and image viewers bound to the shared viewer context (see registry.js). `win` is the page's global object. */
    function createMediaView(ctx, win) {
        const { fileData } = ctx;
        const doc = win.document;
        const $ = (id) => doc.getElementById(id);
        const urls = [];
        let controls = null;
        let pendingZoom = null;
        let aiffEpoch = 0;
        /** Rotate, crop, resize and save-as-new-file controls; absent when the editor scripts are not loaded (older cached pages). */
        const imageEdit = win.UVImageEditUi && win.UVImageEditCore ? win.UVImageEditUi.create(ctx, win) : null;
        /** Tag and metadata editor for audio files and pictures; absent when its scripts are not loaded. */
        const metaEdit = win.UVMetaEditUi ? win.UVMetaEditUi.create(ctx, win) : null;
        /** Lossless cutting of mp4, mov and m4a files; absent when its scripts are not loaded. */
        const videoCut = win.UVVideoCutUi && win.UVMp4 && win.UVMp4Cut && win.UVMkv ? win.UVVideoCutUi.create(ctx, win) : null;

        function blobUrl(bytes, type) {
            const url = win.URL.createObjectURL(new win.Blob([bytes], { type }));
            urls.push(url);
            return url;
        }

        function releaseUrls() {
            for (const url of urls.splice(0)) win.URL.revokeObjectURL(url);
        }

        function stopPlayers() {
            doc.querySelectorAll('#media-player-container audio, #media-player-container video').forEach((el) => {
                if (typeof el.pause === 'function') el.pause();
                el.removeAttribute('src');
                if (typeof el.load === 'function') el.load();
            });
        }

        function destroy() {
            aiffEpoch++;
            stopPlayers();
            if (controls) {
                controls.destroy();
                controls = null;
            }
            if (imageEdit) imageEdit.destroy();
            if (metaEdit) metaEdit.destroy();
            if (videoCut) videoCut.destroy();
            const img = $('image-preview');
            if (img) {
                img.onload = null;
                img.onerror = null;
            }
            releaseUrls();
        }

        /** Gives up on the player or the image: everything made for it is released, then the preview page shows. */
        function fail(message) {
            destroy();
            void ctx.showFallback(new Error(message), fileData.ext);
        }

        function renderMedia() {
            destroy();
            const container = $('media-player-container');
            container.innerHTML = '';
            // Prefer the streamed resource URL; fall back to an in-memory blob.
            let mediaUrl = fileData.resourceUri;
            if (!mediaUrl) {
                if (!fileData.bytes) throw new Error('No file content loaded');
                mediaUrl = fileData.ext === 'aiff' ? null : blobUrl(fileData.bytes, mediaMimeType(fileData.ext));
            }
            const player = doc.createElement(isVideo(fileData.ext) ? 'video' : 'audio');
            player.addEventListener('error', () => fail('The player could not play this file.'));
            if (fileData.ext === 'aiff' && win.UVAiffCore) {
                // The player does not decode AIFF: the sound is copied into a WAV first.
                const epoch = ++aiffEpoch;
                (async () => {
                    const source = fileData.bytes || new Uint8Array(await (await win.fetch(fileData.resourceUri)).arrayBuffer());
                    if (epoch !== aiffEpoch) return;
                    player.src = blobUrl(win.UVAiffCore.toWav(source), 'audio/wav');
                })().catch((error) => { if (epoch === aiffEpoch) fail(error && error.message ? error.message : 'The player could not play this file.'); });
            } else player.src = mediaUrl;
            player.controls = true;
            player.autoplay = false;
            container.appendChild(player);
            if (!isVideo(fileData.ext)) {
                const badge = doc.createElement('div');
                badge.style.fontSize = '4rem';
                badge.textContent = '🎵';
                container.insertBefore(badge, player);
            }
            ctx.showPane('media-viewer');
            if (metaEdit) metaEdit.sync();
            if (videoCut) videoCut.sync();
        }

        async function fillImageDetails(panel, img) {
            const t = ctx.t;
            panel.textContent = '';
            const isJpeg = ['jpg', 'jpeg'].includes(fileData.ext);
            const rows = [[t('Format'), fileData.ext.toUpperCase()], [t('Dimensions'), `${img.naturalWidth} x ${img.naturalHeight}`]];
            let bytes = fileData.bytes;
            if (!bytes && fileData.resourceUri && isJpeg) {
                try {
                    const response = await win.fetch(fileData.resourceUri);
                    bytes = new win.Uint8Array((await response.arrayBuffer()).slice(0, 262144));
                } catch (error) {
                    console.warn('Could not read the photo details:', error);
                }
            }
            if (bytes) win.UVImage.formatExif(win.UVImage.readExif(bytes)).forEach(([label, value]) => rows.push([t(label), value]));
            if (rows.length === 2 && isJpeg) rows.push([t('Camera'), t('No photo details in this file')]);
            const list = doc.createElement('dl');
            rows.forEach(([label, value]) => {
                const dt = doc.createElement('dt');
                dt.textContent = label;
                const dd = doc.createElement('dd');
                dd.textContent = value;
                list.append(dt, dd);
            });
            panel.appendChild(list);
        }

        function renderImage() {
            destroy();
            const img = $('image-preview');
            const stage = $('img-stage');
            const source = fileData.resourceUri
                ? fileData.resourceUri
                : fileData.bytes ? blobUrl(fileData.bytes, imageMimeType(fileData.ext)) : null;
            if (!source) throw new Error('No image content loaded');

            ctx.showPane('image-viewer');
            if (imageEdit) imageEdit.sync();
            if (metaEdit) metaEdit.sync();
            // The previous image must not count as loaded, or the new one would never be fitted.
            img.removeAttribute('src');
            const zoomLabel = $('img-zoom-level');
            controls = win.UVImage.attach(stage, img, (zoom) => { zoomLabel.textContent = Math.round(zoom * 100) + '%'; });
            img.onload = () => {
                $('img-size').textContent = `${img.naturalWidth} x ${img.naturalHeight}`;
                controls.fit();
                if (pendingZoom !== null) {
                    controls.setZoom(pendingZoom);
                    pendingZoom = null;
                }
            };
            img.onerror = () => fail('The browser could not draw this image.');
            img.src = source;

            $('img-zoom-in').onclick = () => controls.zoomIn();
            $('img-zoom-out').onclick = () => controls.zoomOut();
            $('img-fit').onclick = () => controls.fit();
            $('img-actual').onclick = () => controls.actual();
            const toggle = $('img-details-toggle');
            const panel = $('img-details');
            toggle.onclick = async () => {
                const show = panel.classList.contains('hidden');
                panel.classList.toggle('hidden', !show);
                toggle.setAttribute('aria-pressed', String(show));
                if (show) await fillImageDetails(panel, img);
            };
            stage.focus({ preventScroll: true });
        }

        return {
            renderMedia, renderImage, destroy,
            captureImageState: () => (controls ? { zoom: controls.getZoom() } : null),
            restoreImageState(state) {
                if (!controls || !state || !(state.zoom > 0)) return;
                const img = $('image-preview');
                if (img.complete && img.naturalWidth) controls.setZoom(state.zoom);
                else pendingZoom = state.zoom;
            },
        };
    }

    /** Registers audio, video and images with a registry. `getWin` returns the page's global object, looked up when first needed. */
    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createMediaView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'media',
            extensions: [...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS],
            kinds: [...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS],
            detect: (ctx) => detectAudio(ctx.fileData.bytes, ctx.fileData.ext),
            paneId: 'media-viewer',
            render: (ctx) => get(ctx).renderMedia(),
            destroy: () => view && view.destroy(),
        });
        registry.register({
            id: 'image',
            extensions: IMAGE_EXTENSIONS,
            kinds: IMAGE_EXTENSIONS.filter((e) => e !== 'jpeg'),
            detect: (ctx) => detectCursor(ctx.fileData.bytes, ctx.fileData.ext),
            paneId: 'image-viewer',
            /** A picture has no places to go to: a link to one simply opens it. */
            locations: getWin().UVLocation.KINDS,
            goTo: () => true,
            render: (ctx) => get(ctx).renderImage(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.captureImageState() : null),
            restoreState: (state) => view && view.restoreImageState(state),
        });
    }

    return { createMediaView, registerWith, mediaMimeType, imageMimeType, isVideo, detectAudio, detectCursor };
});
