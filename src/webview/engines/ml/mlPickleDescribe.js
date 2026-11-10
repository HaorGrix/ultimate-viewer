/* Display models for the pickle family (pkl, pickle, joblib) and PyTorch checkpoints (pth, pt, ckpt). A pickle is
 * program-like data: loading one in Python can run any code the file names. This file therefore only WALKS the opcode
 * stream (mlPickle.js) and reports what it references; nothing is loaded, imported or run. Classic script
 * (window.UVMlPickleDescribe) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'), require('./mlZip.js'), require('./mlPickle.js'), require('./mlTorch.js'));
    else root.UVMlPickleDescribe = factory(root.UVMlBytes, root.UVMlZip, root.UVMlPickle, root.UVMlTorch);
})(typeof self !== 'undefined' ? self : this, function (B, Z, K, T) {
    'use strict';

    const MAX_PICKLES = 5;
    const MAX_PICKLE_ENTRIES = 4;
    const LEVEL_LABEL = { critical: 'dangerous', warn: 'caution', '': '' };
    const RANK = { critical: 0, warn: 1, '': 2 };

    function mergeGlobals(scans) {
        const merged = new Map();
        for (const s of scans) {
            for (const g of s.globals) {
                const key = g.module + ' ' + g.name;
                const m = merged.get(key) || { module: g.module, name: g.name, count: 0, called: 0, level: g.level };
                m.count += g.count;
                m.called += g.called;
                merged.set(key, m);
            }
        }
        return Array.from(merged.values()).sort((a, b) => RANK[a.level] - RANK[b.level] || b.count - a.count || (a.module + a.name).localeCompare(b.module + b.name));
    }

    /** Warnings and sections shared by every pickle-based model. */
    function securityParts(scans) {
        const globals = mergeGlobals(scans);
        const warnings = [{ level: 'info', text: 'FileGrix reads the opcode list only. It never loads, imports or runs this file.' }];
        const sections = [];
        const critical = globals.filter((g) => g.level === 'critical');
        const caution = globals.filter((g) => g.level === 'warn');
        if (critical.length) {
            warnings.unshift({ level: 'critical', text: 'Security warning: this file references ' + critical.length + ' name(s) that can run commands, load code or touch files (' + critical.slice(0, 5).map((g) => g.module + '.' + g.name).join(', ') + (critical.length > 5 ? ', ...' : '') + '). Loading it in Python could run code on your computer. Do not load it unless you fully trust where it came from.' });
        }
        if (caution.length) {
            warnings.push({ level: 'warn', text: caution.length + ' name(s) deserve caution because they reach the network, the file system or encoded data (' + caution.slice(0, 5).map((g) => g.module + '.' + g.name).join(', ') + (caution.length > 5 ? ', ...' : '') + ').' });
        }
        const findings = scans.flatMap((s) => s.findings).slice(0, 50);
        if (findings.length) sections.push({ title: 'Dangerous calls', note: 'Calls the pickle would make when loaded. The argument is the first text value passed.', columns: ['Call', 'Argument'], rows: findings.map((f) => [f.call, f.argument]) });
        if (scans.some((s) => s.unresolved)) warnings.push({ level: 'info', text: 'Some class references could not be resolved from the stream (extension codes or computed names).' });
        const rows = globals.slice(0, B.LIMITS.rows).map((g) => [g.module, g.name, String(g.count), g.called ? String(g.called) : '', LEVEL_LABEL[g.level]]);
        sections.push({ title: 'Referenced classes and functions', note: 'Only names are listed. "Called" counts how often the stream calls or builds an object from the name. A name without a flag is not proof of safety: any class can be harmful in a file from an untrusted source.' + (globals.length > rows.length ? ' Only the first ' + rows.length + ' of ' + globals.length + ' are listed.' : ''), filter: true, columns: ['Module', 'Name', 'Referenced', 'Called', 'Flag'], rows });
        return { warnings, sections, globals };
    }

    function tensorSections(root) {
        const sections = [];
        const summary = [];
        if (!root) return { sections, summary };
        const found = T.collectTensors(root);
        if (found.total) {
            summary.push(['Tensors', found.total.toLocaleString('en-US')], ['Parameters', found.params.toLocaleString('en-US') + ' (' + B.formatCount(found.params) + ')']);
            if (found.bytes) summary.push(['Tensor data size (from dtype and shape)', B.formatBytes(found.bytes)]);
            sections.push({ title: 'Tensors', note: found.total > found.tensors.length ? 'Only the first ' + found.tensors.length + ' of ' + found.total + ' tensors are listed.' : 'Names, shapes and types come from the pickle; the numbers themselves are not read.', filter: true, columns: ['Name', 'Group', 'Type', 'Shape', 'Parameters', 'Device'], rows: found.tensors.map((t) => [t.name, t.section, t.dtype, '[' + t.shape.join(', ') + ']', t.elements === null ? '' : t.elements.toLocaleString('en-US'), t.location]) });
        }
        const contents = T.contentsOf(root);
        if (contents.length) sections.push({ title: 'Contents', note: 'The top-level entries of the saved object.', filter: contents.length > 20, columns: ['Key', 'Kind'], rows: contents });
        return { sections, summary, count: found.total };
    }

    function streamSummary(scans, bytesLength) {
        const first = scans[0];
        const total = scans.reduce((n, s) => n + s.ops, 0);
        const rows = [['Pickle protocol', first.protocol ? String(first.protocol) : '0 or 1 (no header)'], ['Opcodes read', total.toLocaleString('en-US')], ['Calls and object builds', scans.reduce((n, s) => n + s.calls, 0).toLocaleString('en-US')]];
        const last = scans[scans.length - 1];
        rows.push(['Stream end', last.stopped ? 'reached normally' : 'not reached']);
        rows.push(['File size', B.formatBytes(bytesLength)]);
        return rows;
    }

    function rootLine(root) {
        return root ? T.describeValue(root) : '';
    }

    /** Model for a plain pickle stream (pkl, pickle, joblib, or a legacy non-zip PyTorch file). */
    function describePickle(bytes, ext) {
        const compression = K.compressionOf(bytes);
        const name = ext === 'joblib' ? 'joblib file' : 'Python pickle';
        if (compression) {
            return {
                format: name,
                summary: [['Format', name + ', ' + compression + ' compressed'], ['File size', B.formatBytes(bytes.length)]],
                sections: [],
                warnings: [{ level: 'info', text: 'The pickle inside is ' + compression + ' compressed, so its contents are not listed. FileGrix never decompresses and loads it.' }],
            };
        }
        if (!K.looksLikePickle(bytes)) throw new B.MlParseError('This does not look like a pickle file.');
        const limited = bytes.length > B.LIMITS.pickleBytes ? bytes.subarray(0, B.LIMITS.pickleBytes) : bytes;
        const scans = [];
        let pos = 0;
        while (scans.length < MAX_PICKLES && pos < limited.length) {
            const scanned = K.scan(limited, pos);
            scans.push(scanned);
            if (!scanned.stopped || limited[scanned.endPos] !== 0x80 || scanned.ops < 2) break;
            pos = scanned.endPos;
        }
        const first = scans[0];
        const mainRoot = scans.length >= 4 && first.root && first.root.t === 'int' ? scans[3].root : first.root;
        const { warnings, sections: securitySections } = securityParts(scans);
        const tensors = tensorSections(mainRoot);
        if (!first.stopped) {
            warnings.push({ level: 'warn', text: 'The opcode stream could not be followed to its end (' + (first.error || 'unknown reason') + '). ' + (ext === 'joblib' ? 'Joblib stores array data inline between pickle parts, so the list below may be partial.' : 'The list below may be partial.') });
        }
        if (bytes.length > limited.length) warnings.push({ level: 'info', text: 'Only the first ' + B.formatBytes(limited.length) + ' of the file were walked.' });
        const summary = [['Format', name]].concat(streamSummary(scans, bytes.length));
        const rootText = rootLine(mainRoot);
        if (rootText) summary.splice(1, 0, ['Top-level object', rootText]);
        return { format: name, summary: summary.concat(tensors.summary), sections: tensors.sections.concat(securitySections), warnings };
    }

    async function readText(bytes, entry, max, inflate) {
        try {
            const data = await Z.readEntry(bytes, entry, max, inflate);
            return data ? B.clean(B.utf8(data, 0, data.length), 60).trim() : '';
        } catch {
            return '';
        }
    }

    /** Model for a PyTorch checkpoint stored as a zip archive (pth, pt, ckpt). */
    async function describeTorchArchive(bytes, inflate, ext) {
        const listing = Z.listZip(bytes);
        const entries = listing.entries;
        const pickleEntries = entries.filter((e) => /\.pkl$/i.test(e.name));
        const dataPkl = pickleEntries.find((e) => /(^|\/)data\.pkl$/i.test(e.name)) || pickleEntries[0];
        if (!dataPkl) throw new B.MlParseError('This zip archive has no data.pkl, so it is not a PyTorch checkpoint.');
        const ordered = [dataPkl].concat(pickleEntries.filter((e) => e !== dataPkl)).slice(0, MAX_PICKLE_ENTRIES);
        const scans = [];
        const extra = [];
        for (const e of ordered) {
            const data = await Z.readEntry(bytes, e, B.LIMITS.entryPickle, inflate);
            if (!data) {
                extra.push({ level: 'warn', text: e.name + ' could not be read (' + (e.encrypted ? 'encrypted' : 'compression method ' + e.method) + ').' });
                continue;
            }
            if (e.size > data.length) extra.push({ level: 'info', text: 'Only the first ' + B.formatBytes(data.length) + ' of ' + e.name + ' were walked.' });
            scans.push(K.scan(data, 0));
        }
        if (!scans.length) throw new B.MlParseError('The pickle inside this archive could not be read.');
        const { warnings, sections: securitySections } = securityParts(scans);
        const tensors = tensorSections(scans[0].root);
        if (!scans[0].stopped) warnings.push({ level: 'warn', text: 'The pickle inside could not be followed to its end (' + (scans[0].error || 'unknown reason') + '). The lists may be partial.' });

        const storages = entries.filter((e) => /(^|\/)data\/[^/]+$/.test(e.name));
        const storageBytes = storages.reduce((n, e) => n + e.size, 0);
        const versionEntry = entries.find((e) => /(^|\/)version$/.test(e.name));
        const version = versionEntry ? await readText(bytes, versionEntry, 16, inflate) : '';
        const scripted = entries.some((e) => /(^|\/)(code\/|constants\.pkl$)/.test(e.name));
        const summary = [['Format', ext === 'ckpt' ? 'PyTorch checkpoint (zip archive)' : 'PyTorch model file (zip archive)']];
        const rootText = rootLine(scans[0].root);
        if (rootText) summary.push(['Top-level object', rootText]);
        if (version) summary.push(['Archive version', version]);
        summary.push(['TorchScript code', scripted ? 'present' : 'not present'], ['Archive entries', listing.total.toLocaleString('en-US')], ['Tensor storage files', storages.length.toLocaleString('en-US')], ['Tensor storage size', B.formatBytes(storageBytes)]);
        summary.push(...streamSummary(scans, bytes.length), ...tensors.summary);
        if (scripted) extra.push({ level: 'info', text: 'This archive holds TorchScript code and constants. The code is not shown or run.' });

        const entryRows = entries.slice(0, B.LIMITS.rows).map((e) => [e.name, B.formatBytes(e.size), e.method === 0 ? 'stored' : e.method === 8 ? 'deflate' : 'method ' + e.method]);
        const sections = tensors.sections.concat(securitySections, [{ title: 'Archive entries', note: listing.total > entryRows.length ? 'Only the first ' + entryRows.length + ' of ' + listing.total + ' entries are listed.' : '', filter: true, columns: ['Name', 'Size', 'Storage'], rows: entryRows }]);
        return { format: 'PyTorch', summary, sections, warnings: warnings.concat(extra) };
    }

    return { describePickle, describeTorchArchive, securityParts };
});
