/* Document-like readers: BitTorrent files (.torrent), Windows shortcuts (.lnk), Internet shortcuts (.url) and news
 * feeds (RSS and Atom). Nothing here ever connects, opens, launches or follows what the file names: targets, links and
 * trackers are shown as text only. Loaded as a classic script (window.UVMiscDocs) and in Node tests through
 * module.exports (the feed reader needs UVHiddenXml, the small XML parser the hidden-content scan already uses). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./miscBytes.js'), require('../../hidden/xmlLite.js'));
    else root.UVMiscDocs = factory(root.UVMiscBytes, root.UVHiddenXml);
})(typeof self !== 'undefined' ? self : this, function (B, X) {
    'use strict';

    // ---- torrent (bencode) ----------------------------------------------------------------------------------------

    const MAX_DEPTH = 24;
    const MAX_ITEMS = 2000000;

    /** Decodes bencode into numbers, Uint8Array strings, arrays and Maps. Dictionaries remember their byte span. */
    function bdecode(bytes) {
        let p = 0; let items = 0;
        const fail = (why) => { throw new Error('The file is not valid bencode: ' + why + '.'); };
        function value(depth) {
            if (depth > MAX_DEPTH) fail('nesting is deeper than ' + MAX_DEPTH + ' levels');
            if (++items > MAX_ITEMS) fail('too many items');
            if (p >= bytes.length) throw new RangeError('truncated');
            const c = bytes[p];
            if (c === 0x69) {
                const end = bytes.indexOf(0x65, p);
                if (end < 0) throw new RangeError('truncated');
                const text = B.ascii(bytes, p + 1, end);
                if (!/^-?\d+$/.test(text)) fail('an integer is malformed');
                p = end + 1;
                return Number(text);
            }
            if (c === 0x6c || c === 0x64) {
                const isDict = c === 0x64; const start = p; p++;
                const list = isDict ? new Map() : [];
                while (bytes[p] !== 0x65) {
                    if (p >= bytes.length) throw new RangeError('truncated');
                    if (isDict) {
                        const key = value(depth + 1);
                        if (!(key instanceof Uint8Array)) fail('a dictionary key is not a string');
                        list.set(B.utf8(key, 0, key.length), value(depth + 1));
                    } else list.push(value(depth + 1));
                }
                p++;
                if (isDict) list.span = [start, p];
                return list;
            }
            if (c >= 0x30 && c <= 0x39) {
                let n = 0; let q = p;
                while (q < bytes.length && bytes[q] >= 0x30 && bytes[q] <= 0x39 && q - p < 12) n = n * 10 + bytes[q++] - 48;
                if (bytes[q] !== 0x3a) fail('a string length is malformed');
                if (q + 1 + n > bytes.length) throw new RangeError('truncated');
                const out = bytes.subarray(q + 1, q + 1 + n);
                p = q + 1 + n;
                return out;
            }
            return fail('unexpected byte 0x' + c.toString(16) + ' at offset ' + p);
        }
        const result = value(0);
        return { value: result, end: p };
    }

    const str = (v) => (v instanceof Uint8Array ? B.clean(B.utf8(v, 0, v.length)) : typeof v === 'number' ? String(v) : '');

    function parseTorrent(bytes) {
        const m = B.model('BitTorrent file');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        const decoded = bdecode(bytes);
        const top = decoded.value;
        if (!(top instanceof Map) || !(top.get('info') instanceof Map)) throw new Error('The file has no "info" dictionary, so it is not a torrent.');
        const info = top.get('info');
        const name = str(info.get('name.utf-8') || info.get('name'));
        m.rows.push(['Name', name]);
        const files = [];
        let total = 0;
        if (Array.isArray(info.get('files'))) {
            for (const f of info.get('files')) {
                if (!(f instanceof Map)) continue;
                const parts = Array.isArray(f.get('path.utf-8') || f.get('path')) ? (f.get('path.utf-8') || f.get('path')).map(str) : [];
                const size = Number(f.get('length')) || 0;
                total += size;
                files.push([parts.join('/'), B.formatBytes(size), String(size)]);
            }
        } else if (typeof info.get('length') === 'number') {
            total = info.get('length');
            files.push([name, B.formatBytes(total), String(total)]);
        } else if (info.get('file tree') instanceof Map) {
            const walk = (node, path, depth) => {
                if (depth > MAX_DEPTH || files.length >= B.MAX_ROWS) return;
                for (const [key, child] of node) {
                    if (!(child instanceof Map)) continue;
                    if (key === '' && child.get('length') !== undefined) { const size = Number(child.get('length')) || 0; total += size; files.push([path.join('/'), B.formatBytes(size), String(size)]); } else walk(child, path.concat(key), depth + 1);
                }
            };
            walk(info.get('file tree'), [], 0);
        }
        m.rows.push(['Total size', B.formatBytes(total) + ' (' + total + ' bytes)']);
        m.rows.push(['Files', String(files.length)]);
        const pieceLength = Number(info.get('piece length')) || 0;
        const pieces = info.get('pieces');
        if (pieceLength) m.rows.push(['Piece length', B.formatBytes(pieceLength)]);
        if (pieces instanceof Uint8Array) m.rows.push(['Pieces', String(Math.floor(pieces.length / 20)) + ' (SHA-1 hashes, not listed)']);
        if (info.get('meta version') === 2) m.rows.push(['Version', 'BitTorrent v2 (piece hashes are in the file tree, not read)']);
        if (info.has('private')) m.rows.push(['Private', Number(info.get('private')) === 1 ? 'yes' : 'no']);
        if (info.get('source')) m.rows.push(['Source tag', str(info.get('source'))]);
        if (info.span) {
            const hash = B.sha1(bytes, info.span[0], info.span[1]);
            m.rows.push(['Info hash (SHA-1)', hash]);
            m.rows.push(['Magnet link (text only)', 'magnet:?xt=urn:btih:' + hash + (name ? '&dn=' + encodeURIComponent(name) : '')]);
        }
        const trackers = [];
        if (top.get('announce')) trackers.push(str(top.get('announce')));
        if (Array.isArray(top.get('announce-list'))) top.get('announce-list').forEach((tier) => { if (Array.isArray(tier)) tier.forEach((t) => { const s = str(t); if (s && !trackers.includes(s)) trackers.push(s); }); });
        if (trackers.length) m.rows.push(['Trackers (not contacted)', trackers.slice(0, 50).join('\n') + (trackers.length > 50 ? '\n... and ' + (trackers.length - 50) + ' more' : '')]);
        const web = top.get('url-list');
        if (web) m.rows.push(['Web seeds (not contacted)', (Array.isArray(web) ? web.map(str) : [str(web)]).slice(0, 20).join('\n')]);
        if (top.get('comment')) m.rows.push(['Comment', str(top.get('comment'))]);
        if (top.get('created by')) m.rows.push(['Created by', str(top.get('created by'))]);
        if (typeof top.get('creation date') === 'number') m.rows.push(['Created', B.isoDate(top.get('creation date') * 1000) || String(top.get('creation date'))]);
        if (top.get('encoding')) m.rows.push(['Text encoding', str(top.get('encoding'))]);
        B.addTable(m, 'Files', ['Path', 'Size', 'Bytes'], files, files.length);
        if (decoded.end < bytes.length) m.notes.push((bytes.length - decoded.end) + ' bytes follow the torrent data and were ignored.');
        m.notes.push('This viewer never connects to a tracker, a peer or a web seed.');
        return m;
    }

    // ---- Windows shortcut (lnk) -----------------------------------------------------------------------------------

    const SHOW = { 1: 'Normal window', 3: 'Maximised', 7: 'Minimised' };
    const ATTRIBUTES = [[1, 'read-only'], [2, 'hidden'], [4, 'system'], [16, 'directory'], [32, 'archive'], [128, 'normal'], [256, 'temporary'], [1024, 'reparse point']];

    function parseLnk(bytes) {
        const m = B.model('Windows shortcut');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 76) throw new Error('The file is smaller than the 76-byte shortcut header.');
        const dv = B.view(bytes);
        if (dv.getUint32(0, true) !== 0x4c || B.hex(bytes, 4, 20) !== '0114020000000000c000000000000046') throw new Error('The header does not have the shortcut signature.');
        const flags = dv.getUint32(20, true); const attrs = dv.getUint32(24, true);
        const unicode = (flags & 0x80) !== 0;
        let p = 76;
        if (flags & 1) { p += 2 + dv.getUint16(p, true); m.notes.push('The target item list (a binary path description) is not decoded.'); }
        let target = '';
        if (flags & 2) {
            const start = p; const size = dv.getUint32(p, true); const headerSize = dv.getUint32(p + 4, true); const lflags = dv.getUint32(p + 8, true);
            if (size < 28 || start + size > bytes.length) throw new RangeError('truncated');
            const cstr = (o, wide) => { let e = o; if (wide) { while (e + 1 < start + size && (bytes[e] || bytes[e + 1])) e += 2; return B.utf16(bytes, o, e, true); } while (e < start + size && bytes[e]) e++; return B.utf8(bytes, o, e); };
            if (lflags & 1) {
                const baseOffset = dv.getUint32(start + 16, true);
                const unicodeBase = headerSize >= 0x24 ? dv.getUint32(start + 28, true) : 0;
                target = unicodeBase ? cstr(start + unicodeBase, true) : cstr(start + baseOffset, false);
                const suffixOffset = dv.getUint32(start + 24, true);
                const suffixUnicode = headerSize >= 0x24 ? dv.getUint32(start + 32, true) : 0;
                const suffix = suffixUnicode ? cstr(start + suffixUnicode, true) : cstr(start + suffixOffset, false);
                if (suffix) target += suffix;
            }
            if (lflags & 2) {
                const netOffset = dv.getUint32(start + 20, true);
                if (netOffset && start + netOffset + 20 <= bytes.length) m.rows.push(['Network share', B.clean(cstr(start + netOffset + dv.getUint32(start + netOffset + 8, true), false), 300)]);
            }
            p = start + size;
        }
        const readString = () => {
            const n = dv.getUint16(p, true); p += 2;
            const len = unicode ? n * 2 : n;
            if (p + len > bytes.length) throw new RangeError('truncated');
            const text = unicode ? B.utf16(bytes, p, p + len, true) : B.utf8(bytes, p, p + len);
            p += len;
            return B.clean(text, 1000);
        };
        const strings = {};
        for (const [bit, key] of [[4, 'description'], [8, 'relative'], [16, 'workdir'], [32, 'args'], [64, 'icon']]) if (flags & bit) strings[key] = readString();
        if (target) m.rows.push(['Target', B.clean(target, 1000)]);
        if (strings.relative) m.rows.push(['Relative path', strings.relative]);
        if (strings.args) m.rows.push(['Arguments', strings.args]);
        if (strings.workdir) m.rows.push(['Working directory', strings.workdir]);
        if (strings.icon) m.rows.push(['Icon', strings.icon + ', index ' + dv.getInt32(56, true)]);
        else if (dv.getInt32(56, true)) m.rows.push(['Icon index', String(dv.getInt32(56, true))]);
        if (strings.description) m.rows.push(['Description', strings.description]);
        m.rows.push(['Window', SHOW[dv.getUint32(60, true)] || String(dv.getUint32(60, true))]);
        const hot = dv.getUint16(64, true);
        if (hot) m.rows.push(['Hot key', 'key code 0x' + (hot & 255).toString(16) + ', modifiers 0x' + (hot >> 8).toString(16)]);
        m.rows.push(['Target size', dv.getUint32(52, true) + ' bytes']);
        m.rows.push(['Target attributes', ATTRIBUTES.filter(([bit]) => attrs & bit).map(([, n]) => n).join(', ') || 'none']);
        for (const [label, at] of [['Target created', 28], ['Target accessed', 36], ['Target modified', 44]]) {
            const when = B.fileTime(dv.getUint32(at, true), dv.getUint32(at + 4, true));
            if (when) m.rows.push([label, when]);
        }
        if (flags & 1 && !target && !strings.relative) m.notes.push('The shortcut stores its target only as a binary item list, which is not decoded.');
        m.notes.push('The shortcut is never launched.');
        return m;
    }

    // ---- Internet shortcut (url) ----------------------------------------------------------------------------------

    const SAFE_SCHEMES = new Set(['http', 'https', 'ftp', 'ftps', 'mailto', 'file']);

    function parseUrlFile(bytes) {
        const m = B.model('Internet shortcut');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length > 1024 * 1024) throw new Error('The file is larger than 1 MB, which is not a normal shortcut.');
        const text = B.utf8(bytes, 0, bytes.length).replace(/^\uFEFF/, '');
        const fields = []; let section = ''; let url = '';
        for (const raw of text.split(/\r\n|\r|\n/, 5000)) {
            const line = raw.trim();
            if (!line || line[0] === ';' || line[0] === '#') continue;
            const head = /^\[(.*)\]$/.exec(line);
            if (head) { section = head[1]; continue; }
            const eq = line.indexOf('=');
            if (eq < 1) continue;
            const key = line.slice(0, eq).trim(); const value = line.slice(eq + 1).trim();
            fields.push([section, key, B.clean(value, 1000)]);
            if (!url && key.toUpperCase() === 'URL') url = value;
        }
        if (!fields.length) throw new Error('No key=value lines were found, so this is not an Internet shortcut.');
        m.rows.push(['Address (text only)', B.clean(url, 1000) || 'not set']);
        const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url);
        if (scheme && !SAFE_SCHEMES.has(scheme[1].toLowerCase())) m.notes.push('The address uses the scheme "' + B.clean(scheme[1], 30) + ':", which can run code or open an app when followed. Check it before you open it anywhere.');
        else if (!scheme && url) m.notes.push('The address has no scheme.');
        B.addTable(m, 'Fields', ['Section', 'Key', 'Value'], fields, fields.length);
        m.notes.push('The address is not opened or followed.');
        m.source = { text: B.utf8(bytes, 0, Math.min(bytes.length, 20000)), note: '' };
        return m;
    }

    // ---- RSS and Atom ---------------------------------------------------------------------------------------------

    const MAX_ENTRIES = 5000;

    function parseFeed(bytes) {
        const m = B.model('News feed');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (!X) throw new Error('The XML reader is not loaded.');
        const text = B.utf8(bytes, 0, bytes.length);
        const parsed = X.parse(text, { maxNodes: 400000, maxDepth: 64 });
        const rootNode = X.find(parsed.root, ['rss', 'feed', 'rdf:RDF'])[0];
        if (!rootNode) throw new Error('No <rss>, <feed> or <rdf:RDF> element was found, so this is not a news feed.');
        if (parsed.truncated) m.notes.push('The feed is larger than the reader allows; the end is not shown.');
        const first = (node, names) => { for (const n of names) { const c = X.child(node, n); if (c) return B.clean(X.textOf(c).trim(), 500); } return ''; };
        const atom = rootNode.name === 'feed';
        const channel = atom ? rootNode : X.child(rootNode, 'channel') || rootNode;
        m.rows.push(['Kind', atom ? 'Atom' : rootNode.name === 'rss' ? 'RSS ' + (rootNode.attrs && rootNode.attrs.version ? rootNode.attrs.version : '') : 'RSS 1.0 (RDF)']);
        const link = (node) => {
            if (!atom) return first(node, ['link']);
            const links = (node.children || []).filter((c) => c.name === 'link');
            const best = links.find((l) => !l.attrs.rel || l.attrs.rel === 'alternate') || links[0];
            return best && best.attrs.href ? B.clean(best.attrs.href, 500) : '';
        };
        const pairs = atom ? [['Title', ['title']], ['Subtitle', ['subtitle']], ['Id', ['id']], ['Updated', ['updated']], ['Generator', ['generator']], ['Rights', ['rights']]] : [['Title', ['title']], ['Description', ['description']], ['Language', ['language']], ['Last build', ['lastBuildDate', 'pubDate']], ['Generator', ['generator']], ['Copyright', ['copyright']]];
        pairs.forEach(([label, names]) => { const v = first(channel, names); if (v) m.rows.push([label, v]); });
        const site = link(channel);
        if (site) m.rows.push(['Site link (text only)', site]);
        const nodes = atom ? (rootNode.children || []).filter((c) => c.name === 'entry') : X.find(rootNode, ['item']);
        const rows = nodes.slice(0, MAX_ENTRIES).map((n, i) => {
            const author = atom ? (X.child(n, 'author') ? first(X.child(n, 'author'), ['name']) : '') : first(n, ['author', 'dc:creator']);
            return [String(i + 1), first(n, ['title']), first(n, atom ? ['updated', 'published'] : ['pubDate', 'dc:date']), author, link(n) || first(n, ['guid'])];
        });
        m.rows.push(['Entries', String(nodes.length)]);
        B.addTable(m, 'Entries', ['#', 'Title', 'Date', 'Author', 'Link (text only)'], rows, nodes.length);
        m.notes.push('Nothing is fetched: images, links and enclosures in the feed are not loaded.');
        m.source = { text: text.slice(0, 20000), note: '' };
        return m;
    }

    return { parseTorrent, parseLnk, parseUrlFile, parseFeed, bdecode };
});
