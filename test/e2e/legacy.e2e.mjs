// Calendar, contact and mailbox files open in the legacy viewer, chosen by name because their content sniffs as plain text.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

const FILES = {
  'meeting.ics': 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1@example.invalid\r\nDTSTART:20260102T090000Z\r\nDTEND:20260102T100000Z\r\nSUMMARY:Planning meeting\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
  'jane.vcf': 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Jane Sample\r\nEMAIL:jane@example.invalid\r\nEND:VCARD\r\n',
  'inbox.mbox': 'From a@example.invalid Mon Jan  1 00:00:00 2026\nFrom: a@example.invalid\nSubject: Hello mailbox\n\nBody text.\n',
};
let env;
before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'uv-legacy-'));
  process.env.UV_SAMPLES = dir;
  for (const [name, text] of Object.entries(FILES)) await writeFile(join(dir, name), text);
  env = await start();
});
after(async () => { await env?.stop(); });

for (const [name, expected] of [['meeting.ics', /Planning meeting/], ['jane.vcf', /Jane Sample/], ['inbox.mbox', /Hello mailbox/]]) {
  test(`${name} opens in the legacy viewer and shows its content`, async () => {
    const { page } = await env.open(`file=${name}&csp=strict`);
    await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 20000 });
    assert.equal(await page.isVisible('#legacy-viewer'), true, 'the legacy viewer is shown');
    assert.match(await page.innerText('#legacy-viewer'), expected);
    await page.close();
  });
}
