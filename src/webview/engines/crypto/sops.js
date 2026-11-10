/* SOPS file reader (JSON, YAML and dotenv forms). Lists the metadata block that SOPS adds to an encrypted file: who can
 * decrypt (age recipients, PGP fingerprints, cloud key ids), when it was last changed, the version and the encryption rules.
 * It never decrypts: encrypted data keys, the MAC and every ENC[...] value are counted, not shown. YAML is read with a small
 * indentation reader that covers what SOPS writes; a file it cannot follow still shows what was found.
 * Loaded as a classic script (window.UVKeysSops) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVKeysSops = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_LINES = 200000;
    const MAX_DEPTH = 30;

    /** Reads a YAML subset (maps, lists, scalars, block scalars) into plain data. Throws Error on anything it cannot follow. */
    function yaml(text) {
        const lines = text.split(/\r\n|\n|\r/).slice(0, MAX_LINES).map((raw) => ({ raw, indent: raw.length - raw.trimStart().length, text: raw.trim() }))
            .filter((l) => l.text !== '' && !l.text.startsWith('#') && l.text !== '---');
        let i = 0;
        const scalar = (value) => {
            const v = value.trim();
            if (v === '' || v === '~' || v === 'null') return null;
            if (v === '[]') return [];
            if (v === '{}') return {};
            if (/^(true|false)$/.test(v)) return v === 'true';
            if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
            if ((v.startsWith("'") && v.endsWith("'") && v.length > 1) || (v.startsWith('"') && v.endsWith('"') && v.length > 1)) return v.slice(1, -1);
            return v.replace(/\s+#.*$/, '');
        };
        const skipBlock = (indent) => {
            while (i < lines.length && lines[i].indent > indent) i++;
        };
        function block(indent, depth) {
            if (depth > MAX_DEPTH) throw new Error('The file is nested too deeply.');
            if (i >= lines.length) return null;
            if (lines[i].text.startsWith('- ') || lines[i].text === '-') return list(indent, depth);
            return map(indent, depth);
        }
        function entry(into, key, rest, indent, depth) {
            if (rest === '|' || rest === '>' || /^[|>][+-]?\d*$/.test(rest)) {
                const start = i;
                skipBlock(indent);
                into[key] = lines.slice(start, i).map((l) => l.text).join('\n');
            } else if (rest === '') {
                into[key] = i < lines.length && (lines[i].indent > indent || (lines[i].indent === indent && lines[i].text.startsWith('- '))) ? block(lines[i].indent, depth + 1) : null;
            } else {
                into[key] = scalar(rest);
            }
        }
        function map(indent, depth) {
            const out = {};
            while (i < lines.length && lines[i].indent === indent && !lines[i].text.startsWith('- ')) {
                const m = /^("[^"]*"|'[^']*'|[^:\s][^:]*?):(?:\s+(.*))?$/.exec(lines[i].text);
                if (!m) throw new Error('A line is not a key and value.');
                i++;
                entry(out, m[1].replace(/^["']|["']$/g, ''), (m[2] || '').trim(), indent, depth);
            }
            return out;
        }
        function list(indent, depth) {
            const out = [];
            while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith('- ') || lines[i].text === '-')) {
                const inline = lines[i].text.slice(1).trim();
                const itemIndent = indent + (lines[i].text.length - lines[i].text.slice(1).trimStart().length);
                const m = /^("[^"]*"|'[^']*'|[^:\s][^:]*?):(?:\s+(.*))?$/.exec(inline);
                if (inline === '') {
                    i++;
                    out.push(i < lines.length && lines[i].indent > indent ? block(lines[i].indent, depth + 1) : null);
                } else if (m && !inline.startsWith('ENC[')) {
                    // The first key of a map item sits on the dash line; later keys line up under it.
                    lines[i] = { raw: lines[i].raw, indent: itemIndent, text: inline };
                    out.push(map(itemIndent, depth + 1));
                } else {
                    i++;
                    out.push(scalar(inline));
                }
            }
            return out;
        }
        if (lines.length === 0) return {};
        const result = block(lines[0].indent, 0);
        if (i < lines.length) throw new Error('The file has content the reader could not follow.');
        return result;
    }

    /** The sops_* lines of a dotenv file as a nested object. */
    function dotenv(text) {
        const meta = {};
        let encrypted = 0;
        let plain = 0;
        for (const line of text.split(/\r\n|\n|\r/).slice(0, MAX_LINES)) {
            const m = /^([A-Za-z0-9_]+)=(.*)$/.exec(line);
            if (!m) continue;
            if (m[1].startsWith('sops_')) {
                const path = m[1].slice(5).split('__');
                let target = meta;
                path.forEach((part, k) => {
                    const key = part.replace(/^list_(\d+)$/, '$1').replace(/^map_/, '');
                    if (k === path.length - 1) target[key] = m[2];
                    else target = target[key] || (target[key] = {});
                });
            } else if (m[2].startsWith('ENC[')) {
                encrypted++;
            } else {
                plain++;
            }
        }
        const asList = (o) => (o && typeof o === 'object' ? Object.keys(o).sort((a, b) => Number(a) - Number(b)).map((k) => o[k]) : []);
        for (const k of ['age', 'kms', 'gcp_kms', 'azure_kv', 'hc_vault', 'pgp']) if (meta[k]) meta[k] = asList(meta[k]);
        return { meta, encrypted, plain, keys: [] };
    }

    const FIELDS = {
        age: ['recipient'], pgp: ['fp', 'created_at'], kms: ['arn', 'role', 'created', 'context'], gcp_kms: ['resource_id', 'created_at'],
        azure_kv: ['vault_url', 'name', 'version', 'created_at'], hc_vault: ['vault_address', 'engine_path', 'key_name', 'created_at'],
    };

    function count(value, state) {
        if (typeof value === 'string') {
            if (value.startsWith('ENC[')) state.encrypted++; else state.plain++;
        } else if (Array.isArray(value)) {
            value.forEach((v) => count(v, state));
        } else if (value && typeof value === 'object') {
            Object.keys(value).forEach((k) => count(value[k], state));
        } else if (value !== null && value !== undefined) {
            state.plain++;
        }
    }

    function recipients(meta) {
        const groups = [];
        const take = (kind, list) => {
            for (const item of Array.isArray(list) ? list.slice(0, 200) : []) {
                if (!item || typeof item !== 'object') continue;
                const fields = {};
                for (const f of FIELDS[kind]) if (typeof item[f] === 'string' || typeof item[f] === 'number') fields[f] = String(item[f]).slice(0, 300);
                groups.push({ kind, fields, hasDataKey: typeof item.enc === 'string' && item.enc !== '' });
            }
        };
        for (const kind of Object.keys(FIELDS)) take(kind, meta[kind]);
        if (Array.isArray(meta.key_groups)) {
            meta.key_groups.slice(0, 20).forEach((g) => { if (g && typeof g === 'object') for (const kind of Object.keys(FIELDS)) take(kind, g[kind]); });
        }
        return groups;
    }

    /** True when the text carries a SOPS metadata block in any of the three forms. */
    function looksLikeSops(text) {
        return /^sops:\s*$/m.test(text) || /"sops"\s*:\s*\{/.test(text) || /^sops_version=/m.test(text) || /^sops_mac=/m.test(text);
    }

    /** Returns { format, version, lastModified, recipients, rules, macPresent, encryptedValues, plainValues, topKeys, notes }. Never decrypts. */
    function read(text) {
        let meta = null;
        let format = '';
        let doc = null;
        const notes = [];
        const state = { encrypted: 0, plain: 0 };
        const trimmed = text.trimStart();
        if (trimmed.startsWith('{')) {
            format = 'JSON';
            doc = JSON.parse(text);
            meta = doc && typeof doc === 'object' ? doc.sops : null;
        } else if (/^sops_version=/m.test(text) || /^sops_mac=/m.test(text)) {
            format = 'dotenv';
            const d = dotenv(text);
            meta = d.meta;
            state.encrypted = d.encrypted;
            state.plain = d.plain;
        } else {
            format = 'YAML';
            try {
                doc = yaml(text);
                meta = doc && typeof doc === 'object' ? doc.sops : null;
            } catch (error) {
                notes.push('The file could not be read completely (' + (error instanceof Error ? error.message : 'unknown') + '); values were not counted.');
                const block = /^sops:\s*\n((?:[ \t]+.*\n?|\n)*)/m.exec(text);
                if (block) {
                    try { meta = yaml(block[1].replace(/^ {1,8}/gm, '')); } catch { meta = null; }
                }
            }
        }
        if (!meta || typeof meta !== 'object') throw new Error('No SOPS metadata block was found.');
        let topKeys = [];
        if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
            topKeys = Object.keys(doc).filter((k) => k !== 'sops').slice(0, 100);
            for (const k of topKeys) count(doc[k], state);
        }
        const text1 = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 300) : '');
        const rules = [];
        for (const k of ['unencrypted_suffix', 'encrypted_suffix', 'unencrypted_regex', 'encrypted_regex', 'unencrypted_comment_regex', 'encrypted_comment_regex', 'mac_only_encrypted', 'shamir_threshold']) {
            if (meta[k] !== undefined && meta[k] !== null && meta[k] !== '') rules.push([k, text1(meta[k]) || String(meta[k])]);
        }
        const found = recipients(meta);
        if (found.length === 0) notes.push('No recipients were listed in the metadata.');
        return {
            format, version: text1(meta.version), lastModified: text1(meta.lastmodified), recipients: found, rules,
            macPresent: typeof meta.mac === 'string' && meta.mac !== '', encryptedValues: state.encrypted, plainValues: state.plain, topKeys, notes,
        };
    }

    return { yaml, read, looksLikeSops };
});
