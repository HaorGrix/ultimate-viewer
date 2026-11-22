/* The editing strip under a video: play, scrub, split, delete, trim by dragging the edges of a piece, undo and redo.
 * It edits the list of parts that videoCutUi.js owns and never touches the file; the cutting engine and the Save step stay where they were.
 * Loaded as a plain script; exports window.UVVideoTimeline. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVVideoTimeline = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** The shortest piece, in seconds. */
    const MIN_PART = 0.05;
    /** The most that can be undone. */
    const MAX_HISTORY = 100;
    const MAX_ZOOM = 24;
    /** One step of the arrow keys, about one frame at 25 frames a second. */
    const FRAME = 0.04;

    /**
     * Pure helpers on a list of { source, start, end } parts. They return new lists and never change their input, so they can be
     * tested without a page.
     */
    const Edit = {
        /** Splits the part the time is inside of. Returns the new list and the index of the second half, or null when the time is not inside a part. */
        split(parts, at) {
            const index = parts.findIndex((p) => (p.source || 0) === 0 && at > p.start + MIN_PART && at < p.end - MIN_PART);
            if (index < 0) return null;
            const old = parts[index];
            const next = parts.slice();
            next.splice(index, 1, { source: 0, start: old.start, end: at }, { source: 0, start: at, end: old.end });
            return { parts: next, index: index + 1 };
        },
        /** Takes one part out. Returns null when it is the last one (a video needs at least one part). */
        remove(parts, index) {
            if (index < 0 || index >= parts.length || parts.length < 2) return null;
            return parts.filter((_, i) => i !== index);
        },
        /** Moves one edge of one part to a time, keeping it inside its neighbours and at least MIN_PART long. */
        setEdge(parts, index, edge, time, length) {
            const part = parts[index];
            if (!part) return null;
            const before = parts[index - 1] && (parts[index - 1].source || 0) === (part.source || 0) ? parts[index - 1].end : 0;
            const after = parts[index + 1] && (parts[index + 1].source || 0) === (part.source || 0) ? parts[index + 1].start : length;
            const next = parts.map((p) => ({ ...p }));
            if (edge === 'start') next[index].start = Math.max(before, Math.min(time, part.end - MIN_PART));
            else next[index].end = Math.min(after, Math.max(time, part.start + MIN_PART));
            return next;
        },
        /** The index of the part (of the open video) that holds a time, or -1. */
        partAt(parts, time) {
            return parts.findIndex((p) => (p.source || 0) === 0 && time >= p.start && time <= p.end);
        },
        /** Where to jump when playback is in a gap: the start of the next kept part, or null after the last one. */
        nextStart(parts, time) {
            let best = null;
            for (const p of parts) if ((p.source || 0) === 0 && p.start > time && (best === null || p.start < best)) best = p.start;
            return best;
        },
        same(a, b) {
            return a.length === b.length && a.every((p, i) => (p.source || 0) === (b[i].source || 0) && Math.abs(p.start - b[i].start) < 1e-6 && Math.abs(p.end - b[i].end) < 1e-6);
        },
    };

    /**
     * Builds the strip. `o` is the owner's view of the video:
     *   win, t, el(tag, props, children), format(seconds), video(), duration(), ticks(), parts(), resolved(), clipCount(),
     *   change(nextParts, message) which stores new parts and redraws everything, and say(text).
     * Returns { element, render(), play, snapshot, destroy }.
     */
    function create(o) {
        const { win, t, el } = o;
        const ui = {};
        let selected = -1;
        let zoom = 1;
        let undo = [];
        let redo = [];
        let drag = null;
        let frame = 0;
        let skipGaps = true;

        const clone = (list) => list.map((p) => ({ source: p.source || 0, start: p.start, end: p.end }));
        const button = (text, id, title) => {
            const b = el('button', { type: 'button', className: 'tb-btn vt-btn', id, textContent: t(text) });
            if (title) b.title = title;
            return b;
        };
        const pct = (seconds) => (o.duration() > 0 ? Math.max(0, Math.min(100, (seconds / o.duration()) * 100)) : 0).toFixed(3) + '%';
        const now = () => { const v = o.video(); return v && Number.isFinite(v.currentTime) ? v.currentTime : 0; };
        const seek = (time) => {
            const v = o.video();
            if (v) v.currentTime = Math.max(0, Math.min(o.duration(), time));
            drawHead();
        };

        // ---- the history ---------------------------------------------------------------------------------------

        /** Remembers the parts as they are now. Called by the owner before it changes them by itself (the form below the strip). */
        function snapshot() {
            undo.push(clone(o.parts()));
            if (undo.length > MAX_HISTORY) undo.shift();
            redo = [];
            syncButtons();
        }

        function apply(next, message) {
            if (!next || Edit.same(next, o.parts())) return false;
            snapshot();
            o.change(next, message);
            return true;
        }

        function stepHistory(from, to, message) {
            if (from.length === 0) return;
            to.push(clone(o.parts()));
            const next = from.pop();
            selected = -1;
            o.change(next, message);
            syncButtons();
        }

        // ---- editing -------------------------------------------------------------------------------------------

        function target() {
            if (selected >= 0 && selected < o.parts().length && (o.parts()[selected].source || 0) === 0) return selected;
            return Edit.partAt(o.parts(), now());
        }

        function split() {
            const result = Edit.split(o.parts(), now());
            if (!result) { o.say(t('Move the playhead inside a piece to split it there.')); return; }
            if (apply(result.parts, t('Split at {time}.', { time: o.format(now()) }))) selected = result.index;
        }

        function remove() {
            const index = target();
            if (index < 0) { o.say(t('Click a piece to select it, then delete it.')); return; }
            const next = Edit.remove(o.parts(), index);
            if (!next) { o.say(t('The last piece cannot be deleted. A video needs at least one piece.')); return; }
            selected = -1;
            apply(next, t('Piece deleted. Press Undo to bring it back.'));
        }

        function trim(edge) {
            const index = target();
            if (index < 0) { o.say(t('Move the playhead inside a piece first.')); return; }
            apply(Edit.setEdge(o.parts(), index, edge, now(), o.duration()), edge === 'start' ? t('The piece now starts at the playhead.') : t('The piece now ends at the playhead.'));
        }

        // ---- the view ------------------------------------------------------------------------------------------

        function syncButtons() {
            ui.undo.disabled = undo.length === 0;
            ui.redo.disabled = redo.length === 0;
            ui.remove.disabled = o.parts().length < 2;
        }

        function drawRuler() {
            ui.ruler.textContent = '';
            const length = o.duration();
            if (length <= 0) return;
            const width = ui.track.getBoundingClientRect().width || 600;
            const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
            const wanted = (length / Math.max(1, width / 70));
            const every = steps.find((s) => s >= wanted) || steps[steps.length - 1];
            for (let at = 0; at <= length + 1e-6; at += every) {
                ui.ruler.append(el('span', { className: 'vt-mark', style: `left:${pct(at)}`, textContent: o.format(at).replace(/\.000$/, '').replace(/(\.\d)00$/, '$1') }));
            }
        }

        function render() {
            if (!ui.track) return;
            const length = o.duration();
            ui.track.style.width = (zoom * 100) + '%';
            ui.pieces.textContent = '';
            const list = o.parts();
            const shown = o.resolved();
            let drawn = 0;
            list.forEach((part, index) => {
                if ((part.source || 0) !== 0) return;
                drawn += 1;
                const real = shown.find((s) => (s.source || 0) === 0 && Math.abs(s.requestedStart - part.start) < 1e-3 && Math.abs(s.requestedEnd - part.end) < 1e-3);
                const piece = el('div', { className: 'vt-piece' + (index === selected ? ' vt-selected' : ''), style: `left:${pct(part.start)};width:calc(${pct(part.end)} - ${pct(part.start)})` });
                piece.dataset.index = String(index);
                piece.setAttribute('role', 'group');
                piece.setAttribute('aria-label', t('Piece {n}: {from} to {to}', { n: drawn, from: o.format(part.start), to: o.format(part.end) }) + (index === selected ? ', ' + t('selected') : ''));
                const length = part.end - part.start;
                piece.append(el('span', { className: 'vt-label', textContent: o.format(length).replace(/\.000$/, '') }));
                if (real && real.start < part.start - 0.05) {
                    piece.append(el('span', { className: 'vt-snap', style: `left:${(-(part.start - real.start) / length) * 100}%;width:${((part.start - real.start) / length) * 100}%`, title: t('This is where the file really starts, on a keyframe.') }));
                }
                for (const edge of ['start', 'end']) {
                    const handle = el('span', { className: 'vt-handle vt-handle-' + edge });
                    handle.dataset.edge = edge;
                    handle.setAttribute('aria-hidden', 'true');
                    piece.append(handle);
                }
                ui.pieces.append(piece);
            });
            ui.keys.textContent = '';
            if (length > 0) for (const time of o.ticks()) ui.keys.append(el('span', { className: 'vt-key', style: `left:${pct(time)}` }));
            ui.clips.textContent = o.clipCount() > 1 ? t('{n} more clips are added after these pieces (see Parts below).', { n: o.clipCount() - 1 }) : '';
            drawRuler();
            drawHead();
            syncButtons();
        }

        function drawHead() {
            if (!ui.head) return;
            const at = now();
            ui.head.style.left = pct(at);
            ui.time.textContent = o.format(at) + ' / ' + o.format(o.duration());
            const v = o.video();
            ui.play.textContent = v && !v.paused ? t('Pause') : t('Play');
            ui.play.setAttribute('aria-pressed', v && !v.paused ? 'true' : 'false');
        }

        function follow() {
            const box = ui.scroll;
            const x = (now() / Math.max(0.001, o.duration())) * ui.track.getBoundingClientRect().width;
            if (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth) box.scrollLeft = Math.max(0, x - box.clientWidth / 2);
        }

        function setZoom(next) {
            zoom = Math.max(1, Math.min(MAX_ZOOM, next));
            ui.zoom.value = String(zoom);
            render();
            follow();
        }

        // ---- playing -------------------------------------------------------------------------------------------

        function tick() {
            frame = 0;
            const v = o.video();
            if (!v) return;
            drawHead();
            if (!v.paused && !v.ended) {
                if (skipGaps && Edit.partAt(o.parts(), v.currentTime) < 0) {
                    const next = Edit.nextStart(o.parts(), v.currentTime);
                    if (next === null) v.pause();
                    else v.currentTime = next;
                }
                frame = win.requestAnimationFrame(tick);
            }
        }

        function wake() {
            if (!frame) frame = win.requestAnimationFrame(tick);
        }

        function toggle() {
            const v = o.video();
            if (!v) return;
            if (v.paused) {
                if (skipGaps && Edit.partAt(o.parts(), v.currentTime) < 0) {
                    const next = Edit.nextStart(o.parts(), v.currentTime);
                    v.currentTime = next === null ? (o.parts()[0] ? o.parts()[0].start : 0) : next;
                }
                void v.play();
            } else v.pause();
        }

        // ---- the pointer ---------------------------------------------------------------------------------------

        const timeAt = (event) => {
            const box = ui.track.getBoundingClientRect();
            return box.width > 0 ? Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * o.duration() : 0;
        };

        function onDown(event) {
            if (event.button !== undefined && event.button !== 0) return;
            const handle = event.target.closest('.vt-handle');
            const piece = event.target.closest('.vt-piece');
            if (ui.track.setPointerCapture) ui.track.setPointerCapture(event.pointerId);
            if (handle && piece) {
                selected = Number(piece.dataset.index);
                drag = { kind: 'edge', index: selected, edge: handle.dataset.edge, before: clone(o.parts()), moved: false };
            } else {
                if (piece) selected = Number(piece.dataset.index);
                else selected = -1;
                drag = { kind: 'scrub' };
                seek(timeAt(event));
            }
            render();
            event.preventDefault();
        }

        function onMove(event) {
            if (!drag) return;
            const time = timeAt(event);
            if (drag.kind === 'scrub') { seek(time); return; }
            const next = Edit.setEdge(o.parts(), drag.index, drag.edge, time, o.duration());
            if (!next) return;
            drag.moved = true;
            o.preview(next);
            seek(drag.edge === 'start' ? next[drag.index].start : next[drag.index].end);
            render();
        }

        function onUp(event) {
            if (!drag) return;
            const finished = drag;
            drag = null;
            if (ui.track.releasePointerCapture) { try { ui.track.releasePointerCapture(event.pointerId); } catch { /* the capture was already gone */ } }
            if (finished.kind === 'edge' && finished.moved) {
                const next = clone(o.parts());
                undo.push(finished.before);
                if (undo.length > MAX_HISTORY) undo.shift();
                redo = [];
                o.change(next, t('Piece trimmed.'));
            }
        }

        function onKey(event) {
            const target = event.target;
            if (target && target.closest && target.closest('input, select, textarea')) return;
            const meta = event.metaKey || event.ctrlKey;
            const key = event.key;
            if (meta && key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) stepHistory(redo, undo, t('Redone.')); else stepHistory(undo, redo, t('Undone.')); return; }
            if (meta && key.toLowerCase() === 'y') { event.preventDefault(); stepHistory(redo, undo, t('Redone.')); return; }
            if (meta || event.altKey) return;
            if (key === ' ' && !(target && target.closest && target.closest('button'))) { event.preventDefault(); toggle(); return; }
            if (key.toLowerCase() === 's') { event.preventDefault(); split(); return; }
            if (key === 'Delete' || key === 'Backspace') { event.preventDefault(); remove(); return; }
            if (key === '[') { event.preventDefault(); trim('start'); return; }
            if (key === ']') { event.preventDefault(); trim('end'); return; }
            if (key === 'ArrowLeft' || key === 'ArrowRight') {
                event.preventDefault();
                seek(now() + (key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : FRAME));
                return;
            }
            if (key === 'ArrowUp' || key === 'ArrowDown') {
                event.preventDefault();
                const own = o.parts().map((p, i) => ((p.source || 0) === 0 ? i : -1)).filter((i) => i >= 0);
                const at = own.indexOf(selected);
                const next = own[Math.max(0, Math.min(own.length - 1, at < 0 ? (key === 'ArrowDown' ? 0 : own.length - 1) : at + (key === 'ArrowDown' ? 1 : -1)))];
                if (next !== undefined) { selected = next; seek(o.parts()[next].start); render(); o.say(t('Piece selected.')); }
                return;
            }
            if (key === '+' || key === '=') { event.preventDefault(); setZoom(zoom * 1.5); return; }
            if (key === '-') { event.preventDefault(); setZoom(zoom / 1.5); }
        }

        // ---- building it ---------------------------------------------------------------------------------------

        ui.play = button('Play', 'vt-play', t('Play or pause (Space). Parts you cut out are skipped.'));
        ui.time = el('span', { className: 'vt-time', id: 'vt-time', textContent: '0:00.000 / 0:00.000' });
        ui.split = button('Split', 'vt-split', t('Split the piece at the playhead (S)'));
        ui.remove = button('Delete', 'vt-delete', t('Delete the selected piece (Delete key)'));
        ui.trimStart = button('Trim start', 'vt-trim-start', t('Start the piece at the playhead ([)'));
        ui.trimEnd = button('Trim end', 'vt-trim-end', t('End the piece at the playhead (])'));
        ui.undo = button('Undo', 'vt-undo', t('Undo (Ctrl or Cmd + Z)'));
        ui.redo = button('Redo', 'vt-redo', t('Redo (Ctrl or Cmd + Shift + Z)'));
        ui.undo.disabled = true;
        ui.redo.disabled = true;
        ui.zoom = el('input', { type: 'range', id: 'vt-zoom', min: '1', max: String(MAX_ZOOM), step: '0.5', value: '1' });
        ui.zoom.setAttribute('aria-label', t('Zoom the timeline'));
        ui.skip = el('input', { type: 'checkbox', id: 'vt-skip', checked: true });
        ui.ruler = el('div', { className: 'vt-ruler' });
        ui.keys = el('div', { className: 'vt-keys' });
        ui.pieces = el('div', { className: 'vt-pieces' });
        ui.head = el('span', { className: 'vt-head' });
        ui.track = el('div', { className: 'vt-track', id: 'vt-track', tabIndex: 0 }, [ui.ruler, ui.keys, ui.pieces, ui.head]);
        ui.track.setAttribute('aria-label', t('Timeline. Click to move the playhead, click a piece to select it, drag the edges of a piece to trim it. With the keyboard: Left and Right move the playhead, Up and Down select a piece, S splits, [ and ] trim, Delete deletes.'));
        ui.scroll = el('div', { className: 'vt-scroll' }, [ui.track]);
        ui.clips = el('p', { className: 'vt-clips' });
        ui.bar = el('div', { className: 'vt-bar' }, [
            ui.play, ui.time, el('span', { className: 'vt-gap' }),
            ui.split, ui.remove, ui.trimStart, ui.trimEnd, ui.undo, ui.redo,
            el('label', { className: 'vt-zoom', htmlFor: 'vt-zoom' }, [el('span', { textContent: t('Zoom') }), ui.zoom]),
            el('label', { className: 'vt-skiplabel', htmlFor: 'vt-skip' }, [ui.skip, el('span', { textContent: t('Skip cut parts') })]),
        ]);
        ui.element = el('div', { className: 'vt', id: 'vt' }, [ui.bar, ui.scroll, ui.clips]);
        ui.element.setAttribute('role', 'group');
        ui.element.setAttribute('aria-label', t('Video editor'));

        ui.play.addEventListener('click', toggle);
        ui.split.addEventListener('click', split);
        ui.remove.addEventListener('click', remove);
        ui.trimStart.addEventListener('click', () => trim('start'));
        ui.trimEnd.addEventListener('click', () => trim('end'));
        ui.undo.addEventListener('click', () => stepHistory(undo, redo, t('Undone.')));
        ui.redo.addEventListener('click', () => stepHistory(redo, undo, t('Redone.')));
        ui.zoom.addEventListener('input', () => setZoom(Number(ui.zoom.value)));
        ui.skip.addEventListener('change', () => { skipGaps = ui.skip.checked; });
        ui.track.addEventListener('pointerdown', onDown);
        ui.track.addEventListener('pointermove', onMove);
        ui.track.addEventListener('pointerup', onUp);
        ui.track.addEventListener('pointercancel', onUp);
        ui.element.addEventListener('keydown', onKey);
        win.addEventListener('resize', drawRuler);

        const videoEvents = ['play', 'pause', 'seeked', 'timeupdate', 'ended'];
        let attached = null;
        const onVideo = () => { drawHead(); wake(); };

        return {
            element: ui.element,
            render,
            snapshot,
            /** Forgets the history and selection; called when another video is opened. */
            reset() { undo = []; redo = []; selected = -1; zoom = 1; ui.zoom.value = '1'; syncButtons(); },
            /** Listens to the video player of the open file. */
            attach(video) {
                this.detach();
                if (!video) return;
                attached = video;
                videoEvents.forEach((name) => video.addEventListener(name, onVideo));
            },
            detach() {
                if (attached) videoEvents.forEach((name) => attached.removeEventListener(name, onVideo));
                attached = null;
                if (frame) { win.cancelAnimationFrame(frame); frame = 0; }
            },
            destroy() {
                this.detach();
                win.removeEventListener('resize', drawRuler);
                ui.element.remove();
            },
        };
    }

    return { create, Edit, MIN_PART };
});
