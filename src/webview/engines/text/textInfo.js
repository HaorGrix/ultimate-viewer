/* Text engine: small summary tables shown above the code for a few project and animation files. lottie gives a header of facts
 * (size, frame rate, frames, layers), sln gives its project list, and the MSBuild project family (csproj, vcxproj, fsproj, vbproj)
 * gives target framework, package references and project references. Pure functions, no DOM, never throw: a file that cannot be
 * read returns null. Text is only matched with patterns, never run. Loaded as a classic script (window.UVTextInfo) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTextInfo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Longest text that is read for a summary, and the most rows a table shows. */
    const MAX_CHARS = 2000000;
    const MAX_ROWS = 200;
    /** The most characters between a reference's opening and closing tag that are searched for a child version. */
    const MAX_BODY = 2000;
    const MSBUILD = new Set(['csproj', 'vcxproj', 'fsproj', 'vbproj']);

    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

    /**
     * Facts of a Lottie animation.
     * @param {string} text file text
     * @returns {{title: string, facts: {label: string, value: string}[]}|null} null when the text is not a Lottie object
     */
    function lottieInfo(text) {
        if (typeof text !== 'string' || text.length > MAX_CHARS) return null;
        let data;
        try { data = JSON.parse(text); } catch { return null; }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
        const w = num(data.w);
        const h = num(data.h);
        const fr = num(data.fr);
        const ip = num(data.ip);
        const op = num(data.op);
        const facts = [];
        if (w !== null && h !== null) facts.push({ label: 'Size', value: w + ' x ' + h });
        if (fr !== null) facts.push({ label: 'Frame rate', value: String(fr) });
        if (ip !== null && op !== null && op >= ip) {
            facts.push({ label: 'Frames', value: String(op - ip) });
            if (fr !== null && fr > 0) facts.push({ label: 'Duration (seconds)', value: String(Math.round(((op - ip) / fr) * 100) / 100) });
        }
        if (Array.isArray(data.layers)) facts.push({ label: 'Layers', value: String(data.layers.length) });
        if (typeof data.v === 'string') facts.push({ label: 'Version', value: data.v.slice(0, 40) });
        return facts.length ? { title: 'Lottie animation', facts } : null;
    }

    /**
     * Facts of a TypeScript incremental build record (.tsbuildinfo): compiler version, source file count and error count.
     * Older records without a file list report what they have.
     * @param {string} text file text
     * @returns {{title: string, facts: {label: string, value: string}[]}|null} null when the text is not a build record
     */
    function tsbuildinfoInfo(text) {
        if (typeof text !== 'string' || text.length > MAX_CHARS) return null;
        let data;
        try { data = JSON.parse(text); } catch { return null; }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
        const program = data.program && typeof data.program === 'object' && !Array.isArray(data.program) ? data.program : null;
        const facts = [];
        if (typeof data.version === 'string') facts.push({ label: 'TypeScript version', value: data.version.slice(0, 40) });
        if (program) {
            const names = Array.isArray(program.fileNames) ? program.fileNames.length : null;
            const infos = program.fileInfos && typeof program.fileInfos === 'object' ? Object.keys(program.fileInfos).length : null;
            if (names !== null) facts.push({ label: 'Files', value: String(names) });
            else if (infos !== null) facts.push({ label: 'Files', value: String(infos) });
            const diag = Array.isArray(program.semanticDiagnosticsPerFile) ? program.semanticDiagnosticsPerFile : null;
            if (diag) {
                let errors = 0;
                for (const entry of diag) if (Array.isArray(entry) && Array.isArray(entry[1])) errors += entry[1].length;
                facts.push({ label: 'Errors', value: String(errors) });
            }
        }
        return facts.length ? { title: 'TypeScript build record', facts } : null;
    }

    /**
     * Projects listed in a Visual Studio solution file.
     * @param {string} text file text
     * @returns {{title: string, columns: string[], rows: string[][], more: number}|null} null when no project line is found
     */
    function slnProjects(text) {
        if (typeof text !== 'string' || text.length > MAX_CHARS) return null;
        const re = /^Project\("\{[0-9A-Fa-f-]+\}"\)\s*=\s*"([^"\r\n]*)"\s*,\s*"([^"\r\n]*)"\s*,\s*"\{([0-9A-Fa-f-]+)\}"/gm;
        const rows = [];
        let more = 0;
        for (let m = re.exec(text); m; m = re.exec(text)) {
            if (rows.length < MAX_ROWS) rows.push([m[1], m[2], m[3].toUpperCase()]); else more++;
        }
        return rows.length ? { title: 'Solution projects', columns: ['Name', 'Path', 'GUID'], rows, more } : null;
    }

    const attr = (tag, name) => {
        const m = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"', 'i').exec(tag);
        return m ? m[1] : '';
    };

    /** The text of the named child element (for example <Version>1.0</Version>) inside an element body. */
    const childText = (body, name) => {
        const m = new RegExp('<' + name + '>([^<]*)</' + name + '>', 'i').exec(body);
        return m ? m[1].trim() : '';
    };

    /**
     * Target framework, package references and project references of an MSBuild project file.
     * @param {string} text file text
     * @param {string} ext lower case extension
     * @returns {{title: string, frameworks: string[], tables: {title: string, columns: string[], rows: string[][], more: number}[]}|null}
     */
    function msbuildInfo(text, ext) {
        if (typeof text !== 'string' || text.length > MAX_CHARS || !MSBUILD.has(String(ext || '').toLowerCase())) return null;
        const frameworks = [];
        const fw = /<(TargetFrameworks?|PlatformToolset)>([^<]*)<\/\1>/gi;
        for (let m = fw.exec(text); m; m = fw.exec(text)) {
            for (const f of m[2].split(';')) if (f.trim() && !frameworks.includes(f.trim()) && frameworks.length < 20) frameworks.push(f.trim());
        }
        const packages = [];
        const projects = [];
        let packageMore = 0;
        let projectMore = 0;
        const lower = text.toLowerCase();
        for (const [name, isPackage] of [['packagereference', true], ['projectreference', false]]) {
            let at = lower.indexOf('<' + name);
            while (at !== -1) {
                const open = text.indexOf('>', at);
                if (open === -1) break;
                const next = lower.charCodeAt(at + name.length + 1);
                if (next === 32 || next === 9 || next === 10 || next === 13 || next === 47 || next === 62) {
                    const tag = text.slice(at + name.length + 1, open);
                    let body = '';
                    if (!tag.endsWith('/')) {
                        const close = lower.slice(open, open + MAX_BODY).indexOf('</' + name + '>');
                        if (close !== -1) body = text.slice(open + 1, open + close);
                    }
                    if (isPackage) {
                        const id = attr(tag, 'Include') || attr(tag, 'Update');
                        if (id) { if (packages.length < MAX_ROWS) packages.push([id, attr(tag, 'Version') || childText(body, 'Version')]); else packageMore++; }
                    } else {
                        const path = attr(tag, 'Include');
                        if (path) { if (projects.length < MAX_ROWS) projects.push([path]); else projectMore++; }
                    }
                }
                at = lower.indexOf('<' + name, open);
            }
        }
        if (!frameworks.length && !packages.length && !projects.length) return null;
        const tables = [];
        if (packages.length) tables.push({ title: 'Package references', columns: ['Package', 'Version'], rows: packages, more: packageMore });
        if (projects.length) tables.push({ title: 'Project references', columns: ['Project'], rows: projects, more: projectMore });
        return { title: 'Project summary', frameworks, tables };
    }

    /**
     * What to show above the code for a file, or null.
     * @param {string} ext lower case extension
     * @param {string} text file text
     * @returns {{title: string, facts: {label: string, value: string}[], tables: {title: string, columns: string[], rows: string[][], more: number}[]}|null}
     */
    function infoFor(ext, text) {
        const e = String(ext || '').toLowerCase();
        if (e === 'lottie') {
            const l = lottieInfo(text);
            return l ? { title: l.title, facts: l.facts, tables: [] } : null;
        }
        if (e === 'tsbuildinfo') {
            const b = tsbuildinfoInfo(text);
            return b ? { title: b.title, facts: b.facts, tables: [] } : null;
        }
        if (e === 'sln') {
            const s = slnProjects(text);
            return s ? { title: s.title, facts: [], tables: [s] } : null;
        }
        const b = msbuildInfo(text, e);
        if (!b) return null;
        return { title: b.title, facts: b.frameworks.length ? [{ label: 'Target framework', value: b.frameworks.join(', ') }] : [], tables: b.tables };
    }

    return { lottieInfo, tsbuildinfoInfo, slnProjects, msbuildInfo, infoFor };
});
