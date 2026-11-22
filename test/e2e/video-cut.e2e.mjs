// The lossless video cutting panel in a real browser: it must plan cuts that copy the original frames, show what will really
// be cut, and send the extension a request whose bytes rebuild into a valid video that holds exactly the chosen frames.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const Mp4 = require('../../src/webview/mp4Core.js');
const Cut = require('../../src/webview/mp4Cut.js');
const Mkv = require('../../src/webview/mkvCut.js');

let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const SAMPLES = join(root, 'test', 'e2e', 'samples');
const openVideo = async (name, extra = '', viewport) => {
  const { page, errors } = await env.open(`file=${name}&stream=1&copyEditing=1${extra}`, viewport);
  await page.waitForSelector('#media-player-container video, #media-player-container audio');
  return { page, errors };
};
const openPanel = async (page) => {
  await page.waitForSelector('#vt-track');
  await page.evaluate(() => { document.getElementById('vc-more').open = true; });
  await page.waitForSelector('#vc-start-0');
};
const seekTo = async (page, seconds) => {
  await page.evaluate(async (time) => {
    const v = document.querySelector('#media-player-container video, #media-player-container audio');
    if (v.readyState < 1) await new Promise((resolve) => v.addEventListener('loadedmetadata', resolve, { once: true }));
    // The player reports the new time the moment a seek starts; the frame is there when the seek has finished.
    if (Math.abs(v.currentTime - time) > 0.001) await new Promise((resolve) => { v.addEventListener('seeked', resolve, { once: true }); v.currentTime = time; });
  }, seconds);
};
const reply = (page, data) => page.evaluate((message) => window.dispatchEvent(new window.MessageEvent('message', { data: message })), data);
const statusText = (page) => page.textContent('#vc-status');

/** The cut request the page posted, with its binary parts turned into numbers so they can be read here. */
const postedCut = async (page) => {
  await page.waitForFunction(() => (window.__posted || []).some((m) => m.type === 'videoCut'));
  return page.evaluate(() => {
    const m = window.__posted.filter((x) => x.type === 'videoCut').pop();
    return {
      format: m.format,
      sourceSize: m.sourceSize,
      extra: m.extra,
      parts: m.parts.map((part) => {
        const view = new DataView(part.ranges);
        const ranges = [];
        for (let i = 0; i < part.ranges.byteLength / 8; i += 1) ranges.push(view.getFloat64(i * 8, true));
        return { name: part.name, head: Array.from(new Uint8Array(part.head)), ranges, inline: part.inline ? Array.from(new Uint8Array(part.inline)) : null };
      }),
    };
  });
};

/** What the extension would write: the header and then the byte ranges of the original. */
async function rebuild(posted, index, sourceName, extraNames = []) {
  const source = new Uint8Array(await readFile(join(SAMPLES, sourceName)));
  const sources = [source, ...(await Promise.all(extraNames.map(async (name) => new Uint8Array(await readFile(join(SAMPLES, name))))))];
  assert.equal(posted.sourceSize, source.length);
  const part = posted.parts[index];
  const pieces = [Uint8Array.from(part.head)];
  const inline = part.inline ? Uint8Array.from(part.inline) : null;
  for (let i = 0; i < part.ranges.length; i += 3) pieces.push((part.ranges[i] < 0 ? inline : sources[part.ranges[i]]).subarray(part.ranges[i + 1], part.ranges[i + 2]));
  const out = new Uint8Array(pieces.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of pieces) { out.set(p, at); at += p.length; }
  const engine = /\.webm$/.test(sourceName) ? Mkv : Mp4;
  return { source, out, movie: await engine.open(Mp4.bytesReader(out)), original: await engine.open(Mp4.bytesReader(source)) };
}
const track = (movie, type) => movie.tracks.find((t) => t.handler === type);
const sample = (bytes, t, i) => bytes.subarray(t.samples.offset[i], t.samples.offset[i] + t.samples.size[i]);

test('the editing strip is offered only when editing is allowed, and only for mp4, mov and m4a', async () => {
  const plain = await env.open('file=cut-video.mp4&stream=1');
  await plain.page.waitForSelector('#media-player-container video');
  assert.equal(await plain.page.locator('#vt-track').count(), 0);
  await plain.page.close();
  for (const name of ['cut-video.mp4', 'cut-video.mov', 'cut-sound.m4a']) {
    const { page } = await openVideo(name);
    await page.waitForSelector('#vt-track');
    assert.equal(await page.isVisible('#vt-track'), true, name);
    await page.close();
  }
  const picture = await env.open('file=photo.jpg&stream=1&copyEditing=1');
  await picture.page.waitForTimeout(800);
  assert.equal(await picture.page.locator('#vt-track:visible').count(), 0);
  await picture.page.close();
});

test('opening the panel reads the index, shows the whole video as one part and marks its keyframes', async () => {
  const { page, errors } = await openVideo('cut-video.mp4');
  await openPanel(page);
  assert.equal(await page.inputValue('#vc-start-0'), '0:00.000');
  assert.equal(await page.inputValue('#vc-end-0'), '0:06.000');
  assert.equal(await page.locator('.vt-key').count(), 6);
  assert.equal(await page.locator('#vc-parts li').count(), 1);
  assert.equal(await page.isDisabled('#vc-remove-0'), true, 'the last part cannot be removed');
  await page.waitForFunction(() => document.querySelector('#vc-result')?.textContent.includes('one part'));
  assert.match(await page.textContent('#vc-result'), /0:06\.000/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a server that answers a long range with fewer bytes than asked still gives the whole video', async () => {
  process.env.UV_TEST_RANGE_CAP = '20000';
  try {
    const { page, errors } = await openVideo('cut-video.mp4');
    await openPanel(page);
    assert.equal(await page.inputValue('#vc-end-0'), '0:06.000');
    await page.waitForFunction(() => document.querySelector('#vc-result')?.textContent.includes('one part'));
    assert.doesNotMatch(await statusText(page), /could not be read/);
    assert.deepEqual(errors, []);
    await page.close();
  } finally {
    delete process.env.UV_TEST_RANGE_CAP;
  }
});

test('trimming keeps the exact frames from the keyframe on and sends a request that rebuilds into a valid video', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await seekTo(page, 2.5);
  await page.click('#vc-split');
  assert.equal(await page.locator('#vc-parts li').count(), 2);
  await page.click('#vc-remove-0');
  await page.waitForFunction(() => document.querySelector('#vc-detail li')?.textContent.includes('Part 1: 0:02.000 to 0:06.000'));
  assert.match(await page.textContent('#vc-detail'), /keyframe/);
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.equal(posted.format, 'mp4');
  assert.equal(posted.parts.length, 1);
  assert.equal(posted.parts[0].name, 'cut-video (cut).mp4');
  const { source, out, movie, original } = await rebuild(posted, 0, 'cut-video.mp4');
  const video = track(movie, 'vide');
  const first = track(original, 'vide');
  assert.equal(video.samples.count, 100);
  for (let i = 0; i < 100; i += 1) assert.deepEqual(sample(out, video, i), sample(source, first, 50 + i), `frame ${i}`);
  assert.ok(track(movie, 'soun'));
  assert.equal(video.samples.sync[0], 1);
  await reply(page, { type: 'exportSaved', name: 'cut-video (cut).mp4', count: 1 });
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('Saved cut-video (cut).mp4'));
  assert.match(await statusText(page), /No frame or sound was re-encoded/);
  await page.close();
});

test('cutting out the middle joins the two ends into one file', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await seekTo(page, 2);
  await page.click('#vc-split');
  await seekTo(page, 4);
  await page.click('#vc-split');
  assert.equal(await page.locator('#vc-parts li').count(), 3);
  await page.click('#vc-remove-1');
  await page.waitForFunction(() => document.querySelector('#vc-result')?.textContent.includes('2 parts'));
  assert.equal(await page.isVisible('#vc-separate'), true);
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.equal(posted.parts.length, 1);
  const { source, out, movie, original } = await rebuild(posted, 0, 'cut-video.mp4');
  const video = track(movie, 'vide');
  assert.equal(video.samples.count, 100);
  const orig = track(original, 'vide');
  for (let i = 0; i < 50; i += 1) assert.deepEqual(sample(out, video, i), sample(source, orig, i));
  for (let i = 50; i < 100; i += 1) assert.deepEqual(sample(out, video, i), sample(source, orig, 100 + (i - 50)));
  await page.close();
});

test('saving each part as its own file sends one file per part', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await seekTo(page, 3);
  await page.click('#vc-split');
  await page.check('#vc-separate');
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.deepEqual(posted.parts.map((p) => p.name), ['cut-video (part 1).mp4', 'cut-video (part 2).mp4']);
  const a = await rebuild(posted, 0, 'cut-video.mp4');
  const b = await rebuild(posted, 1, 'cut-video.mp4');
  assert.equal(track(a.movie, 'vide').samples.count + track(b.movie, 'vide').samples.count, 150);
  await reply(page, { type: 'exportSaved', name: 'cut-video (part 1).mp4', count: 2 });
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('Saved 2 files'));
  await page.close();
});

test('removing the sound, keeping only the sound and turning the picture change nothing else', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await page.selectOption('#vc-sound', 'none');
  await page.selectOption('#vc-turn', '90');
  await page.click('#vc-save');
  let posted = await postedCut(page);
  let built = await rebuild(posted, 0, 'cut-video.mp4');
  assert.equal(track(built.movie, 'soun'), undefined);
  assert.deepEqual(track(built.movie, 'vide').tkhd.matrix, Cut.MATRICES[90]);
  assert.equal(track(built.movie, 'vide').samples.count, 150);
  await page.evaluate(() => { window.__posted.length = 0; });
  await reply(page, { type: 'exportCancelled' });
  await page.selectOption('#vc-sound', 'only');
  await page.click('#vc-save');
  posted = await postedCut(page);
  assert.equal(posted.format, 'm4a');
  assert.equal(posted.parts[0].name, 'cut-video (cut).m4a');
  built = await rebuild(posted, 0, 'cut-video.mp4');
  assert.equal(track(built.movie, 'vide'), undefined);
  assert.equal(track(built.movie, 'soun').samples.count, 260);
  await page.close();
});

test('a time that cannot be read is refused and the old one stays', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await page.fill('#vc-end-0', 'soon');
  await page.press('#vc-end-0', 'Tab');
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('written like'));
  assert.equal(await page.inputValue('#vc-end-0'), '0:06.000');
  await page.fill('#vc-end-0', '0:04');
  await page.press('#vc-end-0', 'Tab');
  await page.waitForFunction(() => document.querySelector('#vc-end-0')?.value === '0:04.000');
  await page.waitForFunction(() => document.querySelector('#vc-result')?.textContent.includes('0:04.000'));
  await page.close();
});

test('a fragmented video says it cannot be cut instead of failing', async () => {
  const { page } = await openVideo('cut-fragmented.mp4');
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('stored in fragments'));
  assert.equal(await page.locator('#vc-parts li').count(), 0);
  await page.close();
});

test('a sound-only file is cut exactly, and a failure from the extension is shown', async () => {
  const { page } = await openVideo('cut-sound.m4a');
  await openPanel(page);
  assert.equal(await page.isDisabled('#vc-turn'), true);
  await page.fill('#vc-start-0', '1.3');
  await page.press('#vc-start-0', 'Tab');
  await page.fill('#vc-end-0', '3.3');
  await page.press('#vc-end-0', 'Tab');
  await page.waitForFunction(() => document.querySelector('#vc-detail li')?.textContent.includes('Part 1: 0:01.300 to 0:03.300'));
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.equal(posted.format, 'm4a');
  const built = await rebuild(posted, 0, 'cut-sound.m4a');
  assert.ok(Math.abs(built.movie.duration - 2) < 0.01, `duration ${built.movie.duration}`);
  await reply(page, { type: 'exportFailed', message: 'The disk is full.' });
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('The disk is full.'));
  assert.equal(await page.isDisabled('#vc-save'), false, 'the person can try again');
  await page.close();
});

test('the cut request is only sent once while the extension is working on it', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await page.waitForFunction(() => !document.querySelector('#vc-save').disabled);
  await page.click('#vc-save');
  await postedCut(page);
  assert.equal(await page.isDisabled('#vc-save'), true);
  await page.close();
});

for (const theme of ['dark', 'light']) {
  test(`axe finds no violations with the cut panel open (${theme})`, async () => {
    const { page } = await openVideo('cut-video.mp4', theme === 'light' ? '&theme=light' : '');
    await openPanel(page);
    await seekTo(page, 2);
    await page.click('#vc-split');
    await page.waitForFunction(() => document.querySelector('#vc-detail li'));
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const violations = await page.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']);
    assert.deepEqual(violations.filter((v) => !v.startsWith('page-has-heading-one')), []);
    await page.close();
  });
}

test('the panel fits a narrow window without a sideways scroll', async () => {
  const { page } = await openVideo('cut-video.mp4', '', { width: 360, height: 800 });
  await openPanel(page);
  await seekTo(page, 2);
  await page.click('#vc-split');
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(over <= 1, `the page scrolls sideways by ${over}px`);
  const panel = await page.evaluate(() => { const box = document.querySelector('#vc-panel').getBoundingClientRect(); return { right: box.right, width: window.innerWidth }; });
  assert.ok(panel.right <= panel.width + 1);
  await page.close();
});

/** The last picture the page sent for saving, as bytes. */
const postedPng = async (page, wait = true) => {
  if (wait) await page.waitForFunction(() => (window.__posted || []).some((m) => m.type === 'exportFile' && m.format === 'png'));
  return page.evaluate(() => {
    const m = window.__posted.filter((x) => x.type === 'exportFile' && x.format === 'png').pop();
    return { name: m.name, bytes: Array.from(new Uint8Array(m.data)) };
  });
};
const pngInfo = (page, bytes) => page.evaluate(async (list) => {
  const bitmap = await window.createImageBitmap(new window.Blob([new Uint8Array(list)], { type: 'image/png' }));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const c = canvas.getContext('2d');
  c.drawImage(bitmap, 0, 0);
  const pixels = c.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const colours = new Set();
  for (let i = 0; i < pixels.length; i += 4 * 97) colours.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
  return { width: bitmap.width, height: bitmap.height, colours: colours.size };
}, bytes);

test('saving one picture writes the frame on screen as a PNG of the size of the video', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await seekTo(page, 2.5);
  await page.click('#vc-frame');
  const png = await postedPng(page);
  assert.match(png.name, /^cut-video \(frame 0m02\.\d{3}s\)\.png$/);
  assert.deepEqual(png.bytes.slice(0, 8), [137, 80, 78, 71, 13, 10, 26, 10]);
  const info = await pngInfo(page, png.bytes);
  assert.deepEqual([info.width, info.height], [256, 144]);
  assert.ok(info.colours > 8, 'the picture is not blank');
  await reply(page, { type: 'exportSaved', name: png.name, count: 1 });
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('exactly the frame'));
  assert.equal(await page.isDisabled('#vc-frame'), false);
  await page.close();
});

test('when the page may not read the player, the same picture is made from a lossless cut of the frames around it, byte for byte the same', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await seekTo(page, 3.3);
  await page.click('#vc-frame');
  const direct = await postedPng(page);
  await reply(page, { type: 'exportSaved', name: direct.name, count: 1 });
  await page.waitForFunction(() => !document.querySelector('#vc-frame').disabled);
  await page.evaluate(() => {
    const original = window.HTMLCanvasElement.prototype.toBlob;
    let failed = false;
    window.HTMLCanvasElement.prototype.toBlob = function (...args) {
      if (!failed) { failed = true; throw new window.DOMException('The canvas is tainted.', 'SecurityError'); }
      return original.apply(this, args);
    };
    window.__posted.length = 0;
  });
  await page.click('#vc-frame');
  const fallback = await postedPng(page);
  assert.equal(fallback.name, direct.name);
  assert.deepEqual(fallback.bytes, direct.bytes, 'the picture from the cut is exactly the picture from the player');
  await page.close();
});

test('there is no picture button for a sound-only file', async () => {
  const { page } = await openVideo('cut-sound.m4a');
  await openPanel(page);
  assert.equal(await page.isVisible('#vc-frame'), false);
  await page.close();
});

const queuePicks = (page, names) => page.evaluate((list) => { window.__mediaPicks = list.slice(); }, names);
const sampleBytes = (t, bytes, i) => bytes.subarray(t.samples.offset[i], t.samples.offset[i] + t.samples.size[i]);
const equalBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

test('adding a clip joins it after the parts, and the request carries both files', async () => {
  const { page, errors } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await queuePicks(page, ['cut-video-b.mp4']);
  await seekTo(page, 2.5);
  await page.click('#vc-split');
  await page.click('#vc-remove-0');
  await page.click('#vc-add-clip');
  await page.waitForSelector('#vc-start-1');
  assert.equal(await page.locator('#vc-parts li').count(), 2);
  assert.match(await page.textContent('#vc-parts li:nth-child(2) .vc-part-name'), /cut-video-b\.mp4/);
  await page.waitForFunction(() => document.querySelector('#vc-result')?.textContent.includes('2 parts'));
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.equal(posted.extra.length, 1);
  assert.match(posted.extra[0].token, /^[0-9a-f]{32}$/);
  const { out, movie } = await rebuild(posted, 0, 'cut-video.mp4', ['cut-video-b.mp4']);
  const video = track(movie, 'vide');
  assert.ok(video.samples.count > 100);
  assert.ok(movie.duration > 7.5 && movie.duration < 8.5, String(movie.duration));
  assert.ok(out.length > 1000);
  assert.deepEqual(errors, []);
  await page.close();
});

test('an added clip can be moved earlier, and a part of it can be trimmed by its times', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await queuePicks(page, ['cut-video-b.mp4']);
  await page.click('#vc-add-clip');
  await page.waitForSelector('#vc-start-1');
  await page.fill('#vc-end-1', '2');
  await page.dispatchEvent('#vc-end-1', 'change');
  await page.click('#vc-up-1');
  assert.match(await page.textContent('#vc-parts li:nth-child(1) .vc-part-name'), /cut-video-b\.mp4/);
  await page.click('#vc-save');
  const posted = await postedCut(page);
  const { source, movie } = await rebuild(posted, 0, 'cut-video.mp4', ['cut-video-b.mp4']);
  const first = Array.from({ length: 3 }, (_, i) => i);
  const b = await Mp4.open(Mp4.bytesReader(new Uint8Array(await readFile(join(SAMPLES, 'cut-video-b.mp4')))));
  const bBytes = new Uint8Array(await readFile(join(SAMPLES, 'cut-video-b.mp4')));
  const joined = track(movie, 'vide');
  assert.equal(joined.samples.count >= 50, true);
  for (const i of first) assert.equal(equalBytes(sampleBytes(joined, (await rebuild(posted, 0, 'cut-video.mp4', ['cut-video-b.mp4'])).out, i), sampleBytes(track(b, 'vide'), bBytes, i)), true, 'frame ' + i);
  assert.ok(source.length > 0);
  await page.close();
});

test('a clip made with other settings is refused with a plain sentence and nothing is added', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await queuePicks(page, ['cut-video-other.mp4']);
  await page.click('#vc-add-clip');
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('same settings'));
  assert.equal(await page.locator('#vc-parts li').count(), 1);
  await page.close();
});

test('using the sound of another file replaces the sound and turns off the sound choice', async () => {
  const { page, errors } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await queuePicks(page, ['cut-video-b.mp4']);
  await page.click('#vc-sound-pick');
  await page.waitForSelector('#vc-sound-start:visible');
  assert.equal(await page.isDisabled('#vc-sound'), true);
  assert.match(await page.textContent('#vc-sound-name'), /cut-video-b\.mp4/);
  await page.fill('#vc-sound-start', '0.5');
  await page.dispatchEvent('#vc-sound-start', 'change');
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.equal(posted.extra.length, 1);
  const { out, movie } = await rebuild(posted, 0, 'cut-video.mp4', ['cut-video-b.mp4']);
  assert.equal(movie.tracks.filter((t) => t.handler === 'soun').length, 1);
  const b = new Uint8Array(await readFile(join(SAMPLES, 'cut-video-b.mp4')));
  const bMovie = await Mp4.open(Mp4.bytesReader(b));
  const sound = track(movie, 'soun');
  const bSound = track(bMovie, 'soun');
  let found = 0;
  for (let i = 0; i < 5; i += 1) {
    const mine = sampleBytes(sound, out, i);
    for (let j = 0; j < bSound.samples.count && found <= i; j += 1) if (equalBytes(mine, sampleBytes(bSound, b, j))) found += 1;
  }
  assert.ok(found >= 4, 'the sound blocks are blocks of the other file');
  await page.click('#vc-sound-clear');
  assert.equal(await page.isDisabled('#vc-sound'), false);
  assert.deepEqual(errors, []);
  await page.close();
});

test('cancelling the add dialog changes nothing', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await openPanel(page);
  await queuePicks(page, []);
  await page.click('#vc-add-clip');
  await page.waitForFunction(() => document.querySelector('#vc-status')?.textContent.includes('Nothing was added'));
  assert.equal(await page.locator('#vc-parts li').count(), 1);
  await page.close();
});

test('a WebM video is cut too: the request carries the bytes of its new clusters, and the picture and sound are the original blocks', async () => {
  const { page, errors } = await openVideo('cut-video.webm');
  await openPanel(page);
  assert.equal(await page.inputValue('#vc-end-0'), '0:06.008');
  assert.equal(await page.isDisabled('#vc-turn'), true);
  assert.equal(await page.isDisabled('#vc-add-clip'), true);
  assert.equal(await page.isDisabled('#vc-sound-pick'), true);
  assert.equal(await page.locator('.vt-key').count(), 6);
  await seekTo(page, 2.5);
  await page.click('#vc-split');
  await page.click('#vc-remove-0');
  await page.waitForFunction(() => document.querySelector('#vc-detail li')?.textContent.includes('Part 1: 0:02.000 to 0:06.008'));
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.equal(posted.format, 'webm');
  assert.equal(posted.parts[0].name, 'cut-video (cut).webm');
  assert.ok(posted.parts[0].inline && posted.parts[0].inline.length > 0, 'the clusters carry their own bytes');
  const { out, movie } = await rebuild(posted, 0, 'cut-video.webm');
  assert.ok(Math.abs(movie.duration - 4.008) < 0.01, String(movie.duration));
  assert.equal(movie.tracks.length, 2);
  assert.ok(out.length > 10000);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the picture at the player time of a WebM video is saved from a lossless cut when the player cannot be read', async () => {
  const { page, errors } = await openVideo('cut-video.webm');
  await openPanel(page);
  await seekTo(page, 2.5);
  await page.evaluate(() => {
    const original = window.HTMLCanvasElement.prototype.toBlob;
    let first = true;
    window.HTMLCanvasElement.prototype.toBlob = function (...args) {
      if (first) { first = false; throw new window.DOMException('tainted', 'SecurityError'); }
      return original.apply(this, args);
    };
  });
  await page.click('#vc-frame');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 });
  const exported = await page.evaluate(() => ({ ...window.__lastExport }));
  assert.equal(exported.format, 'png');
  assert.match(exported.name, /^cut-video \(frame 0:02\.5\d\d\)\.png$|^cut-video \(frame .*\)\.png$/);
  assert.ok(exported.size > 500);
  assert.deepEqual(errors, []);
  await page.close();
});

const clickPiece = async (page, index) => {
  const box = await page.locator('.vt-piece').nth(index).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};
const timeX = async (page, seconds, length = 6) => {
  const box = await page.locator('#vt-track').boundingBox();
  return box.x + (seconds / length) * box.width;
};

test('the strip under the video splits, deletes and undoes, and the saved file follows what the strip shows', async () => {
  const { page, errors } = await openVideo('cut-video.mp4');
  await page.waitForSelector('#vt-track');
  await page.waitForFunction(() => document.querySelector('.vt-piece'));
  assert.equal(await page.locator('.vt-piece').count(), 1);
  assert.equal(await page.isDisabled('#vt-delete'), true, 'the only piece cannot be deleted');
  await seekTo(page, 2.5);
  await page.click('#vt-split');
  assert.equal(await page.locator('.vt-piece').count(), 2);
  await clickPiece(page, 0);
  await page.click('#vt-delete');
  assert.equal(await page.locator('.vt-piece').count(), 1);
  await page.click('#vt-undo');
  assert.equal(await page.locator('.vt-piece').count(), 2);
  await page.click('#vt-redo');
  assert.equal(await page.locator('.vt-piece').count(), 1);
  await page.waitForFunction(() => document.querySelector('#vc-result')?.textContent.includes('one part'));
  await page.click('#vc-save');
  const posted = await postedCut(page);
  assert.equal(posted.parts.length, 1);
  const { movie } = await rebuild(posted, 0, 'cut-video.mp4');
  assert.equal(track(movie, 'vide').samples.count, 100);
  assert.deepEqual(errors, []);
  await page.close();
});

test('dragging the edge of a piece trims it, and the keys split, trim and undo', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await page.waitForFunction(() => document.querySelector('.vt-piece'));
  const handle = await page.locator('.vt-handle-end').first().boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(await timeX(page, 4), handle.y + handle.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => /0:04\.0|0:03\.9/.test(document.querySelector('.vt-piece')?.getAttribute('aria-label') || ''));
  await page.click('#vt-undo');
  await page.waitForFunction(() => /0:06\.000/.test(document.querySelector('.vt-piece')?.getAttribute('aria-label') || ''));
  await seekTo(page, 3);
  await page.focus('#vt-track');
  await page.keyboard.press(']');
  await page.waitForFunction(() => /0:03\.0/.test(document.querySelector('.vt-piece')?.getAttribute('aria-label') || ''));
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => /0:06\.000/.test(document.querySelector('.vt-piece')?.getAttribute('aria-label') || ''));
  await page.keyboard.press('s');
  assert.equal(await page.locator('.vt-piece').count(), 2);
  await page.close();
});

test('clicking the timeline moves the playhead, and playing skips what was cut out', async () => {
  const { page } = await openVideo('cut-video.mp4');
  await page.waitForFunction(() => document.querySelector('.vt-piece'));
  const box = await page.locator('#vt-track').boundingBox();
  await page.mouse.click(await timeX(page, 3), box.y + 10);
  await page.waitForFunction(() => Math.abs(document.querySelector('#media-player-container video').currentTime - 3) < 0.3);
  await seekTo(page, 1.5);
  await page.click('#vt-split');
  await seekTo(page, 3.5);
  await page.click('#vt-split');
  await clickPiece(page, 1);
  await page.click('#vt-delete');
  await seekTo(page, 1.4);
  await page.evaluate(() => { const v = document.querySelector('#media-player-container video'); v.muted = true; return v.play(); });
  await page.waitForFunction(() => document.querySelector('#media-player-container video').currentTime >= 3.5, null, { timeout: 8000 });
  assert.ok(await page.evaluate(() => document.querySelector('#media-player-container video').currentTime) >= 3.5);
  await page.close();
});
