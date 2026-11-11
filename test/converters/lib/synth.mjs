/* Small valid sample files for source types the real-file corpus lacks. Every file is built here from plain text or by the
 * repository's own fixture builders; the text holds Bengali, Arabic, Hindi, Chinese, Japanese and an emoji on purpose. */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../helpers/statFixtures.js';
import { parquetBytes } from '../../../scripts/data-samples.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const enc = (s) => new TextEncoder().encode(s);
export const MULTI = ['বাংলা লেখা', 'مرحبا بالعالم', 'हिन्दी पाठ', '中文文本', '日本語のテキスト', 'emoji 😀'];

const OBJ = 'o tri\nv 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\nf 1 2 4\nf 1 3 4\nf 2 3 4\n';
const PLY = 'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 4\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n0 0 1\n3 0 1 2\n3 0 1 3\n3 0 2 3\n3 1 2 3\n';
const STL = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nfacet normal 0 1 0\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 0 1\nendloop\nendfacet\nendsolid t\n';
const GEOJSON = JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { name: 'Dhaka ঢাকা', id: 1 }, geometry: { type: 'Point', coordinates: [90.4125, 23.8103] } },
    { type: 'Feature', properties: { name: 'Route 路线' }, geometry: { type: 'LineString', coordinates: [[90.4, 23.8], [90.5, 23.9], [90.6, 24.0]] } },
    { type: 'Feature', properties: { name: 'Area' }, geometry: { type: 'Polygon', coordinates: [[[90, 23], [91, 23], [91, 24], [90, 23]]] } }] });
const KML = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Dhaka ঢাকা</name><Point><coordinates>90.4125,23.8103,0</coordinates></Point></Placemark><Placemark><name>Route</name><LineString><coordinates>90.4,23.8,0 90.5,23.9,0 90.6,24.0,0</coordinates></LineString></Placemark></Document></kml>';
const GPX = '<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="23.8103" lon="90.4125"><name>Dhaka ঢাকা</name></wpt><trk><name>Track</name><trkseg><trkpt lat="23.8" lon="90.4"><ele>5</ele></trkpt><trkpt lat="23.9" lon="90.5"><ele>6</ele></trkpt><trkpt lat="24.0" lon="90.6"><ele>7</ele></trkpt></trkseg></trk></gpx>';
const TOML = 'title = "Config 設定"\n[owner]\nname = "বাংলা"\nids = [1, 2, 3]\n[db]\nport = 5432\nenabled = true\n';
const YML = 'title: Config 設定\nowner:\n  name: বাংলা\n  ids: [1, 2, 3]\ndb:\n  port: 5432\n  enabled: true\n';
const PLIST = '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>name</key><string>বাংলা</string><key>n</key><integer>3</integer><key>list</key><array><string>a</string><string>b</string></array></dict></plist>';
const JSONL = '{"id":1,"name":"Ann","note":"বাংলা"}\n{"id":2,"name":"Bob","note":"中文"}\n{"id":3,"name":"Cy","note":"😀"}\n';
const CODE = '# Sample\n// বাংলা লেখা مرحبا हिन्दी 中文 日本語 😀\nfunction add(a, b) {\n  return a + b; /* sum */\n}\nconst s = "<tag> & \\"quote\\"";\n';
const crt = () => new Uint8Array(readFileSync(join(ROOT, 'test/fixtures/crypto/ec.crt')));

/** @returns {Promise<Array<{name: string, bytes: Uint8Array}>>} */
export async function synth(ext, group) {
    const one = (name, bytes) => [{ name: 'synth-' + name, bytes: typeof bytes === 'string' ? enc(bytes) : bytes }];
    switch (ext) {
        case 'obj': return one('tri.obj', OBJ);
        case 'ply': return one('tri.ply', PLY);
        case 'stl': return one('tri.stl', STL);
        case 'geojson': return one('places.geojson', GEOJSON);
        case 'kml': return one('places.kml', KML);
        case 'gpx': return one('track.gpx', GPX);
        case 'toml': return one('config.toml', TOML);
        case 'yml': return one('config.yml', YML);
        case 'plist': return one('info.plist', PLIST);
        case 'jsonl': case 'ndjson': return one('rows.' + ext, JSONL);
        case 'pem': case 'cer': return one('cert.' + ext, crt());
        case 'dta': return [{ name: 'synth-114.dta', bytes: S.dta114Bytes() }, { name: 'synth-118.dta', bytes: S.dta118Bytes() }];
        case 'sav': return one('plain.sav', S.savBytes(false));
        case 'xpt': return one('t.xpt', S.xptBytes());
        case 'sas7bdat': return one('t.sas7bdat', S.sasBytes());
        case 'rds': return one('t.rds', S.rdsGzip());
        case 'rdata': case 'rda': return one('t.' + ext, S.rdataGzip());
        case 'orc': return one('t.orc', S.orcBytes());
        case 'parq': case 'pq': return one('t.' + ext, parquetBytes(20));
        case 'htm': return one('page.htm', '<html><body><h1>বাংলা Title</h1><p>مرحبا 中文 😀</p><table><tr><td>a</td><td>b</td></tr></table></body></html>');
        case 'mermaid': return one('g.mermaid', 'graph TD\nA[Start] --> B[End]\n');
        case 'excalidraw': return one('d.excalidraw', JSON.stringify({ type: 'excalidraw', version: 2, elements: [{ id: 'a', type: 'rectangle', x: 0, y: 0, width: 100, height: 50, strokeColor: '#000000', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, roughness: 0, opacity: 100, angle: 0, seed: 1, version: 1, versionNonce: 1, isDeleted: false, groupIds: [], boundElements: null, link: null, locked: false }], appState: {}, files: {} }));
        default:
    }
    if (group === 'UVCodeConvert') return one('code.' + ext, CODE);
    return [];
}
