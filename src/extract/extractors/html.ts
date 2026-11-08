const ENTITIES: Record<string, string> = {
    nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", copy: '©', reg: '®', mdash: '—', ndash: '–', hellip: '…',
    laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', trade: '™', euro: '€',
};

export function decodeHtmlEntities(s: string): string {
    return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z]{2,8});/g, (m, body: string) => {
        if (body[0] === '#') {
            const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '�';
            return String.fromCodePoint(code);
        }
        return ENTITIES[body] ?? m;
    });
}

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed']);
const SOFT_BREAK = new Set(['tr', 'li', 'dt', 'dd', 'br', 'hr']);
const HARD_BREAK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'nav', 'main', 'aside', 'ul', 'ol', 'table', 'blockquote', 'pre', 'form', 'figure', 'figcaption', 'dl', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

export interface HtmlResult {
    text: string;
    title: string;
    hiddenSkipped: number;
    scriptsSkipped: number;
}

function attr(tagBody: string, name: string): string | undefined {
    const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tagBody);
    return m ? decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? '') : undefined;
}

/**
 * Converts HTML to plain text with light Markdown (headings, list items, links, table rows). It is a tokenizer, not a
 * DOM: scripts, styles, templates and frames are dropped unread, elements marked hidden are dropped and counted, and
 * nothing is ever fetched or executed.
 */
export function htmlToText(html: string, maxChars: number): HtmlResult {
    const out: string[] = [];
    let chars = 0;
    let title = '';
    let hiddenSkipped = 0;
    let scriptsSkipped = 0;
    let skipTag = '';
    let skipDepth = 0;
    let inTitle = false;
    let inPre = false;
    let linkHref: string | undefined;
    const lists: { ordered: boolean; n: number }[] = [];
    let tail = '';
    const push = (s: string): void => {
        if (chars >= maxChars || s === '') return;
        out.push(s);
        chars += s.length;
        tail = (tail + s).slice(-2);
    };
    /** Makes the output end with `n` line breaks, never more. */
    const breakLine = (n: number): void => {
        if (chars === 0) return;
        let have = 0;
        for (let k = tail.length - 1; k >= 0 && tail[k] === '\n'; k--) have++;
        if (have < n) push('\n'.repeat(n - have));
    };
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null && chars < maxChars) {
        const tok = m[0];
        if (m[2] === undefined) {
            if (tok.startsWith('<!--') || tok.startsWith('<!') || tok.startsWith('<?') || skipDepth > 0 || tok === '<') continue;
            if (inTitle) { title += decodeHtmlEntities(tok); continue; }
            push(inPre ? decodeHtmlEntities(tok) : decodeHtmlEntities(tok).replace(/\s+/g, ' '));
            continue;
        }
        const closing = m[1] === '/';
        const tag = m[2].toLowerCase();
        const body = m[3] ?? '';
        if (skipDepth > 0) {
            if (tag === skipTag) skipDepth += closing ? -1 : body.endsWith('/') || VOID.has(tag) ? 0 : 1;
            continue;
        }
        if (!closing) {
            const hidden = /\shidden(\s|=|$)/i.test(body) || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(body, 'style') ?? '');
            if (SKIP.has(tag)) { scriptsSkipped++; skipTag = tag; skipDepth = body.endsWith('/') ? 0 : 1; continue; }
            if (hidden && !VOID.has(tag)) { hiddenSkipped++; skipTag = tag; skipDepth = 1; continue; }
        }
        if (tag === 'title') { inTitle = !closing; continue; }
        if (tag === 'head') continue;
        if (HARD_BREAK.has(tag)) breakLine(2);
        else if (SOFT_BREAK.has(tag)) breakLine(1);
        if (tag === 'pre') inPre = !closing;
        if (/^h[1-6]$/.test(tag) && !closing) push(`${'#'.repeat(Number(tag[1]))} `);
        if (tag === 'ul' || tag === 'ol') { if (closing) lists.pop(); else lists.push({ ordered: tag === 'ol', n: 0 }); }
        if (tag === 'li' && !closing) {
            const l = lists[lists.length - 1];
            if (l) l.n++;
            push(`${'  '.repeat(Math.max(0, lists.length - 1))}${l?.ordered ? `${l.n}. ` : '- '}`);
        }
        if ((tag === 'td' || tag === 'th') && !closing) push('| ');
        if (tag === 'a') {
            if (!closing) linkHref = attr(body, 'href');
            else if (linkHref && /^(https?:|mailto:)/i.test(linkHref)) { push(` (${linkHref})`); linkHref = undefined; } else linkHref = undefined;
        }
        if (tag === 'img' && !closing) {
            const alt = attr(body, 'alt');
            if (alt) push(`[image: ${alt}]`);
        }
    }
    return { text: out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), title: title.trim(), hiddenSkipped, scriptsSkipped };
}
