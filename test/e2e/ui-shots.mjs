// Page screenshots of one file per viewer family at 1280x800 and 320x568, for the UX review.
// Usage: UV_SAMPLES=<samples folder> UV_OUT=<folder> node test/e2e/ui-shots.mjs
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';

const FILES = (process.env.UV_FILES || 'sales.xlsx|report.pdf|guide.md|report.docx|photo.png|shop.sqlite|all-outputs.ipynb|data.parquet|app.ts|bundle.zip|deck.pptx|sample.otf|flow.drawio|random.xyz').split('|');
const out = process.env.UV_OUT;
const env = await start();
for (const theme of ['Dark+', 'Light+']) {
  for (const file of FILES) {
    for (const [w, h] of [[1280, 800], [320, 568]]) {
      const { page } = await env.open(`file=${file}&themeJson=${encodeURIComponent(JSON.stringify(THEMES[theme]))}`, { width: w, height: h });
      await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(2000);
      await page.screenshot({ path: `${out}/${file.replace(/\W/g, '_')}-${theme.replace('+', '')}-${w}.png` });
      await page.close();
    }
  }
}
await env.stop();
