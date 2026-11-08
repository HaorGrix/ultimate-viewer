import { inflateRawSync } from 'node:zlib';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { type XNode, decodeXmlBytes, findAll, parseXml } from '../xml';
import { htmlToText } from './html';
import type { Extractor } from './types';

const MAX_DIAGRAM_BYTES = 16 * 1024 * 1024;

function inflateDiagram(data: string): string {
    try {
        const raw = Buffer.from(data.trim(), 'base64');
        const xml = inflateRawSync(raw, { maxOutputLength: MAX_DIAGRAM_BYTES }).toString('utf8');
        return decodeURIComponent(xml);
    } catch (e) {
        if (e instanceof RangeError || (e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new ExtractFault('too-large', 'A compressed diagram inflates beyond the size limit.');
        throw new ExtractFault('corrupt', 'A compressed diagram could not be decoded.');
    }
}

function label(cell: XNode): string {
    const v = cell.attrs.value ?? cell.attrs.label ?? '';
    return /<[a-z][\s\S]*>|&[#a-z0-9]+;/i.test(v) ? htmlToText(v, 2000).text : v.trim();
}

function modelOf(ctx: Ctx, diagram: XNode): XNode | undefined {
    const direct = findAll(diagram, 'mxGraphModel', 1)[0];
    if (direct) return direct;
    const packed = diagram.text.trim();
    if (!packed) return undefined;
    return findAll(parseXml(inflateDiagram(packed), { maxDepth: ctx.limits.maxDepth, maxNodes: 1_000_000 }), 'mxGraphModel', 1)[0];
}

async function run(ctx: Ctx, describeOnly: boolean): Promise<void> {
    const root = parseXml(decodeXmlBytes(ctx.bytes), { maxDepth: ctx.limits.maxDepth, maxNodes: 2_000_000 });
    let diagrams = findAll(root, 'diagram', 500);
    if (diagrams.length === 0 && findAll(root, 'mxGraphModel', 1).length) diagrams = [findAll(root, 'mxGraphModel', 1)[0]];
    if (diagrams.length === 0) throw new ExtractFault('corrupt', 'The file contains no draw.io diagram.');
    ctx.structure.pages = diagrams.length;
    ctx.meta('diagrams', diagrams.length);
    ctx.cover('shape and connector labels', 'yes');
    ctx.cover('connections', 'yes');
    ctx.cover('geometry and styling', 'no');
    if (describeOnly) return;
    for (let i = 0; i < diagrams.length; i++) {
        ctx.check();
        const d = diagrams[i];
        const model = d.name === 'mxGraphModel' ? d : modelOf(ctx, d);
        ctx.sink.line(`=== Diagram ${i + 1}: ${d.attrs.name ?? 'untitled'} ===`);
        if (!model) { ctx.sink.line('(empty)'); continue; }
        const cells = [...findAll(model, 'mxCell', 100000), ...findAll(model, 'UserObject', 100000), ...findAll(model, 'object', 100000)];
        const byId = new Map<string, string>();
        for (const c of cells) {
            const holder = c.name === 'mxCell' ? c : c.children.find((x) => x.name === 'mxCell');
            const id = c.attrs.id ?? holder?.attrs.id;
            if (id) byId.set(id, label(c));
        }
        for (const c of cells) {
            if (ctx.sink.full) break;
            const mx = c.name === 'mxCell' ? c : (c.children.find((x) => x.name === 'mxCell') ?? c);
            const l = label(c);
            if (mx.attrs.edge === '1' && mx.attrs.source && mx.attrs.target) ctx.sink.line(`${byId.get(mx.attrs.source) || mx.attrs.source} -> ${byId.get(mx.attrs.target) || mx.attrs.target}${l ? ` : ${l}` : ''}`);
            else if (l && mx.attrs.vertex === '1') ctx.sink.line(l);
        }
        ctx.sink.line();
    }
}

export const drawioExtractor: Extractor = {
    describe: (ctx) => run(ctx, true),
    read: (ctx) => run(ctx, false),
};
