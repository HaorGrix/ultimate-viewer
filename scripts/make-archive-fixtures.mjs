// Rebuilds the archive fixtures in test/fixtures/archives that this script can make (see that folder's README for the
// rest, which come from the libarchive test suite). Needs bsdtar (libarchive), xz, bzip2 and zstd on the PATH.
// Usage: node scripts/make-archive-fixtures.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'test', 'fixtures', 'archives');
const work = mkdtempSync(join(tmpdir(), 'uv-archives-'));
mkdirSync(out, { recursive: true });

const enc = (text) => new TextEncoder().encode(text);

/** A minimal ustar writer. Names are written as given, so hostile names (../, absolute, control characters) are possible. */
function tar(entries) {
    const blocks = [];
    for (const e of entries) {
        const header = new Uint8Array(512);
        const put = (text, at, len) => header.set(enc(text).subarray(0, len), at);
        put(e.name, 0, 100);
        put((e.symlink ? 0o777 : e.dir ? 0o755 : 0o644).toString(8).padStart(7, '0'), 100, 8);
        put('0000000', 108, 8); put('0000000', 116, 8);
        const data = e.data || new Uint8Array(0);
        put(data.length.toString(8).padStart(11, '0'), 124, 12);
        put('14000000000', 136, 12);
        header.fill(0x20, 148, 156);
        header[156] = (e.symlink ? '2' : e.dir ? '5' : '0').charCodeAt(0);
        if (e.symlink) put(e.symlink, 157, 100);
        put('ustar\u0000', 257, 6); put('00', 263, 2);
        const sum = header.reduce((a, b) => a + b, 0);
        put(sum.toString(8).padStart(6, '0') + '\u0000 ', 148, 8);
        blocks.push(header, data, new Uint8Array((512 - (data.length % 512)) % 512));
    }
    blocks.push(new Uint8Array(1024));
    return Buffer.concat(blocks);
}

// COPYFILE_DISABLE stops macOS bsdtar from adding AppleDouble (._name) entries.
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, COPYFILE_DISABLE: '1' }, maxBuffer: 1024 * 1024 * 64 });
const write = (name, bytes) => writeFileSync(join(out, name), bytes);

// A small tree: text, a nested text, a PNG.
const src = join(work, 'src');
mkdirSync(join(src, 'sub'), { recursive: true });
writeFileSync(join(src, 'a.txt'), 'hello archive\nsecond line\n');
writeFileSync(join(src, 'sub', 'b.md'), 'nested text\n');
writeFileSync(join(src, 'pic.png'), readFileSync(join(root, 'test', 'e2e', 'samples', 'picture.png')));
const cwd = ['-C', src];

run('bsdtar', ['--format', '7zip', '-cf', join(out, 'sample.7z'), ...cwd, 'a.txt', 'sub', 'pic.png']);
run('bsdtar', ['-cJf', join(out, 'sample.tar.xz'), ...cwd, 'a.txt', 'sub', 'pic.png']);
run('bsdtar', ['-cjf', join(out, 'sample.tar.bz2'), ...cwd, 'a.txt', 'sub', 'pic.png']);
run('bsdtar', ['--zstd', '-cf', join(out, 'sample.tar.zst'), ...cwd, 'a.txt', 'sub', 'pic.png']);
run('zstd', ['-q', '-f', '-o', join(out, 'single.txt.zst'), join(src, 'a.txt')]);
write('single.txt.xz', run('xz', ['-c', join(src, 'a.txt')]));
write('single.txt.bz2', run('bzip2', ['-c', join(src, 'a.txt')]));

// A 7z that holds a zip that holds a 7z: nested archives open inside the viewer.
const inner = new JSZip();
inner.file('inner.txt', 'text inside the inner zip\n');
writeFileSync(join(work, 'inner.zip'), await inner.generateAsync({ type: 'nodebuffer' }));
run('bsdtar', ['--format', '7zip', '-cf', join(out, 'nested.7z'), '-C', work, 'inner.zip']);

// Hostile names in a tarball and in a 7z.
const hostile = tar([
    { name: '../../escape.txt', data: enc('traversal name, shown as text only') },
    { name: '/abs/path.txt', data: enc('absolute name') },
    { name: '<img src=x onerror=alert(1)>.txt', data: enc('html in a name') },
    { name: 'ctrl\u0007‮name.txt', data: enc('control and bidi characters') },
    { name: '__proto__', data: enc('prototype name') },
    { name: 'link-to-passwd', symlink: '/etc/passwd' },
    { name: 'ok.txt', data: enc('a normal file') },
]);
writeFileSync(join(work, 'hostile.tar'), hostile);
run('xz', ['-k', '-f', join(work, 'hostile.tar')]);
write('hostile-names.tar.xz', readFileSync(join(work, 'hostile.tar.xz')));
run('bsdtar', ['-P', '--format', '7zip', '-cf', join(out, 'hostile-names.7z'), `@${join(work, 'hostile.tar')}`]);

// More entries than the 5,000 cap.
const many = tar(Array.from({ length: 5100 }, (_, i) => ({ name: `f/${i}.txt`, data: enc('x') })));
writeFileSync(join(work, 'many.tar'), many);
run('xz', ['-k', '-f', join(work, 'many.tar')]);
write('too-many-entries.tar.xz', readFileSync(join(work, 'many.tar.xz')));

// Zips nested six deep.
let deep = enc('the bottom\n');
let name = 'bottom.txt';
for (let level = 1; level <= 6; level++) {
    const zip = new JSZip();
    zip.file(name, deep);
    deep = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    name = `level${level}.zip`;
}
write('deeply-nested.zip', Buffer.from(deep));

// Decompression bombs: 1.3 GB of zeros (over the 1 GiB total limit) as a 7z, and as zstd (over the 64 MB cap).
const zeros = join(work, 'zeros.bin');
writeFileSync(zeros, '');
truncateSync(zeros, 1300 * 1024 * 1024);
run('bsdtar', ['--format', '7zip', '-cf', join(out, 'bomb.7z'), '-C', work, 'zeros.bin']);
run('zstd', ['-q', '-f', '-19', '-o', join(out, 'bomb.zst'), zeros]);

// Damaged files.
write('truncated.7z', readFileSync(join(out, 'sample.7z')).subarray(0, 90));
write('garbage.7z', Buffer.concat([Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]), Buffer.alloc(200, 0xab)]));
write('truncated.tar.xz', readFileSync(join(out, 'sample.tar.xz')).subarray(0, 120));
write('truncated.zst', readFileSync(join(out, 'single.txt.zst')).subarray(0, 20));
console.log('done:', out);
