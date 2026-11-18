/* Lossless video cutting for mp4 and mov files (and the sound-only m4a): keep one or several time ranges, cut out the
 * middle, split into several files, drop or keep only the sound, turn the picture with the rotation flag and drop the
 * metadata. Nothing is decoded or encoded: the chosen frames and sound blocks are copied byte for byte, so the quality
 * is exactly the quality of the original. Opt-in through the allowEditing setting (the host sets fileData.copyEditing).
 * The original is never changed: the result is a new file written by the extension from a plan made here (mp4Core.js
 * reads the index of the video, mp4Cut.js plans the cut). Loaded as a classic script (window.UVVideoCutUi). */
(function (root, factory) {
    root.UVVideoCutUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['mp4', 'mov', 'm4a'];
    /** The shortest part, in seconds. */
    const MIN_PART = 0.05;
    /** The most keyframe marks drawn on the timeline. */
    const MAX_TICKS = 240;
    /** A video the page may have to read whole when the editor cannot serve parts of a file. */
    const MAX_WHOLE_FILE = 1024 * 1024 * 1024;
    /** The most video data read into memory to make one picture. */
    const MAX_CAPTURE_BYTES = 128 * 1024 * 1024;

    /** Builds the cutting panel for the media pane. `win` is the page's global object. Returns { sync, destroy }. */
    function create(ctx, win) {
        const Mp4 = win.UVMp4;
        const Cut = win.UVMp4Cut;
        const doc = win.document;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        const $ = (id) => doc.getElementById(id);
        const ui = {};
        let built = false;
        let open = false;
        let epoch = 0;
        let movie = null;
        let reader = null;
        let parts = [];
        let resolved = [];
        let awaiting = false;
        let previewTimer = 0;
        let rotationNow = 0;
        let ticks = [];
        let lastLeftOut = 0;
        let awaitingFrame = false;

        function el(tag, props, children) {
            const node = Object.assign(doc.createElement(tag), props || {});
            (children || []).forEach((child) => node.append(child));
            return node;
        }
        const button = (text, id) => el('button', { type: 'button', className: 'tb-btn', id, textContent: t(text) });
        const group = (legend, children) => el('fieldset', null, [el('legend', { textContent: t(legend) })].concat(children));
        const labelled = (id, text, control) => el('label', { htmlFor: id }, [el('span', { textContent: t(text) }), control]);
        const option = (value, text) => el('option', { value: String(value), textContent: t(text) });
        const say = (text) => { ui.status.textContent = text; };
        /** The player of the file: a video element, or an audio element for a sound-only file. */
        const video = () => doc.querySelector('#media-player-container video, #media-player-container audio');
        const duration = () => (movie ? movie.duration : 0);

        function explain(error) {
            const known = {
                'not-mp4': 'This file is not an MP4 or MOV video, so it cannot be cut here.',
                fragmented: 'This video is stored in fragments, as a recording or streaming format does. It cannot be cut without re-encoding.',
                'no-index': 'This video has no index, which usually means the recording was not finished. It cannot be cut.',
                protected: 'This video is protected, so it cannot be cut.',
                'complex-edits': 'The timeline of this video is too complex to cut without re-encoding.',
                'too-large': 'This video is too large to be cut here.',
                truncated: 'The file ends before the last frames of the video, so it cannot be cut.',
                'open-gop': 'The keyframes of this video do not allow a clean cut.',
                'too-short': 'A part is too short to hold a whole frame.',
                empty: 'There is nothing to keep.',
                'nothing-left': 'Nothing would be left to save.',
                'no-media': 'The file has no picture or sound to cut.',
            };
            const code = error && error.code;
            if (code && known[code]) return t(known[code]);
            return t('The video could not be read: {reason}', { reason: error && error.message ? error.message : String(error) });
        }

        // ---- reading the file ------------------------------------------------------------------------------------

        /** A reader over the file: byte ranges of the streamed file, or the bytes the page already has. */
        async function makeReader() {
            if (fileData.bytes) return Mp4.bytesReader(fileData.bytes);
            const url = fileData.resourceUri;
            if (!url) throw new Error('No file content loaded');
            const first = await win.fetch(url, { headers: { Range: 'bytes=0-0' } });
            if (first.status === 200) {
                // The editor did not honour the range: the answer is the whole file.
                const length = Number(first.headers.get('Content-Length') || 0);
                if (length > MAX_WHOLE_FILE) throw Object.assign(new Error('too large'), { code: 'too-large' });
                return Mp4.bytesReader(new Uint8Array(await first.arrayBuffer()));
            }
            const range = first.headers.get('Content-Range') || '';
            const size = Number(range.split('/')[1]);
            if (first.status !== 206 || !Number.isFinite(size) || size <= 0) throw new Error('The file size is not known.');
            if (first.body && typeof first.body.cancel === 'function') first.body.cancel().catch(() => undefined);
            return {
                size,
                async read(start, end) {
                    const response = await win.fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } });
                    if (response.status !== 206) throw new Error('The editor did not return the part of the file that was asked for.');
                    const bytes = new Uint8Array(await response.arrayBuffer());
                    if (bytes.length !== end - start) throw new Error('The file could not be read to its end.');
                    return bytes;
                },
            };
        }

        // ---- the parts -------------------------------------------------------------------------------------------

        /** Sorts the parts, drops the empty ones and joins the ones that touch or overlap. Returns true when something was joined. */
        function normalize() {
            const clean = parts
                .map((p) => ({ start: Math.max(0, Math.min(duration(), p.start)), end: Math.max(0, Math.min(duration(), p.end)) }))
                .filter((p) => p.end - p.start >= MIN_PART)
                .sort((a, b) => a.start - b.start);
            const out = [];
            let joined = false;
            for (const p of clean) {
                const last = out[out.length - 1];
                if (last && p.start <= last.end) {
                    last.end = Math.max(last.end, p.end);
                    joined = true;
                } else {
                    out.push({ start: p.start, end: p.end });
                }
            }
            parts = out;
            return joined;
        }

        function partRow(part, index) {
            const startId = 'vc-start-' + index;
            const endId = 'vc-end-' + index;
            const start = el('input', { type: 'text', id: startId, value: Cut.formatTime(part.start), inputMode: 'decimal', size: 10 });
            const end = el('input', { type: 'text', id: endId, value: Cut.formatTime(part.end), inputMode: 'decimal', size: 10 });
            start.dataset.index = String(index);
            end.dataset.index = String(index);
            start.dataset.edge = 'start';
            end.dataset.edge = 'end';
            const here = (edge) => {
                const b = button(edge === 'start' ? 'Start here' : 'End here', 'vc-' + edge + '-here-' + index);
                b.dataset.index = String(index);
                b.dataset.act = edge === 'start' ? 'start-here' : 'end-here';
                b.title = edge === 'start' ? t('Use the time of the player as the start of this part') : t('Use the time of the player as the end of this part');
                return b;
            };
            const remove = button('Remove', 'vc-remove-' + index);
            remove.dataset.index = String(index);
            remove.dataset.act = 'remove';
            remove.disabled = parts.length === 1;
            remove.title = t('Cut this part out of the result');
            return el('li', { className: 'vc-part' }, [
                el('span', { className: 'vc-part-name', textContent: t('Part {n}', { n: index + 1 }) }),
                labelled(startId, 'Start', start), here('start'),
                labelled(endId, 'End', end), here('end'),
                remove,
            ]);
        }

        function renderParts() {
            ui.list.textContent = '';
            parts.forEach((part, index) => ui.list.append(partRow(part, index)));
            ui.saveAs.classList.toggle('hidden', parts.length < 2);
            drawTimeline();
            schedulePreview();
        }

        // ---- timeline --------------------------------------------------------------------------------------------

        const percent = (seconds) => (duration() > 0 ? Math.max(0, Math.min(100, (seconds / duration()) * 100)) : 0).toFixed(3) + '%';

        function drawTimeline() {
            const line = ui.timeline;
            line.textContent = '';
            for (const time of ticks) line.append(el('span', { className: 'vc-key', style: `left:${percent(time)}` }));
            const shown = resolved.length ? resolved : parts.map((p) => ({ start: p.start, end: p.end }));
            for (const p of shown) line.append(el('span', { className: 'vc-seg', style: `left:${percent(p.start)};width:calc(${percent(p.end)} - ${percent(p.start)})` }));
            ui.playhead = el('span', { className: 'vc-play', style: `left:${percent(playhead())}` });
            line.append(ui.playhead);
            line.setAttribute('aria-label', t('Parts kept: {list}. Total length of the video: {length}.', {
                list: shown.map((p) => `${Cut.formatTime(p.start)} ${t('to')} ${Cut.formatTime(p.end)}`).join('; '),
                length: Cut.formatTime(duration()),
            }));
        }

        const playhead = () => { const v = video(); return v && Number.isFinite(v.currentTime) ? v.currentTime : 0; };

        function movePlayhead() {
            if (ui.playhead) ui.playhead.style.left = percent(playhead());
        }

        // ---- what will be cut ------------------------------------------------------------------------------------

        const keepMode = () => ui.sound.value === 'none' ? 'video' : ui.sound.value === 'only' ? 'audio' : 'all';
        const hasPicture = () => Boolean(movie && movie.tracks.some((track) => track.handler === 'vide' && track.samples && track.samples.count > 0));

        function schedulePreview() {
            win.clearTimeout(previewTimer);
            previewTimer = win.setTimeout(() => void preview(), 120);
        }

        async function preview() {
            if (!open || !movie) return;
            const token = epoch;
            try {
                const shown = await Cut.previewSegments(movie, parts, keepMode(), reader);
                if (token !== epoch) return;
                resolved = shown;
                const total = shown.reduce((sum, s) => sum + (s.end - s.start), 0);
                ui.result.textContent = t('The result is {count} in all, {length} long.', {
                    count: shown.length === 1 ? t('one part') : t('{n} parts', { n: shown.length }),
                    length: Cut.formatTime(total),
                });
                ui.detail.textContent = '';
                shown.forEach((s, index) => {
                    const notes = [];
                    if (s.requestedStart - s.start > 0.05) notes.push(t('It starts at the keyframe at {time}, before the time you chose, because a video can only be cut without loss at a keyframe.', { time: Cut.formatTime(s.start) }));
                    if (s.requestedEnd - s.end > 0.05 && s.requestedEnd <= duration() - 0.05) notes.push(t('It ends at {time}, a little before the time you chose, because the part that follows starts right after it and frames kept for the decoder would play in between.', { time: Cut.formatTime(s.end) }));
                    if (s.merged) notes.push(t('It joins two parts, because the gap between them is shorter than the space between keyframes and cannot be cut out without re-encoding.'));
                    ui.detail.append(el('li', { textContent: t('Part {n}: {from} to {to}.', { n: index + 1, from: Cut.formatTime(s.start), to: Cut.formatTime(s.end) }) + (notes.length ? ' ' + notes.join(' ') : '') }));
                });
                ui.save.disabled = awaiting;
                drawTimeline();
            } catch (error) {
                if (token !== epoch) return;
                resolved = [];
                ui.result.textContent = explain(error);
                ui.detail.textContent = '';
                ui.save.disabled = true;
                drawTimeline();
            }
        }

        // ---- saving ----------------------------------------------------------------------------------------------

        function stemOfName() {
            // eslint-disable-next-line no-control-regex
            const clean = String(fileData.name || 'video').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').replace(/\.[^.]*$/, '').trim();
            return (clean || 'video').slice(0, 120);
        }

        function ranges64(list) {
            const buffer = new ArrayBuffer(list.length * 2 * 8);
            const view = new DataView(buffer);
            list.forEach(([start, end], i) => {
                view.setFloat64(i * 16, start, true);
                view.setFloat64(i * 16 + 8, end, true);
            });
            return buffer;
        }

        async function saveCopy() {
            if (!open || awaiting || !movie) return;
            const token = epoch;
            const turnBy = Number(ui.turn.value);
            const rotation = turnBy === 0 || !hasPicture() || keepMode() === 'audio' ? null : (rotationNow + turnBy) % 360;
            const separate = parts.length > 1 && ui.separate.checked;
            const base = { keep: keepMode(), dropMetadata: ui.meta.checked, rotation };
            const ext = keepMode() === 'audio' ? 'm4a' : String(fileData.ext).toLowerCase();
            const stem = stemOfName();
            ui.save.disabled = true;
            say(t('Preparing the cut...'));
            try {
                const jobs = separate ? parts.map((p) => [p]) : [parts];
                const files = [];
                for (const [index, segments] of jobs.entries()) {
                    const plan = await Cut.planCut(movie, { ...base, segments }, reader);
                    if (token !== epoch) return;
                    const name = (separate ? `${stem} (part ${index + 1})` : `${stem} (cut)`) + '.' + ext;
                    files.push({ name, head: plan.head.buffer, ranges: ranges64(plan.ranges), dropped: plan.droppedTracks });
                }
                awaiting = true;
                ctx.postMessage({
                    type: 'videoCut',
                    format: ext,
                    sourceSize: reader.size,
                    parts: files.map((f) => ({ name: f.name, head: f.head, ranges: f.ranges })),
                }, files.flatMap((f) => [f.head, f.ranges]));
                say(t('Choose where to save the new file...'));
                const left = new Set();
                files.forEach((f) => f.dropped.forEach((d) => { if (d.handler !== 'soun' && d.handler !== 'vide') left.add(d.sampleEntry || d.handler); }));
                lastLeftOut = left.size;
            } catch (error) {
                say(explain(error));
                ui.save.disabled = false;
            }
        }

        function onFrameReply(message) {
            awaitingFrame = false;
            ui.frame.disabled = false;
            if (message.type === 'exportSaved') say(t('Saved {name}.', { name: String(message.name || '') }) + ' ' + t('The picture is exactly the frame that was on screen.'));
            else if (message.type === 'exportCancelled') say(t('Export cancelled.'));
            else say(String(message.message || t('The picture could not be saved.')));
        }

        function onHostMessage(event) {
            const message = event.data;
            if (!message || typeof message !== 'object') return;
            if (awaitingFrame && (message.type === 'exportSaved' || message.type === 'exportCancelled' || message.type === 'exportFailed')) { onFrameReply(message); return; }
            if (!awaiting) return;
            if (message.type === 'exportSaved') {
                awaiting = false;
                const saved = Number(message.count) > 1 ? t('Saved {count} files, starting with {name}.', { count: message.count, name: String(message.name || '') }) : t('Saved {name}.', { name: String(message.name || '') });
                say(saved + ' ' + t('No frame or sound was re-encoded.') + (lastLeftOut ? ' ' + t('Data tracks such as subtitles or timecode were left out.') : ''));
                ui.save.disabled = false;
            } else if (message.type === 'exportCancelled') {
                awaiting = false;
                say(t('Cut cancelled.'));
                ui.save.disabled = false;
            } else if (message.type === 'exportFailed') {
                awaiting = false;
                say(String(message.message || t('The video could not be cut.')));
                ui.save.disabled = false;
            }
        }

        // ---- one picture -----------------------------------------------------------------------------------------

        /** The picture on screen as a PNG, read back from the player. Throws when the page may not read the pixels of a video from another origin. */
        function pngFromPlayer(player) {
            const canvas = doc.createElement('canvas');
            canvas.width = player.videoWidth;
            canvas.height = player.videoHeight;
            canvas.getContext('2d').drawImage(player, 0, 0, canvas.width, canvas.height);
            return new Promise((resolve, reject) => {
                try {
                    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be made.'))), 'image/png');
                } catch (error) {
                    reject(error);
                }
            });
        }

        /**
         * The same picture without reading it from the player: the one group of frames that holds it is cut out of the video
         * (losslessly, with the cutter of this panel), played from memory, and drawn from there. The decoded frame is the same
         * one, because the frames of the cut are the original frames.
         */
        async function pngFromCut(at) {
            const frame = movie.reference.samples.duration[0] / movie.reference.samples.timescale || 0.04;
            const plan = await Cut.planCut(movie, { segments: [{ start: at, end: at + frame * 0.99 }], keep: 'video' }, reader);
            if (plan.totalSize > MAX_CAPTURE_BYTES) throw Object.assign(new Error('too large'), { code: 'capture-too-large' });
            const pieces = [plan.head];
            for (const [start, end] of plan.ranges) pieces.push(await reader.read(start, end));
            const url = win.URL.createObjectURL(new win.Blob(pieces, { type: 'video/mp4' }));
            const probe = doc.createElement('video');
            probe.muted = true;
            probe.preload = 'auto';
            try {
                probe.src = url;
                await new Promise((resolve, reject) => {
                    probe.addEventListener('loadeddata', resolve, { once: true });
                    probe.addEventListener('error', () => reject(new Error('The picture could not be decoded.')), { once: true });
                });
                // Half a millisecond into the frame, so a time that is exactly the start of a frame cannot round into the one before it.
                const target = Math.max(0, at - plan.segments[0].start) + 0.0005;
                await new Promise((resolve) => {
                    probe.addEventListener('seeked', resolve, { once: true });
                    probe.currentTime = target;
                });
                return await pngFromPlayer(probe);
            } finally {
                probe.removeAttribute('src');
                win.URL.revokeObjectURL(url);
            }
        }

        async function saveFrame() {
            const player = video();
            if (!open || !movie || !player || player.tagName !== 'VIDEO' || awaitingFrame) return;
            if (player.readyState < 2) { say(t('The video is not ready yet.')); return; }
            player.pause();
            ui.frame.disabled = true;
            // A player reports its new time as soon as a seek starts; the picture is there when the seek has ended.
            if (player.seeking) await new Promise((resolve) => player.addEventListener('seeked', resolve, { once: true }));
            const at = player.currentTime;
            say(t('Making the picture...'));
            try {
                let blob;
                try {
                    blob = await pngFromPlayer(player);
                } catch (error) {
                    if (!error || error.name !== 'SecurityError') throw error;
                    blob = await pngFromCut(at);
                }
                const data = await blob.arrayBuffer();
                awaitingFrame = true;
                ctx.postMessage({ type: 'exportFile', name: `${stemOfName()} (frame ${Cut.fileTime(at)}).png`, format: 'png', data }, [data]);
                say(t('Choose where to save the picture...'));
            } catch (error) {
                ui.frame.disabled = false;
                say(error && error.code === 'capture-too-large' ? t('The picture could not be made because this video holds too much data around that frame.') : explain(error));
            }
        }

        // ---- the panel -------------------------------------------------------------------------------------------

        function build() {
            built = true;
            ui.toggle = el('button', { type: 'button', className: 'tb-btn', id: 'vc-toggle', textContent: t('Cut video') });
            ui.toggle.setAttribute('aria-pressed', 'false');
            ui.toggle.setAttribute('aria-controls', 'vc-panel');
            ui.toggle.title = t('Trim, cut out parts, join or split this video without losing any quality, and save the result as a new file');
            ui.note = el('p', { className: 'vc-note', textContent: t('Nothing is re-encoded: the picture and the sound are copied exactly, so the quality stays the same. A part starts on the keyframe at or before the time you choose, and the original file is never changed.') });
            ui.timeline = el('div', { className: 'vc-timeline', id: 'vc-timeline' });
            ui.timeline.setAttribute('role', 'img');
            ui.list = el('ol', { className: 'vc-parts', id: 'vc-parts' });
            ui.split = button('Split at the player time', 'vc-split');
            ui.reset = button('Keep everything', 'vc-reset');
            ui.sound = el('select', { id: 'vc-sound' }, [option('all', 'Keep the sound'), option('none', 'Remove the sound'), option('only', 'Keep only the sound')]);
            ui.turn = el('select', { id: 'vc-turn' }, [option(0, 'As it is'), option(90, 'Turn right'), option(180, 'Turn upside down'), option(270, 'Turn left')]);
            ui.meta = el('input', { type: 'checkbox', id: 'vc-meta' });
            ui.separate = el('input', { type: 'checkbox', id: 'vc-separate' });
            ui.saveAs = el('label', { htmlFor: 'vc-separate', className: 'vc-check' }, [ui.separate, el('span', { textContent: t('Save each part as its own file') })]);
            ui.frame = button('Save the picture at the player time as PNG', 'vc-frame');
            ui.save = button('Save as new file', 'vc-save');
            ui.save.classList.add('tb-primary');
            ui.result = el('p', { className: 'vc-result', id: 'vc-result' });
            ui.detail = el('ul', { className: 'vc-detail', id: 'vc-detail' });
            ui.status = el('p', { className: 'vc-status', id: 'vc-status' });
            ui.status.setAttribute('role', 'status');
            ui.panel = el('div', { className: 'vc hidden', id: 'vc-panel' }, [
                ui.note,
                ui.timeline,
                group('Parts to keep', [ui.list, ui.split, ui.reset]),
                group('Sound and picture', [
                    labelled('vc-sound', 'Sound', ui.sound),
                    labelled('vc-turn', 'Picture', ui.turn),
                    el('label', { htmlFor: 'vc-meta', className: 'vc-check' }, [ui.meta, el('span', { textContent: t('Remove the location and other information stored in the file') })]),
                ]),
                (ui.frameGroup = group('One picture', [ui.frame])),
                ui.saveAs,
                ui.result,
                ui.detail,
                ui.save,
                ui.status,
            ]);
            ui.panel.setAttribute('role', 'group');
            ui.panel.setAttribute('aria-label', t('Cut video'));

            ui.toggle.addEventListener('click', () => void (open ? close() : openEditor()));
            ui.split.addEventListener('click', () => {
                const at = playhead();
                const index = parts.findIndex((p) => at > p.start + MIN_PART && at < p.end - MIN_PART);
                if (index < 0) { say(t('Move the player inside a part to split it there.')); return; }
                const old = parts[index];
                parts.splice(index, 1, { start: old.start, end: at }, { start: at, end: old.end });
                say(t('Split at {time}. Remove the part you do not want.', { time: Cut.formatTime(at) }));
                renderParts();
            });
            ui.reset.addEventListener('click', () => { parts = [{ start: 0, end: duration() }]; say(t('Everything is kept again.')); renderParts(); });
            ui.list.addEventListener('click', (event) => {
                const target = event.target.closest('button');
                if (!target || !target.dataset.act) return;
                const index = Number(target.dataset.index);
                if (target.dataset.act === 'remove') parts.splice(index, 1);
                else if (target.dataset.act === 'start-here') parts[index].start = playhead();
                else if (target.dataset.act === 'end-here') parts[index].end = playhead();
                if (parts.length === 0) parts = [{ start: 0, end: duration() }];
                const joined = normalize();
                if (joined) say(t('Parts that touched were joined.'));
                renderParts();
            });
            ui.list.addEventListener('change', (event) => {
                const input = event.target;
                if (!input || !input.dataset || !input.dataset.edge) return;
                const index = Number(input.dataset.index);
                const value = Cut.parseTime(input.value);
                if (value === null) { say(t('A time is written like 83.5 or 1:23.5.')); input.value = Cut.formatTime(parts[index][input.dataset.edge]); return; }
                parts[index][input.dataset.edge] = value;
                const joined = normalize();
                if (parts.length === 0) parts = [{ start: 0, end: duration() }];
                if (joined) say(t('Parts that touched were joined.'));
                renderParts();
            });
            [ui.sound, ui.turn, ui.meta].forEach((control) => control.addEventListener('change', () => schedulePreview()));
            ui.save.addEventListener('click', () => void saveCopy());
            ui.frame.addEventListener('click', () => void saveFrame());
            ui.timeline.addEventListener('pointerdown', (event) => {
                const v = video();
                const box = ui.timeline.getBoundingClientRect();
                if (!v || box.width <= 0) return;
                v.currentTime = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * duration();
                movePlayhead();
            });
            win.addEventListener('message', onHostMessage);
        }

        function place() {
            const pane = $('media-viewer');
            pane.append(ui.toggle, ui.panel);
        }

        async function openEditor() {
            open = true;
            const token = ++epoch;
            ui.toggle.setAttribute('aria-pressed', 'true');
            ui.panel.classList.remove('hidden');
            ui.save.disabled = true;
            say(t('Reading the index of the video...'));
            try {
                reader = await makeReader();
                movie = await Mp4.open(reader);
                if (token !== epoch) return;
                const track = movie.tracks.find((tr) => tr.handler === 'vide' && tr.samples && tr.samples.count > 0);
                rotationNow = track ? Cut.rotationOf(track.tkhd.matrix) : 0;
                const turnable = rotationNow !== null;
                ui.turn.disabled = !turnable || !track;
                ui.turn.title = turnable ? '' : t('The picture of this video is mirrored or skewed in its file, so it cannot be turned here.');
                if (!turnable) rotationNow = 0;
                ui.sound.disabled = !track || !movie.tracks.some((tr) => tr.handler === 'soun');
                ui.frameGroup.classList.toggle('hidden', !track);
                ticks = Cut.keyframeTimes(movie, MAX_TICKS);
                parts = [{ start: 0, end: movie.duration }];
                resolved = [];
                say(t('Choose the parts to keep. The result is a new file; the original stays as it is.'));
                renderParts();
                const v = video();
                if (v) v.addEventListener('timeupdate', movePlayhead);
            } catch (error) {
                if (token !== epoch) return;
                movie = null;
                say(explain(error));
                ui.result.textContent = '';
                ui.detail.textContent = '';
                ui.list.textContent = '';
            }
        }

        function close() {
            open = false;
            epoch += 1;
            win.clearTimeout(previewTimer);
            ui.toggle.setAttribute('aria-pressed', 'false');
            ui.panel.classList.add('hidden');
            const v = video();
            if (v) v.removeEventListener('timeupdate', movePlayhead);
        }

        return {
            /** Shows the Cut video button for a video that can be cut and puts the panel away. Called each time a media file is drawn. */
            sync() {
                const ext = String(fileData.ext).toLowerCase();
                const on = EXTENSIONS.includes(ext) && fileData.copyEditing === true && !fileData.decrypted && Boolean(Mp4) && Boolean(Cut) && (Boolean(fileData.bytes) || Boolean(fileData.resourceUri));
                if (!built) { if (!on) return; build(); }
                if (open) close();
                movie = null;
                reader = null;
                awaiting = false;
                awaitingFrame = false;
                if (on) place();
                ui.toggle.classList.toggle('hidden', !on);
                ui.panel.classList.add('hidden');
            },
            destroy() {
                if (!built) return;
                close();
                movie = null;
                reader = null;
                ui.toggle.classList.add('hidden');
            },
        };
    }

    return { create, EXTENSIONS };
});
