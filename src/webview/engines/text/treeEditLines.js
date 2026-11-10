/* Tree editing for line based files: .env, .properties and INI. The change is a splice of the original text on the lines it
 * touches (the value, or a whole line), so comments, blank lines, order and every other line stay as they were. Paths are
 * [key] for .env and .properties, and [section, key] or [key] (a key above the first section) for INI. Paths are only compared
 * with text, never used to build objects, so a key such as "__proto__" is only text.
 * Each function returns { text, warnings } or throws EditError. No DOM. Loaded as a classic script (window.UVTreeEditLines)
 * and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeEditKit.js'), require('./treeKeyValue.js'));
    else root.UVTreeEditLines = factory(root.UVTreeEditKit, root.UVTreeKeyValue);
})(typeof self !== 'undefined' ? self : this, function (Kit, KeyValue) {
    'use strict';

    const { fail, shorten, splice, lineTable, insertAfterLine, removeLines, LIMITS } = Kit;
    const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
    const BARE_ENV = /^[A-Za-z0-9_@%+=:,./-]*$/;
    const INI_ENTRY = /^([^=:]+?)\s*[=:]\s*(.*)$/;

    function plainValue(spec) {
        if (!spec || spec.type !== 'string' || typeof spec.value !== 'string') fail('These files only hold text values.');
        if (spec.value.length > LIMITS.maxString) fail('The text is too long.');
        return spec.value;
    }

    function oneKey(entries, key) {
        const found = entries.filter((e) => e.key === key);
        if (found.length === 0) fail('There is no key "' + shorten(key) + '" at that place.');
        if (found.length > 1) fail('The key "' + shorten(key) + '" appears more than once here, so the tree cannot tell which one to change. Use Code mode.');
        return found[0];
    }

    // ---- .env ---------------------------------------------------------------------------------------

    function envValueText(entry, value, warnings) {
        if (/\r|\n/.test(value) && entry.quote !== '"') warnings.push('The value has several lines, so it is written in double quotes.');
        const double = () => '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n') + '"';
        if (entry.quote === '"') return double();
        if (entry.quote === "'") {
            if (!/['\r\n]/.test(value)) return "'" + value + "'";
            warnings.push('The value contains a single quote or a line break, so double quotes are used instead of single quotes.');
            return double();
        }
        return BARE_ENV.test(value) ? value : double();
    }

    const env = {
        setValue(text, path, spec) {
            const scan = KeyValue.scanEnv(text);
            const entry = oneKey(scan.entries, path[0]);
            const warnings = [];
            return { text: splice(text, entry.valStart, entry.valEnd, envValueText(entry, plainValue(spec), warnings)), warnings };
        },
        addEntry(text, path, key, spec) {
            if (path.length !== 0) fail('Values can only be added at the top of this file.');
            if (!ENV_KEY.test(key) || key.length > LIMITS.maxKey) fail('A name uses letters, digits, "_", "." and "-", and does not start with a digit.');
            const scan = KeyValue.scanEnv(text);
            if (scan.entries.some((e) => e.key === key)) fail('The key "' + shorten(key) + '" already exists here.');
            const warnings = [];
            const line = key + '=' + envValueText({ quote: '' }, plainValue(spec), warnings);
            return { text: appendLine(text, line), warnings };
        },
        deleteEntry(text, path) {
            const entry = oneKey(KeyValue.scanEnv(text).entries, path[0]);
            return { text: removeLines(text, entry.lineStart, entry.lineEnd), warnings: [] };
        },
    };

    /** Adds a line after the last line that has text (or as the only line). */
    function appendLine(text, line) {
        const lines = lineTable(text);
        let last = lines.length - 1;
        while (last >= 0 && text.slice(lines[last].start, lines[last].end).trim() === '') last--;
        return last < 0 ? line + Kit.eolOf(text) : insertAfterLine(text, lines[last].end, line);
    }

    // ---- .properties --------------------------------------------------------------------------------

    function propValue(value, warnings) {
        if (/[\u0080-\uffff]/.test(value)) warnings.push('Characters outside plain ASCII are written as they are. Old Java tools that read this file as Latin-1 need them written as \\uXXXX.');
        return value.replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\f/g, '\\f').replace(/^ /, '\\ ');
    }

    const properties = {
        setValue(text, path, spec) {
            const entry = oneKey(KeyValue.scanProperties(text).entries, path[0]);
            const warnings = [];
            if (entry.lineEnd > entry.valStart && text.slice(entry.valStart, entry.valEnd).includes('\n')) warnings.push('The value was written over several lines. It is now on one line.');
            return { text: splice(text, entry.valStart, entry.valEnd, propValue(plainValue(spec), warnings)), warnings };
        },
        addEntry(text, path, key, spec) {
            if (path.length !== 0) fail('Values can only be added at the top of this file.');
            if (key === '' || /[\s=:#!\\]/.test(key) || key.length > LIMITS.maxKey) fail('A key cannot be empty or contain spaces, "=", ":", "#", "!" or a backslash.');
            if (KeyValue.scanProperties(text).entries.some((e) => e.key === key)) fail('The key "' + shorten(key) + '" already exists here.');
            const warnings = [];
            return { text: appendLine(text, key + '=' + propValue(plainValue(spec), warnings)), warnings };
        },
        deleteEntry(text, path) {
            const entry = oneKey(KeyValue.scanProperties(text).entries, path[0]);
            return { text: removeLines(text, entry.lineStart, entry.lineEnd), warnings: [] };
        },
    };

    // ---- INI ----------------------------------------------------------------------------------------

    /** Sections { name, headerStart, headerEnd, bodyEnd, entries } and the entries above the first section (section ''). */
    function scanIni(text) {
        const lines = lineTable(text);
        const top = { name: null, headerStart: 0, headerEnd: 0, bodyEnd: 0, entries: [] };
        const sections = [];
        let current = top;
        lines.forEach((L, index) => {
            const raw = text.slice(L.start, L.end);
            const trimmed = raw.trim();
            if (trimmed === '' || trimmed[0] === ';' || trimmed[0] === '#') return;
            const lead = raw.length - raw.replace(/^\s+/, '').length;
            if (trimmed[0] === '[') {
                const close = trimmed.indexOf(']');
                if (close < 0) return;
                current = { name: trimmed.slice(1, close).trim(), headerStart: L.start, headerEnd: L.end, bodyEnd: L.end, entries: [], index };
                sections.push(current);
                return;
            }
            const m = INI_ENTRY.exec(trimmed);
            if (!m) {
                const at = L.start + lead + trimmed.length;
                current.entries.push({ key: trimmed, quote: '', valStart: at, valEnd: at, bare: true, lineStart: L.start, lineEnd: L.end });
                current.bodyEnd = L.end;
                return;
            }
            const sep = trimmed.search(/[=:]/);
            let valStart = L.start + lead + sep + 1;
            while (valStart < L.start + lead + trimmed.length && /\s/.test(text[valStart])) valStart++;
            const valEnd = L.start + lead + trimmed.length;
            const q = text[valStart];
            const wrapped = valEnd - valStart >= 2 && (q === '"' || q === "'") && text[valEnd - 1] === q;
            current.entries.push({ key: m[1].trim(), quote: wrapped ? q : '', valStart: wrapped ? valStart + 1 : valStart, valEnd: wrapped ? valEnd - 1 : valEnd, lineStart: L.start, lineEnd: L.end });
            current.bodyEnd = L.end;
        });
        return { top, sections };
    }

    function iniScope(scan, path) {
        if (path.length === 1) return { entries: scan.top.entries, section: null };
        const found = scan.sections.filter((s) => s.name === path[0]);
        if (found.length === 0) fail('There is no section "' + shorten(path[0]) + '".');
        if (found.length > 1) fail('The section "' + shorten(path[0]) + '" appears more than once, so the tree cannot tell which one to change. Use Code mode.');
        return { entries: found[0].entries, section: found[0] };
    }

    function iniValueText(quote, value) {
        if (/[\r\n]/.test(value)) fail('An INI value must stay on one line.');
        if (quote) return value;
        return value !== value.trim() || /^["']/.test(value) ? '"' + value + '"' : value;
    }

    function iniKey(key) {
        if (key === '' || /[=:\r\n]/.test(key) || /^[[;#]/.test(key) || key !== key.trim() || key.length > LIMITS.maxKey) fail('A key cannot be empty, start with "[", ";" or "#", or contain "=", ":" or a line break.');
        return key;
    }

    const ini = {
        setValue(text, path, spec) {
            const scan = scanIni(text);
            if (path.length === 0 || path.length > 2) fail('That path is not valid.');
            const entry = oneKey(iniScope(scan, path).entries, path[path.length - 1]);
            const body = iniValueText(entry.quote, plainValue(spec));
            return { text: splice(text, entry.valStart, entry.valEnd, entry.bare ? ' = ' + body : body), warnings: [] };
        },
        addEntry(text, path, key, spec) {
            const scan = scanIni(text);
            if (path.length > 1) fail('Values can only be added to a section or at the top.');
            if (path.length === 0 && spec && spec.type === 'object') {
                if (key === '' || /[\]\r\n]/.test(key) || key.length > LIMITS.maxKey) fail('A section name cannot be empty or contain "]" or a line break.');
                if (scan.sections.some((s) => s.name === key)) fail('The section "' + shorten(key) + '" already exists here.');
                const blank = text === '' || /(?:\r?\n){2}$/.test(text) ? '' : Kit.eolOf(text);
                const end = /\n$/.test(text) || text === '' ? '' : Kit.eolOf(text);
                return { text: text + end + blank + '[' + key + ']' + Kit.eolOf(text), warnings: [] };
            }
            iniKey(key);
            const body = iniValueText('', plainValue(spec));
            const line = key + ' = ' + body;
            if (path.length === 0) {
                if (scan.top.entries.some((e) => e.key === key)) fail('The key "' + shorten(key) + '" already exists here.');
                const last = scan.top.entries[scan.top.entries.length - 1];
                if (last) return { text: insertAfterLine(text, last.lineEnd, line), warnings: [] };
                if (scan.sections.length) return { text: splice(text, scan.sections[0].headerStart, scan.sections[0].headerStart, line + Kit.eolOf(text) + Kit.eolOf(text)), warnings: [] };
                return { text: text === '' ? line + Kit.eolOf(text) : appendLine(text, line), warnings: [] };
            }
            const { entries, section } = iniScope(scan, [path[0], '']);
            if (entries.some((e) => e.key === key)) fail('The key "' + shorten(key) + '" already exists here.');
            const last = entries[entries.length - 1];
            return { text: insertAfterLine(text, last ? last.lineEnd : section.headerEnd, line), warnings: [] };
        },
        deleteEntry(text, path) {
            const scan = scanIni(text);
            if (path.length === 1 && !scan.top.entries.some((e) => e.key === path[0])) {
                const found = scan.sections.filter((s) => s.name === path[0]);
                if (found.length === 0) fail('There is no key "' + shorten(path[0]) + '" at that place.');
                if (found.length > 1) fail('The section "' + shorten(path[0]) + '" appears more than once, so the tree cannot tell which one to remove. Use Code mode.');
                const at = scan.sections.indexOf(found[0]);
                const lines = lineTable(text);
                const nextHeader = scan.sections[at + 1];
                const stopLine = nextHeader ? lines.findIndex((L) => L.start === nextHeader.headerStart) - 1 : lines.length - 1;
                return { text: removeLines(text, found[0].headerStart, lines[Math.max(stopLine, found[0].index)].end), warnings: ['Everything in the section is removed, including the comments and blank lines inside it.'] };
            }
            if (path.length === 0 || path.length > 2) fail('That path is not valid.');
            const entry = oneKey(iniScope(scan, path).entries, path[path.length - 1]);
            return { text: removeLines(text, entry.lineStart, entry.lineEnd), warnings: [] };
        },
    };

    return { env, properties, ini, scanIni };
});
