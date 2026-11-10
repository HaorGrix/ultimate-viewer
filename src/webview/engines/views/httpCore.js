/* Parser for HTTP request files (.http and .rest, in the style used by the editor REST clients): requests separated by a
 * line starting with ###, a request line, header lines, a blank line and a body. It only describes the requests; nothing is
 * sent, {{variables}} are listed and never substituted, and response scripts (> {% ... %}) are shown and never run.
 * Loaded as a classic script (window.UVHttpCore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHttpCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_REQUESTS = 5000;
    const MAX_HEADERS = 200;
    const MAX_BODY_CHARS = 200000;
    const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'TRACE', 'CONNECT', 'PROPFIND', 'PROPPATCH', 'MKCOL', 'COPY', 'MOVE', 'LOCK', 'UNLOCK', 'REPORT', 'SEARCH', 'QUERY'];
    const REQUEST_LINE = new RegExp('^(?:(' + METHODS.join('|') + ')\\s+)?(\\S.*?)(?:\\s+(HTTP/[\\d.]+))?\\s*$');
    const URL_START = /^(?:https?:\/\/|wss?:\/\/|\/|\{\{|[A-Za-z0-9.-]+(?::\d+)?\/)/i;
    const VARIABLE = /\{\{\s*([^{}\s][^{}]{0,80}?)\s*\}\}/g;
    const isComment = (l) => /^\s*(#(?!##)|\/\/)/.test(l);

    function variablesIn(texts) {
        const found = new Set();
        for (const text of texts) {
            VARIABLE.lastIndex = 0;
            let m;
            while ((m = VARIABLE.exec(text)) && found.size < 200) found.add(m[1]);
        }
        return [...found];
    }

    function parseBlock(lines, firstLine, title) {
        let name = title;
        const comments = [];
        let i = 0;
        const fileVariables = [];
        while (i < lines.length) {
            const l = lines[i];
            if (l.trim() === '') { i++; continue; }
            const named = /^\s*(?:#|\/\/)\s*@name\s+(.+)$/.exec(l);
            if (named) { name = named[1].trim(); i++; continue; }
            if (isComment(l)) { comments.push(l.replace(/^\s*(?:#|\/\/)\s?/, '')); i++; continue; }
            const variable = /^\s*@([A-Za-z_][\w.-]*)\s*=\s*(.*)$/.exec(l);
            if (variable) { fileVariables.push({ name: variable[1], value: variable[2].trim(), line: firstLine + i }); i++; continue; }
            break;
        }
        if (i >= lines.length) return { request: null, fileVariables };
        const requestLine = lines[i].trim();
        const m = REQUEST_LINE.exec(requestLine);
        if (!m || (!m[1] && !URL_START.test(m[2]))) return { request: null, fileVariables, stray: requestLine };
        let url = m[2];
        const startLine = firstLine + i;
        i++;
        while (i < lines.length && /^\s+[?&/]/.test(lines[i])) url += lines[i++].trim();
        const headers = [];
        let headerCap = false;
        while (i < lines.length && lines[i].trim() !== '' && !isComment(lines[i]) && !/^\s*[<>]/.test(lines[i])) {
            const h = /^\s*([^:\s][^:]*):\s?(.*)$/.exec(lines[i]);
            if (h) {
                if (headers.length < MAX_HEADERS) headers.push({ name: h[1].trim(), value: h[2].trim() }); else headerCap = true;
            }
            i++;
        }
        const rest = lines.slice(i);
        const bodyLines = [];
        const scripts = [];
        let inScript = false;
        for (const l of rest) {
            if (inScript) { scripts.push(l); if (l.includes('%}')) inScript = false; continue; }
            if (/^\s*>\s*\{%/.test(l)) { scripts.push(l); if (!l.includes('%}')) inScript = true; continue; }
            if (/^\s*<>\s/.test(l)) continue;
            bodyLines.push(l);
        }
        while (bodyLines.length && bodyLines[0].trim() === '') bodyLines.shift();
        while (bodyLines.length && bodyLines[bodyLines.length - 1].trim() === '') bodyLines.pop();
        let body = bodyLines.join('\n');
        const bodyTruncated = body.length > MAX_BODY_CHARS;
        if (bodyTruncated) body = body.slice(0, MAX_BODY_CHARS);
        const bodyFile = /^<\s+(\S.*)$/.exec(body.trim());
        return {
            request: {
                name,
                method: m[1] || 'GET',
                url,
                version: m[3] || '',
                headers,
                headerCap,
                body,
                bodyTruncated,
                bodyFile: bodyFile ? bodyFile[1] : '',
                script: scripts.join('\n'),
                comments,
                line: startLine,
                variables: variablesIn([url, body, ...headers.map((h) => h.value)]),
            },
            fileVariables,
        };
    }

    /**
     * @param {string} text the file text with "\n" line breaks
     * @returns {{ requests: object[], variables: object[], skipped: number, truncated: boolean }}
     */
    function parseHttp(text) {
        const lines = String(text).split('\n');
        const blocks = [];
        let current = { title: '', first: 1, lines: [] };
        lines.forEach((l, index) => {
            const sep = /^###\s*(.*)$/.exec(l);
            if (sep) {
                blocks.push(current);
                current = { title: sep[1].trim(), first: index + 2, lines: [] };
            } else current.lines.push(l);
        });
        blocks.push(current);
        const requests = [];
        const variables = [];
        let skipped = 0;
        let truncated = false;
        for (const block of blocks) {
            const result = parseBlock(block.lines, block.first, block.title);
            variables.push(...result.fileVariables);
            if (result.request) {
                if (requests.length >= MAX_REQUESTS) { truncated = true; break; }
                requests.push(result.request);
            } else if (result.stray) skipped++;
        }
        return { requests, variables, skipped, truncated };
    }

    return { MAX_REQUESTS, MAX_HEADERS, MAX_BODY_CHARS, parseHttp };
});
