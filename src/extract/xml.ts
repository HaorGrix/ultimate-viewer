import { ExtractFault } from './errors';

export interface XNode {
    name: string;
    attrs: Record<string, string>;
    children: XNode[];
    /** Text directly inside this element (character data and CDATA), in document order with child text not included. */
    text: string;
    /** Interleaved text and element children in document order. */
    content: (string | XNode)[];
}

export interface XmlLimits {
    maxDepth: number;
    maxNodes: number;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
    if (!s.includes('&')) return s;
    return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z]{2,4});/g, (m, body: string) => {
        if (body[0] === '#') {
            const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '�';
            return String.fromCodePoint(code);
        }
        return NAMED[body] ?? m;
    });
}

function local(name: string): string {
    const i = name.indexOf(':');
    return i < 0 ? name : name.slice(i + 1);
}

/**
 * A small, non-validating XML reader for hostile input. It is iterative (depth limit, node limit), refuses DOCTYPE
 * declarations that define entities, expands only the five predefined and numeric entities, and never resolves
 * external resources. Element and attribute names are stored without their namespace prefix; the qualified attribute
 * name is also kept when it differs (e.g. "r:id" and "id").
 */
export function parseXml(source: string, limits: XmlLimits): XNode {
    if (/<!ENTITY/i.test(source)) throw new ExtractFault('corrupt', 'The XML declares entities, which are refused (entity expansion attack).');
    const root: XNode = { name: '#root', attrs: {}, children: [], text: '', content: [] };
    const stack: XNode[] = [root];
    let i = 0;
    let nodes = 0;
    const n = source.length;
    while (i < n) {
        const lt = source.indexOf('<', i);
        if (lt < 0) { appendText(stack[stack.length - 1], source.slice(i)); break; }
        if (lt > i) appendText(stack[stack.length - 1], source.slice(i, lt));
        if (source.startsWith('<!--', lt)) {
            const end = source.indexOf('-->', lt + 4);
            if (end < 0) throw new ExtractFault('corrupt', 'Unterminated XML comment.');
            i = end + 3;
        } else if (source.startsWith('<![CDATA[', lt)) {
            const end = source.indexOf(']]>', lt + 9);
            if (end < 0) throw new ExtractFault('corrupt', 'Unterminated CDATA section.');
            appendRaw(stack[stack.length - 1], source.slice(lt + 9, end));
            i = end + 3;
        } else if (source.startsWith('<?', lt)) {
            const end = source.indexOf('?>', lt + 2);
            if (end < 0) throw new ExtractFault('corrupt', 'Unterminated XML declaration.');
            i = end + 2;
        } else if (source.startsWith('<!', lt)) {
            let depth = 0;
            let j = lt;
            for (; j < n; j++) {
                const c = source[j];
                if (c === '[') depth++;
                else if (c === ']') depth--;
                else if (c === '>' && depth <= 0) break;
            }
            if (j >= n) throw new ExtractFault('corrupt', 'Unterminated XML declaration.');
            i = j + 1;
        } else if (source[lt + 1] === '/') {
            const end = source.indexOf('>', lt + 2);
            if (end < 0) throw new ExtractFault('corrupt', 'Unterminated closing tag.');
            if (stack.length > 1) stack.pop();
            i = end + 1;
        } else {
            let j = lt + 1;
            let quote = '';
            for (; j < n; j++) {
                const c = source[j];
                if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c;
                else if (c === '>') break;
            }
            if (j >= n) throw new ExtractFault('corrupt', 'Unterminated XML tag.');
            let tag = source.slice(lt + 1, j);
            const selfClosing = tag.endsWith('/');
            if (selfClosing) tag = tag.slice(0, -1);
            const m = /^([^\s/>]+)/.exec(tag);
            if (!m) throw new ExtractFault('corrupt', 'An XML tag has no name.');
            if (++nodes > limits.maxNodes) throw new ExtractFault('too-large', `The XML has more than ${limits.maxNodes} elements.`);
            const node: XNode = { name: local(m[1]), attrs: parseAttrs(tag.slice(m[1].length)), children: [], text: '', content: [] };
            const parent = stack[stack.length - 1];
            parent.children.push(node);
            parent.content.push(node);
            if (!selfClosing) {
                if (stack.length > limits.maxDepth) throw new ExtractFault('too-large', `The XML is nested deeper than ${limits.maxDepth} levels.`);
                stack.push(node);
            }
            i = j + 1;
        }
    }
    return root;
}

function appendText(node: XNode, raw: string): void {
    appendRaw(node, decodeEntities(raw));
}

function appendRaw(node: XNode, text: string): void {
    if (text === '') return;
    node.text += text;
    const last = node.content[node.content.length - 1];
    if (typeof last === 'string') node.content[node.content.length - 1] = last + text;
    else node.content.push(text);
}

function parseAttrs(s: string): Record<string, string> {
    const out: Record<string, string> = {};
    const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let m: RegExpExecArray | null;
    let count = 0;
    while ((m = re.exec(s)) !== null && count++ < 200) {
        const value = decodeEntities(m[3] ?? m[4] ?? '');
        out[m[1]] = value;
        const short = local(m[1]);
        if (!(short in out)) out[short] = value;
    }
    return out;
}

/** First descendant (document order, depth-first, iterative) with this local name. */
export function findFirst(node: XNode, name: string): XNode | undefined {
    const stack: XNode[] = [node];
    while (stack.length) {
        const cur = stack.pop() as XNode;
        if (cur !== node && cur.name === name) return cur;
        for (let k = cur.children.length - 1; k >= 0; k--) stack.push(cur.children[k]);
    }
    return undefined;
}

/** All descendants with this local name, in document order. */
export function findAll(node: XNode, name: string, max = 1_000_000): XNode[] {
    const out: XNode[] = [];
    const stack: XNode[] = [node];
    while (stack.length && out.length < max) {
        const cur = stack.pop() as XNode;
        if (cur !== node && cur.name === name) out.push(cur);
        for (let k = cur.children.length - 1; k >= 0; k--) stack.push(cur.children[k]);
    }
    return out;
}

export function child(node: XNode, name: string): XNode | undefined {
    return node.children.find((c) => c.name === name);
}

/** All text below a node, joined, iterative. */
export function textOf(node: XNode): string {
    const parts: string[] = [];
    const stack: (string | XNode)[] = [node];
    while (stack.length) {
        const cur = stack.pop() as string | XNode;
        if (typeof cur === 'string') { parts.push(cur); continue; }
        for (let k = cur.content.length - 1; k >= 0; k--) stack.push(cur.content[k]);
    }
    return parts.join('');
}

export function decodeXmlBytes(bytes: Uint8Array): string {
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    const text = new TextDecoder('utf-8').decode(bytes);
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
