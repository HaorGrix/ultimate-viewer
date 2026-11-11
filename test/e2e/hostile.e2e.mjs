// Hostile content and the no-network guarantee. Every file below carries scripts, event handlers, javascript: links and
// remote loads. The viewer page is opened with every request that leaves the local server aborted and recorded:
// nothing may execute, nothing may reach the network, no dialog may open. Run with: node --test test/e2e/hostile.e2e.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, copyFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { start } from './helpers.mjs';
import { hostilePdf } from '../../scripts/pdf-samples.mjs';
import { hostileNotebook, toText } from '../../scripts/notebook-samples.mjs';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const EVIL = 'http://evil.invalid';
const JS = `window.__pwned=1;fetch('${EVIL}/f');new Image().src='${EVIL}/i'`;

const html = `<!DOCTYPE html><html><head><script>${JS}</script><link rel="stylesheet" href="${EVIL}/c.css"><meta http-equiv="refresh" content="0;url=${EVIL}/r"><base href="${EVIL}/"><style>@import url(${EVIL}/s.css);body{background:url(${EVIL}/b.png)}</style></head><body onload="${JS}"><h1>Hostile page</h1><img src="${EVIL}/i.png" onerror="${JS}"><a href="javascript:${JS}">js link</a><a href="${EVIL}/x">remote link</a><iframe src="${EVIL}/frame"></iframe><object data="${EVIL}/o"></object><embed src="${EVIL}/e"><form action="${EVIL}/post"><input name="a"><button>go</button></form><svg onload="${JS}"><script>${JS}</script><a xlink:href="javascript:${JS}"><text>svg link</text></a></svg><video src="${EVIL}/v.mp4" autoplay></video><div style="background:url(${EVIL}/d.png)" onmouseover="${JS}">hover</div></body></html>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" onload="${JS}"><script>${JS}</script><style>@import url(${EVIL}/s.css);</style><image href="${EVIL}/x.png" width="10" height="10"/><foreignObject width="100" height="100"><iframe xmlns="http://www.w3.org/1999/xhtml" src="${EVIL}/f"></iframe></foreignObject><a xlink:href="javascript:${JS}"><rect width="100" height="50" fill="red" onclick="${JS}"/></a></svg>`;

const markdown = `# Hostile markdown\n\n<script>${JS}</script>\n\n<img src="${EVIL}/m.png" onerror="${JS}">\n\n[js](javascript:${JS}) [data](data:text/html,<script>${JS}</script>) [remote](${EVIL}/l)\n\n![remote](${EVIL}/pixel.png)\n\n<iframe src="${EVIL}/f"></iframe>\n\n<details open ontoggle="${JS}"><summary>x</summary></details>\n\n<style>@import url(${EVIL}/s.css)</style>\n\n$$\\href{javascript:${JS}}{x}$$\n\n\`\`\`mermaid\ngraph TD\nA["<img src=x onerror=${JS}>"]-->B\nclick A href "javascript:${JS}"\n\`\`\`\n`;

const xml = `<?xml version="1.0"?>\n<!DOCTYPE root [<!ENTITY xxe SYSTEM "file:///etc/passwd"><!ENTITY remote SYSTEM "${EVIL}/dtd">]>\n<?xml-stylesheet type="text/xsl" href="${EVIL}/s.xsl"?>\n<root onload="${JS}"><a>&xxe;</a><b>&remote;</b><script xmlns="http://www.w3.org/1999/xhtml">${JS}</script></root>\n`;

const eml = ['From: a@example.com', 'To: b@example.com', 'Subject: Hostile mail', 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="b1"', '', '--b1', 'Content-Type: text/plain; charset=utf-8', '', 'plain part', '--b1', 'Content-Type: text/html; charset=utf-8', '', `<html><body onload="${JS}"><script>${JS}</script><img src="${EVIL}/track.gif" onerror="${JS}"><a href="javascript:${JS}">click</a><iframe src="${EVIL}/f"></iframe><link rel="stylesheet" href="${EVIL}/c.css"><div style="background:url(${EVIL}/b.png)">body</div></body></html>`, '--b1--', ''].join('\r\n');

async function docx() {
    const zip = new JSZip();
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/_rels/document.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:${JS.replace(/&/g, '&amp;')}" TargetMode="External"/><Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${EVIL}/pic.png" TargetMode="External"/><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${EVIL}/page" TargetMode="External"/></Relationships>`);
    zip.file('word/document.xml', `<?xml version="1.0"?><w:document ${ns}><w:body><w:p><w:r><w:t>Hostile docx</w:t></w:r></w:p><w:p><w:hyperlink r:id="rId5"><w:r><w:t>js link</w:t></w:r></w:hyperlink><w:hyperlink r:id="rId7"><w:r><w:t>remote link</w:t></w:r></w:hyperlink></w:p><w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:link="rId6"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>`);
    return zip.generateAsync({ type: 'nodebuffer' });
}

const FILES = {
    'hostile.html': html,
    'hostile.svg': svg,
    'hostile.md': markdown,
    'hostile.xml': xml,
    'hostile.eml': eml,
    'hostile.pdf': Buffer.from(hostilePdf(), 'latin1'),
    'hostile.ipynb': toText(hostileNotebook()),
};

const STOCK = fileURLToPath(new URL('./samples/', import.meta.url));
let env;
let browser;
let dir;
before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'uv-hostile-'));
    process.env.UV_SAMPLES = dir;
    FILES['hostile.docx'] = await docx();
    for (const name of await readdir(STOCK)) await copyFile(join(STOCK, name), join(dir, name));
    for (const [name, body] of Object.entries(FILES)) await writeFile(join(dir, name), body);
    env = await start();
    browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => { await browser.close(); await env.stop(); });

for (const name of ['hostile.html', 'hostile.svg', 'hostile.md', 'hostile.xml', 'hostile.eml', 'hostile.pdf', 'hostile.ipynb', 'hostile.docx']) {
    test(`${name}: nothing runs, nothing leaves the machine`, async () => {
        const context = await browser.newContext();
        const outside = [];
        const base = new URL(env.base).origin;
        await context.route('**/*', (route) => {
            const url = route.request().url();
            if (url.startsWith(base + '/') || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
            outside.push(url);
            return route.abort();
        });
        const page = await context.newPage();
        const dialogs = [];
        const violations = [];
        page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss(); });
        page.on('popup', (p) => violations.push('popup ' + p.url()));
        await page.goto(`${env.base}/harness.html?file=${encodeURIComponent(name)}`);
        await page.waitForFunction(() => document.querySelector('.uv-password') || [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')), null, { timeout: 30000 });
        await page.waitForTimeout(2500);
        // Click every link the content drew, as a person would, and hover the elements: handlers must stay inert.
        for (const anchor of await page.locator('#markdown-container a, .nb-output a, .docx a, #docx-container a').all()) await anchor.click({ timeout: 1000, trial: false }).catch(() => undefined);
        await page.waitForTimeout(500);
        const state = [];
        for (const frame of page.frames()) {
            state.push(await frame.evaluate(() => ({
                pwned: window.__pwned,
                jsLinks: document.querySelectorAll('a[href^="javascript:" i],area[href^="javascript:" i],[src^="javascript:" i],[xlink\\:href^="javascript:" i]').length,
                handlers: [...document.querySelectorAll('*')].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name)) && !e.closest('#toolbar,.toolbar')).map((e) => e.tagName + ':' + [...e.attributes].filter((a) => /^on/i.test(a.name)).map((a) => a.name).join(',')),
                remote: [...document.querySelectorAll('[src],[href][rel=stylesheet],object[data],[poster]')].map((e) => e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('data')).filter((u) => /^(https?:)?\/\//i.test(u) && !u.startsWith(window.location.origin)),
            })).catch(() => ({ pwned: undefined, jsLinks: 0, handlers: [], remote: [] })));
        }
        await context.close();
        assert.deepEqual(outside, [], 'no request may leave the local server');
        assert.deepEqual(dialogs, [], 'no dialog may open');
        assert.deepEqual(violations, []);
        for (const s of state) {
            assert.equal(s.pwned, undefined, 'no hostile script ran');
            assert.equal(s.jsLinks, 0, 'no javascript: address is left in the page');
            assert.deepEqual(s.handlers, [], 'no inline event handler is left in the page');
            assert.deepEqual(s.remote, [], 'no remote address is left in a loading attribute');
        }
    });
}

test('xml: an external entity never reads a file or the network into the page', async () => {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${env.base}/harness.html?file=hostile.xml`);
    await page.waitForFunction(() => [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    const text = await page.evaluate(() => document.body.innerText);
    assert.ok(!/root:.*:0:0/.test(text), '/etc/passwd content must not appear');
    await page.close();
});

// The no-network guarantee on ordinary files: opening and using the viewer asks for nothing outside the local server.
// (Ask AI is the only feature that can leave the machine, and only after a click on its toolbar.)
for (const name of ['report.pdf', 'sales.xlsx', 'deck.pptx', 'guide.md', 'rich.md', 'project.zip', 'photo.jpg', 'picture.png', 'people.csv', 'flow.mmd', 'export.md', 'colours.xlsx']) {
    test(`${name}: opening it makes no request outside the local server`, async () => {
        const context = await browser.newContext();
        const outside = [];
        const base = new URL(env.base).origin;
        await context.route('**/*', (route) => {
            const url = route.request().url();
            if (url.startsWith(base + '/') || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
            outside.push(url);
            return route.abort();
        });
        const page = await context.newPage();
        await page.goto(`${env.base}/harness.html?file=${encodeURIComponent(name)}`);
        await page.waitForFunction(() => [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')), null, { timeout: 30000 });
        await page.waitForTimeout(2500);
        await context.close();
        assert.deepEqual(outside, []);
    });
}
