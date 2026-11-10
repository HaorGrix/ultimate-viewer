// The "Open in <editor> editor" button in the shared header: it exists for every viewer, is named after the running editor,
// is keyboard operable, and sends the switch messages. The host side is covered by the integration suite.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'uv-switch-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'notes.csv'), 'a,b\n1,2\n');
  await writeFile(join(dir, 'doc.md'), '# Title\n\nBody.\n');
  await writeFile(join(dir, 'blob.bin'), Buffer.from([0, 1, 2, 3, 255, 254]));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, extra = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict${extra}`);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors };
}

for (const file of ['notes.csv', 'doc.md', 'blob.bin']) {
  test(`${file}: the button is in the header, named after the editor, and sends the switch`, async () => {
    const { page, errors } = await open(file, '&appName=Antigravity');
    const button = page.locator('#viewer-header #global-tb-texteditor');
    await button.waitFor({ state: 'visible' });
    assert.equal((await button.textContent()).trim(), 'Open in Antigravity editor');
    assert.equal(await button.getAttribute('aria-label'), 'Open in Antigravity editor');
    assert.ok((await button.boundingBox()).height >= 24, 'touch target is at least 24px');
    await button.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__sent.includes('openInTextEditor'));
    await button.press('ContextMenu');
    await page.waitForFunction(() => window.__sent.includes('rememberTextEditor'));
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('an empty editor name falls back to the generic label', async () => {
  const { page } = await open('doc.md', '&appName=');
  assert.equal((await page.locator('#global-tb-texteditor').textContent()).trim(), 'Open in the text editor');
  await page.close();
});

test('markup in the editor name is never rendered', async () => {
  const { page } = await open('doc.md', '&appName=' + encodeURIComponent('<img src=x onerror=alert(1)>Evil'));
  assert.equal(await page.locator('#global-tb-texteditor img').count(), 0);
  assert.ok(!(await page.locator('#global-tb-texteditor').textContent()).includes('<'));
  await page.close();
});

test('the button does not make the header overflow at 320px', async () => {
  const { page } = await env.open('file=doc.md&csp=strict&appName=Antigravity', { width: 320, height: 640 });
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 30000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(overflow, false);
  await page.close();
});
