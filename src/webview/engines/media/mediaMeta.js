/* Container metadata readers for audio and video files the browser cannot (or not always) play: Matroska (mkv), AVI, FLV, ASF
 * (wmv, wma), MP4 family (m4v, 3gp), MPEG program streams and MPEG audio (mpeg, mpg), Ogg Opus, and standard MIDI files.
 * Each reader returns { ok, container, rows: [[label, value]], tracks: [{ kind, codec, detail }], tags: [[name, value]], duration }
 * (duration in seconds or null), or { ok: false, error }. Only headers are read: no media is decoded, nothing is played here.
 * No DOM. Loaded as a classic script (window.UVMediaMeta) and in Node tests through module.exports.
 * Every file is hostile: reads are bounds-checked, element and box counts are capped and strings are cut to a safe length. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMediaMeta = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_ELEMENTS = 20000;
    const MAX_TRACKS = 64;
    const MAX_TAGS = 100;
    const MAX_MIDI_EVENTS = 2000000;
    const MAX_MIDI_NOTES = 200000;
    const MAX_MIDI_TRACKS = 256;

    const ascii = (b, s, e) => { let out = ''; for (let i = s; i < e && i < b.length; i++) out += String.fromCharCode(b[i]); return out; };
    const be32 = (b, o) => (o + 4 <= b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0);
    const be16 = (b, o) => (o + 2 <= b.length ? (b[o] << 8) | b[o + 1] : 0);
    const le32 = (b, o) => (o + 4 <= b.length ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : 0);
    const le16 = (b, o) => (o + 2 <= b.length ? b[o] | (b[o + 1] << 8) : 0);
    const clean = (s) => { let out = ''; for (const ch of String(s)) { const c = ch.charCodeAt(0); out += c < 32 || c === 127 ? ' ' : ch; } return out.trim().slice(0, 300); };
    const utf8 = (b, s, e) => clean(new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(s, Math.min(e, b.length))));
    const utf16 = (b, s, e) => clean(new TextDecoder('utf-16le', { fatal: false }).decode(b.subarray(s, Math.min(e, b.length))));
    const fail = (error) => ({ ok: false, error, rows: [], tracks: [], tags: [], duration: null });

    function formatDuration(seconds) {
        if (!Number.isFinite(seconds) || seconds < 0) return '';
        const total = Math.round(seconds);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        const two = (n) => String(n).padStart(2, '0');
        return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
    }

    function result(container, rows, tracks, tags, duration) {
        const all = [['Container', container]];
        if (duration !== null && duration !== undefined && Number.isFinite(duration)) all.push(['Duration', formatDuration(duration)]);
        return { ok: true, container, rows: all.concat(rows), tracks: tracks.slice(0, MAX_TRACKS), tags: tags.slice(0, MAX_TAGS), duration: duration === undefined ? null : duration };
    }

    // ---- MP4 family (m4v, 3gp, mp4) ----------------------------------------------------------------------

    const ILST_NAMES = { '©nam': 'Title', '©ART': 'Artist', '©alb': 'Album', '©day': 'Year', '©too': 'Encoder', '©cmt': 'Comment', '©gen': 'Genre', '©wrt': 'Composer', cprt: 'Copyright', desc: 'Description' };
    const HANDLERS = { vide: 'Video', soun: 'Audio', text: 'Text', sbtl: 'Subtitle', subt: 'Subtitle', tmcd: 'Timecode', meta: 'Metadata', hint: 'Hint' };
    const BRANDS = { 'M4V ': 'M4V video', 'M4VH': 'M4V video', 'M4VP': 'M4V video', isom: 'MP4 (ISO base)', mp41: 'MP4', mp42: 'MP4', '3gp4': '3GPP', '3gp5': '3GPP', '3gp6': '3GPP', '3gp7': '3GPP', '3ge6': '3GPP', '3g2a': '3GPP2', 'qt  ': 'QuickTime' };

    function eachBox(b, start, end, fn) {
        let pos = start;
        let n = 0;
        while (pos + 8 <= end && n < MAX_ELEMENTS) {
            let size = be32(b, pos);
            const type = ascii(b, pos + 4, pos + 8);
            let header = 8;
            if (size === 1) { size = be32(b, pos + 8) * 4294967296 + be32(b, pos + 12); header = 16; } else if (size === 0) size = end - pos;
            if (size < header) break;
            const stop = Math.min(pos + size, end);
            n++;
            if (fn(type, pos + header, stop) === false) break;
            pos += size;
        }
    }

    function scanIsoMedia(b) {
        if (b.length < 12 || ascii(b, 4, 8) !== 'ftyp') return fail('This does not look like an MP4 family file.');
        const brand = ascii(b, 8, 12);
        const tracks = [];
        const tags = [];
        let duration = null;
        let movieScale = 0;
        eachBox(b, 0, b.length, (type, s, e) => {
            if (type !== 'moov') return;
            eachBox(b, s, e, (t2, s2, e2) => {
                if (t2 === 'mvhd') {
                    const v = b[s2];
                    movieScale = be32(b, s2 + (v === 1 ? 20 : 12));
                    const dur = v === 1 ? be32(b, s2 + 24) * 4294967296 + be32(b, s2 + 28) : be32(b, s2 + 16);
                    if (movieScale) duration = dur / movieScale;
                } else if (t2 === 'trak' && tracks.length < MAX_TRACKS) tracks.push(readTrak(b, s2, e2));
                else if (t2 === 'udta') readUdta(b, s2, e2, tags);
                else if (t2 === 'meta') readIlst(b, s2 + 4, e2, tags);
            });
        });
        if (!tracks.length && duration === null) return fail('No movie header was found. The file may be cut off or fragmented.');
        return result(BRANDS[brand] || 'MP4 family', [['Brand', clean(brand)]], tracks, tags, duration);
    }

    function readTrak(b, s, e) {
        const track = { kind: 'Track', codec: '', detail: '' };
        eachBox(b, s, e, (type, s2, e2) => {
            if (type === 'tkhd') {
                const base = s2 + (b[s2] === 1 ? 88 : 76);
                const w = be32(b, base) / 65536;
                const h = be32(b, base + 4) / 65536;
                if (w && h) track.detail = `${Math.round(w)} x ${Math.round(h)}`;
            } else if (type === 'mdia') {
                eachBox(b, s2, e2, (t3, s3, e3) => {
                    if (t3 === 'hdlr') track.kind = HANDLERS[ascii(b, s3 + 8, s3 + 12)] || clean(ascii(b, s3 + 8, s3 + 12));
                    else if (t3 === 'mdhd') {
                        const v = b[s3];
                        const lang = be16(b, s3 + (v === 1 ? 32 : 20));
                        if (lang && lang !== 0x7fff) track.language = String.fromCharCode(((lang >> 10) & 31) + 0x60, ((lang >> 5) & 31) + 0x60, (lang & 31) + 0x60);
                    } else if (t3 === 'minf') {
                        eachBox(b, s3, e3, (t4, s4, e4) => {
                            if (t4 !== 'stbl') return;
                            eachBox(b, s4, e4, (t5, s5) => { if (t5 === 'stsd') track.codec = clean(ascii(b, s5 + 12, s5 + 16)); });
                        });
                    }
                });
            }
        });
        if (track.language && track.language !== 'und') track.detail = (track.detail ? track.detail + ', ' : '') + track.language;
        return track;
    }

    function readIlst(b, s, e, tags) {
        eachBox(b, s, e, (type, s2, e2) => {
            if (type !== 'ilst') return;
            eachBox(b, s2, e2, (name, s3, e3) => {
                if (!ILST_NAMES[name] || tags.length >= MAX_TAGS) return;
                eachBox(b, s3, e3, (t4, s4, e4) => { if (t4 === 'data') tags.push([ILST_NAMES[name], utf8(b, s4 + 8, e4)]); });
            });
        });
    }

    function readUdta(b, s, e, tags) {
        eachBox(b, s, e, (type, s2, e2) => {
            if (type === 'meta') readIlst(b, s2 + 4, e2, tags);
            else if (['titl', 'auth', 'dscp', 'cprt', 'perf', 'albm'].includes(type)) {
                const label = { titl: 'Title', auth: 'Author', dscp: 'Description', cprt: 'Copyright', perf: 'Performer', albm: 'Album' }[type];
                tags.push([label, utf8(b, s2 + 6, e2)]);
            }
        });
    }

    // ---- Matroska ---------------------------------------------------------------------------------------------------

    const EBML = {
        Segment: 0x18538067, Info: 0x1549a966, Tracks: 0x1654ae6b, Tags: 0x1254c367, Tag: 0x7373, SimpleTag: 0x67c8, TrackEntry: 0xae, Video: 0xe0, Audio: 0xe1,
        TimecodeScale: 0x2ad7b1, Duration: 0x4489, Title: 0x7ba9, MuxingApp: 0x4d80, WritingApp: 0x5741, DocType: 0x4282, EbmlHeader: 0x1a45dfa3,
        TrackType: 0x83, CodecID: 0x86, TrackName: 0x536e, Language: 0x22b59c, PixelWidth: 0xb0, PixelHeight: 0xba, SamplingFrequency: 0xb5, Channels: 0x9f, BitDepth: 0x6264,
        DefaultDuration: 0x23e383, TagName: 0x45a3, TagString: 0x4487,
    };
    const MASTERS = new Set([EBML.Segment, EBML.Info, EBML.Tracks, EBML.Tags, EBML.Tag, EBML.SimpleTag, EBML.TrackEntry, EBML.Video, EBML.Audio, EBML.EbmlHeader]);
    const TRACK_TYPES = { 1: 'Video', 2: 'Audio', 3: 'Complex', 17: 'Subtitle', 18: 'Buttons', 32: 'Control' };

    function scanMatroska(b) {
        if (b.length < 8 || be32(b, 0) !== EBML.EbmlHeader) return fail('This does not look like a Matroska file.');
        const state = { docType: '', scale: 1000000, duration: null, title: '', mux: '', writing: '', tracks: [], tags: [], count: 0 };
        let cur = null;
        let tagPair = null;
        const readId = (p) => {
            const first = b[p];
            if (first === undefined || first === 0) return null;
            let len = 1;
            while (!(first & (0x80 >> (len - 1)))) len++;
            if (len > 4 || p + len > b.length) return null;
            let id = 0;
            for (let i = 0; i < len; i++) id = id * 256 + b[p + i];
            return { id, len };
        };
        const readSize = (p) => {
            const first = b[p];
            if (first === undefined || first === 0) return null;
            let len = 1;
            while (!(first & (0x80 >> (len - 1)))) len++;
            if (p + len > b.length) return null;
            let v = first & (0xff >> len);
            let unknown = v === (0xff >> len);
            for (let i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 0xff) unknown = false; }
            return { size: v, len, unknown };
        };
        const uint = (p, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; return v; };
        const float = (p, n) => { const dv = new DataView(b.buffer, b.byteOffset + p, n); return n === 4 ? dv.getFloat32(0) : n === 8 ? dv.getFloat64(0) : null; };
        const walk = (start, end, parent) => {
            let p = start;
            while (p < end && state.count < MAX_ELEMENTS) {
                const idr = readId(p);
                if (!idr) return;
                const sz = readSize(p + idr.len);
                if (!sz) return;
                state.count++;
                const dataStart = p + idr.len + sz.len;
                const dataEnd = sz.unknown ? end : Math.min(dataStart + sz.size, end);
                const id = idr.id;
                if (MASTERS.has(id)) {
                    if (id === EBML.TrackEntry) { cur = { kind: 'Track', codec: '', detail: '' }; state.tracks.push(cur); }
                    if (id === EBML.SimpleTag) tagPair = { name: '', value: '' };
                    walk(dataStart, dataEnd, id);
                    if (id === EBML.SimpleTag && tagPair) { if (tagPair.name && tagPair.value && state.tags.length < MAX_TAGS) state.tags.push([tagPair.name, tagPair.value]); tagPair = null; }
                } else if (dataEnd - dataStart <= 8 || id === EBML.TrackName || id === EBML.Title || id === EBML.MuxingApp || id === EBML.WritingApp || id === EBML.CodecID || id === EBML.DocType || id === EBML.Language || id === EBML.TagName || id === EBML.TagString) {
                    const n = dataEnd - dataStart;
                    if (id === EBML.DocType) state.docType = utf8(b, dataStart, dataEnd);
                    else if (id === EBML.TimecodeScale && n <= 8) state.scale = uint(dataStart, n) || 1000000;
                    else if (id === EBML.Duration && (n === 4 || n === 8)) state.duration = float(dataStart, n);
                    else if (id === EBML.Title) state.title = utf8(b, dataStart, dataEnd);
                    else if (id === EBML.MuxingApp) state.mux = utf8(b, dataStart, dataEnd);
                    else if (id === EBML.WritingApp) state.writing = utf8(b, dataStart, dataEnd);
                    else if (cur && parent === EBML.TrackEntry) {
                        if (id === EBML.TrackType) cur.kind = TRACK_TYPES[uint(dataStart, n)] || 'Track';
                        else if (id === EBML.CodecID) cur.codec = utf8(b, dataStart, dataEnd);
                        else if (id === EBML.TrackName) cur.name = utf8(b, dataStart, dataEnd);
                        else if (id === EBML.Language) cur.language = utf8(b, dataStart, dataEnd);
                        else if (id === EBML.DefaultDuration && n <= 8) { const d = uint(dataStart, n); if (d) cur.fps = Math.round(1e9 / d * 100) / 100; }
                    } else if (cur && parent === EBML.Video) {
                        if (id === EBML.PixelWidth) cur.width = uint(dataStart, n);
                        else if (id === EBML.PixelHeight) cur.height = uint(dataStart, n);
                    } else if (cur && parent === EBML.Audio) {
                        if (id === EBML.SamplingFrequency && (n === 4 || n === 8)) cur.rate = Math.round(float(dataStart, n));
                        else if (id === EBML.Channels) cur.channels = uint(dataStart, n);
                        else if (id === EBML.BitDepth) cur.bits = uint(dataStart, n);
                    } else if (tagPair && parent === EBML.SimpleTag) {
                        if (id === EBML.TagName) tagPair.name = utf8(b, dataStart, dataEnd);
                        else if (id === EBML.TagString) tagPair.value = utf8(b, dataStart, dataEnd);
                    }
                }
                if (sz.unknown && id !== EBML.Segment) return;
                p = dataEnd;
            }
        };
        walk(0, b.length, 0);
        const tracks = state.tracks.map((t) => {
            const parts = [];
            if (t.width) parts.push(`${t.width} x ${t.height}`);
            if (t.fps && t.kind === 'Video') parts.push(t.fps + ' fps');
            if (t.rate) parts.push(t.rate + ' Hz');
            if (t.channels) parts.push(t.channels + ' ch');
            if (t.bits) parts.push(t.bits + ' bit');
            if (t.language && t.language !== 'und') parts.push(t.language);
            if (t.name) parts.push(t.name);
            return { kind: t.kind, codec: t.codec, detail: parts.join(', ') };
        });
        const rows = [];
        if (state.title) rows.push(['Title', state.title]);
        if (state.mux) rows.push(['Muxing app', state.mux]);
        if (state.writing) rows.push(['Writing app', state.writing]);
        const seconds = state.duration !== null ? state.duration * state.scale / 1e9 : null;
        if (!tracks.length && seconds === null) return fail('No segment information was found. The file may be cut off.');
        return result(state.docType === 'webm' ? 'WebM (Matroska)' : 'Matroska', rows, tracks, state.tags, seconds);
    }

    // ---- AVI -----------------------------------------------------------------------------------------------------------

    const WAVE_TAGS = { 0x0001: 'PCM', 0x0002: 'ADPCM', 0x0011: 'IMA ADPCM', 0x0050: 'MPEG audio', 0x0055: 'MP3', 0x00ff: 'AAC', 0x0160: 'WMA v1', 0x0161: 'WMA v2', 0x0162: 'WMA Pro', 0x2000: 'AC-3', 0x706d: 'AAC' };
    const INFO_NAMES = { INAM: 'Title', IART: 'Artist', ISFT: 'Software', ICMT: 'Comment', ICOP: 'Copyright', ICRD: 'Date', IGNR: 'Genre', IPRD: 'Album' };

    function scanAvi(b) {
        if (b.length < 12 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 12) !== 'AVI ') return fail('This does not look like an AVI file.');
        const tracks = [];
        const tags = [];
        let usPerFrame = 0;
        let totalFrames = 0;
        let count = 0;
        const walk = (start, end) => {
            let p = start;
            while (p + 8 <= end && count++ < MAX_ELEMENTS) {
                const id = ascii(b, p, p + 4);
                const size = le32(b, p + 4);
                const data = p + 8;
                const stop = Math.min(data + size, end);
                if (id === 'LIST') {
                    const kind = ascii(b, data, data + 4);
                    if (kind === 'hdrl' || kind === 'strl' || kind === 'INFO') walk(data + 4, stop);
                } else if (id === 'avih') { usPerFrame = le32(b, data); totalFrames = le32(b, data + 16); } else if (id === 'strh' && tracks.length < MAX_TRACKS) {
                    const type = ascii(b, data, data + 4);
                    const scale = le32(b, data + 20);
                    const rate = le32(b, data + 24);
                    tracks.push({ kind: { vids: 'Video', auds: 'Audio', txts: 'Text', mids: 'MIDI' }[type] || clean(type), codec: clean(ascii(b, data + 4, data + 8)), detail: scale && type === 'vids' ? (rate / scale).toFixed(2) + ' fps' : '' });
                } else if (id === 'strf' && tracks.length) {
                    const t = tracks[tracks.length - 1];
                    if (t.kind === 'Video') {
                        t.detail = `${le32(b, data + 4)} x ${le32(b, data + 8)}` + (t.detail ? ', ' + t.detail : '');
                        const fcc = clean(ascii(b, data + 16, data + 20));
                        if (fcc) t.codec = fcc;
                    } else if (t.kind === 'Audio') {
                        t.codec = WAVE_TAGS[le16(b, data)] || '0x' + le16(b, data).toString(16);
                        t.detail = `${le16(b, data + 2)} ch, ${le32(b, data + 4)} Hz`;
                    }
                } else if (INFO_NAMES[id] && tags.length < MAX_TAGS) tags.push([INFO_NAMES[id], utf8(b, data, stop)]);
                p = data + size + (size & 1);
            }
        };
        walk(12, b.length);
        if (!usPerFrame && !tracks.length) return fail('The AVI header lists no streams. The file may be cut off.');
        return result('AVI', [], tracks, tags, usPerFrame ? totalFrames * usPerFrame / 1e6 : null);
    }

    // ---- FLV --------------------------------------------------------------------------------------------------------------

    const FLV_VIDEO = { 2: 'Sorenson H.263', 3: 'Screen video', 4: 'VP6', 5: 'VP6 with alpha', 7: 'H.264' };
    const FLV_AUDIO = { 0: 'PCM', 1: 'ADPCM', 2: 'MP3', 3: 'PCM little-endian', 4: 'Nellymoser 16 kHz', 5: 'Nellymoser 8 kHz', 10: 'AAC', 11: 'Speex' };

    function amfValue(b, p, depth) {
        if (depth > 4 || p >= b.length) return null;
        const type = b[p];
        if (type === 0 && p + 9 <= b.length) return { v: new DataView(b.buffer, b.byteOffset + p + 1, 8).getFloat64(0), next: p + 9 };
        if (type === 1) return { v: !!b[p + 1], next: p + 2 };
        if (type === 2) { const n = be16(b, p + 1); return { v: utf8(b, p + 3, p + 3 + n), next: p + 3 + n }; }
        if (type === 3 || type === 8) {
            let q = p + 1 + (type === 8 ? 4 : 0);
            const obj = {};
            for (let i = 0; i < 64 && q + 2 <= b.length; i++) {
                const n = be16(b, q);
                q += 2;
                if (n === 0 && b[q] === 9) return { v: obj, next: q + 1 };
                const key = ascii(b, q, q + n);
                q += n;
                const val = amfValue(b, q, depth + 1);
                if (!val) return { v: obj, next: b.length };
                obj[key] = val.v;
                q = val.next;
            }
            return { v: obj, next: q };
        }
        if (type === 5 || type === 6) return { v: null, next: p + 1 };
        return null;
    }

    function scanFlv(b) {
        if (b.length < 13 || ascii(b, 0, 3) !== 'FLV') return fail('This does not look like an FLV file.');
        const flags = b[4];
        let p = be32(b, 5) + 4;
        let meta = null;
        let videoCodec = null;
        let audioCodec = null;
        for (let n = 0; n < 200 && p + 11 <= b.length; n++) {
            const type = b[p];
            const size = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
            const data = p + 11;
            if (type === 18 && !meta) {
                const name = amfValue(b, data, 0);
                const val = name && amfValue(b, name.next, 0);
                if (name && name.v === 'onMetaData' && val && typeof val.v === 'object') meta = val.v;
            } else if (type === 9 && videoCodec === null) videoCodec = b[data] & 15;
            else if (type === 8 && audioCodec === null) audioCodec = b[data] >> 4;
            if (meta && videoCodec !== null && audioCodec !== null) break;
            p = data + size + 4;
        }
        const tracks = [];
        const m = meta || {};
        if (flags & 1 || videoCodec !== null) tracks.push({ kind: 'Video', codec: FLV_VIDEO[videoCodec] || 'codec ' + videoCodec, detail: [m.width && `${m.width} x ${m.height}`, m.framerate && Number(m.framerate).toFixed(2) + ' fps'].filter(Boolean).join(', ') });
        if (flags & 4 || audioCodec !== null) tracks.push({ kind: 'Audio', codec: FLV_AUDIO[audioCodec] || 'codec ' + audioCodec, detail: [m.audiosamplerate && m.audiosamplerate + ' Hz', m.stereo !== undefined && (m.stereo ? 'stereo' : 'mono')].filter(Boolean).join(', ') });
        const tags = Object.entries(m).filter(([k, v]) => ['title', 'author', 'creator', 'encoder', 'metadatacreator', 'copyright'].includes(k.toLowerCase()) && typeof v === 'string').map(([k, v]) => [k, clean(v)]);
        return result('FLV', [], tracks, tags, typeof m.duration === 'number' ? m.duration : null);
    }

    // ---- ASF (wmv, wma) ------------------------------------------------------------------------------------------------------

    const hex = (n, len) => n.toString(16).padStart(len, '0');
    function guid(b, o) {
        return [hex(le32(b, o), 8), hex(le16(b, o + 4), 4), hex(le16(b, o + 6), 4), [...b.subarray(o + 8, o + 10)].map((x) => hex(x, 2)).join(''), [...b.subarray(o + 10, o + 16)].map((x) => hex(x, 2)).join('')].join('-');
    }
    const G = {
        header: '75b22630-668e-11cf-a6d9-00aa0062ce6c', fileProps: '8cabdca1-a947-11cf-8ee4-00c00c205365', stream: 'b7dc0791-a9b7-11cf-8ee6-00c00c205365',
        audio: 'f8699e40-5b4d-11cf-a8fd-00805f5c442b', video: 'bc19efc0-5b4d-11cf-a8fd-00805f5c442b', content: '75b22633-668e-11cf-a6d9-00aa0062ce6c',
        extended: 'd2d0a440-e307-11d2-97f0-00a0c95ea850',
    };

    function scanAsf(b) {
        if (b.length < 30 || guid(b, 0) !== G.header) return fail('This does not look like a Windows Media (ASF) file.');
        const count = le32(b, 24);
        let p = 30;
        let duration = null;
        const tracks = [];
        const tags = [];
        for (let i = 0; i < Math.min(count, 200) && p + 24 <= b.length; i++) {
            const id = guid(b, p);
            const size = le32(b, p + 16) + le32(b, p + 20) * 4294967296;
            if (size < 24) break;
            const d = p + 24;
            if (id === G.fileProps && d + 64 <= b.length) {
                const play = le32(b, p + 64) + le32(b, p + 68) * 4294967296;
                const preroll = le32(b, p + 80);
                duration = Math.max(0, play / 1e7 - preroll / 1000);
            } else if (id === G.stream && tracks.length < MAX_TRACKS) {
                const type = guid(b, d);
                const data = d + 54;
                if (type === G.audio) tracks.push({ kind: 'Audio', codec: WAVE_TAGS[le16(b, data)] || '0x' + le16(b, data).toString(16), detail: `${le16(b, data + 2)} ch, ${le32(b, data + 4)} Hz` });
                else if (type === G.video) tracks.push({ kind: 'Video', codec: clean(ascii(b, data + 27, data + 31)), detail: `${le32(b, data)} x ${le32(b, data + 4)}` });
                else tracks.push({ kind: 'Other', codec: '', detail: '' });
            } else if (id === G.content) {
                const lens = [0, 1, 2, 3, 4].map((k) => le16(b, d + k * 2));
                let q = d + 10;
                ['Title', 'Author', 'Copyright', 'Description', 'Rating'].forEach((label, k) => {
                    if (lens[k]) tags.push([label, utf16(b, q, q + lens[k])]);
                    q += lens[k];
                });
            } else if (id === G.extended) {
                let q = d + 2;
                const n = le16(b, d);
                for (let k = 0; k < Math.min(n, 64) && q + 2 <= b.length; k++) {
                    const nameLen = le16(b, q);
                    const name = utf16(b, q + 2, q + 2 + nameLen).replace(/\0/g, '');
                    q += 2 + nameLen;
                    const vtype = le16(b, q);
                    const vlen = le16(b, q + 2);
                    if (vtype === 0 && /^WM\/(AlbumTitle|AlbumArtist|Genre|Year|Composer)$/.test(name)) tags.push([name.slice(3), utf16(b, q + 4, q + 4 + vlen)]);
                    q += 4 + vlen;
                }
            }
            p += size;
        }
        return result('Windows Media (ASF)', [], tracks, tags.filter((t) => t[1]), duration);
    }

    // ---- MPEG audio and program streams --------------------------------------------------------------------------------------

    const MP_BITRATES = {
        '1-1': [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], '1-2': [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
        '1-3': [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], '2-1': [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
        '2-2': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], '2-3': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    };
    const MP_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
    const MPEG_FPS = [0, 23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

    /** The first valid MPEG audio frame header at or after `start`, or null. */
    function findAudioFrame(b, start, limit) {
        const end = Math.min(b.length - 4, limit);
        for (let i = start; i < end; i++) {
            if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
            const version = (b[i + 1] >> 3) & 3;
            const layer = (b[i + 1] >> 1) & 3;
            const br = b[i + 2] >> 4;
            const sr = (b[i + 2] >> 2) & 3;
            if (version === 1 || layer === 0 || br === 0 || br === 15 || sr === 3) continue;
            const family = version === 3 ? 1 : 2;
            const table = MP_BITRATES[`${family}-${4 - layer}`];
            return { version, layer: 4 - layer, bitrate: table[br], rate: MP_RATES[version][sr], channels: (b[i + 3] >> 6) === 3 ? 1 : 2, at: i };
        }
        return null;
    }

    function scanMpeg(b) {
        if (b.length < 12) return fail('The file is too short to be an MPEG file.');
        let start = 0;
        if (ascii(b, 0, 3) === 'ID3') start = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
        const isPs = b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0xba;
        const isEs = b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0xb3;
        if (!isPs && !isEs) {
            const frame = findAudioFrame(b, start, start + 65536);
            if (!frame) return fail('This does not look like an MPEG audio or video file.');
            const version = { 3: 'MPEG-1', 2: 'MPEG-2', 0: 'MPEG-2.5' }[frame.version];
            return Object.assign(result('MPEG audio', [], [{ kind: 'Audio', codec: `${version} Layer ${frame.layer}`, detail: `${frame.bitrate} kbit/s, ${frame.rate} Hz, ${frame.channels === 1 ? 'mono' : 'stereo'}` }], [], (b.length - frame.at) * 8 / (frame.bitrate * 1000)), { playable: 'audio/mpeg' });
        }
        const scr = (o) => {
            if ((b[o + 4] & 0xc0) === 0x40) return (((b[o + 4] >> 3) & 7) * 2 ** 30 + (b[o + 4] & 3) * 2 ** 28 + b[o + 5] * 2 ** 20 + (b[o + 6] >> 3) * 2 ** 15 + (b[o + 6] & 3) * 2 ** 13 + b[o + 7] * 2 ** 5 + (b[o + 8] >> 3)) / 90000;
            if ((b[o + 4] & 0xf0) === 0x20) return (((b[o + 4] >> 1) & 7) * 2 ** 30 + b[o + 5] * 2 ** 22 + (b[o + 6] >> 1) * 2 ** 15 + b[o + 7] * 2 ** 7 + (b[o + 8] >> 1)) / 90000;
            return null;
        };
        let duration = null;
        if (isPs) {
            const first = scr(0);
            for (let i = b.length - 14; i >= Math.max(0, b.length - 4194304); i--) {
                if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1 && b[i + 3] === 0xba) { const last = scr(i); if (first !== null && last !== null && last >= first) duration = last - first; break; }
            }
        }
        const tracks = [];
        const limit = Math.min(b.length - 12, 2 * 1048576);
        for (let i = 0; i < limit; i++) {
            if (b[i] !== 0 || b[i + 1] !== 0 || b[i + 2] !== 1) continue;
            if (b[i + 3] === 0xb3 && !tracks.some((t) => t.kind === 'Video')) {
                const w = (b[i + 4] << 4) | (b[i + 5] >> 4);
                const h = ((b[i + 5] & 15) << 8) | b[i + 6];
                const bitrate = ((b[i + 8] << 10) | (b[i + 9] << 2) | (b[i + 10] >> 6)) * 400;
                tracks.push({ kind: 'Video', codec: 'MPEG video', detail: `${w} x ${h}, ${MPEG_FPS[b[i + 7] & 15] || '?'} fps` + (bitrate && bitrate !== 0x3ffff * 400 ? `, ${Math.round(bitrate / 1000)} kbit/s` : '') });
            } else if (b[i + 3] >= 0xc0 && b[i + 3] <= 0xdf && !tracks.some((t) => t.kind === 'Audio')) tracks.push({ kind: 'Audio', codec: 'MPEG audio', detail: 'stream ' + (b[i + 3] - 0xc0) });
            if (tracks.length === 2) break;
        }
        return Object.assign(result(isPs ? 'MPEG program stream' : 'MPEG video stream', duration === null ? [] : [['Duration source', 'Estimated from the system clock references']], tracks, [], duration), { playable: null });
    }

    // ---- Ogg Opus ---------------------------------------------------------------------------------------------------------------

    function scanOpus(b) {
        if (b.length < 47 || ascii(b, 0, 4) !== 'OggS') return fail('This does not look like an Ogg file.');
        const segs = b[26];
        const head = 27 + segs;
        if (ascii(b, head, head + 8) !== 'OpusHead') return fail('The Ogg file does not hold Opus audio.');
        const channels = b[head + 9];
        const preSkip = le16(b, head + 10);
        const inputRate = le32(b, head + 12);
        let pos = head;
        for (let i = 0; i < segs; i++) pos += b[27 + i];
        const tags = [];
        let vendor = '';
        let payload = [];
        for (let page = 0; page < 4 && pos + 27 <= b.length && ascii(b, pos, pos + 4) === 'OggS'; page++) {
            const n = b[pos + 26];
            let len = 0;
            for (let i = 0; i < n; i++) len += b[pos + 27 + i];
            const dataStart = pos + 27 + n;
            payload = payload.concat(Array.from(b.subarray(dataStart, Math.min(dataStart + len, dataStart + 65536))));
            pos = dataStart + len;
            if (payload.length > 8 && ascii(payload, 0, 8) === 'OpusTags' && payload.length >= 12) break;
        }
        const pb = Uint8Array.from(payload);
        if (ascii(pb, 0, 8) === 'OpusTags') {
            const vlen = le32(pb, 8);
            vendor = utf8(pb, 12, 12 + Math.min(vlen, 200));
            let q = 12 + vlen;
            const n = le32(pb, q);
            q += 4;
            for (let i = 0; i < Math.min(n, MAX_TAGS) && q + 4 <= pb.length; i++) {
                const l = le32(pb, q);
                const text = utf8(pb, q + 4, q + 4 + Math.min(l, 400));
                q += 4 + l;
                const eq = text.indexOf('=');
                if (eq > 0 && !/^METADATA_BLOCK_PICTURE$/i.test(text.slice(0, eq))) tags.push([text.slice(0, eq).toUpperCase(), text.slice(eq + 1)]);
            }
        }
        let duration = null;
        for (let i = b.length - 14; i >= Math.max(0, b.length - 65536); i--) {
            if (b[i] === 0x4f && b[i + 1] === 0x67 && b[i + 2] === 0x67 && b[i + 3] === 0x53) {
                const granule = le32(b, i + 6) + le32(b, i + 10) * 4294967296;
                if (granule > preSkip) duration = (granule - preSkip) / 48000;
                break;
            }
        }
        const rows = vendor ? [['Encoder', vendor]] : [];
        return Object.assign(result('Ogg Opus', rows, [{ kind: 'Audio', codec: 'Opus', detail: `${channels} ch, input ${inputRate || 48000} Hz, plays at 48000 Hz` }], tags, duration), { playable: 'audio/ogg; codecs=opus' });
    }

    // ---- MIDI ----------------------------------------------------------------------------------------------------------------------

    const GM_FAMILIES = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'Ethnic', 'Percussive', 'Sound effects'];
    const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const noteName = (n) => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);

    /** Standard MIDI file: header, tempo map, names and every note with its time in seconds. */
    function scanMidi(b) {
        if (b.length < 14 || ascii(b, 0, 4) !== 'MThd' || be32(b, 4) < 6) return fail('This does not look like a MIDI file.');
        const format = be16(b, 8);
        const ntrks = be16(b, 10);
        const division = be16(b, 12);
        const smpte = (division & 0x8000) !== 0;
        let p = 8 + be32(b, 4);
        const tempos = [{ tick: 0, us: 500000 }];
        const notes = [];
        const names = [];
        const programs = new Map();
        const meta = { timeSig: '', key: '', copyright: '' };
        let events = 0;
        let maxTick = 0;
        let truncated = false;
        for (let t = 0; t < Math.min(ntrks, MAX_MIDI_TRACKS) && p + 8 <= b.length; t++) {
            if (ascii(b, p, p + 4) !== 'MTrk') break;
            const len = be32(b, p + 4);
            let q = p + 8;
            const end = Math.min(p + 8 + len, b.length);
            let tick = 0;
            let status = 0;
            const open = new Map();
            const varLen = () => { let v = 0; for (let i = 0; i < 4 && q < end; i++) { const c = b[q++]; v = (v << 7) | (c & 0x7f); if (!(c & 0x80)) break; } return v; };
            while (q < end && events++ < MAX_MIDI_EVENTS) {
                tick += varLen();
                let s = b[q];
                if (s & 0x80) { status = s; q++; } else s = status;
                if (s === 0xff) {
                    const type = b[q++];
                    const l = varLen();
                    if (type === 0x51 && l === 3) tempos.push({ tick, us: (b[q] << 16) | (b[q + 1] << 8) | b[q + 2] });
                    else if (type === 0x03 && names.length < 64) names.push(['Track ' + (t + 1), utf8(b, q, q + Math.min(l, 200))]);
                    else if (type === 0x04 && names.length < 64) names.push(['Instrument', utf8(b, q, q + Math.min(l, 200))]);
                    else if (type === 0x02 && !meta.copyright) meta.copyright = utf8(b, q, q + Math.min(l, 200));
                    else if (type === 0x58 && l >= 2 && !meta.timeSig) meta.timeSig = `${b[q]}/${2 ** b[q + 1]}`;
                    else if (type === 0x59 && l >= 2 && !meta.key) { const sf = (b[q] << 24) >> 24; meta.key = `${Math.abs(sf)} ${sf < 0 ? 'flats' : 'sharps'}, ${b[q + 1] ? 'minor' : 'major'}`; }
                    q += l;
                    if (type === 0x2f) break;
                } else if (s === 0xf0 || s === 0xf7) q += varLen();
                else {
                    const kind = s & 0xf0;
                    const ch = s & 15;
                    const one = kind === 0xc0 || kind === 0xd0;
                    const d1 = b[q];
                    const d2 = one ? 0 : b[q + 1];
                    q += one ? 1 : 2;
                    if (kind === 0xc0) { if (!programs.has(ch)) programs.set(ch, d1); }
                    if (kind === 0x90 && d2 > 0) {
                        const key = ch * 128 + d1;
                        if (open.has(key)) { const o = open.get(key); if (notes.length < MAX_MIDI_NOTES) notes.push({ track: t, channel: ch, note: o.note, start: o.tick, end: tick, velocity: o.velocity }); }
                        open.set(key, { note: d1, tick, velocity: d2 });
                    } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
                        const key = ch * 128 + d1;
                        const o = open.get(key);
                        if (o) { open.delete(key); if (notes.length < MAX_MIDI_NOTES) notes.push({ track: t, channel: ch, note: o.note, start: o.tick, end: tick, velocity: o.velocity }); }
                    }
                }
            }
            if (events >= MAX_MIDI_EVENTS || notes.length >= MAX_MIDI_NOTES) truncated = true;
            for (const o of open.values()) if (notes.length < MAX_MIDI_NOTES) notes.push({ track: t, channel: 0, note: o.note, start: o.tick, end: tick, velocity: o.velocity });
            maxTick = Math.max(maxTick, tick);
            p += 8 + len;
        }
        tempos.sort((x, y) => x.tick - y.tick);
        const toSeconds = (tick) => {
            if (smpte) { const fps = 256 - (division >> 8); return tick / (fps * (division & 0xff) || 1); }
            let seconds = 0;
            let last = 0;
            let us = 500000;
            for (const tp of tempos) {
                if (tp.tick > tick) break;
                seconds += (tp.tick - last) * us / (division || 1) / 1e6;
                last = tp.tick;
                us = tp.us;
            }
            return seconds + (tick - last) * us / (division || 1) / 1e6;
        };
        notes.sort((x, y) => x.start - y.start || x.note - y.note);
        for (const n of notes) { n.startSec = toSeconds(n.start); n.endSec = toSeconds(n.end); }
        const duration = toSeconds(maxTick);
        const channels = [...new Set(notes.map((n) => n.channel))].sort((x, y) => x - y);
        const tracks = channels.map((ch) => ({ kind: 'Channel ' + (ch + 1), codec: ch === 9 ? 'Percussion' : programs.has(ch) ? GM_FAMILIES[programs.get(ch) >> 3] : 'Instrument not set', detail: notes.filter((n) => n.channel === ch).length + ' notes' }));
        const rows = [['Format', `Type ${format}, ${ntrks} tracks`], ['Timing', smpte ? 'SMPTE frames' : `${division} ticks per quarter note`], ['Tempo', tempos[0] ? Math.round(60e6 / tempos[0].us) + ' beats per minute at start' : ''], ['Notes', String(notes.length) + (truncated ? ' (limit reached, more exist)' : '')]];
        if (meta.timeSig) rows.push(['Time signature', meta.timeSig]);
        if (meta.key) rows.push(['Key', meta.key]);
        const out = result('Standard MIDI', rows, tracks, names.concat(meta.copyright ? [['Copyright', meta.copyright]] : []), duration);
        out.notes = notes;
        out.noteName = noteName;
        return out;
    }

    /** Sniffs a media container from its first bytes. Returns the reader name or null. */
    function sniff(b) {
        if (b.length < 12) return null;
        if (be32(b, 0) === 0x1a45dfa3) return 'matroska';
        if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'AVI ') return 'avi';
        if (ascii(b, 0, 3) === 'FLV') return 'flv';
        if (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xb2 && b[3] === 0x75) return 'asf';
        if (ascii(b, 4, 8) === 'ftyp') return 'iso';
        if (ascii(b, 0, 4) === 'OggS') return 'opus';
        if (ascii(b, 0, 4) === 'MThd') return 'midi';
        if (b[0] === 0 && b[1] === 0 && b[2] === 1 && (b[3] === 0xba || b[3] === 0xb3)) return 'mpeg';
        if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mpeg';
        return null;
    }

    function scan(kind, b) {
        try {
            const reader = { matroska: scanMatroska, avi: scanAvi, flv: scanFlv, asf: scanAsf, iso: scanIsoMedia, opus: scanOpus, midi: scanMidi, mpeg: scanMpeg }[kind];
            return reader ? reader(b) : fail('This container is not supported.');
        } catch {
            return fail('The file is damaged and its header could not be read.');
        }
    }

    return { sniff, scan, scanMatroska, scanAvi, scanFlv, scanAsf, scanIsoMedia, scanMpeg, scanOpus, scanMidi, findAudioFrame, formatDuration, noteName };
});
