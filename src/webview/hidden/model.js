/* The logic of the hidden-content panel that does not touch the page: grouping findings, the badge, the setting, file names and the automatic-scan decision.
 * Kept apart from hiddenUi.js so it can be tested without a browser.
 *
 * Classic script (window.UVHiddenModel) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
    else root.UVHiddenModel = factory(root.UVHiddenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    /** Files larger than this are scanned automatically only when asked: the automatic scan stays cheap. */
    const AUTO_SCAN_MAX_BYTES = 32 * 1024 * 1024;
    /** The panel keeps its own copy of the file for scanning up to this size (a viewer can take the original away). */
    const SNAPSHOT_MAX_BYTES = 64 * 1024 * 1024;
    const MODES = ['off', 'badge', 'banner'];
    const SEVERITY_LABEL = { suspicious: 'Suspicious', warning: 'Warning', info: 'Information' };

    /** The setting value ultimateViewer.hiddenContent.autoScan from the init message: 'off', 'badge' (default) or 'banner'. */
    function parseMode(value) {
        return MODES.includes(value) ? value : 'badge';
    }

    /**
     * What to do after a file is drawn.
     * @returns {'scan'|'wait-large'|'off'|'streamed'} scan now; the file is too big for an automatic scan; the setting is off; the bytes are not in the page
     */
    function autoScanDecision(options) {
        if (!options.hasBytes) return 'streamed';
        if (options.mode === 'off') return 'off';
        return options.size > AUTO_SCAN_MAX_BYTES ? 'wait-large' : 'scan';
    }

    /** Findings grouped by severity (most serious first) and then by category in the order of Core.CATEGORIES. */
    function groupFindings(findings) {
        const order = Object.keys(Core.CATEGORIES);
        return Core.SEVERITIES.map((severity) => {
            const inSeverity = findings.filter((f) => f.severity === severity);
            const categories = Array.from(new Set(inSeverity.map((f) => f.category))).sort((a, b) => order.indexOf(a) - order.indexOf(b));
            return { severity, count: inSeverity.length, categories: categories.map((category) => ({ category, items: inSeverity.filter((f) => f.category === category) })) };
        }).filter((g) => g.count > 0);
    }

    /** What the toolbar badge shows: the number of findings and the colour class of the most serious one. */
    function badge(result) {
        if (!result || !result.counts) return { text: '', severity: 'none', count: 0 };
        const c = result.counts;
        const severity = c.suspicious ? 'suspicious' : c.warning ? 'warning' : c.info ? 'info' : 'none';
        const more = result.capped ? '+' : '';
        return { text: c.total ? String(c.total) + more : '', severity, count: c.total };
    }

    /**
     * The accessible name of the toolbar button, which includes the count.
     * @param {(key: string, vars?: object) => string} t
     * @param {'idle'|'scanning'|'done'|'skipped'} state
     */
    function buttonName(t, state, result) {
        if (state === 'scanning') return t('Hidden scanning');
        if (state !== 'done' || !result || !result.counts) return t('Hidden');
        const c = result.counts;
        if (!c.total) return t('Hidden none found');
        return t('Hidden {count} found, {suspicious} suspicious', { count: c.total + (result.capped ? '+' : ''), suspicious: c.suspicious });
    }

    /** A safe file name for the saved report: the document's name without folders or odd characters, plus "-hidden-content.md". */
    function reportFileName(documentName) {
        const base = String(documentName || 'document')
            .replace(/\.[^.]{1,10}$/, (m) => '-' + m.slice(1))
            // eslint-disable-next-line no-control-regex -- control characters are removed on purpose
            .replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '-')
            .replace(/^\.+/, '')
            .slice(0, 100);
        return (base || 'document') + '-hidden-content.md';
    }

    /** The English line under the title: counts, time and whether the list was capped. */
    function summaryText(t, result, sensitive) {
        const c = result.counts;
        const parts = [t('{suspicious} suspicious, {warning} warnings, {info} information', { suspicious: c.suspicious, warning: c.warning, info: c.info })];
        if (result.capped) parts.push(t('The list shows the first {max} findings. At least {dropped} more were not listed.', { max: result.maxFindings, dropped: result.dropped }));
        if (result.cancelled) parts.push(t('The scan was cancelled, so the list is incomplete.'));
        if (sensitive) parts.push(t('This file looks like it holds secrets.'));
        return parts.join(' ');
    }

    /** Text for the empty state: what the check covers, from the coverage the scanners reported. */
    function coveredList(result) {
        const seen = [];
        for (const entry of result.coverage || []) for (const item of entry.checked) if (!seen.includes(item)) seen.push(item);
        return seen;
    }

    return { AUTO_SCAN_MAX_BYTES, SNAPSHOT_MAX_BYTES, MODES, SEVERITY_LABEL, parseMode, autoScanDecision, groupFindings, badge, buttonName, reportFileName, summaryText, coveredList };
});
