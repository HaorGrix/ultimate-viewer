import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const Navigation = require('../src/webview/navigation.js');
const Location = require('../src/webview/location.js');

function setup(entry, options = {}) {
    const dom = new JSDOM('<div id="status" class="hidden"></div>');
    const doc = dom.window.document;
    const posts = [];
    const ctx = {};
    let active = entry;
    const nav = Navigation.create({
        doc, statusEl: doc.getElementById('status'), t: (key, vars) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name])),
        active: () => active, ctx, post: (m) => posts.push(m), location: Location,
        openHex: options.openHex || (async () => false),
        fallback: options.fallback || { topLine: () => 0, goToLine: () => ({ ok: false, total: 0 }) },
    });
    ctx.say = (message) => nav.say(message, false);
    return { nav, posts, status: () => doc.getElementById('status').textContent, setActive: (e) => { active = e; } };
}

const viewer = (over = {}) => ({ id: 'v', locations: ['page'], goTo: vi.fn(async () => true), currentLocation: () => ({ page: 4 }), ...over });

describe('navigation', () => {
    it('waits for the first render, then goes and reports', async () => {
        const entry = viewer();
        const { nav, posts, status } = setup(entry);
        nav.markLoading();
        await nav.go({ page: 3 }, 5);
        expect(entry.goTo).not.toHaveBeenCalled();
        nav.markReady();
        await vi.waitFor(() => expect(posts).toEqual([{ type: 'navigated', ok: true, id: 5, place: { page: 4 } }]));
        expect(entry.goTo).toHaveBeenCalledWith(expect.anything(), { page: 3 });
        expect(status()).toBe('Went to page 3');
    });

    it('refuses an invalid location and a kind the viewer does not list, without calling goTo', async () => {
        const entry = viewer();
        const { nav, posts, status } = setup(entry);
        nav.markReady();
        expect(await nav.go({ page: 0 })).toBe(false);
        expect(status()).toBe('This place in the file is not valid.');
        expect(await nav.go({ slide: 2 })).toBe(false);
        expect(status()).toBe('This view cannot jump to slide 2.');
        expect(entry.goTo).not.toHaveBeenCalled();
        expect(posts.map((p) => p.ok)).toEqual([false, false]);
        expect(posts.every((p) => p.place === undefined)).toBe(true);
    });

    it('keeps the viewer message and survives a viewer that throws', async () => {
        const said = viewer({ goTo: vi.fn(async function (ctx) { ctx.say('Could not find page 99.'); return false; }) });
        const first = setup(said);
        first.nav.markReady();
        expect(await first.nav.go({ page: 99 })).toBe(false);
        expect(first.status()).toBe('Could not find page 99.');
        const broken = viewer({ goTo: vi.fn(async () => { throw new Error('boom'); }) });
        const second = setup(broken);
        second.nav.markReady();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(await second.nav.go({ page: 1 })).toBe(false);
        warn.mockRestore();
        expect(second.status()).toBe('This view cannot jump to page 1.');
    });

    it('copies the current place only when it is a valid location', () => {
        const good = setup(viewer());
        expect(good.nav.canCopy(viewer(), 'x')).toBe(true);
        expect(good.nav.requestCopy()).toBe(true);
        expect(good.posts).toEqual([{ type: 'copyLink', location: { page: 4 } }]);
        const bad = setup(viewer({ currentLocation: () => ({ page: -4 }) }));
        expect(bad.nav.requestCopy()).toBe(false);
        expect(bad.status()).toBe('Could not work out where you are in this file.');
        expect(bad.nav.canCopy({ id: 'x' }, 'p')).toBe(false);
    });

    it('switches to the hex view for a byte offset', async () => {
        const hex = viewer({ id: 'hex', locations: ['offset'] });
        const state = setup(null, { openHex: async () => { state.setActive(hex); return true; } });
        state.nav.markReady();
        expect(await state.nav.go({ offset: 16 })).toBe(true);
        expect(hex.goTo).toHaveBeenCalled();
    });
});
