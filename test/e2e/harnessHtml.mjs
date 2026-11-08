// Fills the script and style placeholders of harness.html from src/webview/scripts.json, so the browser tests load exactly what a real page loads.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const web = join(import.meta.dirname, '..', '..', 'src', 'webview');

export const readManifest = () => JSON.parse(readFileSync(join(web, 'scripts.json'), 'utf8'));

const tag = (file) => `<script src="/${file}"></script>`;

/** The harness always loads the Markdown group, like a Markdown page, so one page serves every test. */
export function renderHarness(template, manifest = readManifest()) {
  const styles = [...manifest.styles, ...manifest.richStyles].map((file) => `<link rel="stylesheet" href="/${file}">`);
  const after = [...manifest.libs, ...manifest.markdown.libs, manifest.markdownScript, ...manifest.markdown.scripts, ...manifest.scripts, ...manifest.tailLibs];
  return template
    .replace('<!--UV_STYLES-->', styles.join('\n'))
    .replace('<!--UV_PRE_SCRIPTS-->', manifest.preLibs.map(tag).join('\n'))
    .replace('<!--UV_SCRIPTS-->', after.map(tag).join('\n'));
}
