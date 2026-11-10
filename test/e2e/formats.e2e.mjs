// Every kind of file opens to something useful. No file, however damaged or unknown, ends in an error page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import JSZip from 'jszip';
import { start } from './helpers.mjs';

let env;
let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-formats-'));
  process.env.UV_SAMPLES = dir;
  const bytes = (n, fill) => Buffer.alloc(n, fill);
  // Files that are the wrong kind for their name, damaged, empty or unknown.
  await writeFile(join(dir, 'not-really.xlsx'), 'plain text pretending to be a spreadsheet\nsecond line\n');
  await writeFile(join(dir, 'broken.pdf'), Buffer.concat([Buffer.from('%PDF-1.4\n'), bytes(300, 0x41)]));
  await writeFile(join(dir, 'broken.docx'), Buffer.concat([Buffer.from('PK\x03\x04'), bytes(200, 0x00)]));
  await writeFile(join(dir, 'broken.png'), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bytes(100, 0x01)]));
  await writeFile(join(dir, 'empty.pdf'), Buffer.alloc(0));
  await writeFile(join(dir, 'mystery.bin'), Buffer.from(Array.from({ length: 600 }, (_, i) => (i * 7) % 256)));
  await writeFile(join(dir, 'config.json'), '{"name":"haorgrix","list":[1,2,3]}');
  await writeFile(join(dir, 'notes.txt'), 'just some text\n'.repeat(50));
  await writeFile(join(dir, 'note.rtf'), String.raw`{\rtf1\ansi Hello \b world\b0 \par Second paragraph}`);
  await writeFile(join(dir, 'mail.eml'), 'From: a@example.com\r\nTo: b@example.com\r\nSubject: Hello there\r\nDate: Thu, 5 Nov 2026 10:00:00 +0000\r\n\r\nBody of the message.\r\n');
  await copyFile(join(import.meta.dirname, 'samples', 'deck.pptx'), join(dir, 'deck.pptx'));
  // A few hundred bytes of XML that ask for a merge over every cell of the sheet (17 billion cells).
  const sales = await JSZip.loadAsync(await readFile(join(import.meta.dirname, 'samples', 'sales.xlsx')));
  const sheet1 = await sales.file('xl/worksheets/sheet1.xml').async('string');
  sales.file('xl/worksheets/sheet1.xml', sheet1.replace('</worksheet>', '<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells></worksheet>'));
  await writeFile(join(dir, 'merge-bomb.xlsx'), await sales.generateAsync({ type: 'nodebuffer' }));
  const zipOf = async (files, mimetype) => {
    const zip = new JSZip();
    if (mimetype) zip.file('mimetype', mimetype, { compression: 'STORE' });
    for (const [name, content] of Object.entries(files)) zip.file(name, content);
    return zip.generateAsync({ type: 'nodebuffer' });
  };
  const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"';
  await writeFile(join(dir, 'letter.odt'), await zipOf({ 'content.xml': `<?xml version="1.0"?><office:document-content ${ns}><office:body><office:text><text:p>Dear reader</text:p><text:p>Second paragraph</text:p></office:text></office:body></office:document-content>` }, 'application/vnd.oasis.opendocument.text'));
  await writeFile(join(dir, 'figures.ods'), await zipOf({ 'content.xml': `<?xml version="1.0"?><office:document-content ${ns}><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-row><table:table-cell office:value-type="string"><text:p>Item</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>Cost</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell office:value-type="string"><text:p>Pen</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="3"><text:p>3</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>` }, 'application/vnd.oasis.opendocument.spreadsheet'));
  await writeFile(join(dir, 'book.epub'), await zipOf({
    'META-INF/container.xml': '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/content.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Sample Book</dc:title><dc:creator>HaorGrix</dc:creator></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>',
    'OEBPS/c1.xhtml': '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter One</h1><p>It begins here.</p><img src="x.png" alt="cover"/><script>window.pwned=1</script></body></html>',
  }, 'application/epub+zip'));
  const tarHeader = (name, size) => { const b = Buffer.alloc(512); b.write(name, 0); b.write('0000644\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116); b.write(size.toString(8).padStart(11, '0') + '\0', 124); b.write('00000000000\0', 136); b.write('        ', 148); b.write('0', 156); b.write('ustar\0', 257); b.write('00', 263); let sum = 0; for (const v of b) sum += v; b.write(sum.toString(8).padStart(6, '0') + '\0 ', 148); return b; };
  const body = Buffer.from('hello from inside the archive\n');
  const pad = Buffer.alloc((512 - (body.length % 512)) % 512);
  const tar = Buffer.concat([tarHeader('docs/readme.txt', body.length), body, pad, Buffer.alloc(1024)]);
  await writeFile(join(dir, 'bundle.tar'), tar);
  await writeFile(join(dir, 'bundle.tgz'), gzipSync(tar));
  await writeFile(join(dir, 'log.txt.gz'), gzipSync(Buffer.from('compressed log line\n'.repeat(20))));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${file}`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered') || window.__sent.includes('renderFailed'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  return { page, errors };
}

const visibleText = (page) => page.$eval('#viewer-body', (el) => el.innerText);

for (const file of ['not-really.xlsx', 'broken.pdf', 'broken.docx', 'broken.png', 'empty.pdf', 'mystery.bin']) {
  test(`${file}: shows a preview, never an error`, async () => {
    const { page, errors } = await open(file);
    const text = await visibleText(page);
    assert.ok(!/failed to load/i.test(text), `no "Failed to load" in: ${text.slice(0, 120)}`);
    assert.equal(await page.isVisible('#fallback-viewer'), true, 'fallback page is shown');
    assert.equal(await page.isVisible('#error-pane'), false);
    assert.ok((await page.textContent('#fallback-title')).includes(file.split('.')[0]));
    for (const id of ['fb-open-text', 'fb-open-external', 'fb-reveal']) assert.equal(await page.isVisible(`#${id}`), true);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

for (const file of ['config.json', 'notes.txt']) {
  test(`${file}: opens in the text and code viewer, never an error`, async () => {
    const { page, errors } = await open(file);
    assert.equal(await page.isVisible('#code-viewer'), true, 'the code viewer is shown');
    assert.equal(await page.isVisible('#error-pane'), false);
    assert.ok((await page.textContent('#code-viewer')).length > 0);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('text and JSON show the content in the code viewer, binary shows a hex dump', async () => {
  let { page } = await open('config.json');
  assert.match(await page.textContent('#code-viewer'), /"name":\s*"haorgrix"/);
  await page.close();
  ({ page } = await open('mystery.bin'));
  assert.match(await page.textContent('#fallback-preview'), /^00000000 {2}/);
  await page.close();
});

test('a spreadsheet that claims a merge over every cell opens without freezing the viewer', async () => {
  const { page, errors } = await open('merge-bomb.xlsx');
  await page.waitForFunction(() => document.querySelector('#spreadsheet-viewer:not(.hidden) #spreadsheet-table, #fallback-viewer:not(.hidden), #error-pane:not(.hidden)'), null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => document.body.innerText.length > 0), true, 'the page is still responsive');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a renamed file is recognised by its content', async () => {
  const { page } = await open('not-really.xlsx');
  assert.match(await page.textContent('#fallback-preview'), /plain text pretending/);
  await page.close();
});

test('RTF and email open as documents', async () => {
  let { page } = await open('note.rtf');
  await page.waitForSelector('#doc-body p');
  assert.match(await page.textContent('#doc-body'), /Hello\s*world/);
  await page.close();
  ({ page } = await open('mail.eml'));
  await page.waitForSelector('#doc-body h1');
  assert.equal(await page.textContent('#doc-body h1'), 'Hello there');
  assert.match(await page.textContent('#doc-body'), /Body of the message/);
  await page.close();
});

test('the fallback buttons ask the host to act', async () => {
  const { page } = await open('mystery.bin');
  await page.click('#fb-open-text');
  await page.click('#fb-reveal');
  await page.click('#fb-open-external');
  const sent = await page.evaluate(() => window.__sent);
  for (const type of ['openAsText', 'reveal', 'openExternal']) assert.ok(sent.includes(type), `${type} was sent`);
  await page.close();
});

test('PowerPoint opens as slides', async () => {
  const { page, errors } = await open('deck.pptx');
  await page.waitForSelector('#pptx-root [role="group"]');
  assert.ok((await page.locator('#pptx-root [role="group"]').count()) >= 2);
  assert.deepEqual(errors, []);
  await page.close();
});

test('OpenDocument text and spreadsheet open', async () => {
  let { page } = await open('letter.odt');
  await page.waitForSelector('#doc-body p');
  assert.match(await page.textContent('#doc-body'), /Dear reader/);
  await page.close();
  ({ page } = await open('figures.ods'));
  await page.waitForSelector('#cell-2-1');
  assert.equal((await page.textContent('#cell-2-1')).trim(), 'Pen');
  await page.close();
});

test('EPUB opens, and scripts and images inside it are neutralised', async () => {
  const { page } = await open('book.epub');
  await page.waitForSelector('#doc-body h1');
  assert.match(await page.textContent('#doc-body'), /It begins here/);
  assert.equal(await page.locator('#doc-body img').count(), 0);
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  await page.close();
});

test('tar, tgz and gzip open as archives or previews', async () => {
  for (const file of ['bundle.tar', 'bundle.tgz']) {
    const { page } = await open(file);
    await page.waitForSelector('#zip-tree li');
    assert.match(await page.textContent('#zip-tree'), /readme\.txt/);
    await page.click('#zip-tree li button >> nth=-1');
    await page.waitForFunction(() => document.getElementById('zip-code-block').textContent.includes('hello from inside'));
    await page.close();
  }
  const { page } = await open('log.txt.gz');
  await page.waitForTimeout(600);
  const text = await visibleText(page);
  assert.match(text, /compressed log line/);
  await page.close();
});
