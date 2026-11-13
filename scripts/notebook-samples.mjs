// Builders for the notebook samples: one notebook with every output type, a nbformat 3 notebook, a hostile one
// that must stay inert, and a deeply nested one. Used by scripts/make-samples.mjs and test/e2e/notebook.e2e.mjs.
import { Buffer } from 'node:buffer';

const RED_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
const GIF = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40"><rect width="80" height="40" fill="#29abe2"/><circle cx="20" cy="20" r="10" fill="#ef9a3d"/></svg>';

const lines = (text) => text.split('\n').map((line, i, all) => (i < all.length - 1 ? line + '\n' : line)).filter((line) => line !== '');

/** A PNG whose header claims 40000 x 40000 pixels in a few dozen bytes: small on disk, gigabytes once decoded. */
function pixelBombPng() {
  const header = Buffer.alloc(8 + 25 + 12);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(40000, 16);
  header.writeUInt32BE(40000, 20);
  header[24] = 8;
  header[25] = 6;
  header.write('IEND', 8 + 25 + 4, 'latin1');
  return header.toString('base64');
}

const notebook = (cells, extra = {}) => ({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' }, ...extra },
  cells,
});

const md = (source) => ({ cell_type: 'markdown', metadata: {}, source: lines(source) });
const code = (source, outputs, count) => ({ cell_type: 'code', metadata: {}, execution_count: count, source: lines(source), outputs });

/** A notebook with every output type the viewer draws, and the ones it refuses to run. */
export function allOutputsNotebook() {
  return notebook([
    md('# Every output type\n\nA notebook with **bold**, *italic*, a [link](https://example.com), inline maths $e^{i\\pi}+1=0$ and a list:\n\n- one\n- two\n\n## Streams and errors'),
    code('import sys\nprint("hello from stdout")\nprint("warning from stderr", file=sys.stderr)', [
      { output_type: 'stream', name: 'stdout', text: ['hello from stdout\n', '\u001b[31mred\u001b[0m \u001b[1;32mbold green\u001b[0m \u001b[38;5;208morange\u001b[0m \u001b[38;2;10;200;250mtruecolor\u001b[0m \u001b[44;37mon blue\u001b[0m\n'] },
      { output_type: 'stream', name: 'stderr', text: 'warning from stderr\n' },
    ], 1),
    md('## Results'),
    code('df', [
      { output_type: 'execute_result', execution_count: 2, metadata: {}, data: { 'text/plain': ['   a  b\n', '0  1  2'], 'text/html': ['<table><thead><tr><th></th><th>a</th><th>b</th></tr></thead><tbody><tr><th>0</th><td>1</td><td>2</td></tr></tbody></table>'] } },
    ], 2),
    code('display(...)', [
      { output_type: 'display_data', metadata: {}, data: { 'image/png': RED_PNG, 'text/plain': '<PNG>' } },
      { output_type: 'display_data', metadata: {}, data: { 'image/gif': GIF, 'text/plain': '<GIF>' } },
      { output_type: 'display_data', metadata: {}, data: { 'image/jpeg': JPEG, 'text/plain': '<JPEG>' } },
      { output_type: 'display_data', metadata: {}, data: { 'image/svg+xml': [SVG], 'text/plain': '<SVG>' } },
      { output_type: 'display_data', metadata: {}, data: { 'text/markdown': ['### Markdown output\n', '\n', 'With `code` and **bold**.'] } },
      { output_type: 'display_data', metadata: {}, data: { 'text/latex': '\\frac{a}{b} = \\sqrt{c^2}' } },
      { output_type: 'display_data', metadata: {}, data: { 'application/json': { name: 'viewer', list: [1, 2, { deep: true }], nested: { a: { b: { c: null } } } } } },
    ], 3),
    code('1 / 0', [
      { output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[0;31m---------------------------------------------------------------------------\u001b[0m', '\u001b[0;31mZeroDivisionError\u001b[0m                         Traceback (most recent call last)', 'Cell \u001b[0;32mIn[4], line 1\u001b[0m\n\u001b[0;32m----> 1\u001b[0m \u001b[38;5;241m1\u001b[39m \u001b[38;5;241m/\u001b[39m \u001b[38;5;241m0\u001b[39m', '\u001b[0;31mZeroDivisionError\u001b[0m: division by zero'] },
    ], 4),
    md('## Not run'),
    code('widget', [
      { output_type: 'display_data', metadata: {}, data: { 'application/javascript': 'window.__ranScript = true;', 'application/vnd.jupyter.widget-view+json': { model_id: 'abc', version_major: 2, version_minor: 0 }, 'text/plain': 'IntSlider(value=3)' } },
      { output_type: 'display_data', metadata: {}, data: { 'application/javascript': 'window.__ranScript = true;' } },
    ], 5),
    md('## Long output'),
    code('for i in range(3000): print(i)', [
      { output_type: 'stream', name: 'stdout', text: Array.from({ length: 3000 }, (_, i) => `line ${i} of a long output\n`) },
    ], 6),
    { cell_type: 'raw', metadata: {}, source: ['A raw cell, shown as it is.'] },
  ]);
}

/** A notebook in the old nbformat 3 layout: worksheets, input, pyout, pyerr and heading cells. */
export function legacyNotebook() {
  return {
    nbformat: 3,
    nbformat_minor: 0,
    metadata: { language: 'python' },
    worksheets: [{
      cells: [
        { cell_type: 'heading', level: 2, metadata: {}, source: ['Legacy notebook'] },
        { cell_type: 'markdown', metadata: {}, source: ['Written in **nbformat 3**.'] },
        { cell_type: 'code', language: 'python', metadata: {}, prompt_number: 1, input: ['print(1 + 1)', '1 + 1'], outputs: [
          { output_type: 'stream', stream: 'stdout', text: ['2\n'] },
          { output_type: 'pyout', prompt_number: 1, text: ['2'], png: RED_PNG },
        ] },
        { cell_type: 'code', language: 'python', metadata: {}, prompt_number: 2, input: ['1/0'], outputs: [
          { output_type: 'pyerr', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['ZeroDivisionError: division by zero'] },
        ] },
      ],
    }],
  };
}

/**
 * A notebook that tries everything: script in HTML output and in Markdown, event handlers, javascript: links,
 * remote loads, a hostile SVG, a pixel-bomb image, mislabeled image data, deeply nested JSON and terminal escape tricks.
 * Every attempt sets window.__pwned to a number, so a test can see which one ran. With `oversize` it also carries an
 * image string over the size cap (15 MB), which is too large to keep in the sample folder.
 * @param {{ oversize?: boolean }} [options]
 */
export function hostileNotebook(options = {}) {
  let nested = {};
  // 300 levels is far past the 12-level tree limit yet small enough for JSON.stringify on Windows, whose call stack is shallower.
  for (let i = 0; i < 300; i++) nested = { a: nested };
  const outputs = [
    { output_type: 'display_data', metadata: {}, data: { 'text/html': '<script>window.__pwned=5</script><p onclick="window.__pwned=6" onmouseover="window.__pwned=6">visible html</p><img src="x" onerror="window.__pwned=7"><img src="https://evil.example/pixel.png"><a href="javascript:window.__pwned=8">js link</a><iframe srcdoc="<script>parent.__pwned=9</script>"></iframe><style>@import url(https://evil.example/x.css)</style><svg><script>window.__pwned=10</script></svg><form action="https://evil.example"><input name="x"></form>' } },
    { output_type: 'display_data', metadata: {}, data: { 'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__pwned=11" width="40" height="40"><script>window.__pwned=12</script><foreignObject><iframe src="https://evil.example"/></foreignObject><image href="https://evil.example/x.png"/><a href="javascript:window.__pwned=13"><rect width="40" height="40"/></a></svg>' } },
    { output_type: 'display_data', metadata: {}, data: { 'image/png': pixelBombPng(), 'text/plain': 'pixel bomb' } },
    { output_type: 'display_data', metadata: {}, data: { 'image/png': Buffer.from('<script>window.__pwned=14</script>').toString('base64'), 'text/plain': 'not a png' } },
    { output_type: 'display_data', metadata: {}, data: { 'image/png': '!!!not base64!!!', 'text/plain': 'bad base64' } },
    { output_type: 'display_data', metadata: {}, data: { 'application/json': nested } },
    { output_type: 'display_data', metadata: {}, data: { 'application/javascript': 'window.__pwned=15', 'text/javascript': 'window.__pwned=16' } },
    { output_type: 'stream', name: 'stdout', text: '<b>not bold</b><img src=x onerror="window.__pwned=17">\n\u001b]8;;javascript:window.__pwned=18\u0007link text\u001b]8;;\u0007\n\u001b[2J\u001b[999999999m\u001b[38;2;999;-1;abc;m \u001b[48;5;99999mclamped\u001b[0m\n' },
    { output_type: 'error', ename: '<img src=x onerror="window.__pwned=19">', evalue: '</pre><script>window.__pwned=20</script>', traceback: ['\u001b[31m<script>window.__pwned=21</script>\u001b[0m'] },
  ];
  if (options.oversize) outputs.push({ output_type: 'display_data', metadata: {}, data: { 'image/png': 'A'.repeat(15000000), 'text/plain': 'oversize' } });
  return notebook([
    md('# Hostile notebook\n\n<script>window.__pwned=1</script>\n\n<img src="x" onerror="window.__pwned=2">\n\n[click](javascript:window.__pwned=3) <a href="javascript:window.__pwned=4">x</a> <a href="https://example.com" target="_blank">remote</a>\n\n<iframe src="https://evil.example"></iframe>\n\n![remote](https://evil.example/a.png)\n\n$$\\href{javascript:window.__pwned=22}{x}$$'),
    code('</code></pre><img src=x onerror="window.__pwned=23">', outputs, 1),
  ], { widgets: { 'application/vnd.jupyter.widget-state+json': { state: { evil: { model_name: 'EvilModel' } } } } });
}

/**
 * A notebook file whose JSON output nests 200000 levels deep. Depending on the JavaScript engine the parser either
 * refuses it ("too deep") or reads it and the tree stops at 12 levels. It must never crash the page.
 */
export function deepNestingNotebookText() {
  const depth = 200000;
  return '{"nbformat":4,"metadata":{},"cells":[{"cell_type":"code","source":"","execution_count":1,"metadata":{},"outputs":[{"output_type":"display_data","metadata":{},"data":{"application/json":'
    + '['.repeat(depth) + ']'.repeat(depth) + '}}]}]}';
}

export const toText = (notebookObject) => JSON.stringify(notebookObject, null, 1);
