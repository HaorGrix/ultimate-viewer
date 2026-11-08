import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRegistry } = require('../src/webview/registry.js');

const entry = (over = {}) => ({ id: 'a', extensions: ['AA'], kinds: ['aa'], paneId: 'pane-a', render: async () => undefined, ...over });

describe('viewer registry', () => {
    it('looks viewers up by kind and by extension, ignoring case', () => {
        const registry = createRegistry();
        const a = registry.register(entry());
        const b = registry.register(entry({ id: 'b', extensions: ['bb', 'b2'], kinds: ['bb'], paneId: 'pane-b' }));
        expect(registry.forKind('AA')).toBe(a);
        expect(registry.forExtension('B2')).toBe(b);
        expect(registry.forKind('zz')).toBeNull();
        expect(registry.forExtension('zz')).toBeNull();
        expect(registry.get('b')).toBe(b);
        expect(registry.all()).toHaveLength(2);
    });

    it('resolves the sniffed kind first and the extension second', () => {
        const registry = createRegistry();
        const a = registry.register(entry());
        const b = registry.register(entry({ id: 'b', extensions: ['bb'], kinds: ['bb'], paneId: 'pane-b' }));
        expect(registry.resolve('aa', 'bb')).toBe(a);
        expect(registry.resolve('unknown', 'bb')).toBe(b);
        expect(registry.resolve('unknown', 'nope')).toBeNull();
        expect(registry.resolve('', undefined)).toBeNull();
    });

    it('rejects entries that cannot work', () => {
        const registry = createRegistry();
        expect(() => registry.register(null)).toThrow(/id/);
        expect(() => registry.register(entry({ id: '' }))).toThrow(/id/);
        expect(() => registry.register(entry({ render: undefined }))).toThrow(/render/);
        expect(() => registry.register(entry({ paneId: undefined }))).toThrow(/paneId/);
        registry.register(entry());
        expect(() => registry.register(entry())).toThrow(/already registered/);
    });

    it('keeps registries independent of each other', () => {
        const one = createRegistry();
        const two = createRegistry();
        one.register(entry());
        expect(two.all()).toHaveLength(0);
    });
});

describe('viewer registry: navigation hooks', () => {
    it('needs a locations list whenever a viewer can go to a place', () => {
        const registry = createRegistry();
        expect(() => registry.register(entry({ goTo: () => true }))).toThrow(/locations/);
        expect(() => registry.register(entry({ goTo: () => true, locations: [] }))).toThrow(/locations/);
        expect(() => registry.register(entry({ goTo: 'no', locations: ['page'] }))).toThrow(/locations/);
        const ok = registry.register(entry({ goTo: () => true, locations: ['page'] }));
        expect(ok.locations).toEqual(['page']);
        expect(registry.register(entry({ id: 'plain', paneId: 'p2' })).goTo).toBeUndefined();
    });
});
