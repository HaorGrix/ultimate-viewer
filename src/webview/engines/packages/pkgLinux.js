/* Linux and Ruby package readers (read only): rpm (header tags: identity, file list and dependencies; the payload is never
 * extracted) and gem (the outer tar, the compressed metadata.gz gemspec fields and its file list). Loaded as a classic
 * script (window.UVPkgLinux) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pkgUtil.js'));
    else root.UVPkgLinux = factory(root.UVPkgUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    const MAX_INDEX = 65536;
    const MAX_HEADER_DATA = 64 * 1024 * 1024;
    const MAX_STRINGS = 100000;

    /** One RPM header structure at `at`: tag table and data store. Returns where the next structure begins. */
    function readHeader(r, at) {
        if (at + 16 > r.length) U.fail('The file ends inside an RPM header.');
        if (r.u8(at) !== 0x8e || r.u8(at + 1) !== 0xad || r.u8(at + 2) !== 0xe8) U.fail('An RPM header magic number (8E AD E8) is missing at offset ' + at + '.');
        const nindex = r.u32(at + 8);
        const hsize = r.u32(at + 12);
        if (nindex > MAX_INDEX || hsize > MAX_HEADER_DATA) U.fail('The RPM header sizes are not plausible (' + nindex + ' tags, ' + hsize + ' bytes of data).');
        const dataAt = at + 16 + nindex * 16;
        if (dataAt + hsize > r.length) U.fail('The RPM header is cut off: it needs ' + (dataAt + hsize) + ' bytes and the file has ' + r.length + '.');
        const tags = new Map();
        for (let i = 0; i < nindex; i++) {
            const e = at + 16 + i * 16;
            tags.set(r.u32(e), { type: r.u32(e + 4), offset: r.u32(e + 8), count: r.u32(e + 12) });
        }
        const be = U.reader(r.bytes, false);
        const strings = (tag) => {
            const t = tags.get(tag);
            if (!t || (t.type !== 6 && t.type !== 8 && t.type !== 9)) return [];
            const out = [];
            let pos = dataAt + t.offset;
            const end = dataAt + hsize;
            for (let i = 0; i < Math.min(t.count, MAX_STRINGS) && pos < end; i++) {
                let stop = pos;
                while (stop < end && r.bytes[stop] !== 0) stop++;
                out.push(U.clean(U.utf8(r.bytes.subarray(pos, stop))));
                pos = stop + 1;
            }
            return out;
        };
        const ints = (tag, width) => {
            const t = tags.get(tag);
            if (!t) return [];
            const n = Math.min(t.count, MAX_STRINGS);
            const base = dataAt + t.offset;
            if (base + n * width > dataAt + hsize) return [];
            const out = [];
            for (let i = 0; i < n; i++) out.push(width === 4 ? be.u32(base + i * 4) : width === 2 ? be.u16(base + i * 2) : be.u64(base + i * 8));
            return out;
        };
        return { strings, ints, has: (tag) => tags.has(tag), next: dataAt + hsize };
    }

    const OPS = (flags) => (flags & 0x04 ? '>' : '') + (flags & 0x02 ? '<' : '') + (flags & 0x08 ? '=' : '');

    function dependencies(h, nameTag, versionTag, flagTag) {
        const names = h.strings(nameTag);
        const versions = h.strings(versionTag);
        const flags = h.ints(flagTag, 4);
        return names.map((n, i) => [n, versions[i] ? OPS(flags[i] || 0) + ' ' + versions[i] : '']);
    }

    function parseRpm(bytes) {
        if (bytes.length < 112) U.fail('The file is smaller than an RPM lead and header.');
        const r = U.reader(bytes, false);
        if (r.u32(0) !== 0xedabeedb) U.fail('No RPM magic number (ED AB EE DB) at the start of the file.');
        const res = U.result('RPM package', 'RPM package');
        const sig = readHeader(r, 96);
        const main = readHeader(r, Math.ceil(sig.next / 8) * 8);
        const one = (tag) => main.strings(tag)[0] || '';
        U.addInfo(res, 'Name', one(1000));
        U.addInfo(res, 'Version', one(1001) + (one(1002) ? '-' + one(1002) : ''));
        U.addInfo(res, 'Type', r.u16(6) === 1 ? 'Source package' : 'Binary package');
        U.addInfo(res, 'Architecture', one(1022));
        U.addInfo(res, 'Operating system', one(1021));
        U.addInfo(res, 'Summary', one(1004));
        U.addInfo(res, 'Description', one(1005));
        U.addInfo(res, 'License', one(1014));
        U.addInfo(res, 'Vendor', one(1011));
        U.addInfo(res, 'Packager', one(1015));
        U.addInfo(res, 'Group', one(1016));
        U.addInfo(res, 'URL', one(1020));
        U.addInfo(res, 'Build host', one(1007));
        U.addInfo(res, 'Built', U.formatDate(main.ints(1006, 4)[0]));
        U.addInfo(res, 'Installed size', main.ints(1009, 4)[0] !== undefined ? U.formatSize(main.ints(1009, 4)[0]) : '');
        U.addInfo(res, 'Source RPM', one(1044));
        U.addInfo(res, 'Payload', [one(1124), one(1125)].filter(Boolean).join(' / '));
        const dirNames = main.strings(1118);
        const baseNames = main.strings(1117);
        const dirIndex = main.ints(1116, 4);
        const sizes = main.has(5008) ? main.ints(5008, 8) : main.ints(1028, 4);
        const modes = main.ints(1030, 2);
        const files = baseNames.map((b, i) => [U.clean((dirNames[dirIndex[i]] || '') + b), sizes[i] !== undefined ? U.formatSize(sizes[i]) : '', modes[i] !== undefined ? (modes[i] & 0o7777).toString(8).padStart(4, '0') : '']);
        U.addTable(res, 'Files', ['Path', 'Size', 'Mode'], files);
        U.addTable(res, 'Requires', ['Name', 'Version'], dependencies(main, 1049, 1050, 1048));
        U.addTable(res, 'Provides', ['Name', 'Version'], dependencies(main, 1047, 1113, 1112));
        res.notes.push('Header tags are read. The compressed payload (the file contents) is not extracted, and scripts and signatures are not shown.');
        return res;
    }

    function tarEntries(bytes, limit) {
        const out = [];
        let pos = 0;
        while (pos + 512 <= bytes.length && out.length < limit) {
            const head = bytes.subarray(pos, pos + 512);
            if (head.every((b) => b === 0)) break;
            const name = U.cstr(head.subarray(0, 100));
            const size = parseInt(U.cstr(head.subarray(124, 136)).trim() || '0', 8);
            if (!Number.isFinite(size) || size < 0) U.fail('A tar entry header holds an invalid size.');
            const start = pos + 512;
            out.push({ name, size, start });
            pos = start + Math.ceil(size / 512) * 512;
        }
        return out;
    }

    const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2');

    function yamlList(text, key) {
        const m = new RegExp('^' + key + ':[ \\t]*(\\[\\])?[ \\t]*$((?:\\n(?:- .*|-))*)', 'm').exec(text);
        if (!m || !m[2]) return [];
        return m[2].split('\n').filter((l) => l.startsWith('- ')).map((l) => unquote(l.slice(2)));
    }

    const yamlScalar = (text, key) => {
        const m = new RegExp('^' + key + ':[ \\t]*(.*)$', 'm').exec(text);
        return m ? unquote(m[1]) : '';
    };

    async function parseGem(bytes) {
        const entries = tarEntries(bytes, 64);
        if (!entries.length) U.fail('The file is not a tar archive, so it is not a gem.');
        const meta = entries.find((e) => e.name === 'metadata.gz');
        if (!meta) U.fail('The gem has no metadata.gz entry.');
        if (meta.start + meta.size > bytes.length) U.fail('The metadata.gz entry is cut off.');
        const res = U.result('Ruby gem', 'Ruby gem');
        const text = U.utf8(await U.inflate(bytes.subarray(meta.start, meta.start + meta.size), 'gzip', 8 * 1024 * 1024));
        U.addInfo(res, 'Name', yamlScalar(text, 'name'));
        const version = /^version: !ruby\/object:Gem::Version\s*\n[ \t]+version:[ \t]*(.+)$/m.exec(text);
        U.addInfo(res, 'Version', version ? unquote(version[1]) : '');
        U.addInfo(res, 'Platform', yamlScalar(text, 'platform'));
        U.addInfo(res, 'Summary', yamlScalar(text, 'summary'));
        U.addInfo(res, 'Description', yamlScalar(text, 'description'));
        U.addInfo(res, 'Homepage', yamlScalar(text, 'homepage'));
        U.addInfo(res, 'Authors', yamlList(text, 'authors').join(', '));
        U.addInfo(res, 'Email', yamlList(text, 'email').join(', '));
        U.addInfo(res, 'Licenses', yamlList(text, 'licenses').join(', '));
        U.addInfo(res, 'Released', yamlScalar(text, 'date'));
        U.addInfo(res, 'Executables', yamlList(text, 'executables').join(', '));
        const deps = text.split('- !ruby/object:Gem::Dependency').slice(1).map((d) => [(/^[ \t]+name:[ \t]*(.+)$/m.exec(d) || [])[1] || '', ((/^[ \t]+type:[ \t]*:?(\w+)/m.exec(d) || [])[1]) || '']);
        U.addTable(res, 'Dependencies', ['Name', 'Kind'], deps.map(([n, k]) => [U.clean(unquote(n)), k]));
        U.addTable(res, 'Files (from the gemspec)', ['Path'], yamlList(text, 'files').map((f) => [U.clean(f)]));
        U.addTable(res, 'Outer archive', ['Entry', 'Size'], entries.map((e) => [U.clean(e.name), U.formatSize(e.size)]));
        res.notes.push('Only the gemspec metadata is read. The packed source (data.tar.gz) is not extracted.');
        return res;
    }

    return { parseRpm, parseGem };
});
