import { start } from '../../e2e/helpers.mjs';
const h = await start();
const { page, errors } = await h.open('');
console.log(await page.evaluate(() => ({ m: typeof UVMediaConvert, r: typeof UVRasterConvert, d: typeof UVDiagramConvert, mer: typeof mermaid, pur: typeof DOMPurify, dio: typeof UVDrawio, groups: (window.UVConvertGroups||[]).length, ac: typeof OfflineAudioContext })));
console.log(errors.slice(0,3));
await h.stop();
