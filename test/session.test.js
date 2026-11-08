import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const S = require('../src/webview/session.js');

const b64 = (bytes) => Buffer.from(bytes).toString('base64');

/** Splits bytes the way the host does: fixed-size chunks, each base64 encoded. */
function messages(id, bytes, size, extra = {}) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size));
    return {
        start: { type: 'initStart', id, total: bytes.length, chunks: chunks.length, fileName: 'a.bin', fileExtension: 'bin', ...extra },
        chunks: chunks.map((c, index) => ({ type: 'initChunk', id, index, base64: b64(c) })),
        end: { type: 'initEnd', id },
    };
}

describe('chunked init', () => {
    it('assembles chunks into one array, byte for byte', () => {
        const bytes = new Uint8Array(100000).map((_, i) => (i * 7) % 256);
        const m = messages('f1', bytes, 4096);
        const a = S.createChunkAssembler();
        a.start(m.start);
        m.chunks.forEach((c) => expect(a.chunk(c)).toBe(true));
        const done = a.end(m.end);
        expect(done.meta.fileName).toBe('a.bin');
        expect(Buffer.from(done.bytes).equals(Buffer.from(bytes))).toBe(true);
        expect(a.isActive()).toBe(false);
    });

    it('decodes straight into the preallocated array (no growth, no giant string)', () => {
        const writes = [];
        const target = new Uint8Array(6);
        const offset = S.decodeBase64Into(target, 2, b64([9, 8, 7]), (s) => { writes.push(s.length); return atob(s); });
        expect(offset).toBe(3);
        expect([...target]).toEqual([0, 0, 9, 8, 7, 0]);
        expect(writes).toEqual([4]);
    });

    it('handles an empty file and carries the host settings through', () => {
        const m = messages('e', new Uint8Array(0), 10, { readOnly: true, language: 'bn', state: { v: 1 } });
        const a = S.createChunkAssembler();
        a.start(m.start);
        const done = a.end(m.end);
        expect(done.bytes.byteLength).toBe(0);
        expect(done.meta).toMatchObject({ readOnly: true, language: 'bn', state: { v: 1 } });
    });

    it('rejects out-of-order, oversize and incomplete transfers', () => {
        const bytes = new Uint8Array(30).fill(1);
        const m = messages('x', bytes, 10);
        let a = S.createChunkAssembler();
        a.start(m.start);
        expect(() => a.chunk(m.chunks[1])).toThrow(/out of order/);

        a = S.createChunkAssembler();
        a.start({ ...m.start, total: 5 });
        expect(() => a.chunk(m.chunks[0])).toThrow(/more data than announced/);

        a = S.createChunkAssembler();
        a.start(m.start);
        a.chunk(m.chunks[0]);
        expect(() => a.end(m.end)).toThrow(/incomplete: 10 of 30/);
        expect(a.isActive()).toBe(false);
    });

    it('validates the start message', () => {
        const a = S.createChunkAssembler();
        expect(() => a.start(null)).toThrow(/id/);
        expect(() => a.start({ id: 'a', total: -1, chunks: 1 })).toThrow(/size/);
        expect(() => a.start({ id: 'a', total: S.MAX_TOTAL_BYTES + 1, chunks: 1 })).toThrow(/size/);
        expect(() => a.start({ id: 'a', total: 5, chunks: 0 })).toThrow(/no chunks/);
        expect(() => a.start({ id: 'a', total: 5, chunks: 1.5 })).toThrow(/chunk count/);
    });

    it('ignores chunks and ends of an abandoned file', () => {
        const m1 = messages('old', new Uint8Array(20).fill(1), 10);
        const m2 = messages('new', new Uint8Array(20).fill(2), 10);
        const a = S.createChunkAssembler();
        a.start(m1.start);
        a.chunk(m1.chunks[0]);
        a.start(m2.start);
        expect(a.chunk(m1.chunks[1])).toBe(false);
        expect(a.end(m1.end)).toBeNull();
        m2.chunks.forEach((c) => a.chunk(c));
        expect([...a.end(m2.end).bytes]).toEqual(new Array(20).fill(2));
    });
});

describe('remembered state', () => {
    it('keeps plain data and drops everything else', () => {
        const clean = S.sanitizeState({
            v: 1, name: 'a.pdf',
            viewer: { page: 3, zoom: 1.5, bad: Infinity, nested: { ok: true, deeper: { gone: 1 } }, list: [1], long: 'x'.repeat(1000) },
            scroll: { 'pdf-pages': { top: 120, left: 0 }, evil: { top: -1, left: 0 }, 'nan': { top: NaN, left: 0 } },
        });
        expect(clean.name).toBe('a.pdf');
        expect(clean.viewer).toEqual({ page: 3, zoom: 1.5, nested: { ok: true } });
        expect(clean.scroll).toEqual({ 'pdf-pages': { top: 120, left: 0 } });
    });

    it('rejects state of the wrong version, shape or type', () => {
        for (const raw of [null, 5, 'x', {}, { v: 2, name: 'a' }, { v: 1 }, { v: 1, name: 5 }]) expect(S.sanitizeState(raw)).toBeNull();
        expect(S.sanitizeState({ v: 1, name: 'a', viewer: {} }).viewer).toBeNull();
    });

    it('collects the scroll of the pane and scrolled children with ids, and applies it again', () => {
        const { window } = new JSDOM('<div id="pane"><div id="inner"></div><div id="still"></div><div></div></div>');
        const doc = window.document;
        const set = (id, top, left) => { const el = doc.getElementById(id); el.scrollTop = top; el.scrollLeft = left; };
        // jsdom has no layout, so scrollTop is a plain settable property.
        set('pane', 10, 0);
        set('inner', 0, 7);
        expect(S.collectScroll(doc.getElementById('pane'))).toEqual({ pane: { top: 10, left: 0 }, inner: { top: 0, left: 7 } });
        set('pane', 0, 0);
        set('inner', 0, 0);
        S.applyScroll(doc, { pane: { top: 10, left: 0 }, inner: { top: 0, left: 7 }, missing: { top: 1, left: 1 } });
        expect(doc.getElementById('pane').scrollTop).toBe(10);
        expect(doc.getElementById('inner').scrollLeft).toBe(7);
        expect(S.collectScroll(null)).toEqual({});
    });
});

describe('session saving and restoring', () => {
    function setup(overrides = {}) {
        const { window } = new JSDOM('<div id="pane"></div>');
        const saved = [];
        let stored = null;
        const timers = [];
        const applied = [];
        const api = { getState: () => stored, setState: (s) => { saved.push(s); stored = s; } };
        const session = S.createSession({
            api, doc: window.document,
            capture: () => ({ name: 'a.pdf', viewer: { page: 4 }, scroll: { pane: { top: 5, left: 0 } } }),
            apply: (state) => applied.push(state),
            setTimer: (fn) => { timers.push(fn); return timers.length; },
            clearTimer: () => undefined,
            ...overrides,
        });
        return { session, saved, applied, timers, api, window, setStored: (s) => { stored = s; } };
    }

    it('saves once after a burst of scroll events, through setState', () => {
        const { session, saved, timers } = setup();
        session.notify(); session.notify(); session.notify();
        expect(timers).toHaveLength(1);
        timers[0]();
        expect(saved).toEqual([{ v: 1, name: 'a.pdf', viewer: { page: 4 }, scroll: { pane: { top: 5, left: 0 } } }]);
    });

    it('flushes at once when asked, and survives a failing setState', () => {
        const { session, saved } = setup();
        session.flush();
        expect(saved).toHaveLength(1);
        const failing = setup({ api: { getState: () => null, setState: () => { throw new Error('quota'); } } });
        expect(() => failing.session.flush()).not.toThrow();
    });

    it('does nothing when there is nothing to capture or the api lacks setState', () => {
        const none = setup({ capture: () => null });
        none.session.flush();
        expect(none.saved).toHaveLength(0);
        const bare = setup({ api: {} });
        expect(() => bare.session.flush()).not.toThrow();
        expect(bare.session.restore(null, 'a.pdf')).toBe(false);
    });

    it('restores the host state first, then the webview state, only for the same file', () => {
        const { session, applied, setStored } = setup();
        const hostState = { v: 1, name: 'a.pdf', viewer: { page: 9 }, scroll: {} };
        expect(session.restore(hostState, 'a.pdf')).toBe(true);
        expect(applied[0].viewer).toEqual({ page: 9 });
        setStored({ v: 1, name: 'a.pdf', viewer: { page: 2 }, scroll: {} });
        expect(session.restore(undefined, 'a.pdf')).toBe(true);
        expect(applied[1].viewer).toEqual({ page: 2 });
        expect(session.restore(hostState, 'other.pdf')).toBe(false);
        expect(session.restore({ garbage: true }, 'a.pdf')).toBe(true);
    });

    it('flushes when the tab is hidden or the page goes away', () => {
        const { session, saved, window } = setup();
        session.attach(window);
        session.attach(window);
        Object.defineProperty(window.document, 'visibilityState', { value: 'hidden', configurable: true });
        window.document.dispatchEvent(new window.Event('visibilitychange'));
        expect(saved).toHaveLength(1);
        window.dispatchEvent(new window.Event('pagehide'));
        expect(saved).toHaveLength(2);
    });
});
