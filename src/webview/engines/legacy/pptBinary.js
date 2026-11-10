/* PowerPoint 97 binary (.ppt, .pps) reader: walks the record tree of the "PowerPoint Document" stream and collects the text atoms.
 * Slide titles and text come from the slide list; notes are listed in file order. Layout, shapes, pictures and animations are NOT
 * decoded. The walk has depth, record and text caps. Loaded as a classic script (window.UVPptBinary) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cfb.js'), require('./propSet.js'));
    else root.UVPptBinary = factory(root.UVCfb, root.UVPropSet);
})(typeof self !== 'undefined' ? self : this, function (Cfb, PropSet) {
    'use strict';

    const MAX_DEPTH = 24;
    const MAX_RECORDS = 400000;
    const MAX_SLIDES = 5000;
    const MAX_TEXT = 4000000;
    const RT = { document: 0x03e8, slide: 0x03ee, notes: 0x03f0, slideListWithText: 0x0ff0, slidePersist: 0x03f3, textHeader: 0x0f9f, textChars: 0x0fa0, textBytes: 0x0fa8 };
    const TITLE_TYPES = new Set([0, 6]);
    const NOTES_TYPE = 2;
    const CP1252 = new TextDecoder('windows-1252');

    /** Line breaks (CR, VT) become newlines and other control characters are dropped. */
    const clean = (s) => {
        let out = '';
        for (const ch of s.replace(/\r\n?/g, '\n')) {
            const c = ch.charCodeAt(0);
            if (c === 0x0b) out += '\n';
            else if (c >= 0x20 || c === 0x09 || c === 0x0a) out += ch;
        }
        return out.trim();
    };

    function read(bytes) {
        const cfb = Cfb.open(bytes);
        const stream = cfb.readByName('PowerPoint Document');
        if (!stream) throw new Error('This compound file has no "PowerPoint Document" stream, so it is not a PowerPoint 97 binary file.');
        const v = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
        const state = { records: 0, text: 0, slides: [], notes: [], current: null, textType: null, slideContainers: [], inSlide: null, listInstance: -1 };
        const notes = ['Layout, shapes, pictures and animations are not decoded. Slide text is shown in file order; notes are listed in file order and may not line up with slides.'];

        function addText(value, shapeText) {
            const text = clean(value);
            if (!text || state.text > MAX_TEXT) return;
            state.text += text.length;
            if (state.inSlide) { state.inSlide.shapeText.push(text); return; }
            if (shapeText) return;
            if (state.listInstance === 2 || state.textType === NOTES_TYPE) { state.notes.push(text); return; }
            if (!state.current) {
                if (state.slides.length >= MAX_SLIDES) return;
                state.current = { title: '', texts: [], shapeText: [] };
                state.slides.push(state.current);
            }
            if (TITLE_TYPES.has(state.textType) && !state.current.title) state.current.title = text;
            else state.current.texts.push(text);
        }

        function walk(start, end, depth) {
            let at = start;
            while (at + 8 <= end) {
                if (++state.records > MAX_RECORDS) throw new Error('The presentation has too many records to read safely.');
                const verInstance = v.getUint16(at, true);
                const type = v.getUint16(at + 2, true);
                const length = v.getUint32(at + 4, true);
                const body = at + 8;
                if (body + length > end) break;
                const version = verInstance & 0x0f;
                const instance = verInstance >> 4;
                if (version === 0x0f) {
                    if (depth >= MAX_DEPTH) throw new Error('The presentation records are nested too deeply.');
                    const saveList = state.listInstance;
                    const saveSlide = state.inSlide;
                    if (type === RT.slideListWithText) { state.listInstance = instance; state.current = null; }
                    if (type === RT.slide) {
                        state.inSlide = { shapeText: [] };
                        state.slideContainers.push(state.inSlide);
                    }
                    walk(body, body + length, depth + 1);
                    state.listInstance = saveList;
                    state.inSlide = saveSlide;
                } else if (type === RT.slidePersist) {
                    if (state.listInstance === 0 && state.slides.length < MAX_SLIDES) {
                        state.current = { title: '', texts: [], shapeText: [] };
                        state.slides.push(state.current);
                    }
                } else if (type === RT.textHeader && length >= 4) {
                    state.textType = v.getUint32(body, true);
                } else if (type === RT.textChars) {
                    let s = '';
                    for (let i = 0; i + 1 < length; i += 2) s += String.fromCharCode(v.getUint16(body + i, true));
                    addText(s, false);
                } else if (type === RT.textBytes) {
                    addText(CP1252.decode(stream.subarray(body, body + length)), false);
                }
                at = body + length;
            }
        }
        walk(0, stream.length, 0);

        const slides = state.slides.map((s, i) => {
            const extra = (state.slideContainers[i] ? state.slideContainers[i].shapeText : []).filter((t) => t !== s.title && !s.texts.includes(t));
            return { number: i + 1, title: s.title, paragraphs: s.texts.concat(extra) };
        });
        if (slides.length === 0 && state.slideContainers.length > 0) {
            state.slideContainers.forEach((c, i) => slides.push({ number: i + 1, title: '', paragraphs: c.shapeText }));
        }
        const summary = cfb.readByName('\u0005SummaryInformation');
        let meta = [];
        try {
            meta = summary ? PropSet.readSummary(summary) : [];
        } catch {
            notes.push('The document properties could not be read.');
        }
        return { meta, notes, slides, speakerNotes: state.notes, slideCount: slides.length };
    }

    return { read };
});
