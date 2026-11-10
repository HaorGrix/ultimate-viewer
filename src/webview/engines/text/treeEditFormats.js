/* Tree editing, one entry point for every format the tree can change: JSON, JSON with comments and JSON5 (treeEdit.js), and YAML,
 * TOML, XML, property lists, INI, .env and .properties (the treeEdit*.js modules next to it). It maps a tree row to a path,
 * says which changes a row accepts, and runs a change safely: the file must read without a problem first, and the result is
 * read again with the tree reader and refused if it would be invalid. Results are { ok, text, warnings } or { ok: false, error };
 * warnings name exactly what a change loses (for example a block text that becomes one line).
 * No DOM. Loaded as a classic script (window.UVTreeEditFormats) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./treeCore.js'), require('./treeParse.js'), require('./treeEdit.js'), require('./treeEditKit.js'), {
            yaml: require('./treeEditYaml.js'), toml: require('./treeEditToml.js'), xml: require('./treeEditXml.js'), plist: require('./treeEditPlist.js'), lines: require('./treeEditLines.js'),
        });
    } else {
        root.UVTreeEditFormats = factory(root.UVTreeCore, root.UVTreeParse, root.UVTreeEdit, root.UVTreeEditKit, {
            yaml: root.UVTreeEditYaml, toml: root.UVTreeEditToml, xml: root.UVTreeEditXml, plist: root.UVTreeEditPlist, lines: root.UVTreeEditLines,
        });
    }
})(typeof self !== 'undefined' ? self : this, function (Core, Parse, Json, Kit, M) {
    'use strict';

    const JSON_KINDS = Json.MODES;
    const KINDS = Object.freeze(JSON_KINDS.concat(['yaml', 'toml', 'xml', 'plist', 'ini', 'env', 'properties']));
    const SCALARS = ['string', 'number', 'boolean', 'null'];
    const ADDABLE = ['string', 'number', 'boolean', 'null', 'object', 'array'];
    const NONE = Object.freeze({ setTypes: [], setMessage: '', addTypes: [], addMessage: '', canDelete: true });

    /** Whether the tree can change a file of this kind. */
    const supports = (kind) => KINDS.includes(kind);

    /** A property list that is not a property list is shown (and edited) as plain XML, like the tree does. */
    function effectiveKind(kind, text) {
        if (kind !== 'plist') return kind;
        try { return M.xml.scan(text).name === 'plist' ? 'plist' : 'xml'; } catch (error) {
            if (error instanceof Kit.EditError) return 'plist';
            throw error;
        }
    }

    /** The path of a tree row for this kind: keys and indexes, or for XML the position among the tree children at every level. */
    function pathOf(kind, node) {
        if (kind !== 'xml') return Json.pathKeys(node);
        const out = [];
        for (let n = node, guard = 0; n && n.p; n = n.p) {
            if (++guard > Kit.LIMITS.maxDepth + 2 || !n.p.c) return null;
            out.unshift(n.p.c.indexOf(n));
        }
        return out;
    }

    /** A readable place for messages and the diff title. */
    function describe(kind, node, path) {
        if (kind === 'xml') return Core.pathOf(node, 'xml');
        if (JSON_KINDS.includes(kind)) return Json.describePath(path);
        return Core.pathOf(node, 'json');
    }

    function jsonInfo(node) {
        const container = node.t === 'object' || node.t === 'array';
        return {
            setTypes: SCALARS.includes(node.t) && !node.tr ? SCALARS : [],
            setMessage: container ? 'Choose a text, number, boolean or null row. To change an object or array, add or delete rows inside it.' : node.tr ? 'This value is long and is only partly shown. Edit it in Code mode.' : 'That row cannot be edited.',
            addTypes: container ? ADDABLE : [],
            addMessage: 'Select an object or an array to add to.',
            canDelete: true,
        };
    }

    /** What each kind of row accepts: setTypes (empty means the row cannot be changed, with setMessage), addTypes, and whether it can be deleted. */
    function rowInfo(kind, node) {
        if (!supports(kind) || !node) return NONE;
        if (JSON_KINDS.includes(kind)) return jsonInfo(node);
        const container = node.t === 'object' || node.t === 'array';
        const long = node.tr ? 'This value is long and is only partly shown. Edit it in Code mode.' : '';
        const info = { setTypes: [], setMessage: 'Choose a value row. To change an object or array, add or delete rows inside it.', addTypes: [], addMessage: 'Select an object or an array to add to.', canDelete: true };
        switch (kind) {
            case 'yaml':
                if (node.t === 'null' || node.t === 'string' || node.t === 'number' || node.t === 'boolean') { info.setTypes = long ? [] : SCALARS; if (long) info.setMessage = long; }
                if (container) info.addTypes = ADDABLE;
                break;
            case 'toml':
                if (['string', 'number', 'boolean', 'datetime'].includes(node.t) && !(node.p && node.p.t === 'array')) { info.setTypes = long ? [] : ['string', 'number', 'boolean', 'datetime']; if (long) info.setMessage = long; }
                if (container) info.addTypes = ['string', 'number', 'boolean', 'datetime', 'object', 'array'];
                break;
            case 'plist':
                if (['string', 'number', 'boolean', 'datetime'].includes(node.t)) { info.setTypes = long ? [] : ['string', 'number', 'boolean', 'datetime']; if (long) info.setMessage = long; } else if (node.t === 'binary') info.setMessage = 'Binary data cannot be edited in the tree.';
                if (container) info.addTypes = ['string', 'number', 'boolean', 'datetime', 'object', 'array'];
                break;
            case 'xml':
                info.addMessage = 'Select an element to add to.';
                info.setMessage = 'Choose an attribute, a text row or an element that holds only text. To change an element that has children, add or delete rows inside it.';
                if (node.t === 'attribute' || node.t === 'text' || (node.t === 'element' && !(node.c && node.c.length))) info.setTypes = long ? [] : ['string'];
                if (long) info.setMessage = long;
                if (node.t === 'element') info.addTypes = ['element', 'attribute', 'text'];
                info.canDelete = node.p !== null;
                break;
            case 'ini':
                if (node.t === 'string') { info.setTypes = ['string']; } else if (node.t === 'object') info.addTypes = node.p === null ? ['string', 'object'] : ['string'];
                break;
            default:
                if (node.t === 'string') info.setTypes = long ? [] : ['string'];
                if (long) info.setMessage = long;
                if (node.t === 'object') info.addTypes = ['string'];
                break;
        }
        return info;
    }

    /** Whether Add asks for a key (a name) for this row and type. */
    function needsKey(kind, node, type) {
        if (kind === 'xml') return type === 'element' || type === 'attribute';
        return node.t === 'object';
    }

    /** The plain statement of what stays untouched, shown under the diff before a change is applied. */
    function note(kind) {
        const save = 'The change is applied to the open text; save the file to write it to disk.';
        if (kind === 'json') return 'Only the changed value is rewritten. The rest of the file stays exactly as it is. ' + save;
        if (kind === 'xml' || kind === 'plist') return 'Only the edited part is rewritten. Comments, declarations, spacing, quoting and attribute order everywhere else stay byte for byte as they are. ' + save;
        if (JSON_KINDS.includes(kind)) return 'Only the changed value is rewritten. Comments, spacing and the other values stay exactly as they are. ' + save;
        return 'Only the changed lines are rewritten. Comments, blank lines, order and the other values stay exactly as they are. ' + save;
    }

    function moduleFor(kind) {
        switch (kind) {
            case 'yaml': return M.yaml;
            case 'toml': return M.toml;
            case 'xml': return M.xml;
            case 'plist': return M.plist;
            default: return M.lines[kind];
        }
    }

    /** Runs one change on a format module: the file must read cleanly before, and the result must read cleanly after. */
    function run(text, kind, path, fn) {
        if (!supports(kind)) return { ok: false, error: 'This file type cannot be edited in the tree.' };
        if (text.length > Kit.LIMITS.maxChars) return { ok: false, error: 'This file is too large to edit in the tree. Use Code mode.' };
        const info = { kind, special: '' };
        const before = Parse.parseTree(text, info);
        if (before.problem) return { ok: false, error: 'The file has a problem' + (before.problem.line ? ' at line ' + before.problem.line : '') + ', so it cannot be edited in the tree. Fix it in Code mode first.' };
        try {
            Kit.checkPath(path);
            const result = fn(moduleFor(kind));
            const after = Parse.parseTree(result.text, info);
            if (after.problem || after.tooLarge || !after.root) return { ok: false, error: 'That change would make the file invalid, so it was not made' + (after.problem ? ': ' + after.problem.message : '.') };
            return { ok: true, text: result.text, warnings: result.warnings || [] };
        } catch (error) {
            if (error instanceof Kit.EditError) return { ok: false, error: error.message };
            throw error;
        }
    }

    const viaJson = (result) => (result.ok ? { ok: true, text: result.text, warnings: [] } : result);

    function setValue(text, kind, path, spec) {
        if (JSON_KINDS.includes(kind)) return viaJson(Json.setValue(text, kind, path, spec));
        return run(text, kind, path, (m) => m.setValue(text, path, spec));
    }

    function addEntry(text, kind, path, key, spec) {
        if (JSON_KINDS.includes(kind)) return viaJson(Json.addEntry(text, kind, path, key, spec));
        return run(text, kind, path, (m) => m.addEntry(text, path, key, spec));
    }

    function deleteEntry(text, kind, path) {
        if (JSON_KINDS.includes(kind)) return viaJson(Json.deleteEntry(text, kind, path));
        return run(text, kind, path, (m) => m.deleteEntry(text, path));
    }

    return { KINDS, supports, effectiveKind, pathOf, describe, rowInfo, needsKey, note, setValue, addEntry, deleteEntry, lineDiff: Json.lineDiff };
});
