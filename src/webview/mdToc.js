/* Markdown extras that need no rendering libraries: the table-of-contents sidebar and the YAML front matter parser.
 * Loaded in the webview as a classic script (window.UVMarkdownToc) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(() => require('./md.js'), () => require('./i18n.js'));
    } else {
        root.UVMarkdownToc = factory(() => root.UVMarkdown, () => root.UVI18n);
    }
})(typeof self !== 'undefined' ? self : this, function (markdown, i18n) {
    'use strict';

    const FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
    const KEY_LINE = /^([A-Za-z0-9_][\w .-]*?)[ \t]*:(?:[ \t]+(.*))?$/;
    const LIST_ITEM = /^[ \t]+-[ \t]+(.*)$/;
    const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
    const WIDE_LAYOUT = '(min-width: 900px)';
    const COLLAPSED_KEY = 'uv.markdown.outlineCollapsed';

    /** Removes one pair of matching quotes around a scalar. */
    function unquote(value) {
        const text = value.trim();
        const quote = text[0];
        if ((quote === '"' || quote === "'") && text.length > 1 && text[text.length - 1] === quote) return text.slice(1, -1);
        return text;
    }

    /** Splits "[a, b, 'c d']" into its items. */
    function parseInlineList(text) {
        const inner = text.trim().slice(1, -1).trim();
        return inner ? inner.split(',').map(unquote) : [];
    }

    /**
     * Parses a leading YAML front matter block without evaluating anything. Understands flat `key: value`
     * pairs, inline lists (`[a, b]`) and block lists (`- item`). Any other line makes the block count as
     * ordinary Markdown, so a document that merely starts with a horizontal rule is left alone.
     * @param {string} source the whole Markdown document
     * @returns {{ data: Object<string, string | string[]> | null, body: string }} the parsed keys and the text after the block
     */
    function parseFrontMatter(source) {
        const match = FRONT_MATTER.exec(source);
        if (!match) return { data: null, body: source };
        const data = {};
        let listKey = null;
        for (const line of match[1].split(/\r?\n/)) {
            if (!line.trim() || line.trim().startsWith('#')) continue;
            const item = LIST_ITEM.exec(line);
            if (item && listKey !== null) {
                data[listKey].push(unquote(item[1]));
                continue;
            }
            const pair = KEY_LINE.exec(line);
            if (!pair || RESERVED_KEYS.has(pair[1])) return { data: null, body: source };
            const key = pair[1];
            const value = (pair[2] || '').trim();
            if (value === '') {
                data[key] = [];
                listKey = key;
            } else {
                data[key] = value.startsWith('[') && value.endsWith(']') ? parseInlineList(value) : unquote(value);
                listKey = null;
            }
        }
        // A key with no value and no list items below it is an empty value, not an empty list.
        for (const key of Object.keys(data)) if (Array.isArray(data[key]) && data[key].length === 0) data[key] = '';
        return Object.keys(data).length ? { data, body: source.slice(match[0].length) } : { data: null, body: source };
    }

    /**
     * Appends `heading` to the nested list `stack` built so far. Each stack entry is a list and the heading
     * depth of its items; a deeper heading opens a child list inside the previous item.
     */
    function appendEntry(doc, stack, heading, link) {
        while (stack.length > 1 && stack[stack.length - 1].depth > heading.depth) stack.pop();
        let top = stack[stack.length - 1];
        if (top.depth === 0) top.depth = heading.depth;
        if (heading.depth > top.depth) {
            const child = doc.createElement('ul');
            top.list.lastElementChild.appendChild(child);
            top = { list: child, depth: heading.depth };
            stack.push(top);
        }
        const item = doc.createElement('li');
        item.appendChild(link);
        top.list.appendChild(item);
    }

    /**
     * Keeps the heading in view marked with aria-current on its link. A heading counts as current while it is
     * in the top 30% of the scroll area; at the very end of the document, where the last headings can never
     * reach that band, the last heading on screen is current instead.
     * @returns {(() => void) | null} a function that stops tracking, or null where IntersectionObserver is missing
     */
    function trackCurrent(doc, targets, links, scrollRoot) {
        const view = doc.defaultView;
        if (typeof view.IntersectionObserver !== 'function') return null;
        const inBand = new Set();
        const onScreen = new Set();
        const scroller = scrollRoot || doc.scrollingElement;
        let current = null;
        const update = () => {
            const atEnd = scroller.scrollHeight > scroller.clientHeight && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
            const index = atEnd
                ? targets.reduce((last, target, i) => (target && onScreen.has(target) ? i : last), -1)
                : targets.findIndex((target) => target && inBand.has(target));
            if (index === -1 || index === current) return;
            if (current !== null) links[current].removeAttribute('aria-current');
            links[index].setAttribute('aria-current', 'location');
            current = index;
        };
        const watch = (set, rootMargin) => new view.IntersectionObserver(function (entries) {
            for (const entry of entries) {
                if (entry.isIntersecting) set.add(entry.target); else set.delete(entry.target);
            }
            update();
        }, { root: scrollRoot || null, rootMargin, threshold: 0 });
        const observers = [watch(inBand, '0px 0px -70% 0px'), watch(onScreen, '0px')];
        targets.forEach((target) => { if (target) observers.forEach((observer) => observer.observe(target)); });
        const scrollTarget = scrollRoot || view;
        scrollTarget.addEventListener('scroll', update, { passive: true });
        return () => {
            observers.forEach((observer) => observer.disconnect());
            scrollTarget.removeEventListener('scroll', update);
        };
    }

    /**
     * Builds the table-of-contents sidebar. It is a <details> element: on wide windows (900px and up) it is
     * forced open and its summary is hidden by mdrich.css; on narrow windows it collapses behind its summary.
     * @param {Document} doc
     * @param {{ id: string, text: string, depth: number }[]} headings from the renderer
     * @param {{ container: HTMLElement, scrollRoot?: HTMLElement | null }} options `container` holds the rendered document
     * @returns {{ element: HTMLDetailsElement, destroy: () => void }}
     */
    function createToc(doc, headings, options) {
        const t = i18n().t;
        const view = doc.defaultView;
        const details = doc.createElement('details');
        details.className = 'uv-toc';
        const summary = doc.createElement('summary');
        summary.textContent = t('Table of contents');
        const nav = doc.createElement('nav');
        nav.setAttribute('aria-label', t('Table of contents'));
        const root = doc.createElement('ul');
        const stack = [{ list: root, depth: 0 }];
        const links = headings.map((heading) => {
            const link = doc.createElement('a');
            link.href = '#' + heading.id;
            link.textContent = heading.text;
            appendEntry(doc, stack, heading, link);
            return link;
        });
        nav.appendChild(root);

        const collapse = doc.createElement('button');
        collapse.type = 'button';
        collapse.className = 'uv-toc-collapse';
        const setCollapsed = (collapsed) => {
            details.classList.toggle('uv-toc-collapsed', collapsed);
            collapse.setAttribute('aria-expanded', String(!collapsed));
            collapse.textContent = collapsed ? '\u00ab' : '\u00bb ' + t('Hide outline');
            const label = collapsed ? t('Show outline') : t('Hide outline');
            collapse.setAttribute('aria-label', label);
            collapse.title = label;
        };
        let remembered;
        try { remembered = view.localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { remembered = false; }
        setCollapsed(remembered);
        collapse.addEventListener('click', function () {
            const collapsed = !details.classList.contains('uv-toc-collapsed');
            setCollapsed(collapsed);
            try { view.localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0'); } catch { /* the choice just is not remembered */ }
        });
        details.append(summary, collapse, nav);

        const findTarget = markdown().anchorIndex(options.container);
        const targets = headings.map((heading) => findTarget(heading.id));
        nav.addEventListener('click', function (event) {
            const link = event.target && event.target.closest ? event.target.closest('a') : null;
            const target = link ? targets[links.indexOf(link)] : null;
            if (!target) return;
            event.preventDefault();
            target.setAttribute('tabindex', '-1');
            target.scrollIntoView({ block: 'start' });
            target.focus({ preventScroll: true });
        });

        let layout = null;
        const sync = () => { details.open = layout.matches; };
        if (typeof view.matchMedia === 'function') {
            layout = view.matchMedia(WIDE_LAYOUT);
            sync();
            layout.addEventListener('change', sync);
        } else {
            details.open = true;
        }
        const stopTracking = trackCurrent(doc, targets, links, options.scrollRoot);
        return {
            element: details,
            destroy() {
                if (stopTracking) stopTracking();
                if (layout) layout.removeEventListener('change', sync);
            },
        };
    }

    return { parseFrontMatter, createToc };
});
