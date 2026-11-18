import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Tdd } from './askAi';

type PickOutcome = { type: 'mediaSourcePicked'; token: string; size: number } | { type: 'mediaSourceCancelled' } | { type: 'mediaSourceRefused'; reason: string };
type ReadOutcome = { type: 'mediaSourceBytes'; data: Uint8Array } | { type: 'mediaSourceFailed'; reason: string };
interface MediaSourcesLike {
    pick(id: number, kind: 'video' | 'audio', picker: (kind: 'video' | 'audio') => PromiseLike<vscode.Uri | undefined>): Promise<PickOutcome>;
    read(id: number, token: string, start: number, end: number): Promise<ReadOutcome>;
}

interface VideoCutApi {
    testing: {
        dispatch(uri: vscode.Uri, message: unknown): Promise<void>;
        mediaSources(uri: vscode.Uri): MediaSourcesLike;
        setExportPicker(picker: ((suggested: vscode.Uri, format: string) => PromiseLike<vscode.Uri | undefined>) | undefined): void;
    };
}

interface Shared {
    activateApi: () => Promise<VideoCutApi>;
    openWithViewer: (name: string) => Promise<vscode.Tab | undefined>;
    closeAll: () => Promise<void>;
    uri: (name: string) => vscode.Uri;
}

interface Plan { head: Uint8Array; inline?: Uint8Array; ranges: [number, number, number][]; totalSize: number }
interface MovieLike { duration: number; tracks: { handler: string; samples: { count: number; offset: Float64Array; size: Uint32Array } | null }[] }
interface Modules {
    Mp4: { open(reader: unknown): Promise<MovieLike>; bytesReader(bytes: Uint8Array): unknown };
    Mkv: { open(reader: unknown): Promise<MovieLike>; planCut(movie: MovieLike, request: unknown, reader: unknown): Promise<Plan>; assemble(plan: Plan, source: Uint8Array | Uint8Array[]): Uint8Array };
    Cut: { planCut(movie: MovieLike, request: unknown, reader: unknown): Promise<Plan>; planEdit(inputs: { movie: MovieLike; reader: unknown }[], request: unknown): Promise<Plan>; assemble(plan: Plan, source: Uint8Array | Uint8Array[]): Uint8Array };
}

const sha = (bytes: Uint8Array): string => crypto.createHash('sha256').update(bytes).digest('hex');

/** The host side of the lossless video cut: the file the extension writes from a cut that the page planned. */
export function registerVideoCutSuite(g: Tdd, shared: Shared): void {
    g.suite('Lossless video cut in the real editor', () => {
        const root = path.resolve(__dirname, '..', '..');
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-video-cut-'));
        const modules: Modules = {
            Mp4: require(path.join(root, 'src', 'webview', 'mp4Core.js')) as Modules['Mp4'],
            Cut: require(path.join(root, 'src', 'webview', 'mp4Cut.js')) as Modules['Cut'],
            Mkv: require(path.join(root, 'src', 'webview', 'mkvCut.js')) as Modules['Mkv'],
        };

        g.teardown(() => { void shared.activateApi().then((api) => api.testing.setExportPicker(undefined)); });

        const wire = (list: [number, number, number][]): ArrayBuffer => {
            const buffer = new ArrayBuffer(list.length * 24);
            const view = new DataView(buffer);
            list.forEach(([source, start, end], i) => { view.setFloat64(i * 24, source, true); view.setFloat64(i * 24 + 8, start, true); view.setFloat64(i * 24 + 16, end, true); });
            return buffer;
        };
        const plan = async (source: Uint8Array, segments: { start: number; end: number }[]): Promise<Plan> => {
            const movie = await modules.Mp4.open(modules.Mp4.bytesReader(source));
            return modules.Cut.planCut(movie, { segments }, modules.Mp4.bytesReader(source));
        };
        const asPart = (name: string, p: Plan): { name: string; head: ArrayBuffer; ranges: ArrayBuffer; inline?: ArrayBuffer } => ({
            name,
            head: p.head.buffer.slice(p.head.byteOffset, p.head.byteOffset + p.head.byteLength) as ArrayBuffer,
            ranges: wire(p.ranges),
            ...(p.inline && p.inline.length ? { inline: p.inline.buffer.slice(p.inline.byteOffset, p.inline.byteOffset + p.inline.byteLength) as ArrayBuffer } : {}),
        });
        const read = (file: string): Uint8Array => new Uint8Array(fs.readFileSync(file));
        const strays = (): string[] => fs.readdirSync(folder).filter((name) => name.endsWith('.tmp'));
        const sourceUri = (): vscode.Uri => shared.uri('cut-video.mp4');

        g.test('writes the cut where the Save dialog points, byte for byte what the plan says, and leaves the original alone', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const before = sha(source);
            const p = await plan(source, [{ start: 2.5, end: 6 }]);
            const target = vscode.Uri.file(path.join(folder, 'trim.mp4'));
            const asked: { suggested: string; format: string }[] = [];
            api.testing.setExportPicker(async (suggested, format) => { asked.push({ suggested: suggested.fsPath, format }); return target; });
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', extra: [], sourceSize: source.length, parts: [asPart('cut-video (cut).mp4', p)] });
            assert.strictEqual(asked.length, 1);
            assert.strictEqual(asked[0].format, 'mp4');
            assert.strictEqual(asked[0].suggested, path.join(path.dirname(sourceUri().fsPath), 'cut-video (cut).mp4'), 'offered next to the original');
            const written = read(target.fsPath);
            assert.strictEqual(sha(written), sha(modules.Cut.assemble(p, source)), 'the file is the plan, assembled');
            const movie = await modules.Mp4.open(modules.Mp4.bytesReader(written));
            assert.strictEqual(movie.tracks.find((t) => t.handler === 'vide')?.samples?.count, 100);
            assert.strictEqual(sha(read(sourceUri().fsPath)), before, 'the original is unchanged');
            assert.deepStrictEqual(strays(), []);
            await shared.closeAll();
        });

        g.test('several parts are written beside the first, under free names, from one Save dialog', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const first = await plan(source, [{ start: 0, end: 3 }]);
            const second = await plan(source, [{ start: 3, end: 6 }]);
            fs.writeFileSync(path.join(folder, 'part B.mp4'), 'already here');
            let asked = 0;
            api.testing.setExportPicker(async () => { asked += 1; return vscode.Uri.file(path.join(folder, 'part A.mp4')); });
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', extra: [], sourceSize: source.length, parts: [asPart('part A.mp4', first), asPart('part B.mp4', second)] });
            assert.strictEqual(asked, 1, 'one dialog for all parts');
            assert.strictEqual(sha(read(path.join(folder, 'part A.mp4'))), sha(modules.Cut.assemble(first, source)));
            assert.strictEqual(fs.readFileSync(path.join(folder, 'part B.mp4'), 'utf8'), 'already here', 'a file that was there is not replaced without being asked');
            assert.strictEqual(sha(read(path.join(folder, 'part B (2).mp4'))), sha(modules.Cut.assemble(second, source)));
            await shared.closeAll();
        });

        g.test('replaces a file the person chose to replace', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const p = await plan(source, [{ start: 0, end: 2 }]);
            const target = path.join(folder, 'replace.mp4');
            fs.writeFileSync(target, 'old');
            api.testing.setExportPicker(async () => vscode.Uri.file(target));
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', extra: [], sourceSize: source.length, parts: [asPart('replace.mp4', p)] });
            assert.strictEqual(sha(read(target)), sha(modules.Cut.assemble(p, source)));
            await shared.closeAll();
        });

        g.test('cancelling the Save dialog writes nothing', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const p = await plan(source, [{ start: 0, end: 2 }]);
            const before = fs.readdirSync(folder).sort();
            api.testing.setExportPicker(async () => undefined);
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', extra: [], sourceSize: source.length, parts: [asPart('never.mp4', p)] });
            assert.deepStrictEqual(fs.readdirSync(folder).sort(), before);
            await shared.closeAll();
        });

        g.test('a cut can never be written over the video it is made from', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const before = sha(source);
            const p = await plan(source, [{ start: 0, end: 2 }]);
            api.testing.setExportPicker(async () => sourceUri());
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', extra: [], sourceSize: source.length, parts: [asPart('cut-video.mp4', p)] });
            assert.strictEqual(sha(read(sourceUri().fsPath)), before, 'the original is untouched');
            assert.deepStrictEqual(fs.readdirSync(path.dirname(sourceUri().fsPath)).filter((n) => n.endsWith('.tmp')), []);
            await shared.closeAll();
        });

        g.test('a video that changed after it was opened is not cut, and a request that points outside the video never reaches the dialog', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const p = await plan(source, [{ start: 0, end: 2 }]);
            let asked = 0;
            api.testing.setExportPicker(async () => { asked += 1; return vscode.Uri.file(path.join(folder, 'stale.mp4')); });
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', extra: [], sourceSize: source.length + 1000, parts: [asPart('stale.mp4', p)] });
            assert.strictEqual(asked, 0, 'a size that does not match is refused before the dialog');
            assert.strictEqual(fs.existsSync(path.join(folder, 'stale.mp4')), false);
            const outside = asPart('outside.mp4', p);
            outside.ranges = wire([[0, 0, source.length + 500]]);
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', extra: [], sourceSize: source.length, parts: [outside] });
            assert.strictEqual(asked, 0, 'a range past the end is refused');
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'avi', extra: [], sourceSize: source.length, parts: [asPart('x.avi', p)] });
            assert.strictEqual(asked, 0, 'a format that is not a video container is refused');
            await shared.closeAll();
        });

        g.test('a sound-only cut is written as an m4a file', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-sound.m4a');
            const uri = shared.uri('cut-sound.m4a');
            const source = read(uri.fsPath);
            const p = await plan(source, [{ start: 1, end: 3 }]);
            const target = path.join(folder, 'sound.m4a');
            api.testing.setExportPicker(async (_suggested, format) => { assert.strictEqual(format, 'm4a'); return vscode.Uri.file(target); });
            await api.testing.dispatch(uri, { type: 'videoCut', format: 'm4a', extra: [], sourceSize: source.length, parts: [asPart('cut-sound (cut).m4a', p)] });
            assert.strictEqual(sha(read(target)), sha(modules.Cut.assemble(p, source)));
            await shared.closeAll();
        });

        const planJoin = async (a: Uint8Array, b: Uint8Array, request: unknown): Promise<Plan> => {
            const inputs = [
                { movie: await modules.Mp4.open(modules.Mp4.bytesReader(a)), reader: modules.Mp4.bytesReader(a) },
                { movie: await modules.Mp4.open(modules.Mp4.bytesReader(b)), reader: modules.Mp4.bytesReader(b) },
            ];
            return modules.Cut.planEdit(inputs, request);
        };
        const addFile = async (api: VideoCutApi, uri: vscode.Uri, file: string): Promise<{ token: string; size: number }> => {
            const outcome = await api.testing.mediaSources(uri).pick(1, 'video', async () => vscode.Uri.file(file));
            assert.strictEqual(outcome.type, 'mediaSourcePicked');
            if (outcome.type !== 'mediaSourcePicked') throw new Error('not picked');
            return { token: outcome.token, size: outcome.size };
        };

        g.test('joins a clip from another file: the written file is the plan assembled from both files', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const otherPath = path.join(root, 'test', 'fixtures', 'video', 'second-clip.mp4');
            const other = read(otherPath);
            const extra = await addFile(api, sourceUri(), otherPath);
            const p = await planJoin(source, other, { segments: [{ source: 0, start: 1, end: 3 }, { source: 1, start: 0, end: 2 }] });
            const target = path.join(folder, 'joined.mp4');
            api.testing.setExportPicker(async () => vscode.Uri.file(target));
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', sourceSize: source.length, extra: [extra], parts: [asPart('joined.mp4', p)] });
            assert.strictEqual(sha(read(target)), sha(modules.Cut.assemble(p, [source, other])));
            const movie = await modules.Mp4.open(modules.Mp4.bytesReader(read(target)));
            assert.strictEqual(movie.tracks.find((t) => t.handler === 'vide')?.samples?.count, 100);
            assert.deepStrictEqual(strays(), []);
            await shared.closeAll();
        });

        g.test('a file the page names that this editor did not add, or that changed since, is refused before the dialog', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const source = read(sourceUri().fsPath);
            const otherPath = path.join(root, 'test', 'fixtures', 'video', 'second-clip.mp4');
            const other = read(otherPath);
            const real = await addFile(api, sourceUri(), otherPath);
            const p = await planJoin(source, other, { segments: [{ source: 0, start: 1, end: 3 }, { source: 1, start: 0, end: 2 }] });
            let asked = 0;
            api.testing.setExportPicker(async () => { asked += 1; return vscode.Uri.file(path.join(folder, 'refused.mp4')); });
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', sourceSize: source.length, extra: [{ token: 'b'.repeat(32), size: real.size }], parts: [asPart('refused.mp4', p)] });
            assert.strictEqual(asked, 0, 'a token the host did not hand out is refused');
            await api.testing.dispatch(sourceUri(), { type: 'videoCut', format: 'mp4', sourceSize: source.length, extra: [{ token: real.token, size: real.size + 5 }], parts: [asPart('refused.mp4', p)] });
            assert.strictEqual(asked, 0, 'a size that does not match is refused');
            assert.strictEqual(fs.existsSync(path.join(folder, 'refused.mp4')), false);
            await shared.closeAll();
        });

        g.test('the page reads an added file only by its token, a piece at a time, and a token from another video does not work', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.mp4');
            const otherPath = path.join(root, 'test', 'fixtures', 'video', 'second-clip.mp4');
            const other = read(otherPath);
            const sources = api.testing.mediaSources(sourceUri());
            const added = await addFile(api, sourceUri(), otherPath);
            const bytes = await sources.read(7, added.token, 100, 300);
            assert.strictEqual(bytes.type, 'mediaSourceBytes');
            if (bytes.type === 'mediaSourceBytes') assert.deepStrictEqual(new Uint8Array(bytes.data), other.subarray(100, 300));
            const stranger = await sources.read(8, 'c'.repeat(32), 0, 10);
            assert.strictEqual(stranger.type, 'mediaSourceFailed');
            const elsewhere = api.testing.mediaSources(shared.uri('cut-video.mov'));
            assert.strictEqual((await elsewhere.read(9, added.token, 0, 10)).type, 'mediaSourceFailed');
            await shared.closeAll();
        });

        g.test('a WebM cut is written from the file and from the new cluster bytes the plan carries, and opens again', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('cut-video.webm');
            const uri = shared.uri('cut-video.webm');
            const source = read(uri.fsPath);
            const reader = modules.Mp4.bytesReader(source);
            const movie = await modules.Mkv.open(reader);
            const p = await modules.Mkv.planCut(movie, { segments: [{ start: 1.5, end: 4.5 }] }, reader);
            assert.ok(p.inline && p.inline.length > 0, 'the plan carries its own bytes');
            const target = path.join(folder, 'trim.webm');
            api.testing.setExportPicker(async (_suggested, format) => { assert.strictEqual(format, 'webm'); return vscode.Uri.file(target); });
            await api.testing.dispatch(uri, { type: 'videoCut', format: 'webm', extra: [], sourceSize: source.length, parts: [asPart('cut-video (cut).webm', p)] });
            assert.strictEqual(sha(read(target)), sha(modules.Mkv.assemble(p, source)));
            const written = await modules.Mkv.open(modules.Mp4.bytesReader(read(target)));
            assert.ok(Math.abs(written.duration - 3.5) < 0.05, String(written.duration));
            assert.deepStrictEqual(strays(), []);
            await shared.closeAll();
        });
    });
}
