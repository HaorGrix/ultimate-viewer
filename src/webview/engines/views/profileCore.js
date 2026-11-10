/* Readers for V8 profile files: .cpuprofile (CPU samples), .heapprofile (sampling heap profile) and .heapsnapshot (full
 * heap graph). Each reduces the JSON to a short table: top functions by own time or own bytes, or top objects by retained
 * size. Retained size comes from a dominator tree over the heap graph and is only computed within the node, edge and time
 * caps below; past them the table says that it shows own size only. The file is hostile input: size caps, no recursion
 * (explicit stacks), every field checked. Loaded as a classic script (window.UVProfileCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVProfileCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Text longer than this is not parsed (JSON.parse needs several times the text size in memory). */
    const MAX_JSON_CHARS = 200000000;
    const MAX_PROFILE_NODES = 2000000;
    const MAX_SAMPLES = 5000000;
    const MAX_HEAP_NODES = 1500000;
    const MAX_HEAP_EDGES = 8000000;
    const DOMINATOR_BUDGET_MS = 8000;
    const TOP = 200;
    const NAME_CHARS = 160;

    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    const clip = (s) => (s.length > NAME_CHARS ? s.slice(0, NAME_CHARS) + '...' : s);

    function frameInfo(callFrame) {
        const f = callFrame && typeof callFrame === 'object' ? callFrame : {};
        const name = typeof f.functionName === 'string' && f.functionName ? f.functionName : '(anonymous)';
        const url = typeof f.url === 'string' ? f.url : '';
        const line = num(f.lineNumber) + 1;
        const column = num(f.columnNumber) + 1;
        return { name: clip(name), url: clip(url), line, column, key: name + '\u0000' + url + '\u0000' + line + ':' + column };
    }

    /**
     * Walks a tree given as nodes with child lists, with no recursion. `own(node)` is the node's own amount. Returns one row
     * per function with its own amount and its inclusive amount (a function that calls itself counts once, at the outermost call).
     */
    function aggregateTree(rootNodes, childrenOf, frameOf, own) {
        const rows = new Map();
        const active = new Map();
        const subtree = new Map();
        const stack = rootNodes.map((node) => ({ node, exit: false, info: null }));
        let visited = 0;
        while (stack.length) {
            const item = stack.pop();
            if (item.exit) {
                const kids = childrenOf(item.node);
                let sum = subtree.get(item.node) || 0;
                for (const child of kids) sum += subtree.get(child) || 0;
                subtree.set(item.node, sum);
                const left = active.get(item.info.key) - 1;
                active.set(item.info.key, left);
                if (left === 0) rows.get(item.info.key).total += sum;
                continue;
            }
            if (++visited > MAX_PROFILE_NODES) break;
            const info = frameOf(item.node);
            let row = rows.get(info.key);
            if (!row) { row = { name: info.name, url: info.url, line: info.line, column: info.column, own: 0, total: 0, calls: 0 }; rows.set(info.key, row); }
            const amount = own(item.node);
            row.own += amount;
            row.calls++;
            subtree.set(item.node, amount);
            active.set(info.key, (active.get(info.key) || 0) + 1);
            stack.push({ node: item.node, exit: true, info });
            for (const child of childrenOf(item.node)) stack.push({ node: child, exit: false, info: null });
        }
        return [...rows.values()];
    }

    function readCpuProfile(data) {
        if (!Array.isArray(data.nodes)) throw new Error('This is not a .cpuprofile: it has no "nodes" list.');
        const nodes = data.nodes.slice(0, MAX_PROFILE_NODES).filter((n) => n && typeof n === 'object');
        const byId = new Map(nodes.map((n) => [n.id, n]));
        const hits = new Map();
        const samples = Array.isArray(data.samples) ? data.samples.slice(0, MAX_SAMPLES) : [];
        const deltas = Array.isArray(data.timeDeltas) ? data.timeDeltas : [];
        const time = new Map();
        let sampleTime = 0;
        samples.forEach((id, i) => {
            const delta = Math.max(0, num(deltas[i + 1] !== undefined ? deltas[i + 1] : deltas[i]));
            hits.set(id, (hits.get(id) || 0) + 1);
            time.set(id, (time.get(id) || 0) + delta);
            sampleTime += delta;
        });
        const hasSamples = samples.length > 0;
        const hitTotal = nodes.reduce((a, n) => a + num(n.hitCount), 0);
        const own = (n) => (hasSamples ? (time.get(n.id) || 0) / 1000 : num(n.hitCount));
        const children = (n) => (Array.isArray(n.children) ? n.children.map((id) => byId.get(id)).filter(Boolean) : []);
        const referenced = new Set(nodes.flatMap((n) => (Array.isArray(n.children) ? n.children : [])));
        const roots = nodes.filter((n) => !referenced.has(n.id));
        const rows = aggregateTree(roots, children, (n) => frameInfo(n.callFrame), own);
        const totalOwn = rows.reduce((a, r) => a + r.own, 0) || 1;
        rows.sort((a, b) => b.own - a.own || b.total - a.total);
        return {
            kind: 'cpu',
            unit: hasSamples ? 'ms' : 'hits',
            nodeCount: nodes.length,
            sampleCount: hasSamples ? samples.length : hitTotal,
            durationMs: hasSamples ? sampleTime / 1000 : Math.max(0, (num(data.endTime) - num(data.startTime)) / 1000),
            total: totalOwn,
            functions: rows.slice(0, TOP),
            functionCount: rows.length,
        };
    }

    function readHeapProfile(data) {
        const head = data.head && typeof data.head === 'object' ? data.head : null;
        if (!head) throw new Error('This is not a .heapprofile: it has no "head" node.');
        const rows = aggregateTree([head], (n) => (Array.isArray(n.children) ? n.children.filter((c) => c && typeof c === 'object') : []), (n) => frameInfo(n.callFrame), (n) => num(n.selfSize));
        const total = rows.reduce((a, r) => a + r.own, 0) || 1;
        rows.sort((a, b) => b.own - a.own || b.total - a.total);
        return { kind: 'heap', unit: 'bytes', nodeCount: rows.reduce((a, r) => a + r.calls, 0), sampleCount: Array.isArray(data.samples) ? data.samples.length : 0, total, functions: rows.slice(0, TOP), functionCount: rows.length };
    }

    /** Immediate dominators of a graph in CSR form (Cooper, Harvey and Kennedy). Returns null when the time budget runs out. */
    function dominators(count, edgeStart, edgeTo, deadline) {
        const order = new Int32Array(count);
        const rank = new Int32Array(count).fill(-1);
        const seen = new Uint8Array(count);
        const cursor = new Int32Array(count);
        const stack = new Int32Array(count);
        let top = 0;
        let postCount = 0;
        stack[top++] = 0;
        seen[0] = 1;
        while (top > 0) {
            const v = stack[top - 1];
            if (cursor[v] < edgeStart[v + 1] - edgeStart[v]) {
                const w = edgeTo[edgeStart[v] + cursor[v]++];
                if (!seen[w]) { seen[w] = 1; stack[top++] = w; }
            } else {
                order[postCount++] = v;
                top--;
            }
            if ((postCount & 0xffff) === 0 && Date.now() > deadline) return null;
        }
        for (let i = 0; i < postCount; i++) rank[order[i]] = i;
        // Predecessors of reachable nodes, in CSR form.
        const predCount = new Int32Array(count + 1);
        for (let i = 0; i < postCount; i++) {
            const v = order[i];
            for (let e = edgeStart[v]; e < edgeStart[v + 1]; e++) predCount[edgeTo[e] + 1]++;
        }
        for (let i = 0; i < count; i++) predCount[i + 1] += predCount[i];
        const fill = predCount.slice(0, count);
        const preds = new Int32Array(predCount[count]);
        for (let i = 0; i < postCount; i++) {
            const v = order[i];
            for (let e = edgeStart[v]; e < edgeStart[v + 1]; e++) preds[fill[edgeTo[e]]++] = v;
        }
        const idom = new Int32Array(count).fill(-1);
        idom[0] = 0;
        const intersect = (a, b) => {
            let x = a;
            let y = b;
            while (x !== y) {
                while (rank[x] < rank[y]) x = idom[x];
                while (rank[y] < rank[x]) y = idom[y];
            }
            return x;
        };
        let changed = true;
        let rounds = 0;
        while (changed) {
            changed = false;
            if (++rounds > 64 || Date.now() > deadline) return null;
            for (let i = postCount - 2; i >= 0; i--) {
                const v = order[i];
                let candidate = -1;
                for (let p = predCount[v]; p < predCount[v + 1]; p++) {
                    const u = preds[p];
                    if (idom[u] < 0) continue;
                    candidate = candidate < 0 ? u : intersect(u, candidate);
                }
                if (candidate >= 0 && idom[v] !== candidate) { idom[v] = candidate; changed = true; }
            }
        }
        return { idom, order, postCount };
    }

    function readHeapSnapshot(data) {
        const meta = data.snapshot && data.snapshot.meta;
        if (!meta || !Array.isArray(meta.node_fields) || !Array.isArray(data.nodes) || !Array.isArray(data.edges) || !Array.isArray(data.strings)) {
            throw new Error('This is not a .heapsnapshot: the snapshot description, nodes, edges or strings are missing.');
        }
        const nf = meta.node_fields;
        const ef = Array.isArray(meta.edge_fields) ? meta.edge_fields : [];
        const stride = nf.length;
        const edgeStride = ef.length;
        const at = (name) => nf.indexOf(name);
        const iType = at('type');
        const iName = at('name');
        const iId = at('id');
        const iSelf = at('self_size');
        const iEdges = at('edge_count');
        if (stride === 0 || edgeStride === 0 || [iType, iName, iSelf, iEdges].some((i) => i < 0)) throw new Error('The snapshot layout is missing fields that are needed to read it.');
        const eType = ef.indexOf('type');
        const eTo = ef.indexOf('to_node');
        if (eType < 0 || eTo < 0) throw new Error('The snapshot edge layout is missing fields that are needed to read it.');
        const nodeTypes = Array.isArray(meta.node_types) && Array.isArray(meta.node_types[0]) ? meta.node_types[0] : [];
        const edgeTypes = Array.isArray(meta.edge_types) && Array.isArray(meta.edge_types[0]) ? meta.edge_types[0] : [];
        const count = Math.floor(data.nodes.length / stride);
        const edgeTotal = Math.floor(data.edges.length / edgeStride);
        const strings = data.strings;
        const nodes = data.nodes;
        const self = new Float64Array(count);
        let totalSelf = 0;
        for (let i = 0; i < count; i++) { self[i] = num(nodes[i * stride + iSelf]); totalSelf += self[i]; }
        const nodeName = (i) => {
            const s = strings[num(nodes[i * stride + iName])];
            return typeof s === 'string' ? clip(s.replace(/\s+/g, ' ')) : '';
        };
        const typeName = (i) => nodeTypes[num(nodes[i * stride + iType])] || '';
        const result = { kind: 'snapshot', nodeCount: count, edgeCount: edgeTotal, totalSelf, retained: false, note: '', topObjects: [], byConstructor: [] };

        let retained = self;
        if (count > MAX_HEAP_NODES || edgeTotal > MAX_HEAP_EDGES) {
            result.note = 'The snapshot is too large to compute retained sizes in the page; own size is shown instead.';
        } else {
            // Essential edges only: weak and shortcut edges do not keep an object alive.
            const weak = edgeTypes.indexOf('weak');
            const shortcut = edgeTypes.indexOf('shortcut');
            const edgeStart = new Int32Array(count + 1);
            const edgeTo = new Int32Array(edgeTotal);
            let kept = 0;
            let cursor = 0;
            for (let i = 0; i < count; i++) {
                edgeStart[i] = kept;
                const n = num(nodes[i * stride + iEdges]);
                for (let k = 0; k < n && cursor < edgeTotal; k++, cursor++) {
                    const type = num(data.edges[cursor * edgeStride + eType]);
                    const to = Math.floor(num(data.edges[cursor * edgeStride + eTo]) / stride);
                    if (type === weak || type === shortcut || to < 0 || to >= count) continue;
                    edgeTo[kept++] = to;
                }
            }
            edgeStart[count] = kept;
            const doms = dominators(count, edgeStart, edgeTo.subarray(0, kept), Date.now() + DOMINATOR_BUDGET_MS);
            if (doms) {
                retained = Float64Array.from(self);
                for (let i = 0; i < doms.postCount - 1; i++) {
                    const v = doms.order[i];
                    retained[doms.idom[v]] += retained[v];
                }
                result.retained = true;
            } else {
                result.note = 'Retained sizes could not be computed within the time limit; own size is shown instead.';
            }
        }

        const best = [];
        for (let i = 1; i < count; i++) {
            const value = retained[i];
            if (best.length === TOP && value <= best[best.length - 1].value) continue;
            let pos = best.length;
            while (pos > 0 && best[pos - 1].value < value) pos--;
            best.splice(pos, 0, { index: i, value });
            if (best.length > TOP) best.pop();
        }
        result.topObjects = best.map(({ index, value }) => ({
            name: nodeName(index) || '(' + typeName(index) + ')',
            type: typeName(index),
            id: iId >= 0 ? num(nodes[index * stride + iId]) : 0,
            selfSize: self[index],
            retainedSize: value,
        }));
        const groups = new Map();
        for (let i = 1; i < count; i++) {
            const type = typeName(i);
            const label = type === 'object' || type === 'native' ? nodeName(i) || '(' + type + ')' : '(' + type + ')';
            const g = groups.get(label) || { name: label, count: 0, selfSize: 0 };
            g.count++;
            g.selfSize += self[i];
            groups.set(label, g);
        }
        result.byConstructor = [...groups.values()].sort((a, b) => b.selfSize - a.selfSize).slice(0, TOP);
        return result;
    }

    const READERS = { cpuprofile: readCpuProfile, heapprofile: readHeapProfile, heapsnapshot: readHeapSnapshot };

    /** @returns {object} a summary with `kind` ('cpu', 'heap' or 'snapshot'), or { error } with a plain sentence. */
    function parseProfile(ext, text) {
        const reader = READERS[ext];
        if (!reader) return { error: 'This profile format is not supported.' };
        if (text.length > MAX_JSON_CHARS) return { error: 'The file is too large to read in the page (more than ' + Math.round(MAX_JSON_CHARS / 1000000) + ' MB of text).' };
        let data;
        try {
            data = JSON.parse(text);
        } catch (err) {
            return { error: 'The file is not valid JSON: ' + (err instanceof Error ? err.message : String(err)) };
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'The file does not hold a profile object.' };
        try {
            return reader(data);
        } catch (err) {
            return { error: err instanceof Error ? err.message : String(err) };
        }
    }

    return { MAX_JSON_CHARS, MAX_HEAP_NODES, MAX_HEAP_EDGES, TOP, parseProfile, dominators };
});
