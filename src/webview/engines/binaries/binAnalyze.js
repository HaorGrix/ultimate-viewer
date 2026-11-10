/* Binary engine entry point: decides which parser reads a file (by its content first, then by its extension) and returns
 * the model the view draws. Parsers never throw out of here: a failure becomes a model with one plain note.
 * Pure; window.UVBinAnalyze or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./binUtil.js'), require('./binPe.js'), require('./binElf.js'), require('./binMacho.js'), require('./binArchive.js'), require('./binJvm.js'), require('./binWasm.js'), require('./binPyc.js'), require('./binInspect.js'));
    } else {
        root.UVBinAnalyze = factory(root.UVBinUtil, root.UVBinPe, root.UVBinElf, root.UVBinMacho, root.UVBinArchive, root.UVBinJvm, root.UVBinWasm, root.UVBinPyc, root.UVBinInspect);
    }
})(typeof self !== 'undefined' ? self : this, function (U, Pe, Elf, Macho, Archive, Jvm, Wasm, Pyc, Inspect) {
    'use strict';

    /** Types read as structures. smali is plain text and stays with the text engine. */
    const STRUCTURED = ['exe', 'dll', 'so', 'elf', 'o', 'dylib', 'a', 'lib', 'pdb', 'class', 'dex', 'wasm', 'pyc', 'core'];
    /** Types without a structure parser: shown by the generic inspector. */
    const GENERIC = ['crdownload', 'crf', 'del', 'len', 'priors', 'stat', 'tab_i', 'nbc', 'nbi', 'keystream', 'ap_'];
    const EXTENSIONS = STRUCTURED.concat(GENERIC);

    const PARSERS = [
        ['pe', Pe.isPe, Pe.parse], ['elf', Elf.isElf, Elf.parse], ['macho', Macho.isMacho, Macho.parse], ['ar', Archive.isArchive, Archive.parseArchive],
        ['pdb', Archive.isPdb, Archive.parsePdb], ['class', Jvm.isClass, Jvm.parseClass], ['dex', Jvm.isDex, Jvm.parseDex], ['wasm', Wasm.isWasm, Wasm.parse], ['pyc', Pyc.isPyc, Pyc.parse],
    ];

    /** The parser id for the content, or null. A file whose extension is a structured type but whose content matches nothing gets null too. */
    function detect(bytes) {
        for (const [id, test] of PARSERS) {
            try { if (test(bytes)) return id; } catch { /* a probe that cannot read the header is not a match */ }
        }
        return null;
    }

    /** The structure model for a file, or a model that says the content is not what the extension promises. */
    function analyze(bytes, extension) {
        const id = detect(bytes);
        if (!id) {
            const m = U.newModel('Unrecognised ' + (extension ? '.' + extension : 'binary') + ' content');
            m.notes.push('The content does not match the structure its extension suggests, so only the generic inspector is shown.');
            return { id: null, model: m };
        }
        const parse = PARSERS.find((p) => p[0] === id)[2];
        try {
            return { id, model: parse(bytes) };
        } catch (err) {
            const m = U.newModel('Damaged ' + id.toUpperCase() + ' file');
            m.notes.push(err instanceof U.BinError ? err.message : 'The file could not be read (' + (err && err.message ? err.message : err) + ').');
            return { id, model: m };
        }
    }

    return { STRUCTURED, GENERIC, EXTENSIONS, detect, analyze };
});
