/* Markdown and HTML scanner.
 *
 * Finds what a reader of the rendered page does not see: HTML comments, elements hidden by an attribute or by CSS (display:none,
 * visibility:hidden, zero font size, opacity 0, off-screen positioning), white or same-as-background text, collapsed details blocks,
 * link text that names a different host from the link target, data: and javascript: URLs, long image alt text, reference-style link
 * definitions nothing uses, and front matter. Text found in these places is run through the generic text scanners as a hidden carrier.
 *
 * Markdown is treated as Markdown plus embedded HTML. Code (fenced blocks and inline code) is masked first, because code is shown as written.
 *
 * Classic script (window.UVHiddenMarkup) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./xmlLite.js'), require('./textScan.js'));
    else root.UVHiddenMarkup = factory(root.UVHiddenCore, root.UVHiddenXml, root.UVHiddenText);
})(typeof self !== 'undefined' ? self : this, function (Core, Xml, Text) {
    'use strict';

    const PRAGMA_COMMENT = /^\s*(?:prettier-ignore|toc|tocstop|more|markdownlint[-\w ]*|lint[-\w ]*|vale\b.*|cspell:.*|eslint-.*|<!--.*|\/?ALL-CONTRIBUTORS-LIST:.*|\/?(?:BEGIN|END)\b.*|doctoc.*|\/?(?:start|end)\b.*|-->)?\s*$/i;
    const SKIP_TAGS = new Set(['script', 'style', 'template', 'head', 'title', 'meta', 'link', 'noscript', 'svg', 'defs', 'base']);
    const WHITE = /^(?:#f{3}|#f{6}|#f{8}|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*1(?:\.0*)?\s*\))$/i;

    // ---- locating -------------------------------------------------------------------------

    function placer(text) {
        const locate = Core.lineLocator(text);
        return (offset) => {
            const at = locate(Math.max(0, Math.min(text.length, offset)));
            return { where: 'Line ' + at.line, location: { line: at.line, offset } };
        };
    }

    /** The text with code replaced by blanks of the same length, so offsets and line numbers stay right. */
    function maskCode(text) {
        const chars = text.split('');
        const blank = (from, to) => { for (let k = from; k < to; k++) if (chars[k] !== '\n') chars[k] = ' '; };
        const lines = text.split('\n');
        let offset = 0;
        let fence = null;
        for (const line of lines) {
            const end = offset + line.length;
            const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
            if (fence) {
                blank(offset, end);
                if (m && m[1][0] === fence.char && m[1].length >= fence.len && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
            } else if (m) {
                fence = { char: m[1][0], len: m[1].length };
                blank(offset, end);
            }
            offset = end + 1;
        }
        let masked = chars.join('');
        masked = masked.replace(/(`+)[^`\n]{1,500}?\1/g, (whole) => ' '.repeat(whole.length));
        return masked;
    }

    // ---- style reading --------------------------------------------------------------------

    function parseStyle(value) {
        const out = {};
        if (!value) return out;
        for (const part of String(value).split(';')) {
            const at = part.indexOf(':');
            if (at < 0) continue;
            out[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).replace(/!important/i, '').trim().toLowerCase();
        }
        return out;
    }

    const pixels = (v) => {
        const m = /^(-?[\d.]+)(px|pt|em|rem|%|vw|vh)?$/.exec(v || '');
        return m ? { n: parseFloat(m[1]), unit: m[2] || 'px' } : null;
    };

    /** Why a CSS style hides the element's content from a reader, or '' when it does not. */
    function hidingReason(style) {
        if (style.display === 'none') return 'display:none';
        if (style.visibility === 'hidden' || style.visibility === 'collapse') return 'visibility:hidden';
        const size = pixels(style['font-size']);
        if (size && size.n >= 0 && ((size.unit === 'px' && size.n < 2) || (size.unit === 'pt' && size.n < 1.5) || (['em', 'rem', '%'].includes(size.unit) && size.n === 0))) return 'font size ' + style['font-size'];
        if (style.opacity !== undefined && parseFloat(style.opacity) === 0) return 'opacity:0';
        if (style['text-indent'] && /^-\d{3,}/.test(style['text-indent'])) return 'text pushed off-screen (text-indent ' + style['text-indent'] + ')';
        for (const prop of ['left', 'top', 'right', 'bottom', 'margin-left', 'margin-top']) {
            const v = pixels(style[prop]);
            if (v && v.n <= -900 && (style.position === 'absolute' || style.position === 'fixed' || prop.startsWith('margin'))) return 'positioned off-screen (' + prop + ':' + style[prop] + ')';
        }
        if (/rect\(\s*0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?\s*\)/.test(style.clip || '') || /inset\(\s*(?:50|100)%/.test(style['clip-path'] || '')) return 'clipped to nothing';
        const w = pixels(style.width);
        const h = pixels(style.height);
        const mh = pixels(style['max-height']);
        if (style.overflow === 'hidden' && ((h && h.n === 0) || (mh && mh.n === 0) || (w && w.n === 0))) return 'zero size with overflow hidden';
        return '';
    }

    const colourOf = (style) => style.color || '';
    const backgroundOf = (style) => style['background-color'] || (style.background && /^(?:#[0-9a-f]{3,8}|[a-z]+|rgba?\([^)]*\))$/.test(style.background.split(' ')[0]) ? style.background.split(' ')[0] : '');

    function sameColour(a, b) {
        if (!a || !b) return false;
        if (WHITE.test(a) && WHITE.test(b)) return true;
        return a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
    }

    // ---- HTML checks ----------------------------------------------------------------------

    function checkUrl(run, url, where, label) {
        const scheme = Core.urlScheme(url);
        if (scheme !== 'javascript' && scheme !== 'data' && scheme !== 'vbscript') return;
        // Embedded raster pictures are how many tools save images into one file; they carry no script.
        if (scheme === 'data' && /^\s*data:\s*image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon)\b/i.test(url)) return;
        const dangerous = scheme !== 'data' || /^data:\s*(?:text\/html|application\/xhtml|image\/svg)/i.test(url);
        run.add({
            severity: dangerous ? 'suspicious' : 'warning',
            category: 'dangerous-url',
            where: where.where,
            location: where.location,
            summary: scheme + ': address in ' + label,
            excerpt: url.slice(0, 300),
            detail: scheme === 'data' ? 'A data: address carries its content inside the link.' : 'A ' + scheme + ': address runs code when it is opened.',
        });
    }

    async function scanHtmlTree(tree, source, run, base, markdown) {
        const place = placer(source);
        const rows = [];
        Xml.walk(tree.root, (node) => { rows.push(node); });
        let hiddenCount = 0;
        const hiddenRoots = new Set();
        let visited = 0;
        for (const node of rows) {
            if (++visited % 2000 === 0) await run.tick();
            if (run.findings.length >= run.maxFindings) return;
            const where = place(node.start || 0);
            if (node.name === '#comment') {
                const body = node.text.trim();
                if (!body || PRAGMA_COMMENT.test(body) || (markdown && /^(?:\/?(?:more|toc|tocstop)|markdownlint-.*)$/i.test(body))) continue;
                const long = body.length >= 80;
                run.add({
                    severity: long ? 'warning' : 'info',
                    category: 'comment',
                    where: where.where,
                    location: where.location,
                    summary: 'HTML comment (' + Core.plural(body.length, 'character') + ', not shown when the page is displayed)',
                    excerpt: body,
                });
                await Text.scanText(body, run, { where: where.where, location: where.location, hidden: true, label: 'in an HTML comment' });
                continue;
            }
            if (node.name === '#root' || SKIP_TAGS.has(node.name)) continue;
            // Hidden by this element, its ancestors, or both.
            const style = parseStyle(node.attrs.style);
            const reason = Object.prototype.hasOwnProperty.call(node.attrs, 'hidden') && node.attrs.hidden !== 'until-found' ? 'hidden attribute'
                : node.name === 'font' && node.attrs.size && /^[-+]?0$/.test(node.attrs.size) ? 'font size 0'
                    : hidingReason(style);
            const parentHidden = Boolean(node.parent && hiddenRoots.has(node.parent));
            if (reason || parentHidden) hiddenRoots.add(node);
            if (parentHidden) continue;
            if (reason) {
                const content = Xml.textOf(node, ['script', 'style']).replace(/\s+/g, ' ').trim();
                if (content) {
                    hiddenCount++;
                    run.add({
                        severity: 'warning',
                        category: 'hidden-element',
                        where: where.where,
                        location: where.location,
                        summary: '<' + node.name + '> element is hidden by ' + reason + ' but holds ' + Core.plural(content.length, 'character') + ' of text',
                        excerpt: content,
                    });
                    await Text.scanText(content, run, { where: where.where, location: where.location, hidden: true, label: 'in a hidden element' });
                }
                continue;
            }
            // White or same-as-background text.
            const colour = colourOf(style) || (node.name === 'font' && node.attrs.color ? node.attrs.color.toLowerCase() : '');
            if (colour) {
                let bg = backgroundOf(style) || (node.attrs.bgcolor ? node.attrs.bgcolor.toLowerCase() : '');
                for (let p = node.parent; !bg && p; p = p.parent) bg = backgroundOf(parseStyle(p.attrs && p.attrs.style)) || (p.attrs && p.attrs.bgcolor ? p.attrs.bgcolor.toLowerCase() : '');
                const content = (node.text || '').replace(/\s+/g, ' ').trim() || Xml.textOf(node, ['script', 'style']).replace(/\s+/g, ' ').trim();
                const white = WHITE.test(colour);
                if (content && ((white && (!bg || WHITE.test(bg))) || sameColour(colour, bg))) {
                    run.add({
                        severity: 'warning',
                        category: 'hidden-text',
                        where: where.where,
                        location: where.location,
                        summary: bg ? 'Text has the same colour as its background' : 'White text with no dark background set; it is invisible on a white page',
                        excerpt: content,
                        detail: bg ? undefined : 'The page background is not set in this file, so a dark theme may show the text.',
                    });
                    await Text.scanText(content, run, { where: where.where, location: where.location, hidden: true, label: 'in same-colour text' });
                }
            }
            if (node.name === 'details' && !Object.prototype.hasOwnProperty.call(node.attrs, 'open')) {
                const content = Xml.textOf(node).replace(/\s+/g, ' ').trim();
                if (content) {
                    run.add({
                        severity: 'info',
                        category: 'collapsed',
                        where: where.where,
                        location: where.location,
                        summary: 'Collapsed <details> block (' + Core.plural(content.length, 'character') + ', shown only when opened)',
                        excerpt: content,
                    });
                    await Text.scanText(content, run, { where: where.where, location: where.location, hidden: true, label: 'in a collapsed block' });
                }
            }
            if (node.name === 'a' && node.attrs.href !== undefined) {
                checkUrl(run, node.attrs.href, where, 'a link');
                const mismatch = Core.linkMismatch(Xml.textOf(node), node.attrs.href);
                if (mismatch) {
                    run.add({
                        severity: 'warning',
                        category: 'link-mismatch',
                        where: where.where,
                        location: where.location,
                        summary: 'Link text shows ' + mismatch.shown + ' but the link goes to ' + mismatch.target,
                        excerpt: node.attrs.href,
                    });
                }
            }
            if (node.name === 'img' || node.name === 'area') {
                if (node.attrs.src !== undefined) checkUrl(run, node.attrs.src, where, 'an image');
                const alt = node.attrs.alt || '';
                const title = node.attrs.title || '';
                for (const [label, value] of [['alt text', alt], ['title', title]]) {
                    if (!value) continue;
                    const agent = Text.matchingPatterns(value).length > 0;
                    if (value.length >= 150 || agent) {
                        run.add({
                            severity: 'info',
                            category: 'alt-text',
                            where: where.where,
                            location: where.location,
                            summary: 'Image ' + label + ' of ' + Core.plural(value.length, 'character') + ' (shown only when the image does not load, or to a screen reader)',
                            excerpt: value,
                        });
                    }
                    await Text.scanText(value, run, { where: where.where, location: where.location, hidden: true, label: 'in image ' + label });
                }
            }
            for (const attr of ['src', 'data', 'action', 'formaction', 'poster']) {
                if (['a', 'img'].includes(node.name) && attr === 'src') continue;
                if (node.attrs[attr] !== undefined && node.name !== 'a') checkUrl(run, node.attrs[attr], where, '<' + node.name + '>');
            }
        }
        base.hiddenElements = hiddenCount;
    }

    // ---- Markdown checks ------------------------------------------------------------------

    async function scanFrontMatter(text, run, place) {
        const m = /^(?:\uFEFF)?(---|\+\+\+)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?:\r?\n|$)/.exec(text);
        if (!m) return 0;
        const body = m[2];
        const keys = [];
        for (const line of body.split('\n')) {
            const key = /^([A-Za-z_][\w-]*)\s*[:=]/.exec(line);
            if (key) keys.push(key[1]);
        }
        const where = place(0);
        run.add({
            severity: 'info',
            category: 'front-matter',
            where: where.where,
            location: where.location,
            summary: 'Front matter with ' + (keys.length ? 'keys: ' + keys.slice(0, 20).join(', ') : 'no recognised keys') + ' (most Markdown renderers do not show it)',
            excerpt: body,
        });
        await Text.scanText(body, run, { where: where.where, location: where.location, hidden: true, label: 'in front matter' });
        return m[0].length;
    }

    async function scanMarkdownLinks(masked, source, run, place) {
        const defs = [];
        const defRe = /^ {0,3}\[((?:[^\]\\]|\\.){1,200})\]:[ \t]*(<[^>\n]*>|\S+)(?:[ \t]+(?:"([^"\n]*)"|'([^'\n]*)'|\(([^)\n]*)\)))?[ \t]*$/gm;
        let m;
        while ((m = defRe.exec(masked))) defs.push({ label: m[1].trim().toLowerCase(), url: m[2].replace(/^<|>$/g, ''), title: m[3] || m[4] || m[5] || '', index: m.index });
        const stripped = masked.replace(defRe, (whole) => ' '.repeat(whole.length));
        const used = new Set();
        const useRe = /\[((?:[^\]\\\n]|\\.){0,300})\](?:\[((?:[^\]\\\n]|\\.){0,200})\])?/g;
        while ((m = useRe.exec(stripped))) {
            used.add((m[2] === undefined || m[2] === '' ? m[1] : m[2]).trim().toLowerCase());
        }
        for (const def of defs) {
            checkUrl(run, def.url, place(def.index), 'a link definition');
            if (used.has(def.label)) continue;
            const where = place(def.index);
            run.add({
                severity: 'info',
                category: 'unused-reference',
                where: where.where,
                location: where.location,
                summary: 'Link definition [' + Core.clip(def.label, 60) + '] is never used, so nothing on the page shows it',
                excerpt: def.url + (def.title ? ' "' + def.title + '"' : ''),
            });
            if (def.title) await Text.scanText(def.title, run, { where: where.where, location: where.location, hidden: true, label: 'in an unused link definition' });
        }
        const linkRe = /(!?)\[((?:[^\]\\\n]|\\.){0,500})\]\(\s*(<[^>\n]*>|[^\s)]{1,2000})(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?\s*\)/g;
        let count = 0;
        while ((m = linkRe.exec(masked)) && count++ < 20000) {
            if (count % 500 === 0) await run.tick();
            const where = place(m.index);
            const image = m[1] === '!';
            const url = m[3].replace(/^<|>$/g, '');
            checkUrl(run, url, where, image ? 'an image' : 'a link');
            if (image) {
                const alt = m[2];
                const title = m[4] || m[5] || '';
                for (const [label, value] of [['alt text', alt], ['title', title]]) {
                    if (!value) continue;
                    const agent = Text.matchingPatterns(value).length > 0;
                    if (value.length >= 150 || agent) {
                        run.add({
                            severity: 'info',
                            category: 'alt-text',
                            where: where.where,
                            location: where.location,
                            summary: 'Image ' + label + ' of ' + Core.plural(value.length, 'character') + ' (shown only when the image does not load, or to a screen reader)',
                            excerpt: value,
                        });
                    }
                    await Text.scanText(value, run, { where: where.where, location: where.location, hidden: true, label: 'in image ' + label });
                }
            } else {
                const mismatch = Core.linkMismatch(m[2], url);
                if (mismatch) {
                    run.add({
                        severity: 'warning',
                        category: 'link-mismatch',
                        where: where.where,
                        location: where.location,
                        summary: 'Link text shows ' + mismatch.shown + ' but the link goes to ' + mismatch.target,
                        excerpt: url,
                    });
                }
                if (m[4] || m[5]) await Text.scanText(m[4] || m[5], run, { where: where.where, location: where.location, hidden: true, label: 'in a link title' });
            }
        }
    }

    // ---- entry points ---------------------------------------------------------------------

    async function scanMarkdown(text, run) {
        run.scanner = 'markdown';
        const place = placer(text);
        const masked = maskCode(text);
        await scanFrontMatter(text, run, place);
        await scanMarkdownLinks(masked, text, run, place);
        const tree = Xml.parse(masked, { html: true });
        await scanHtmlTree(tree, masked, run, {}, true);
        await Text.scanText(text, run, { hidden: false });
        run.cover({
            checked: ['HTML comments', 'hidden elements and styles in embedded HTML', 'white or same-colour text', 'link text against link target', 'data: and javascript: addresses', 'image alt text', 'collapsed blocks', 'unused link definitions', 'front matter', 'invisible and direction characters', 'instruction-like wording'],
            notChecked: ['colours set by a style sheet or a class (only inline styles are read)', 'text hidden by scripts', 'how a particular renderer treats the file'].concat(tree.truncated ? ['the HTML was cut short because it has too many elements'] : []),
        });
    }

    async function scanHtml(text, run) {
        run.scanner = 'html';
        const tree = Xml.parse(text, { html: true });
        await scanHtmlTree(tree, text, run, {}, false);
        await Text.scanText(text, run, { hidden: false, checks: [Text.invisible, Text.tags, Text.bidi, Text.homoglyphs, Text.whitespace] });
        await Text.scanText(Xml.textOf(tree.root, ['script', 'style']), run, { hidden: false, where: 'Page text', location: {}, checks: [Text.instructions] });
        const place = placer(text);
        const metaRe = /<meta\b[^>]*\bname\s*=\s*["'](description|keywords|robots|generator)["'][^>]*>/gi;
        let m;
        let n = 0;
        while ((m = metaRe.exec(text)) && n++ < 20) {
            const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(m[0]);
            const value = content ? content[1] || content[2] || '' : '';
            if (value.length >= 150 || Text.matchingPatterns(value).length) {
                const where = place(m.index);
                run.add({ severity: 'info', category: 'metadata', where: where.where, location: where.location, summary: 'Page <meta ' + m[1].toLowerCase() + '> text that is not shown on the page', excerpt: value });
                await Text.scanText(value, run, { where: where.where, location: where.location, hidden: true, label: 'in a meta tag' });
            }
        }
        run.cover({
            checked: ['HTML comments', 'hidden attribute, display:none, visibility:hidden, zero font size, opacity 0, off-screen positioning (inline styles)', 'white or same-colour text (inline styles and colour attributes)', 'link text against link target', 'data: and javascript: addresses', 'image alt text and titles', 'collapsed details blocks', 'long meta descriptions', 'invisible and direction characters', 'instruction-like wording'],
            notChecked: ['styles from <style> blocks, style sheets and classes', 'content added by scripts', 'how a particular browser renders the page'].concat(tree.truncated ? ['the page was cut short because it has too many elements'] : []),
        });
    }

    return { scanMarkdown, scanHtml, maskCode, parseStyle, hidingReason };
});
