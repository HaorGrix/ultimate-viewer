/* Tree engine special views: source maps (sources, names, mapping counts, never fetched or decoded), lockfiles (package-lock.json,
 * pnpm-lock.yaml, yarn.lock: a package list with versions) and GeoJSON/TopoJSON labels. Each works on a tree that the readers
 * already built, or on the text for yarn.lock, and returns a new root. Paths on the new nodes point at the real place in the file.
 * Pure functions, no DOM. Loaded as a classic script (window.UVTreeSpecial) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeCore.js'));
    else root.UVTreeSpecial = factory(root.UVTreeCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const { make, relink } = Core;

    const child = (node, key) => (node && node.c ? node.c.find((c) => c.k === key) || null : null);
    const str = (node) => (node && (node.t === 'string' || node.t === 'number') ? node.v : '');
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const copy = (node, key) => {
        const n = make(node.t, key === undefined ? node.k : key, node.v, node.c ? node.c.map((c) => copy(c)) : null);
        if (node.len !== undefined) n.len = node.len;
        if (node.tr) n.tr = true;
        if (node.hint) n.hint = node.hint;
        return n;
    };

    /** Counts the lines and segments of a source map "mappings" string without decoding it. */
    function countMappings(mappings) {
        let lines = 1;
        let segments = 0;
        let inSegment = false;
        for (let i = 0; i < mappings.length; i++) {
            const c = mappings.charCodeAt(i);
            if (c === 59) { lines++; inSegment = false; } else if (c === 44) inSegment = false;
            else if (!inSegment) { segments++; inSegment = true; }
        }
        return { lines, segments };
    }

    const info = (key, text) => make('summary', key, text);

    /** Rebuilds a source map tree as a summary: version, sources, names and counts. Returns null when the JSON is not a source map. */
    function sourceMap(rootNode) {
        if (!rootNode || rootNode.t !== 'object') return null;
        const sections = child(rootNode, 'sections');
        const mappings = child(rootNode, 'mappings');
        const sources = child(rootNode, 'sources');
        if (!(mappings && mappings.t === 'string') && !(sections && sections.t === 'array') && !(sources && sources.t === 'array')) return null;
        const out = make('object', null, '', []);
        out.v = 'Source map';
        const take = (key) => { const n = child(rootNode, key); if (n && n.t !== 'array' && n.t !== 'object') out.c.push(copy(n)); };
        take('version');
        take('file');
        take('sourceRoot');
        if (mappings && mappings.t === 'string') {
            const stats = mappings.stats || countMappings(mappings.v);
            const m = info('mappings', plural(stats.segments, 'segment', 'segments') + ' on ' + plural(stats.lines, 'generated line', 'generated lines') + ' (' + (mappings.len || mappings.v.length) + ' characters, not decoded)');
            m.ps = '$.mappings';
            out.c.push(m);
        }
        if (sources && sources.t === 'array') {
            const content = child(rootNode, 'sourcesContent');
            const list = make('array', 'sources', '', sources.c.map((s, i) => {
                const entry = copy(s, i);
                const body = content && content.c ? content.c[i] : null;
                entry.hint = body && body.t === 'string' ? 'text embedded, ' + (body.len || 0) + ' characters' : 'text not embedded';
                return entry;
            }));
            list.ps = '$.sources';
            out.c.push(list);
            if (content && content.c) out.c.push(info('sourcesContent', plural(content.c.filter((c) => c.t === 'string').length, 'source embeds', 'sources embed') + ' its text (the text is not shown here)'));
        }
        const names = child(rootNode, 'names');
        if (names && names.t === 'array') {
            const list = make('array', 'names', '', names.c.map((s, i) => copy(s, i)));
            list.ps = '$.names';
            out.c.push(list);
        }
        if (sections && sections.t === 'array') {
            const list = make('array', 'sections', '', sections.c.map((sec, i) => {
                const entry = make('object', i, '', []);
                const offset = child(sec, 'offset');
                if (offset) entry.c.push(copy(offset));
                const url = child(sec, 'url');
                if (url) entry.c.push(copy(url));
                const inner = child(sec, 'map');
                if (inner) {
                    const innerSources = child(inner, 'sources');
                    const innerMappings = child(inner, 'mappings');
                    const stats = innerMappings && innerMappings.t === 'string' ? countMappings(innerMappings.v) : null;
                    entry.c.push(info('map', (innerSources && innerSources.c ? plural(innerSources.c.length, 'source', 'sources') : 'no sources') + (stats ? ', ' + plural(stats.segments, 'segment', 'segments') : '')));
                }
                return entry;
            }));
            list.ps = '$.sections';
            out.c.push(list);
        }
        const handled = new Set(['version', 'file', 'sourceRoot', 'mappings', 'sources', 'sourcesContent', 'names', 'sections']);
        for (const c of rootNode.c) if (!handled.has(c.k)) out.c.push(copy(c));
        relink(out);
        return out;
    }

    // ---- lockfiles ----------------------------------------------------------------------------------

    const FLAGS = ['dev', 'optional', 'peer', 'devOptional', 'link', 'inBundle', 'bundled'];

    function packageNode(name, version, entry, ps, hint) {
        const node = make('package', name, version, entry && entry.c ? entry.c.map((c) => copy(c)) : null);
        node.ps = ps;
        if (hint) node.hint = hint;
        return node;
    }

    const byName = (a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.v < b.v ? -1 : a.v > b.v ? 1 : 0);

    function lockRoot(label, items, extra) {
        const out = make('object', null, '', []);
        out.v = label;
        for (const e of extra) out.c.push(e);
        items.sort(byName);
        const list = make('array', 'packages', '', items);
        list.v = plural(items.length, 'package', 'packages');
        out.c.push(list);
        relink(out);
        return out;
    }

    /** package-lock.json and npm-shrinkwrap.json: lockfileVersion 2 and 3 ("packages") and version 1 ("dependencies"). */
    function npmLock(rootNode, maxDepth) {
        if (!rootNode || rootNode.t !== 'object') return null;
        const packages = child(rootNode, 'packages');
        const dependencies = child(rootNode, 'dependencies');
        const items = [];
        const extra = [];
        const version = str(child(rootNode, 'lockfileVersion'));
        for (const key of ['name', 'version', 'lockfileVersion']) { const n = child(rootNode, key); if (n && n.t !== 'object' && n.t !== 'array') extra.push(copy(n)); }
        if (packages && packages.t === 'object') {
            for (const entry of packages.c) {
                if (entry.k === '') continue;
                const at = entry.k.lastIndexOf('node_modules/');
                const name = at >= 0 ? entry.k.slice(at + 13) : entry.k;
                const flags = FLAGS.filter((f) => { const n = child(entry, f); return n && n.v === 'true'; });
                const nested = at > 0 ? ' under ' + entry.k.slice(0, at - 1) : '';
                const hint = flags.concat(nested ? [nested.trim()] : []).join(', ');
                items.push(packageNode(name, str(child(entry, 'version')), entry, '$.packages[' + JSON.stringify(entry.k) + ']', hint));
            }
        } else if (dependencies && dependencies.t === 'object') {
            const stack = [{ node: dependencies, path: '$.dependencies', owner: '', depth: 0 }];
            while (stack.length) {
                const { node, path, owner, depth } = stack.pop();
                for (const entry of node.c) {
                    const here = path + '[' + JSON.stringify(entry.k) + ']';
                    const flags = FLAGS.filter((f) => { const n = child(entry, f); return n && n.v === 'true'; });
                    if (owner) flags.push('under ' + owner);
                    items.push(packageNode(entry.k, str(child(entry, 'version')), entry, here, flags.join(', ')));
                    const inner = child(entry, 'dependencies');
                    if (inner && inner.t === 'object' && depth < maxDepth) stack.push({ node: inner, path: here + '.dependencies', owner: entry.k, depth: depth + 1 });
                }
            }
        } else return null;
        return lockRoot('npm lockfile' + (version ? ' (lockfileVersion ' + version + ')' : ''), items, extra);
    }

    /** pnpm-lock.yaml: package keys look like "/name@1.2.3", "name@1.2.3(peer@1)" or "/@scope/name/1.2.3". */
    function splitPnpmKey(raw) {
        let key = raw.replace(/^\//, '');
        const paren = key.indexOf('(');
        if (paren > 0) key = key.slice(0, paren);
        let at = key.lastIndexOf('@');
        if (at > 0) return { name: key.slice(0, at), version: key.slice(at + 1) };
        at = key.lastIndexOf('/');
        if (at > 0) return { name: key.slice(0, at), version: key.slice(at + 1).replace(/_.*$/, '') };
        return { name: key, version: '' };
    }

    function pnpmLock(rootNode) {
        if (!rootNode || rootNode.t !== 'object') return null;
        const packages = child(rootNode, 'packages');
        if (!packages || packages.t !== 'object') return null;
        const items = packages.c.map((entry) => {
            const { name, version } = splitPnpmKey(String(entry.k));
            const flags = [];
            const dev = child(entry, 'dev');
            if (dev && dev.v === 'true') flags.push('dev');
            if (dev && dev.v === 'false') flags.push('prod');
            return packageNode(name, version, entry, '$.packages[' + JSON.stringify(entry.k) + ']', flags.join(', '));
        });
        const extra = [];
        const v = child(rootNode, 'lockfileVersion');
        if (v) extra.push(copy(v));
        const importers = child(rootNode, 'importers');
        if (importers && importers.t === 'object') { const imp = copy(importers); imp.ps = '$.importers'; extra.push(imp); }
        return lockRoot('pnpm lockfile', items, extra);
    }

    /** yarn.lock, classic (version "1.2.3") and Berry (version: 1.2.3). Read line by line; nothing is evaluated. */
    function yarnLock(text, b) {
        const unq = (s) => (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"' ? s.slice(1, -1) : s);
        const items = [];
        const extra = [];
        let entry = null;
        let block = null;
        let berry = false;
        let seen = 0;
        const flush = () => {
            if (!entry) return;
            const versionNode = entry.c.find((c) => c.k === 'version');
            const first = entry.descriptors[0] || '';
            const at = first.indexOf('@', 1);
            const name = at > 0 ? first.slice(0, at) : first;
            const node = make('package', name, versionNode ? versionNode.v : '', entry.c);
            node.ps = 'yarn.lock: ' + entry.descriptors.join(', ');
            node.hint = entry.descriptors.length > 1 ? entry.descriptors.length + ' ranges' : first.slice(at + 1);
            items.push(node);
            entry = null;
            block = null;
        };
        const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
        for (const raw of lines) {
            if (raw.trim() === '' || raw.trim()[0] === '#') continue;
            if (++seen > b.limits.maxNodes) throw new Core.LimitError('nodes');
            const indent = raw.length - raw.replace(/^ */, '').length;
            const line = raw.trim();
            if (indent === 0) {
                flush();
                if (!line.endsWith(':')) continue;
                const names = line.slice(0, -1).split(/,\s*/).map(unq);
                if (names[0] === '__metadata') { berry = true; entry = { descriptors: ['__metadata'], c: [], meta: true }; continue; }
                entry = { descriptors: names, c: [] };
            } else if (entry) {
                const m = /^("[^"]+"|[^\s:]+):?\s*(.*)$/.exec(line);
                if (!m) continue;
                const key = unq(m[1]);
                const value = unq(m[2]);
                if (indent === 2) {
                    if (value === '') { block = make('object', key, '', []); entry.c.push(block); } else { block = null; const leaf = make('string', key, value); leaf.len = value.length; entry.c.push(leaf); }
                } else if (block) { const leaf = make('string', key, value); leaf.len = value.length; block.c.push(leaf); }
            }
        }
        if (entry && entry.meta) { entry.c.forEach((c) => extra.push(c)); entry = null; }
        flush();
        const metaIndex = items.findIndex((i) => i.ps === 'yarn.lock: __metadata');
        if (metaIndex >= 0) { items[metaIndex].c.forEach((c) => extra.push(c)); items.splice(metaIndex, 1); }
        if (items.length === 0) return null;
        return lockRoot(berry ? 'Yarn lockfile (Berry)' : 'Yarn lockfile (classic)', items, extra);
    }

    // ---- GeoJSON and TopoJSON -----------------------------------------------------------------------

    /** Labels objects with their "type" (and a name for features) so the structure is readable when collapsed. */
    function geoHints(rootNode) {
        const stack = [rootNode];
        while (stack.length) {
            const n = stack.pop();
            if (!n.c) continue;
            if (n.t === 'object') {
                const type = n.c.find((c) => c.k === 'type' && c.t === 'string');
                if (type) {
                    let hint = type.v;
                    if (type.v === 'Feature') {
                        const props = child(n, 'properties');
                        const label = props && props.c ? props.c.find((c) => (c.k === 'name' || c.k === 'title' || c.k === 'id') && c.t === 'string') : null;
                        if (label) hint += ': ' + label.v;
                    }
                    n.hint = hint;
                }
            }
            for (const c of n.c) stack.push(c);
        }
    }

    return { countMappings, sourceMap, npmLock, pnpmLock, yarnLock, splitPnpmKey, geoHints };
});
