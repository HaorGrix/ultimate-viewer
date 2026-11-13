import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveDocumentPath } from '../../src/agent/pathPolicy';

let base: string;
let ws: string;
let outside: string;

beforeAll(() => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'uv-policy-')));
    ws = join(base, 'ws');
    outside = join(base, 'outside');
    mkdirSync(join(ws, 'docs'), { recursive: true });
    mkdirSync(outside);
    writeFileSync(join(ws, 'docs', 'a.txt'), 'hello');
    writeFileSync(join(outside, 'secret.txt'), 'secret');
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'link-out.txt'));
    symlinkSync(outside, join(ws, 'dir-link'));
    symlinkSync(join(ws, 'docs', 'a.txt'), join(ws, 'link-in.txt'));
    if (process.platform !== 'win32') execFileSync('mkfifo', [join(ws, 'pipe')]);
});

const opts = (extra: { allowOutside?: boolean } = {}) => ({ roots: [ws], ...extra });

describe('path policy', () => {
    it('accepts a workspace-relative and an absolute path inside the root', async () => {
        const rel = await resolveDocumentPath('docs/a.txt', opts());
        const abs = await resolveDocumentPath(join(ws, 'docs', 'a.txt'), opts());
        expect(rel).toMatchObject({ ok: true, inside: true, name: 'a.txt' });
        expect(abs).toMatchObject({ ok: true, inside: true });
    });

    it('follows a symlink that stays inside the root and reports the real file', async () => {
        const r = await resolveDocumentPath('link-in.txt', opts());
        expect(r).toMatchObject({ ok: true, inside: true, realPath: join(ws, 'docs', 'a.txt') });
    });

    it('refuses a symlink that leads out of the root, and a symlinked folder', async () => {
        expect(await resolveDocumentPath('link-out.txt', opts())).toMatchObject({ ok: false, code: 'outside-roots' });
        expect(await resolveDocumentPath('dir-link/secret.txt', opts())).toMatchObject({ ok: false, code: 'outside-roots' });
    });

    it('refuses relative traversal and absolute outside paths', async () => {
        expect(await resolveDocumentPath('../outside/secret.txt', opts())).toMatchObject({ ok: false, code: 'outside-roots' });
        expect(await resolveDocumentPath('docs/../../outside/secret.txt', opts())).toMatchObject({ ok: false, code: 'outside-roots' });
        expect(await resolveDocumentPath(join(outside, 'secret.txt'), opts())).toMatchObject({ ok: false, code: 'outside-roots' });
    });

    it('does not reveal whether a refused path exists', async () => {
        const present = await resolveDocumentPath(join(outside, 'secret.txt'), opts());
        const missing = await resolveDocumentPath(join(outside, 'nothing.txt'), opts());
        expect(present).toEqual(missing);
    });

    it('treats a sibling folder with the same prefix as outside', async () => {
        mkdirSync(`${ws}-evil`, { recursive: true });
        writeFileSync(join(`${ws}-evil`, 'x.txt'), 'x');
        expect(await resolveDocumentPath(join(`${ws}-evil`, 'x.txt'), opts())).toMatchObject({ ok: false, code: 'outside-roots' });
    });

    it('allows an outside path only when confirmed, and says it is outside', async () => {
        expect(await resolveDocumentPath(join(outside, 'secret.txt'), opts({ allowOutside: true }))).toMatchObject({ ok: true, inside: false });
        expect(await resolveDocumentPath('link-out.txt', opts({ allowOutside: true }))).toMatchObject({ ok: true, inside: false, realPath: join(outside, 'secret.txt') });
    });

    it('refuses NUL, empty, non-string and over-long paths', async () => {
        for (const bad of ['a\0b', '', '   ', 5, null, undefined, {}, 'x'.repeat(5000)]) {
            expect(await resolveDocumentPath(bad, opts({ allowOutside: true }))).toMatchObject({ ok: false, code: 'invalid-path' });
        }
    });

    it('refuses a folder', async () => {
        expect(await resolveDocumentPath('docs', opts())).toMatchObject({ ok: false, code: 'not-a-file' });
    });

    // Windows has no named pipes in the file tree and no /dev/null.
    it.skipIf(process.platform === 'win32')('refuses pipes and devices', async () => {
        expect(await resolveDocumentPath('pipe', opts())).toMatchObject({ ok: false, code: 'not-a-file' });
        expect(await resolveDocumentPath('/dev/null', opts({ allowOutside: true }))).toMatchObject({ ok: false, code: 'not-a-file' });
    });

    it('reports a missing file and refuses everything with no roots', async () => {
        expect(await resolveDocumentPath('docs/nope.pdf', opts())).toMatchObject({ ok: false, code: 'not-found' });
        expect(await resolveDocumentPath('docs/a.txt', { roots: [] })).toMatchObject({ ok: false, code: 'no-roots' });
    });

    it('tries each root in turn for a relative path', async () => {
        const other = join(base, 'second');
        mkdirSync(other);
        writeFileSync(join(other, 'only-here.txt'), 'x');
        expect(await resolveDocumentPath('only-here.txt', { roots: [ws, other] })).toMatchObject({ ok: true, inside: true });
    });

    it('drops a root that does not exist instead of trusting it', async () => {
        expect(await resolveDocumentPath(join(outside, 'secret.txt'), { roots: [join(base, 'missing-root')] })).toMatchObject({ ok: false, code: 'outside-roots' });
    });
});
