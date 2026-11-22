/* Lossless video cutting for mp4 and mov files (and the sound-only m4a): keep one or several time ranges, cut out the
 * middle, split into several files, join clips from other files, use the sound of another file, drop or keep only the sound, turn the picture with the rotation flag and drop the
 * metadata. Nothing is decoded or encoded: the chosen frames and sound blocks are copied byte for byte, so the quality
 * is exactly the quality of the original. Opt-in through the allowEditing setting (the host sets fileData.copyEditing).
 * The original is never changed: the result is a new file written by the extension from a plan made here (mp4Core.js
 * reads the index of the video, mp4Cut.js plans the cut). Loaded as a classic script (window.UVVideoCutUi). */
(function (root, factory) {
    root.UVVideoCutUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['mp4', 'mov', 'm4a', 'webm'];
    const MKV_EXTENSIONS = ['webm', 'mkv', 'mka'];
    /** The shortest part, in seconds. */
    const MIN_PART = 0.05;
    /** The most keyframe marks drawn on the timeline. */
    const MAX_TICKS = 240;
    /** A video the page may have to read whole when the editor cannot serve parts of a file. */
    const MAX_WHOLE_FILE = 1024 * 1024 * 1024;
    const READ_PIECE = 8 * 1024 * 1024;
    /** The most video data read into memory to make one picture. */
    const MAX_CAPTURE_BYTES = 128 * 1024 * 1024;

    /** Builds the cutting panel for the media pane. `win` is the page's global object. Returns { sync, destroy }. */
    function create(ctx, win) {
        const Mp4 = win.UVMp4;
        const Cut = win.UVMp4Cut;
        const Mkv = win.UVMkv;
        /** The cutter of the open file: mp4Cut.js for MP4, MOV and M4A, mkvCut.js for WebM. Times are written and read the same way for both. */
        let eng = Cut;
        let open_ = Mp4.open;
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
        /** The files the parts come from: the open video first, then the clips that were added. Each is { name, movie, reader, token, size }. */
        let clips = [];
        /** The file whose sound replaces the sound of the video, and where in it the sound starts: { clip, start } or null. */
        let sound = null;
        let nextRead = 1;
        const reads = new Map();
        const picks = new Map();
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
        const durationOf = (source) => (clips[source] ? clips[source].movie.duration : 0);
        const hasClips = () => clips.length > 1;
        const inputs = () => clips.map((c) => ({ movie: c.movie, reader: c.reader }));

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
                'not-mkv': 'This file is not a WebM or Matroska video, so it cannot be cut here.',
                'unknown-size': 'This video was recorded live and has no length written in it. It cannot be cut without re-encoding.',
                unsupported: 'This cut cannot be made without re-encoding.',
                incompatible: 'These clips were not made with the same settings (codec, size, frame rate or sound), so they cannot be joined without re-encoding.',
                'no-sound': 'That file has no sound.',
                'bad-source': 'A part names a file that is not in the cut any more.',
                'too-fragmented': 'The kept parts are spread over too many places to copy.',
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
                    // The editor may answer a long range with fewer bytes than asked (a cap per answer), so the rest is asked for
                    // again from where the answer stopped, until the whole range is in hand or the editor returns nothing.
                    const out = new Uint8Array(end - start);
                    let have = 0;
                    while (have < out.length) {
                        const from = start + have;
                        const response = await win.fetch(url, { headers: { Range: `bytes=${from}-${Math.min(end, from + READ_PIECE) - 1}` } });
                        if (response.status !== 206) throw new Error('The editor did not return the part of the file that was asked for.');
                        const bytes = new Uint8Array(await response.arrayBuffer());
                        if (bytes.length === 0) throw new Error('The file could not be read to its end.');
                        const room = out.length - have;
                        out.set(bytes.length > room ? bytes.subarray(0, room) : bytes, have);
                        have += Math.min(bytes.length, room);
                    }
                    return out;
                },
            };
        }

        /** A reader over a file the person added: the extension reads it and sends the bytes back piece by piece. */
        function hostReader(token, size) {
            const PIECE = 16 * 1024 * 1024;
            const readPiece = (start, end) => new Promise((resolve, reject) => {
                const id = nextRead++;
                reads.set(id, { resolve, reject });
                ctx.postMessage({ type: 'mediaSourceRead', id, token, start, end });
            });
            return {
                size,
                async read(start, end) {
                    if (end - start <= PIECE) return readPiece(start, end);
                    const out = new Uint8Array(end - start);
                    for (let at = start; at < end; at += PIECE) out.set(await readPiece(at, Math.min(end, at + PIECE)), at - start);
                    return out;
                },
            };
        }

        function askForFile(kind) {
            return new Promise((resolve) => {
                const id = nextRead++;
                picks.set(id, resolve);
                ctx.postMessage({ type: 'mediaSourcePick', id, kind });
            });
        }

        const asBytes = (data) => (data instanceof win.ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength));

        /** Opens the index of a file the host picked. Throws the error the cutter would give when the file cannot be used. */
        async function openAdded(picked) {
            const added = hostReader(picked.token, picked.size);
            const other = await open_(added);
            return { name: picked.name, movie: other, reader: added, token: picked.token, size: picked.size };
        }

        async function addClip() {
            if (!open || awaiting) return;
            say(t('Choose the clip to add...'));
            const answer = await askForFile('video');
            if (answer.type === 'mediaSourceCancelled') { say(t('Nothing was added.')); return; }
            if (answer.type !== 'mediaSourcePicked') { say(String(answer.reason || t('That file could not be added.'))); return; }
            const token = epoch;
            try {
                const clip = await openAdded(answer);
                const probe = clips.concat(clip).map((c) => ({ movie: c.movie, reader: c.reader }));
                await eng.planEdit(probe, { keep: keepMode(), segments: probe.map((_, source) => ({ source, start: 0, end: 0.1 })) });
                if (token !== epoch) return;
                clips.push(clip);
                parts.push({ source: clips.length - 1, start: 0, end: clip.movie.duration });
                say(t('Added {name} after the other parts.', { name: clip.name }));
                renderParts();
            } catch (error) {
                say(explain(error));
            }
        }

        async function chooseSound() {
            if (!open || awaiting) return;
            say(t('Choose the file with the sound...'));
            const answer = await askForFile('audio');
            if (answer.type === 'mediaSourceCancelled') { say(t('Nothing was chosen.')); return; }
            if (answer.type !== 'mediaSourcePicked') { say(String(answer.reason || t('That file could not be used.'))); return; }
            const token = epoch;
            try {
                const clip = await openAdded(answer);
                await eng.planEdit([{ movie, reader }, { movie: clip.movie, reader: clip.reader }], { segments: [{ source: 0, start: 0, end: 0.1 }], audio: { source: 1, start: 0 } });
                if (token !== epoch) return;
                sound = { clip, start: 0 };
                ui.soundStart.value = Cut.formatTime(0);
                showSound();
                say(t('The sound of {name} will replace the sound of the video.', { name: clip.name }));
                schedulePreview();
            } catch (error) {
                say(explain(error));
            }
        }

        function showSound() {
            ui.soundName.textContent = sound ? sound.clip.name : t('The sound of the video itself');
            ui.soundBox.classList.toggle('hidden', !sound);
            ui.soundClear.classList.toggle('hidden', !sound);
            ui.sound.disabled = Boolean(sound) || !hasSoundTrack();
            if (sound) ui.sound.value = 'all';
        }

        // ---- the parts -------------------------------------------------------------------------------------------

        /** Sorts the parts, drops the empty ones and joins the ones that touch or overlap. Returns true when something was joined. */
        function normalize() {
            const clean = parts
                .map((p) => ({ source: p.source || 0, start: Math.max(0, Math.min(durationOf(p.source || 0), p.start)), end: Math.max(0, Math.min(durationOf(p.source || 0), p.end)) }))
                .filter((p) => p.end - p.start >= MIN_PART);
            // Parts of one video are put in time order and the ones that touch are joined; once clips are added, the order is the order they play in.
            if (hasClips()) {
                parts = clean;
                return false;
            }
            clean.sort((a, b) => a.start - b.start);
            const out = [];
            let joined = false;
            for (const p of clean) {
                const last = out[out.length - 1];
                if (last && p.start <= last.end) {
                    last.end = Math.max(last.end, p.end);
                    joined = true;
                } else {
                    out.push({ source: 0, start: p.start, end: p.end });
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
            const move = (act, text, id) => {
                const b = button(text, id + index);
                b.dataset.index = String(index);
                b.dataset.act = act;
                b.disabled = act === 'up' ? index === 0 : index === parts.length - 1;
                return b;
            };
            const source = part.source || 0;
            const title = hasClips() ? t('Part {n} (from {name})', { n: index + 1, name: clips[source] ? clips[source].name : '' }) : t('Part {n}', { n: index + 1 });
            const row = [
                el('span', { className: 'vc-part-name', textContent: title }),
                labelled(startId, 'Start', start),
            ];
            // The player shows the open video, so the buttons that read its time belong to its parts only.
            if (source === 0) row.push(here('start'));
            row.push(labelled(endId, 'End', end));
            if (source === 0) row.push(here('end'));
            if (hasClips()) row.push(move('up', 'Earlier', 'vc-up-'), move('down', 'Later', 'vc-down-'));
            row.push(remove);
            return el('li', { className: 'vc-part' }, row);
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
            const shown = (resolved.length ? resolved : parts).filter((p) => (p.source || 0) === 0).map((p) => ({ start: p.start, end: p.end }));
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

        const hasSoundTrack = () => Boolean(movie && movie.tracks.some((tr) => tr.handler === 'soun'));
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
                const shown = await eng.previewEdit(inputs(), parts, keepMode());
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
                    if (s.requestedEnd - s.end > 0.05 && s.requestedEnd <= durationOf(s.source || 0) - 0.05) notes.push(t('It ends at {time}, a little before the time you chose, because the part that follows starts right after it and frames kept for the decoder would play in between.', { time: Cut.formatTime(s.end) }));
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

        /** The ranges as the extension reads them: 64-bit little-endian numbers, source then start then end. `map` turns the source numbers of the plan into the numbers of the files that are sent. */
        function ranges64(list, map) {
            const buffer = new ArrayBuffer(list.length * 3 * 8);
            const view = new DataView(buffer);
            list.forEach(([source, start, end], i) => {
                view.setFloat64(i * 24, source < 0 ? source : map[source], true);
                view.setFloat64(i * 24 + 8, start, true);
                view.setFloat64(i * 24 + 16, end, true);
            });
            return buffer;
        }

        async function saveCopy() {
            if (!open || awaiting || !movie) return;
            const token = epoch;
            const turnBy = Number(ui.turn.value);
            const rotation = turnBy === 0 || !hasPicture() || keepMode() === 'audio' ? null : (rotationNow + turnBy) % 360;
            const separate = parts.length > 1 && ui.separate.checked;
            const ext = keepMode() === 'audio' ? 'm4a' : String(fileData.ext).toLowerCase();
            const stem = stemOfName();
            ui.save.disabled = true;
            say(t('Preparing the cut...'));
            try {
                // Only the files the parts use are sent, in the order the plan numbers them.
                const used = [0];
                for (const p of parts) if (!used.includes(p.source || 0)) used.push(p.source || 0);
                const map = {};
                used.forEach((source, index) => { map[source] = index; });
                const planInputs = used.map((source) => ({ movie: clips[source].movie, reader: clips[source].reader }));
                const withSound = sound ? { source: planInputs.length, start: sound.start } : null;
                if (sound) {
                    planInputs.push({ movie: sound.clip.movie, reader: sound.clip.reader });
                    used.push(-1);
                }
                const files = [];
                const jobs = separate ? parts.map((p) => [p]) : [parts];
                for (const [index, segments] of jobs.entries()) {
                    const plan = await eng.planEdit(planInputs, {
                        keep: keepMode(), dropMetadata: ui.meta.checked, rotation, audio: withSound,
                        segments: segments.map((p) => ({ source: map[p.source || 0], start: p.start, end: p.end })),
                    });
                    if (token !== epoch) return;
                    const name = (separate ? `${stem} (part ${index + 1})` : `${stem} (cut)`) + '.' + ext;
                    files.push({ name, head: plan.head.buffer, ranges: ranges64(plan.ranges, planInputs.map((_, i) => i)), inline: plan.inline && plan.inline.length ? plan.inline.buffer : undefined, dropped: plan.droppedTracks });
                }
                const extra = planInputs.slice(1).map((input, i) => {
                    const clip = withSound && i === planInputs.length - 2 ? sound.clip : clips[used[i + 1]];
                    return { token: clip.token, size: clip.size };
                });
                awaiting = true;
                ctx.postMessage({
                    type: 'videoCut',
                    format: ext,
                    sourceSize: reader.size,
                    extra,
                    parts: files.map((f) => (f.inline ? { name: f.name, head: f.head, ranges: f.ranges, inline: f.inline } : { name: f.name, head: f.head, ranges: f.ranges })),
                }, files.flatMap((f) => (f.inline ? [f.head, f.ranges, f.inline] : [f.head, f.ranges])));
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
            if (message.type === 'mediaSourceBytes' || message.type === 'mediaSourceFailed') {
                const wait = reads.get(message.id);
                if (!wait) return;
                reads.delete(message.id);
                if (message.type === 'mediaSourceBytes') wait.resolve(asBytes(message.data));
                else wait.reject(new Error(String(message.reason || 'The file could not be read.')));
                return;
            }
            if (message.type === 'mediaSourcePicked' || message.type === 'mediaSourceCancelled' || message.type === 'mediaSourceRefused') {
                const resolve = picks.get(message.id);
                if (!resolve) return;
                picks.delete(message.id);
                resolve(message);
                return;
            }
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
            const frame = movie.frameDuration || movie.reference.samples.duration[0] / movie.reference.samples.timescale || 0.04;
            const plan = await eng.planCut(movie, { segments: [{ start: at, end: at + frame * 0.99 }], keep: 'video' }, reader);
            if (plan.totalSize > MAX_CAPTURE_BYTES) throw Object.assign(new Error('too large'), { code: 'capture-too-large' });
            const pieces = [plan.head];
            for (const [source, start, end] of plan.ranges) pieces.push(source < 0 ? plan.inline.subarray(start, end) : await reader.read(start, end));
            const url = win.URL.createObjectURL(new win.Blob(pieces, { type: eng === Mkv ? 'video/webm' : 'video/mp4' }));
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
            ui.addClip = button('Add another clip', 'vc-add-clip');
            ui.addClip.title = t('Join a clip from another file after the parts above. It must have been made with the same settings, so that nothing has to be re-encoded.');
            ui.soundPick = button('Use the sound of another file', 'vc-sound-pick');
            ui.soundClear = button('Use the sound of the video', 'vc-sound-clear');
            ui.soundName = el('span', { className: 'vc-sound-name', id: 'vc-sound-name' });
            ui.soundStart = el('input', { type: 'text', id: 'vc-sound-start', inputMode: 'decimal', size: 10, value: Cut.formatTime(0) });
            ui.soundBox = labelled('vc-sound-start', 'The sound starts at', ui.soundStart);
            ui.soundBox.classList.add('hidden');
            ui.soundClear.classList.add('hidden');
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
                group('Parts to keep', [ui.list, ui.split, ui.reset, ui.addClip]),
                group('Sound and picture', [
                    labelled('vc-sound', 'Sound', ui.sound),
                    el('div', { className: 'vc-sound-source' }, [ui.soundPick, ui.soundName, ui.soundBox, ui.soundClear]),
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
                const index = parts.findIndex((p) => (p.source || 0) === 0 && at > p.start + MIN_PART && at < p.end - MIN_PART);
                if (index < 0) { say(t('Move the player inside a part to split it there.')); return; }
                const old = parts[index];
                parts.splice(index, 1, { source: 0, start: old.start, end: at }, { source: 0, start: at, end: old.end });
                say(t('Split at {time}. Remove the part you do not want.', { time: Cut.formatTime(at) }));
                renderParts();
            });
            ui.reset.addEventListener('click', () => { clips = clips.slice(0, 1); sound = null; showSound(); parts = [{ source: 0, start: 0, end: duration() }]; say(t('Everything is kept again.')); renderParts(); });
            ui.addClip.addEventListener('click', () => void addClip());
            ui.soundPick.addEventListener('click', () => void chooseSound());
            ui.soundClear.addEventListener('click', () => { sound = null; showSound(); say(t('The sound of the video is used again.')); schedulePreview(); });
            ui.soundStart.addEventListener('change', () => {
                const value = Cut.parseTime(ui.soundStart.value);
                if (value === null || !sound) { say(t('A time is written like 83.5 or 1:23.5.')); ui.soundStart.value = Cut.formatTime(sound ? sound.start : 0); return; }
                sound.start = value;
                schedulePreview();
            });
            ui.list.addEventListener('click', (event) => {
                const target = event.target.closest('button');
                if (!target || !target.dataset.act) return;
                const index = Number(target.dataset.index);
                if (target.dataset.act === 'remove') parts.splice(index, 1);
                else if (target.dataset.act === 'up' || target.dataset.act === 'down') {
                    const to = target.dataset.act === 'up' ? index - 1 : index + 1;
                    if (to >= 0 && to < parts.length) [parts[index], parts[to]] = [parts[to], parts[index]];
                } else if (target.dataset.act === 'start-here') parts[index].start = playhead();
                else if (target.dataset.act === 'end-here') parts[index].end = playhead();
                if (parts.length === 0) parts = [{ source: 0, start: 0, end: duration() }];
                const merged = normalize();
                if (merged) say(t('Parts that touched were joined.'));
                renderParts();
            });
            ui.list.addEventListener('change', (event) => {
                const input = event.target;
                if (!input || !input.dataset || !input.dataset.edge) return;
                const index = Number(input.dataset.index);
                const value = Cut.parseTime(input.value);
                if (value === null) { say(t('A time is written like 83.5 or 1:23.5.')); input.value = Cut.formatTime(parts[index][input.dataset.edge]); return; }
                parts[index][input.dataset.edge] = value;
                const merged = normalize();
                if (parts.length === 0) parts = [{ source: 0, start: 0, end: duration() }];
                if (merged) say(t('Parts that touched were joined.'));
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
                eng = MKV_EXTENSIONS.includes(String(fileData.ext).toLowerCase()) ? Mkv : Cut;
                open_ = eng === Mkv ? Mkv.open : Mp4.open;
                reader = await makeReader();
                movie = await open_(reader);
                if (token !== epoch) return;
                const track = movie.tracks.find((tr) => tr.handler === 'vide' && tr.samples && tr.samples.count > 0);
                rotationNow = track ? eng.rotationOf(track.tkhd.matrix) : 0;
                const turnable = rotationNow !== null && eng !== Mkv;
                ui.turn.disabled = !turnable || !track;
                ui.turn.title = turnable ? '' : eng === Mkv ? t('A WebM video cannot be turned here.') : t('The picture of this video is mirrored or skewed in its file, so it cannot be turned here.');
                if (!turnable) rotationNow = 0;
                ui.sound.disabled = !track || !hasSoundTrack();
                ui.addClip.disabled = !track || eng === Mkv;
                ui.soundPick.disabled = !track || eng === Mkv;
                ui.addClip.title = eng === Mkv ? t('Clips of other files can be joined to MP4 and MOV videos only.') : t('Join a clip from another file after the parts above. It must have been made with the same settings, so that nothing has to be re-encoded.');
                ui.soundPick.title = eng === Mkv ? t('The sound of another file can be used in MP4 and MOV videos only.') : '';
                ui.frameGroup.classList.toggle('hidden', !track);
                ticks = eng.keyframeTimes(movie, MAX_TICKS);
                clips = [{ name: String(fileData.name || ''), movie, reader }];
                sound = null;
                showSound();
                parts = [{ source: 0, start: 0, end: movie.duration }];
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
                const on = EXTENSIONS.includes(ext) && fileData.copyEditing === true && !fileData.decrypted && Boolean(Mp4) && Boolean(Cut) && Boolean(Mkv) && (Boolean(fileData.bytes) || Boolean(fileData.resourceUri));
                if (!built) { if (!on) return; build(); }
                if (open) close();
                movie = null;
                reader = null;
                clips = [];
                sound = null;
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
