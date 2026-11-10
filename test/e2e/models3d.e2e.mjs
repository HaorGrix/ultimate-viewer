// 3D, CAD and map viewers in a real browser: statistics for a mesh (with or without WebGL), the DXF drawing, STEP structure,
// a KML/GeoJSON map with its feature table, and keyboard operation of the map canvas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uv-3d-'));
const lines = (...l) => l.join('\n') + '\n';
const files = {
  'tri.stl': 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n',
  'route.kml': '<kml><Placemark><name>Head office</name><Point><coordinates>90.4,23.8</coordinates></Point></Placemark><Placemark><name>Road</name><LineString><coordinates>90.4,23.8 90.5,23.9</coordinates></LineString></Placemark></kml>',
  'areas.geojson': JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'Zone A', pop: 5 }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 4], [0, 0]]] } }] }),
  'draw.dxf': lines('0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', 'L1', '10', '0', '20', '0', '11', '10', '21', '5', '0', 'CIRCLE', '10', '5', '20', '5', '40', '2', '0', 'ENDSEC', '0', 'EOF'),
  'part.step': "ISO-10303-21;\nHEADER;\nFILE_NAME('part.step','2026',('A'),('B'),'','','');\nFILE_SCHEMA(('AP214'));\nENDSEC;\nDATA;\n#1=CARTESIAN_POINT('',(0.,0.,0.));\n#2=CARTESIAN_POINT('',(1.,0.,0.));\nENDSEC;\nEND-ISO-10303-21;\n",
  'fake.stl': 'not a model at all',
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));
async function open(name) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(name)}`);
  return { page, errors };
}

test('STL: the statistics list vertices and faces', async () => {
  const { page } = await open('tri.stl');
  await page.waitForSelector('#model-root .m3-table', { timeout: 20000 });
  assert.equal(await visiblePane(page), 'model-viewer');
  const text = await page.textContent('#model-root');
  assert.match(text, /Vertices\s*3/);
  assert.match(text, /Faces\s*1/);
  await page.close();
});

test('KML: the map canvas and feature table', async () => {
  const { page, errors } = await open('route.kml');
  await page.waitForSelector('#map-root canvas', { timeout: 20000 });
  assert.equal(await visiblePane(page), 'map-viewer');
  assert.match(await page.textContent('#map-root .m3-features'), /Head office/);
  const before = await page.evaluate(() => document.querySelector('#map-root canvas').toDataURL().length);
  await page.focus('#map-root canvas');
  for (let i = 0; i < 3; i++) await page.keyboard.press('+');
  const after = await page.evaluate(() => document.querySelector('#map-root canvas').toDataURL().length);
  assert.notEqual(before, after);
  assert.deepEqual(errors, []);
  await page.close();
});

test('GeoJSON: the map opens with its properties', async () => {
  const { page } = await open('areas.geojson');
  await page.waitForSelector('#map-root .m3-features', { timeout: 20000 });
  assert.match(await page.textContent('#map-root .m3-features'), /Zone A/);
  await page.close();
});

test('DXF: the drawing is an image and layers are listed', async () => {
  const { page } = await open('draw.dxf');
  await page.waitForSelector('#model-root img.m3-svg', { timeout: 20000 });
  assert.match(await page.getAttribute('#model-root img.m3-svg', 'src'), /^blob:/);
  assert.match(await page.textContent('#model-root'), /L1/);
  await page.close();
});

test('STEP: the structure is listed and no geometry is claimed', async () => {
  const { page } = await open('part.step');
  await page.waitForSelector('#model-root .m3-table', { timeout: 20000 });
  const text = await page.textContent('#model-root');
  assert.match(text, /CARTESIAN_POINT/);
  assert.match(text, /not drawn/);
  await page.close();
});

test('a file that is not a model falls back to the preview page', async () => {
  const { page } = await open('fake.stl');
  await page.waitForFunction(() => [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden') && p.id !== 'model-viewer'), null, { timeout: 20000 });
  assert.notEqual(await visiblePane(page), 'model-viewer');
  await page.close();
});
