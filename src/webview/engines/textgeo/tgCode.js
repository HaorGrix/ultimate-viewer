/* Validated code editing for Mermaid diagrams (.mmd, .mermaid), G-code (.gcode) and Adobe font metrics (.afm). The whole text is
 * one field; after each change it is checked and the problems are listed with their line numbers. G-code is only read and
 * checked, never run or sent anywhere. No DOM.
 * view(text, ext) returns the text with its diagnostics; apply(text, ext, op) takes { type: 'text', value }. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tgKit.js'));
    else root.UVTgCode = factory(root.UVTgKit);
})(typeof self !== 'undefined' ? self : this, function (Kit) {
    'use strict';

    const { fail, ok, guard } = Kit;
    const EXTENSIONS = ['mmd', 'mermaid', 'gcode', 'afm'];
    const MAX_DIAGNOSTICS = 200;
    const MERMAID_TYPES = ['flowchart', 'graph', 'sequenceDiagram', 'classDiagram', 'stateDiagram', 'stateDiagram-v2', 'erDiagram', 'journey', 'gantt', 'pie', 'quadrantChart', 'requirementDiagram', 'gitGraph', 'mindmap', 'timeline', 'zenuml', 'sankey-beta', 'xychart-beta', 'block-beta', 'packet-beta', 'architecture-beta', 'kanban', 'C4Context', 'C4Container', 'C4Component', 'C4Dynamic', 'C4Deployment'];
    const GCODE_LETTERS = 'GMTNXYZABCUVWIJKRFSPDHLEQ';

    function checkMermaid(text) {
        const out = [];
        const lines = text.split(/\r?\n/);
        let first = -1;
        for (let i = 0; i < lines.length; i++) {
            const l = lines[i].trim();
            if (l === '' || l.startsWith('%%')) continue;
            if (l === '---') { i++; while (i < lines.length && lines[i].trim() !== '---') i++; continue; }
            first = i;
            break;
        }
        if (first < 0) return [{ line: 1, message: 'The diagram is empty.' }];
        const word = lines[first].trim().split(/[\s;]/)[0];
        if (!MERMAID_TYPES.includes(word)) out.push({ line: first + 1, message: 'The first line must name a diagram type such as flowchart, sequenceDiagram or classDiagram.' });
        return out;
    }

    function checkGcode(text) {
        const out = [];
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length && out.length < MAX_DIAGNOSTICS; i++) {
            let l = lines[i];
            if (l.trim() === '' || l.trim() === '%') continue;
            l = l.replace(/;.*$/, '').replace(/\([^)]*\)/g, ' ');
            if (/\(/.test(l)) { out.push({ line: i + 1, message: 'A comment in parentheses is not closed.' }); continue; }
            l = l.replace(/\*\d+\s*$/, '');
            const rest = l.replace(/[A-Za-z]\s*[+-]?(?:\d+\.?\d*|\.\d+)/g, ' ').trim();
            if (rest !== '') { out.push({ line: i + 1, message: 'Unreadable G-code near "' + rest.slice(0, 20) + '".' }); continue; }
            const re = /([A-Za-z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/g;
            let m;
            while ((m = re.exec(l)) !== null) {
                if (!GCODE_LETTERS.includes(m[1].toUpperCase())) out.push({ line: i + 1, message: 'Unknown word letter ' + m[1].toUpperCase() + '.' });
                else if ((m[1].toUpperCase() === 'G' || m[1].toUpperCase() === 'M') && (Number(m[2]) < 0 || Number(m[2]) > 999)) out.push({ line: i + 1, message: m[1].toUpperCase() + m[2] + ' is out of range.' });
            }
        }
        return out;
    }

    function checkAfm(text) {
        const out = [];
        const lines = text.split(/\r?\n/);
        const nonEmpty = lines.map((l, i) => ({ l: l.trim(), i })).filter((x) => x.l);
        if (!nonEmpty.length || !/^StartFontMetrics\s+\d/.test(nonEmpty[0].l)) out.push({ line: nonEmpty.length ? nonEmpty[0].i + 1 : 1, message: 'The file must start with StartFontMetrics and a version.' });
        if (nonEmpty.length && nonEmpty[nonEmpty.length - 1].l !== 'EndFontMetrics') out.push({ line: nonEmpty.length ? nonEmpty[nonEmpty.length - 1].i + 1 : 1, message: 'The file must end with EndFontMetrics.' });
        let declared = -1; let seen = 0; let inChars = false;
        for (const { l, i } of nonEmpty) {
            if (out.length >= MAX_DIAGNOSTICS) break;
            if (/^Comment\b/.test(l)) continue;
            if (/^StartCharMetrics\s+\d+$/.test(l)) { declared = Number(l.split(/\s+/)[1]); inChars = true; continue; }
            if (l === 'EndCharMetrics') { inChars = false; if (declared >= 0 && declared !== seen) out.push({ line: i + 1, message: 'StartCharMetrics says ' + declared + ' characters but ' + seen + ' were found.' }); continue; }
            if (inChars) { seen++; if (!/^C\s+-?\d+\s*;/.test(l) && !/^CH\s+<[0-9A-Fa-f]+>\s*;/.test(l)) out.push({ line: i + 1, message: 'A character line must start with C <code> ;.' }); else if (!/;\s*WX?\s+-?[\d.]+/.test(l) && !/;\s*W0X\s+-?[\d.]+/.test(l)) out.push({ line: i + 1, message: 'A character line needs a WX width.' }); continue; }
            if (!/^[A-Za-z][A-Za-z0-9]*(\s|$)/.test(l)) out.push({ line: i + 1, message: 'A line must start with a keyword.' });
        }
        return out.slice(0, MAX_DIAGNOSTICS);
    }

    function diagnose(text, ext) {
        if (ext === 'gcode') return checkGcode(text);
        if (ext === 'afm') return checkAfm(text);
        return checkMermaid(text);
    }

    function view(text, ext) {
        return guard(() => {
            Kit.checkSize(text);
            return {
                ok: true, kind: 'code', value: text, diagnostics: diagnose(text, ext), preview: ext === 'mmd' || ext === 'mermaid' ? 'mermaid' : null,
                notes: [ext === 'gcode' ? 'The G-code is checked for readable words only. It is never run or sent anywhere.' : ext === 'afm' ? 'The font metrics are checked for their structure only.' : 'The preview is drawn by the same renderer as the viewer.'],
            };
        });
    }

    function apply(text, ext, op) {
        return guard(() => {
            if (!EXTENSIONS.includes(ext)) fail('This file type is not supported here.');
            if (op.type !== 'text') fail('Unknown change.');
            const value = Kit.textValue(String(op.value), 'The text');
            Kit.checkSize(value);
            return ok(value);
        });
    }

    return { EXTENSIONS, view, apply, diagnose };
});
