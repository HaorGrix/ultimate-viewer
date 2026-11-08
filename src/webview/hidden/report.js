/* Builds the Markdown report of a hidden-content scan. Everything in the report comes from the file, so every piece of file text is escaped:
 * a report that is opened in a Markdown viewer must not render links, images or HTML that the document planted in it.
 *
 * Classic script (window.UVHiddenReport) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
    else root.UVHiddenReport = factory(root.UVHiddenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    /** Escapes Markdown and HTML punctuation in text taken from a file. */
    function escape(text) {
        return String(text === undefined || text === null ? '' : text)
            .replace(/[\r\n]+/g, ' ')
            .replace(/[\\`*_{}[\]<>()#+!|~]/g, (c) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : '\\' + c));
    }

    /** Text in an inline code span, with a fence long enough that the text cannot close it. */
    function code(text) {
        const flat = String(text === undefined || text === null ? '' : text).replace(/[\r\n]+/g, ' ');
        const longest = (flat.match(/`+/g) || []).reduce((n, run) => Math.max(n, run.length), 0);
        const fence = '`'.repeat(longest + 1);
        return fence + (flat.startsWith('`') || flat.endsWith('`') ? ' ' + flat + ' ' : flat) + fence;
    }

    const TITLE = { suspicious: 'Suspicious', warning: 'Warnings', info: 'Information' };

    /** @param {object} result  the result of UVHidden.scan @param {{ now?: Date, product?: string }} [options] */
    function toMarkdown(result, options) {
        const o = options || {};
        const when = (o.now || new Date()).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
        const c = result.counts;
        const lines = [];
        lines.push('# Hidden content report: ' + escape(result.fileName || 'document'));
        lines.push('');
        lines.push('Made on ' + when + ' by ' + (o.product || 'Ultimate Viewer') + ' on this computer. Nothing was uploaded.');
        lines.push('');
        lines.push('File type: ' + escape(result.label || result.family) + '. Size: ' + result.bytes + ' bytes. Scan time: ' + result.durationMs + ' ms.');
        lines.push('');
        lines.push('## Summary');
        lines.push('');
        lines.push('- ' + Core.plural(c.total, 'finding') + ': ' + c.suspicious + ' suspicious, ' + c.warning + ' warnings, ' + c.info + ' information.');
        if (result.capped) lines.push('- The list is capped at ' + result.maxFindings + ' findings. At least ' + result.dropped + ' more were not listed.');
        if (result.cancelled) lines.push('- The scan was cancelled, so the list is incomplete.');
        if (result.skipped) lines.push('- ' + escape(result.skipped));
        lines.push('- This report lists what was found. It does not prove that nothing else is hidden: see Coverage below.');
        for (const severity of Core.SEVERITIES) {
            const group = result.findings.filter((f) => f.severity === severity);
            if (!group.length) continue;
            lines.push('');
            lines.push('## ' + TITLE[severity] + ' (' + group.length + ')');
            const categories = Array.from(new Set(group.map((f) => f.category)));
            for (const category of categories) {
                const items = group.filter((f) => f.category === category);
                lines.push('');
                lines.push('### ' + escape(Core.CATEGORIES[category] || category) + ' (' + items.length + ')');
                lines.push('');
                for (const f of items) {
                    lines.push('- **' + escape(f.where || 'Document') + '**: ' + escape(f.summary));
                    if (f.excerpt) lines.push('  - Text: ' + code(f.excerpt));
                    if (f.detail) lines.push('  - Note: ' + escape(f.detail));
                }
            }
        }
        lines.push('');
        lines.push('## Coverage');
        lines.push('');
        lines.push('What each check looked at, and what it could not look at.');
        for (const entry of result.coverage) {
            lines.push('');
            lines.push('### ' + escape(entry.scanner));
            lines.push('');
            if (entry.checked.length) lines.push('- Checked: ' + entry.checked.map(escape).join('; ') + '.');
            if (entry.notChecked.length) lines.push('- Not checked: ' + entry.notChecked.map(escape).join('; ') + '.');
        }
        lines.push('');
        return lines.join('\n');
    }

    /** One-line summary for a status message: "2 suspicious, 3 warnings, 5 information" or "No hidden content found". */
    function summaryLine(result) {
        const c = result.counts;
        if (!c.total) return 'No hidden content found';
        return c.suspicious + ' suspicious, ' + c.warning + ' warnings, ' + c.info + ' information';
    }

    return { toMarkdown, summaryLine, escape, code };
});
