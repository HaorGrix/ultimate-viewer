// Generates test/e2e/samples/deck.pptx: title slide, bullets with notes, table, picture.
import PptxGenJS from 'pptxgenjs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(fileURLToPath(new URL('..', import.meta.url)), 'test', 'e2e', 'samples', 'deck.pptx');
// 1x1 PNG
const PNG = 'image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_16x9';

const title = pptx.addSlide();
title.addText('Quarterly Review', { x: 0.5, y: 1.5, w: 9, h: 1, fontSize: 40, bold: true, color: '1F2933' });
title.addText('Prepared for the board', { x: 0.5, y: 2.7, w: 9, h: 0.6, fontSize: 20, italic: true, color: '444444' });

const bullets = pptx.addSlide();
bullets.addText('Highlights', { x: 0.5, y: 0.3, w: 9, h: 0.8, fontSize: 30, bold: true, color: '1F2933' });
bullets.addText(
  [
    { text: 'Revenue grew 12 percent', options: { bullet: true, breakLine: true } },
    { text: 'Churn fell to 2 percent', options: { bullet: true, breakLine: true } },
    { text: 'Three new regions opened', options: { bullet: { type: 'number' } } },
  ],
  { x: 0.5, y: 1.3, w: 9, h: 2.5, fontSize: 20, color: '222222' },
);
bullets.addNotes('Mention the churn improvement first.');

const table = pptx.addSlide();
table.addTable(
  [
    [{ text: 'Region', options: { bold: true } }, { text: 'Sales', options: { bold: true } }],
    ['North', '120'],
    ['South', '95'],
  ],
  { x: 0.5, y: 1, w: 6, fontSize: 16, color: '222222' },
);

const picture = pptx.addSlide();
picture.addImage({ data: PNG, x: 1, y: 1, w: 3, h: 2, altText: 'Sample picture' });

await writeFile(out, Buffer.from(await pptx.write({ outputType: 'nodebuffer' })));
