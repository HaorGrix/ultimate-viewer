/* global MessageEvent */
// Shared by the theme audit: the host's review messages, so every new state of the Changes UI is audited.
const baselines = [{ kind: 'previous', available: true, bytes: 10 }, { kind: 'git', available: true, bytes: 9 }, { kind: 'saved', available: false }];
const base = { type: 'reviewState', enabled: true, autoShowChip: true, baselines, undoRevert: true, textual: true };
const send = (page, data) => page.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: d })), data);

const summary = {
  status: 'changed', engine: 'lines', headline: { area: 'lines', count: 3 }, sizeBefore: 10, sizeAfter: 12,
  groups: [{ area: 'lines', total: 3, items: [
    { change: 'changed', location: 'line 3', before: 'old text', after: 'new text', place: { kind: 'line', line: 3 } },
    { change: 'added', location: 'line 5', after: 'added line', place: { kind: 'line', line: 5 } },
    { change: 'removed', location: 'after line 7', before: 'removed line' },
  ] }],
  unified: '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n',
};

/** Chip after a live reload, then the open panel with a list, then the panel with a notice. */
export const reviewTextStates = [
  ['review chip after a reload', async (p) => { await send(p, { ...base, auto: true, baseline: 'previous', summary }); await p.waitForSelector('#uv-review-chip:not(.hidden)'); }],
  ['review panel with changes', async (p) => { await send(p, { ...base, baseline: 'previous', summary, notice: { code: 'reverted' } }); await p.click('#global-tb-review'); await p.waitForSelector('#uv-review:not(.hidden)'); }],
];

/** The panel for a picture: the heat map view, drawn from a tiny synthetic baseline. */
export const reviewImageStates = [
  ['review panel with picture difference', async (p) => {
    const summaryImage = { status: 'changed', engine: 'image', headline: { area: 'image', count: 1 }, sizeBefore: 1, sizeAfter: 2, groups: [], image: { before: null, after: null } };
    await send(p, { ...base, baseline: 'previous', summary: summaryImage });
    await p.click('#global-tb-review');
    await p.waitForFunction(() => (window.__posted || []).some((m) => m.type === 'reviewImage'));
    const base64 = await p.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 8; c.height = 8;
      const x = c.getContext('2d');
      x.fillStyle = '#336699'; x.fillRect(0, 0, 8, 8);
      return c.toDataURL('image/png').split(',')[1];
    });
    await send(p, { type: 'reviewImageData', baseline: 'previous', base64 });
    await p.waitForSelector('#uv-review-pixels');
    await p.click('#uv-review-image button:has-text("Difference")');
  }],
];
