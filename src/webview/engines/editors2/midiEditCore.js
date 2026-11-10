/* MIDI note editor logic with no DOM: a lossless-for-notes reader of standard MIDI files, note edits (cell changes, transpose,
 * quantise, delete, one tempo for the whole piece), an undo history and a writer that produces a new standard MIDI file.
 * Everything that is not a note (program changes, controllers, lyrics, key and time signatures, system exclusive) is kept as the
 * original bytes. Every size is capped because the file is hostile input. Loaded as a classic script (window.UVMidiEditCore)
 * and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMidiEditCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = Object.freeze({
        maxBytes: 16 * 1024 * 1024,
        maxTracks: 256,
        maxEvents: 2000000,
        maxNotes: 200000,
        /** Largest tick a file may reach: the largest value a 4-byte variable-length time can hold. */
        maxTick: 0x0fffffff,
        history: 20,
    });
    const TEMPO_BPM = Object.freeze({ min: 20, max: 400 });

    class MidiEditError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'MidiEditError';
            this.code = code;
        }
    }

    const be32 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
    const be16 = (b, p) => (b[p] << 8) | b[p + 1];
    const ascii = (b, p, q) => String.fromCharCode.apply(null, Array.from(b.subarray(p, q)));
    const isTempo = (bytes) => bytes[0] === 0xff && bytes[1] === 0x51;

    /** Reads a standard MIDI file for editing. Throws MidiEditError for anything it cannot keep exactly: damaged, cut short, SMPTE timing or over a limit. */
    function parse(bytes) {
        if (!(bytes instanceof Uint8Array)) throw new MidiEditError('data', 'There is no MIDI data to edit.');
        if (bytes.length > LIMITS.maxBytes) throw new MidiEditError('big', 'This MIDI file is too large to edit here.');
        if (bytes.length < 14 || ascii(bytes, 0, 4) !== 'MThd' || be32(bytes, 4) < 6) throw new MidiEditError('format', 'This does not look like a standard MIDI file.');
        const format = be16(bytes, 8);
        const trackCount = be16(bytes, 10);
        const division = be16(bytes, 12);
        if (format > 2) throw new MidiEditError('format', 'This MIDI file type is not supported.');
        if (division & 0x8000) throw new MidiEditError('smpte', 'This file uses SMPTE time (frames), not beats. The note editor works on beat based files only.');
        if (division === 0) throw new MidiEditError('format', 'The MIDI file has no timing resolution.');
        if (trackCount > LIMITS.maxTracks) throw new MidiEditError('big', 'This MIDI file has too many tracks to edit here.');
        let pos = 8 + be32(bytes, 4);
        const tracks = [];
        const notes = [];
        let events = 0;
        while (tracks.length < trackCount) {
            if (pos + 8 > bytes.length) throw new MidiEditError('cut', 'The MIDI file is cut short.');
            const kind = ascii(bytes, pos, pos + 4);
            const length = be32(bytes, pos + 4);
            const start = pos + 8;
            const end = start + length;
            if (end > bytes.length) throw new MidiEditError('cut', 'The MIDI file is cut short.');
            pos = end;
            if (kind !== 'MTrk') continue;
            const track = { others: [], endTick: 0 };
            const index = tracks.length;
            const open = new Map();
            let q = start;
            let tick = 0;
            let status = 0;
            let ended = false;
            const need = (n) => { if (q + n > end) throw new MidiEditError('damaged', 'A MIDI track is damaged.'); };
            const varLen = () => {
                let v = 0;
                for (let i = 0; i < 4; i++) {
                    need(1);
                    const c = bytes[q++];
                    v = (v << 7) | (c & 0x7f);
                    if (!(c & 0x80)) return v;
                }
                throw new MidiEditError('damaged', 'A MIDI track is damaged.');
            };
            while (q < end && !ended) {
                if (++events > LIMITS.maxEvents) throw new MidiEditError('big', 'This MIDI file has too many events to edit here.');
                tick += varLen();
                if (tick > LIMITS.maxTick) throw new MidiEditError('damaged', 'A MIDI track is too long.');
                need(1);
                let s = bytes[q];
                if (s & 0x80) q++; else if (status) s = status; else throw new MidiEditError('damaged', 'A MIDI track is damaged.');
                if (s === 0xff) {
                    status = 0;
                    need(1);
                    const type = bytes[q++];
                    const len = varLen();
                    need(len);
                    if (type === 0x2f) ended = true;
                    else track.others.push({ tick, bytes: Uint8Array.of(0xff, type, ...varBytes(len), ...bytes.subarray(q, q + len)) });
                    q += len;
                } else if (s === 0xf0 || s === 0xf7) {
                    status = 0;
                    const len = varLen();
                    need(len);
                    track.others.push({ tick, bytes: Uint8Array.of(s, ...varBytes(len), ...bytes.subarray(q, q + len)) });
                    q += len;
                } else if (s >= 0xf1) {
                    throw new MidiEditError('damaged', 'A MIDI track holds an event that is not allowed in a file.');
                } else {
                    status = s;
                    const kindBits = s & 0xf0;
                    const channel = s & 15;
                    const size = kindBits === 0xc0 || kindBits === 0xd0 ? 1 : 2;
                    need(size);
                    const d1 = bytes[q];
                    const d2 = size === 2 ? bytes[q + 1] : 0;
                    if ((d1 & 0x80) || (d2 & 0x80)) throw new MidiEditError('damaged', 'A MIDI track is damaged.');
                    q += size;
                    if (kindBits === 0x90 && d2 > 0) {
                        const key = channel * 128 + d1;
                        if (!open.has(key)) open.set(key, []);
                        open.get(key).push({ start: tick, velocity: d2 });
                    } else if (kindBits === 0x80 || kindBits === 0x90) {
                        const queue = open.get(channel * 128 + d1);
                        const on = queue && queue.shift();
                        if (on) addNote(notes, index, channel, d1, on.start, tick, on.velocity, kindBits === 0x80 ? d2 : 64, false);
                    } else {
                        track.others.push({ tick, bytes: size === 1 ? Uint8Array.of(s, d1) : Uint8Array.of(s, d1, d2) });
                    }
                }
            }
            track.endTick = tick;
            for (const [key, queue] of open) {
                for (const on of queue) addNote(notes, index, Math.floor(key / 128), key % 128, on.start, Math.max(tick, on.start + 1), on.velocity, 64, true);
            }
            tracks.push(track);
        }
        notes.sort((x, y) => x.start - y.start || x.track - y.track || x.key - y.key);
        notes.forEach((note, id) => { note.id = id; });
        return { format, division, tracks, notes, unmatched: notes.filter((n) => n.unmatched).length, tempoUs: firstTempo(tracks) };
    }

    function addNote(notes, track, channel, key, start, end, velocity, offVelocity, unmatched) {
        if (notes.length >= LIMITS.maxNotes) throw new MidiEditError('big', 'This MIDI file has too many notes to edit here.');
        notes.push({ id: -1, track, channel, key, start, duration: Math.max(1, end - start), velocity, offVelocity, unmatched });
    }

    function varBytes(value) {
        const out = [value & 0x7f];
        let v = value >>> 7;
        while (v > 0) { out.unshift((v & 0x7f) | 0x80); v >>>= 7; }
        return out;
    }

    function firstTempo(tracks) {
        const found = [];
        for (const track of tracks) for (const e of track.others) if (isTempo(e.bytes) && e.bytes.length === 6) found.push({ tick: e.tick, us: (e.bytes[3] << 16) | (e.bytes[4] << 8) | e.bytes[5] });
        found.sort((a, b) => a.tick - b.tick);
        return found.length ? found[0].us : 500000;
    }

    const bpmOf = (us) => Math.round((60e6 / us) * 100) / 100;

    // ---- edits: every function returns a new list and leaves its input alone ------------------------------------------------

    function checkField(field, value) {
        const n = Number(value);
        if (!Number.isInteger(n)) throw new MidiEditError('value', 'Enter a whole number.');
        const range = { start: [0, LIMITS.maxTick], duration: [1, LIMITS.maxTick], key: [0, 127], velocity: [1, 127] }[field];
        if (!range) throw new MidiEditError('value', 'That value cannot be edited.');
        if (n < range[0] || n > range[1]) throw new MidiEditError('value', 'The value must be from ' + range[0] + ' to ' + range[1] + '.');
        return n;
    }

    function update(notes, id, field, value) {
        const n = checkField(field, value);
        if (field === 'start' && n + (notes.find((x) => x.id === id) || { duration: 0 }).duration > LIMITS.maxTick) throw new MidiEditError('value', 'The note would end past the longest time a file can hold.');
        let found = false;
        const next = notes.map((note) => {
            if (note.id !== id) return note;
            found = true;
            return Object.assign({}, note, { [field]: n });
        });
        if (!found) throw new MidiEditError('value', 'That note no longer exists.');
        return next;
    }

    /** Moves notes by whole semitones. `ids` is a Set of note ids or null for all. Drum notes (channel 10) are left alone. The whole edit is refused if one note would leave 0 to 127. */
    function transpose(notes, semitones, ids) {
        const step = Number(semitones);
        if (!Number.isInteger(step) || Math.abs(step) > 127) throw new MidiEditError('value', 'Enter a whole number of semitones from -127 to 127.');
        let moved = 0;
        const next = notes.map((note) => {
            if ((ids && !ids.has(note.id)) || note.channel === 9) return note;
            const key = note.key + step;
            if (key < 0 || key > 127) throw new MidiEditError('range', 'A note would go outside the MIDI range (0 to 127). Nothing was changed.');
            moved++;
            return Object.assign({}, note, { key });
        });
        return { notes: next, moved };
    }

    /** Ticks in one grid step: 'quarter', 'eighth', 'sixteenth' or 'thirtysecond' note. Throws when the file's resolution cannot be divided that far. */
    function gridTicks(division, name) {
        const per = { quarter: 1, eighth: 2, sixteenth: 4, thirtysecond: 8 }[name];
        if (!per) throw new MidiEditError('value', 'Pick a grid.');
        if (division % per !== 0) throw new MidiEditError('grid', 'This file\'s timing cannot be divided into that grid exactly.');
        return division / per;
    }

    /** Moves the start of notes to the nearest grid line; length and everything else stay. */
    function quantise(notes, grid, ids) {
        if (!Number.isInteger(grid) || grid < 1) throw new MidiEditError('value', 'Pick a grid.');
        let moved = 0;
        const next = notes.map((note) => {
            if (ids && !ids.has(note.id)) return note;
            const start = Math.min(LIMITS.maxTick - note.duration, Math.round(note.start / grid) * grid);
            if (start === note.start) return note;
            moved++;
            return Object.assign({}, note, { start });
        });
        return { notes: next, moved };
    }

    const remove = (notes, ids) => notes.filter((note) => !ids.has(note.id));

    /** Beats per minute to microseconds per quarter note, refused outside 20 to 400. */
    function tempoFromBpm(bpm) {
        const n = Number(bpm);
        if (!Number.isFinite(n) || n < TEMPO_BPM.min || n > TEMPO_BPM.max) throw new MidiEditError('value', 'Tempo must be from ' + TEMPO_BPM.min + ' to ' + TEMPO_BPM.max + ' beats per minute.');
        return Math.round(60e6 / n);
    }

    // ---- history ------------------------------------------------------------------------------------------------------------

    /** Snapshots of { notes, tempoUs }. Note objects are never changed in place, so snapshots share them. */
    function createHistory(start) {
        let past = [];
        let future = [];
        let present = start;
        return {
            get state() { return present; },
            push(next) { past.push(present); if (past.length > LIMITS.history) past.shift(); present = next; future = []; },
            undo() { if (!past.length) return false; future.push(present); present = past.pop(); return true; },
            redo() { if (!future.length) return false; past.push(present); present = future.pop(); return true; },
            reset() { past = []; future = []; present = start; },
            canUndo: () => past.length > 0,
            canRedo: () => future.length > 0,
        };
    }

    // ---- writing ------------------------------------------------------------------------------------------------------------

    /** Builds the new file from the parsed original (`base`) and the edited state { notes, tempoUs }. Format and resolution are kept; time is written as plain delta times. */
    function write(base, state) {
        const tempoBytes = state.tempoUs === null ? null : Uint8Array.of(0xff, 0x51, 0x03, (state.tempoUs >> 16) & 255, (state.tempoUs >> 8) & 255, state.tempoUs & 255);
        let total = 14;
        const chunks = base.tracks.map((track, index) => {
            const list = [];
            let seq = 0;
            for (const e of track.others) {
                if (tempoBytes && isTempo(e.bytes)) continue;
                list.push({ tick: e.tick, order: 1, seq: seq++, bytes: e.bytes });
            }
            if (tempoBytes && index === 0) list.push({ tick: 0, order: 1, seq: seq++, bytes: tempoBytes });
            let last = 0;
            for (const note of state.notes) {
                if (note.track !== index) continue;
                list.push({ tick: note.start, order: 2, seq: seq++, bytes: Uint8Array.of(0x90 | note.channel, note.key, note.velocity) });
                list.push({ tick: note.start + note.duration, order: 0, seq: seq++, bytes: Uint8Array.of(0x80 | note.channel, note.key, note.offVelocity) });
            }
            list.sort((a, b) => a.tick - b.tick || a.order - b.order || a.seq - b.seq);
            const body = [];
            let at = 0;
            for (const e of list) {
                if (e.tick > LIMITS.maxTick) throw new MidiEditError('range', 'A note ends past the longest time a file can hold.');
                body.push(...varBytes(e.tick - at), ...e.bytes);
                at = e.tick;
                last = e.tick;
            }
            body.push(...varBytes(Math.max(track.endTick, last) - at), 0xff, 0x2f, 0x00);
            total += 8 + body.length;
            if (total > LIMITS.maxBytes) throw new MidiEditError('big', 'The edited MIDI file would be too large.');
            return body;
        });
        const out = new Uint8Array(total);
        out.set([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, base.format, (chunks.length >> 8) & 255, chunks.length & 255, (base.division >> 8) & 255, base.division & 255], 0);
        let p = 14;
        for (const body of chunks) {
            out.set([0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255], p);
            p += 8;
            out.set(body, p);
            p += body.length;
        }
        return out;
    }

    // ---- change list --------------------------------------------------------------------------------------------------------

    /** Plain sentences for the confirmation, and the notes about what the saved file does differently from the original. */
    function describeChanges(base, state) {
        const now = new Map(state.notes.map((n) => [n.id, n]));
        let deleted = 0;
        let changed = 0;
        for (const old of base.notes) {
            const cur = now.get(old.id);
            if (!cur) deleted++;
            else if (cur.start !== old.start || cur.duration !== old.duration || cur.key !== old.key || cur.velocity !== old.velocity) changed++;
        }
        const lines = [];
        if (changed) lines.push('Change ' + changed + ' note' + (changed === 1 ? '' : 's'));
        if (deleted) lines.push('Delete ' + deleted + ' note' + (deleted === 1 ? '' : 's'));
        if (state.tempoUs !== null) lines.push('Set the tempo to ' + bpmOf(state.tempoUs) + ' beats per minute for the whole piece');
        const notes = ['The result is written as a new standard MIDI file. The original is not changed.', 'Notes are rewritten as separate note-on and note-off events. Everything else in the file is kept as it was.'];
        if (state.tempoUs !== null) notes.push('Every tempo change in the original is replaced by this one tempo.');
        if (base.unmatched > 0) notes.push(base.unmatched + ' note' + (base.unmatched === 1 ? ' has' : 's have') + ' no end in the original. They are given an end at the end of their track.');
        return { lines, notes };
    }

    function copyName(fileName) {
        // eslint-disable-next-line no-control-regex
        const clean = String(fileName || 'music').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '');
        const base = clean.replace(/\.(midi?)$/i, '') || 'music';
        return base.slice(0, 150) + '-edited.mid';
    }

    return {
        LIMITS, TEMPO_BPM, MidiEditError, parse, write, update, transpose, gridTicks, quantise, remove, tempoFromBpm, bpmOf,
        createHistory, describeChanges, copyName, checkField,
    };
});
