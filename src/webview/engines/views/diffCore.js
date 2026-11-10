/* Unified diff and patch parser. Turns the text into one flat list of rows (so a viewer can window it) plus the file and
 * hunk lists used for navigation. Handles git, svn and plain `diff -u` output and mailbox patches; combined diffs
 * (@@@) are shown as plain lines, not decoded. The text is hostile input: there are caps on lines, files and hunks, and
 * nothing is evaluated. Loaded as a classic script (window.UVDiffCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDiffCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_LINES = 400000;
    const MAX_FILES = 5000;
    const MAX_HUNKS = 100000;
    const MAX_LINE_CHARS = 2000;

    const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

    const cleanName = (raw) => {
        const name = raw.replace(/\t.*$/, '').replace(/^"(.*)"$/, '$1').trim();
        return name === '/dev/null' ? '' : name.replace(/^[ab]\//, '');
    };

    /**
     * @param {string} text the patch, with "\n" line breaks
     * @returns {{ rows: object[], files: object[], hunks: object[], added: number, removed: number, truncated: boolean }}
     *   row: { type: 'meta'|'file'|'hunk'|'add'|'del'|'ctx'|'note', text, oldNo, newNo, file, hunk } (file and hunk are indexes or -1)
     */
    function parseDiff(text) {
        const lines = String(text).split('\n');
        if (lines.length && lines[lines.length - 1] === '') lines.pop();
        const rows = [];
        const files = [];
        const hunks = [];
        let truncated = false;
        let file = null;
        let hunk = null;
        let oldNo = 0;
        let newNo = 0;
        let oldLeft = 0;
        let newLeft = 0;
        let added = 0;
        let removed = 0;

        const push = (type, line, extra) => {
            rows.push(Object.assign({ type, text: line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS) : line, oldNo: 0, newNo: 0, file: files.length - 1, hunk: hunks.length - 1 }, extra));
        };
        const startFile = (line, oldName, newName) => {
            if (files.length >= MAX_FILES) { truncated = true; return false; }
            file = { oldName, newName, name: newName || oldName, status: 'modified', added: 0, removed: 0, row: rows.length, hunks: 0, binary: false, named: false, note: '' };
            files.push(file);
            hunk = null;
            push('file', line);
            return true;
        };

        for (let i = 0; i < lines.length; i++) {
            if (rows.length >= MAX_LINES) { truncated = true; break; }
            const line = lines[i];
            if (hunk && (oldLeft > 0 || newLeft > 0)) {
                const c = line[0];
                if (c === '\\') { push('note', line); continue; }
                if (c === '+' && newLeft > 0) { newLeft--; push('add', line.slice(1), { newNo: newNo++ }); added++; file.added++; hunk.added++; continue; }
                if (c === '-' && oldLeft > 0) { oldLeft--; push('del', line.slice(1), { oldNo: oldNo++ }); removed++; file.removed++; hunk.removed++; continue; }
                if ((c === ' ' || line === '') && oldLeft > 0 && newLeft > 0) { oldLeft--; newLeft--; push('ctx', line.slice(1), { oldNo: oldNo++, newNo: newNo++ }); continue; }
                // The counts promised more lines than the text has: end the hunk here and read this line normally.
                oldLeft = 0;
                newLeft = 0;
            }
            if (hunk && line[0] === '\\') { push('note', line); continue; }
            const git = /^diff --git (.+)$/.exec(line);
            if (git) {
                const halves = /^(?:"?a\/)?(.+?)"? (?:"?b\/)?(.+?)"?$/.exec(git[1]);
                if (!startFile(line, halves ? halves[1] : git[1], halves ? halves[2] : git[1])) break;
                continue;
            }
            if (/^Index: /.test(line)) {
                if (!startFile(line, line.slice(7).trim(), line.slice(7).trim())) break;
                continue;
            }
            if (line.startsWith('--- ') && lines[i + 1] !== undefined && lines[i + 1].startsWith('+++ ')) {
                const oldName = cleanName(line.slice(4));
                const newName = cleanName(lines[i + 1].slice(4));
                if (!file || file.hunks > 0 || file.named) {
                    if (!startFile(line, oldName, newName)) break;
                } else push('meta', line);
                file.oldName = oldName;
                file.newName = newName;
                file.name = newName || oldName;
                file.named = true;
                if (!oldName) file.status = 'added';
                else if (!newName) file.status = 'deleted';
                push('meta', lines[i + 1]);
                i++;
                continue;
            }
            const match = HUNK.exec(line);
            if (match) {
                if (!file && !startFile('', '', '')) break;
                if (hunks.length >= MAX_HUNKS) { truncated = true; break; }
                oldNo = Number(match[1]);
                newNo = Number(match[3]);
                oldLeft = match[2] === undefined ? 1 : Number(match[2]);
                newLeft = match[4] === undefined ? 1 : Number(match[4]);
                hunk = { header: line, section: match[5], oldStart: oldNo, newStart: newNo, row: rows.length, file: files.length - 1, added: 0, removed: 0 };
                hunks.push(hunk);
                file.hunks++;
                push('hunk', line);
                continue;
            }
            if (file) {
                if (/^new file mode/.test(line)) file.status = 'added';
                else if (/^deleted file mode/.test(line)) file.status = 'deleted';
                else if (/^rename from /.test(line)) { file.status = 'renamed'; file.oldName = line.slice(12); } else if (/^rename to /.test(line)) { file.status = 'renamed'; file.newName = line.slice(10); file.name = file.newName; } else if (/^(Binary files|GIT binary patch)/.test(line)) { file.binary = true; file.note = 'Binary content is not shown.'; }
            }
            if (line.startsWith('@@@')) { if (file) file.note = 'Combined diff hunks are shown as plain lines, not decoded.'; }
            push('meta', line);
        }
        return { rows, files, hunks, added, removed, truncated };
    }

    return { parseDiff, MAX_LINES, MAX_FILES, MAX_HUNKS, MAX_LINE_CHARS };
});
