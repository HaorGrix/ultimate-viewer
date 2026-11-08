import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { describe as describeDoc, extract } from '../../src/extract';
import { fixturePath } from './helpers';

const require = createRequire(__filename);

interface Stub {
    target: Record<string, unknown>;
    key: string;
    original: unknown;
}

/** Replaces network and process-spawning entry points with throwing stubs while `run` executes, and counts the calls. */
async function withoutNetwork<T>(run: () => Promise<T>): Promise<{ result: T; calls: string[] }> {
    const calls: string[] = [];
    const stubs: Stub[] = [];
    const stub = (target: Record<string, unknown>, key: string, label: string): void => {
        if (typeof target[key] !== 'function') return;
        stubs.push({ target, key, original: target[key] });
        target[key] = (): never => { calls.push(label); throw new Error(`network or process access attempted: ${label}`); };
    };
    const http = require('node:http') as Record<string, unknown>;
    const https = require('node:https') as Record<string, unknown>;
    const http2 = require('node:http2') as Record<string, unknown>;
    const net = require('node:net') as Record<string, unknown> & { Socket: { prototype: Record<string, unknown> } };
    const tls = require('node:tls') as Record<string, unknown>;
    const dns = require('node:dns') as Record<string, unknown>;
    const dnsp = require('node:dns/promises') as Record<string, unknown>;
    const dgram = require('node:dgram') as Record<string, unknown>;
    const cp = require('node:child_process') as Record<string, unknown>;
    for (const k of ['request', 'get', 'createServer']) { stub(http, k, `http.${k}`); stub(https, k, `https.${k}`); }
    for (const k of ['connect', 'createServer', 'createSecureServer']) stub(http2, k, `http2.${k}`);
    for (const k of ['connect', 'createConnection', 'createServer']) stub(net, k, `net.${k}`);
    stub(net.Socket.prototype, 'connect', 'net.Socket.connect');
    stub(tls, 'connect', 'tls.connect');
    for (const k of ['lookup', 'resolve', 'resolve4', 'resolve6', 'resolveAny', 'reverse']) { stub(dns, k, `dns.${k}`); stub(dnsp, k, `dns.promises.${k}`); }
    stub(dgram, 'createSocket', 'dgram.createSocket');
    for (const k of ['spawn', 'exec', 'execFile', 'fork', 'execSync', 'spawnSync', 'execFileSync']) stub(cp, k, `child_process.${k}`);
    const g = globalThis as unknown as Record<string, unknown>;
    stub(g, 'fetch', 'fetch');
    stub(g, 'WebSocket', 'WebSocket');
    stub(g, 'XMLHttpRequest', 'XMLHttpRequest');
    try {
        return { result: await run(), calls };
    } finally {
        for (const s of stubs.reverse()) s.target[s.key] = s.original;
    }
}

describe('no network access', () => {
    it('the stubs are armed: a stubbed call throws and is counted', async () => {
        const { calls } = await withoutNetwork(async () => {
            expect(() => (globalThis as unknown as { fetch(u: string): void }).fetch('https://example.com')).toThrow(/attempted: fetch/);
            expect(() => (require('node:net') as { connect(): void }).connect()).toThrow(/net\.connect/);
        });
        expect(calls).toEqual(['fetch', 'net.connect']);
    });

    it.each(['report.pdf', 'form.pdf', 'hostile-js.pdf', 'report.docx', 'sales.xlsx', 'calc.ods', 'legacy.xls', 'deck.pptx', 'letter.odt', 'book.epub', 'mail.eml', 'note.rtf', 'page.html', 'project.zip', 'bundle.tgz', 'shop.sqlite', 'data.parquet', 'data.arrow', 'data.avro', 'all-outputs.ipynb', 'flow.drawio', 'sample.woff', 'photo.png', 'table.csv'])('%s extracts and describes without any network or process call', async (name) => {
        const { result, calls } = await withoutNetwork(async () => ({ full: await extract(fixturePath(name)), part: await describeDoc(fixturePath(name)) }));
        expect(result.full.ok, name).toBe(true);
        expect(result.part.ok, name).toBe(true);
        expect(calls).toEqual([]);
    });

    it('the extraction source imports no network or process module', async () => {
        const { readdirSync, readFileSync, statSync } = await import('node:fs');
        const { join } = await import('node:path');
        const files: string[] = [];
        const walk = (dir: string): void => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts')) files.push(p); } };
        walk(join(__dirname, '..', '..', 'src', 'extract'));
        const banned = /from 'node:(http|https|http2|net|tls|dns|dgram|child_process|cluster)'|require\('(http|https|net|tls|dns|child_process)'\)|\bfetch\(|XMLHttpRequest|WebSocket/;
        for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(banned);
    });
});
