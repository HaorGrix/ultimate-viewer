// The Convert button for Mermaid and draw.io files: SVG output starts with <svg (after the XML line) and holds no script.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
let dir;
const DRAWIO = '<mxfile><diagram name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Box" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="10" y="10" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-diagrams-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'flow.mmd'), 'graph TD\n  A[Start] --> B[End]\n');
  await writeFile(join(dir, 'box.drawio'), DRAWIO);
  env = await start();
});
after(async () => { await env?.stop(); });

async function exportSvg(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  const items = await page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });
  const at = items.indexOf('Convert to SVG (.svg)...');
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 20000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  await page.close();
  return { sent, errors };
}

for (const [file, name, word] of [['flow.mmd', 'flow.svg', 'Start'], ['box.drawio', 'box.svg', 'Box']]) {
  test(`${file} converts to a safe SVG`, async () => {
    const { sent } = await exportSvg(file);
    assert.equal(sent.name, name);
    assert.equal(sent.format, 'svg');
    assert.ok(/^(<\?xml[^>]*>\s*)?<svg/.test(sent.text), sent.text.slice(0, 80));
    assert.ok(!/<script/i.test(sent.text));
    assert.ok(sent.text.includes(word));
  });
}
