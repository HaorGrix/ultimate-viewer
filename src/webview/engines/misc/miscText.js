/* Text-format summaries: tiktoken rank tables (.tiktoken) and G-code (.gcode). Each reads the whole file as text, with
 * line and size limits, and returns the model described in miscBytes.js plus a `source` text for the Source tab.
 * Loaded as a classic script (window.UVMiscText) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./miscBytes.js'));
    else root.UVMiscText = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_LINES = 20000000;
    const SOURCE_CHARS = 20000;

    // ---- tiktoken ---------------------------------------------------------------------------------------------------

    function parseTiktoken(bytes) {
        const m = B.model('Tokenizer rank table');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        const text = B.utf8(bytes, 0, bytes.length);
        let count = 0; let bad = 0; let minRank = Infinity; let maxRank = -Infinity; let longest = 0; let multi = 0;
        const rows = []; const ranks = new Set(); let duplicates = 0; let start = 0;
        const decoder = new TextDecoder('utf-8');
        while (start < text.length && count + bad < MAX_LINES) {
            let end = text.indexOf('\n', start);
            if (end < 0) end = text.length;
            const line = text.slice(start, end).replace(/\r$/, '');
            start = end + 1;
            if (!line) continue;
            const space = line.lastIndexOf(' ');
            const token = space > 0 ? B.base64(line.slice(0, space)) : null;
            const rank = space > 0 && /^\d+$/.test(line.slice(space + 1)) ? Number(line.slice(space + 1)) : -1;
            if (!token || rank < 0) { bad++; continue; }
            count++;
            if (rank < minRank) minRank = rank;
            if (rank > maxRank) maxRank = rank;
            if (token.length > longest) longest = token.length;
            if (token.length > 1) multi++;
            if (ranks.size < 5000000) { if (ranks.has(rank)) duplicates++; else ranks.add(rank); }
            if (rows.length < B.MAX_ROWS) rows.push([String(rank), B.clean(decoder.decode(token).replace(/�/g, '·') || '', 60), B.hex(token, 0, Math.min(token.length, 24), ' ') + (token.length > 24 ? ' ...' : ''), String(token.length)]);
        }
        if (!count) throw new Error('No "base64-token rank" lines were found, so this is not a tiktoken rank table.');
        m.rows.push(['Tokens', String(count)]);
        m.rows.push(['Rank range', minRank + ' to ' + maxRank]);
        m.rows.push(['Longest token', longest + ' bytes']);
        m.rows.push(['Tokens longer than one byte', String(multi)]);
        if (duplicates) m.rows.push(['Repeated ranks', String(duplicates)]);
        if (bad) m.rows.push(['Lines that are not a token', String(bad)]);
        m.rows.push(['Special tokens', 'not stored in this file (a tokenizer adds them in code)']);
        B.addTable(m, 'Tokens in file order', ['Rank', 'Text', 'Bytes (hex)', 'Length'], rows, count, 'Tokens are byte sequences; a middle dot marks bytes that are not complete UTF-8 text.');
        m.source = { text: text.slice(0, SOURCE_CHARS), note: 'The start of the file, as stored.' };
        return m;
    }

    // ---- G-code -----------------------------------------------------------------------------------------------------

    const TIME_PATTERNS = [
        [/^;\s*TIME\s*:\s*(\d+)/i, (g) => Number(g[1])],
        [/^;\s*(?:estimated printing time[^=]*|total estimated time|print time|build time|total print time)\s*[=:]\s*(.+)$/i, (g) => g[1].trim()],
        [/^;\s*Build time\s*:\s*(.+)$/i, (g) => g[1].trim()],
    ];

    function formatSeconds(total) {
        const h = Math.floor(total / 3600); const mm = Math.floor((total % 3600) / 60); const s = total % 60;
        return (h ? h + ' h ' : '') + (h || mm ? mm + ' min ' : '') + s + ' s';
    }

    function parseGcode(bytes) {
        const m = B.model('G-code');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        const text = B.utf8(bytes, 0, bytes.length);
        let x = 0; let y = 0; let z = 0; let e = 0; let relativeE = false; let absolute = true;
        let moves = 0; let extruding = 0; let travel = 0; let arcs = 0; let lines = 0; let commands = 0; let length = 0; let filament = 0;
        const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
        const layers = []; const times = []; const info = []; const temps = new Set(); let markedLayers = 0; let slicer = '';
        let start = 0;
        const num = (s, letter) => { const mt = new RegExp('(?:^|\\s)' + letter + '(-?\\d*\\.?\\d+)', 'i').exec(s); return mt ? Number(mt[1]) : null; };
        while (start <= text.length && lines < MAX_LINES) {
            let end = text.indexOf('\n', start);
            if (end < 0) end = text.length;
            const raw = text.slice(start, end);
            start = end + 1;
            lines++;
            const line = raw.trim();
            if (!line) { if (end >= text.length) break; continue; }
            if (line[0] === ';') {
                if (!slicer && /(generated|sliced) (with|by)|cura_steamengine|slic3r|prusaslicer|orcaslicer|simplify3d|superslicer|ideamaker|kisslicer/i.test(line)) slicer = B.clean(line.replace(/^;\s*/, ''), 150);
                for (const [re, pick] of TIME_PATTERNS) { const g = re.exec(line); if (g && times.length < 6) { const v = pick(g); times.push(typeof v === 'number' ? formatSeconds(v) + ' (from "' + B.clean(line, 80) + '")' : B.clean(v, 80) + ' (from "' + B.clean(line, 80) + '")'); break; } }
                if (/^;\s*(?:filament used|filament length|total filament)/i.test(line) && info.length < 6) info.push(B.clean(line.replace(/^;\s*/, ''), 120));
                if (/^;\s*(?:LAYER:\d+|LAYER_CHANGE|layer \d+)\b/i.test(line)) markedLayers++;
                continue;
            }
            const code = line.split(';')[0].replace(/\(.*?\)/g, '').trim();
            if (!code) continue;
            commands++;
            const word = code.split(/\s+/)[0].toUpperCase();
            if (word === 'G90') absolute = true; else if (word === 'G91') absolute = false;
            else if (word === 'M82') relativeE = false; else if (word === 'M83') relativeE = true;
            else if (word === 'G92') { const ne = num(code, 'E'); if (ne !== null) e = ne; } else if (word === 'M104' || word === 'M109') { const s = num(code, 'S'); if (s) temps.add('hotend ' + s + ' C'); } else if (word === 'M140' || word === 'M190') { const s = num(code, 'S'); if (s) temps.add('bed ' + s + ' C'); }
            if (/^G0*[0123]$/.test(word)) {
                const nx = num(code, 'X'); const ny = num(code, 'Y'); const nz = num(code, 'Z'); const ne = num(code, 'E');
                const px = x; const py = y;
                if (nx !== null) x = absolute ? nx : x + nx;
                if (ny !== null) y = absolute ? ny : y + ny;
                if (nz !== null) z = absolute ? nz : z + nz;
                let pushed = 0;
                if (ne !== null) { const next = relativeE ? e + ne : ne; pushed = relativeE ? ne : next - e; e = next; }
                moves++;
                if (/^G0*[23]$/.test(word)) arcs++;
                const dist = Math.hypot(x - px, y - py);
                if (pushed > 0 && (nx !== null || ny !== null)) {
                    extruding++; filament += pushed; length += dist;
                    box.minX = Math.min(box.minX, x); box.maxX = Math.max(box.maxX, x); box.minY = Math.min(box.minY, y); box.maxY = Math.max(box.maxY, y); box.minZ = Math.min(box.minZ, z); box.maxZ = Math.max(box.maxZ, z);
                    if (!layers.length || layers[layers.length - 1].z !== z) layers.push({ z, moves: 0 });
                    layers[layers.length - 1].moves++;
                } else if (nx !== null || ny !== null) travel++;
            }
        }
        if (slicer) m.rows.push(['Made by', slicer]);
        times.forEach((t, i) => m.rows.push([i === 0 ? 'Print time in the file comments' : 'Also in the comments', t]));
        if (!times.length) m.rows.push(['Print time', 'not stated in the file comments (this viewer does not estimate it)']);
        info.forEach((t) => m.rows.push(['Filament note', t]));
        m.rows.push(['Lines', String(lines)]);
        m.rows.push(['Commands', String(commands)]);
        m.rows.push(['Moves', moves + ' (' + extruding + ' printing, ' + travel + ' travel, ' + arcs + ' arcs)']);
        m.rows.push(['Layers', (layers.length || markedLayers) ? layers.length + ' by height' + (markedLayers ? ', ' + markedLayers + ' marked by the slicer' : '') : 'none found']);
        if (layers.length) {
            m.rows.push(['Printed area', (box.maxX - box.minX).toFixed(1) + ' x ' + (box.maxY - box.minY).toFixed(1) + ' mm, up to ' + box.maxZ.toFixed(2) + ' mm high']);
            m.rows.push(['Printed path length', (length / 1000).toFixed(2) + ' m']);
            m.rows.push(['Filament pushed (E axis)', filament.toFixed(1) + ' mm']);
        }
        if (temps.size) m.rows.push(['Temperatures set', Array.from(temps).slice(0, 8).join(', ')]);
        B.addTable(m, 'Layers by height', ['Layer', 'Z (mm)', 'Printing moves'], layers.map((l, i) => [String(i + 1), l.z.toFixed(2), String(l.moves)]), layers.length);
        m.notes.push('Layers are counted where the printing height changes. Print time is shown only when the slicer wrote it into a comment.');
        m.source = { text: text.slice(0, SOURCE_CHARS), note: 'The start of the file, as stored.' };
        return m;
    }

    return { parseTiktoken, parseGcode };
});
