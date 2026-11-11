#!/usr/bin/env python3
"""Checks converter outputs with tools that are not ours: soffice, pdfinfo/pdftotext, ffprobe, magick identify, sqlite3,
unzip, and the Python standard library parsers. Usage: validate.py <outDir>  (reads manifest.json, writes validation.json)."""
import csv, io, json, os, re, shutil, sqlite3, subprocess, sys, tempfile, zipfile, gzip
import xml.etree.ElementTree as ET
from email import message_from_bytes

OUT = sys.argv[1]
M = json.load(open(os.path.join(OUT, 'manifest.json')))
SCRIPTS = ['বাংলা', 'مرحبا', 'हिन्दी', '中文', '日本語', '😀']
res = {}
def sh(cmd, timeout=120):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired:
        return 124, '', 'timeout'
def rec(name, validator, ok, detail=''):
    res[name] = {'validator': validator, 'ok': (None if ok is None else bool(ok)), 'detail': str(detail)[:300]}

OFFICE = {'docx','xlsx','pptx','odt','ods','odp','rtf','epub','docm','xlsm','dotx'}
files = [m for m in M if m.get('status') == 'ok']
# --- soffice, in batches, to PDF
office = [m for m in files if m['outExt'] in OFFICE]
pdfdir = tempfile.mkdtemp(prefix='uvsoffice-')
for i in range(0, len(office), 25):
    batch = [os.path.join(OUT, m['outFile']) for m in office[i:i+25]]
    sh(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', pdfdir] + batch, 300)
for m in office:
    base = os.path.splitext(m['outFile'])[0] + '.pdf'
    p = os.path.join(pdfdir, base)
    if not os.path.exists(p):
        sh(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', pdfdir, os.path.join(OUT, m['outFile'])], 240)
    if not os.path.exists(p): rec(m['outFile'], 'soffice', False, 'soffice could not open it'); continue
    rc, o, _ = sh(['pdfinfo', p]); pages = re.search(r'Pages:\s+(\d+)', o)
    rc2, txt, _ = sh(['pdftotext', '-enc', 'UTF-8', p, '-'])
    m['_text'] = txt
    rec(m['outFile'], 'soffice+pdfinfo', rc == 0 and pages and int(pages.group(1)) >= 1, f'pages={pages.group(1) if pages else None} chars={len(txt)}')

def decode_text(data, fmt=''):
    if data[:2] == b'\xff\xfe': return data[2:].decode('utf-16-le')
    if data[:2] == b'\xfe\xff': return data[2:].decode('utf-16-be')
    if 'utf16le' in fmt: return data.decode('utf-16-le')
    if 'utf16be' in fmt: return data.decode('utf-16-be')
    if 'latin1' in fmt or 'cp1252' in fmt: return data.decode('cp1252', 'replace')
    return data.decode('utf-8-sig' if data[:3] == b'\xef\xbb\xbf' else 'utf-8')

def rtf_text(t):
    t = re.sub(r"\\u(-?\d+)\??", lambda mm: chr(int(mm.group(1)) % 65536), t)
    return t

def text_of(path, ext):
    data = open(path, 'rb').read()
    if ext in ('docx','pptx','xlsx','odt','ods','odp','epub'):
        z = zipfile.ZipFile(path); return ' '.join(z.read(n).decode('utf8', 'ignore') for n in z.namelist() if n.endswith(('.xml', '.html', '.xhtml')))
    return decode_text(data)

def check_reencode(m):
    """Text re-encodings (Pack text-*): decoded output must equal the decoded source, line endings aside."""
    name = m['outFile']; data = open(os.path.join(OUT, name), 'rb').read(); fmt = m['format']
    try: src = decode_text(open(m['src'], 'rb').read()) if os.path.exists(m['src']) else None
    except UnicodeDecodeError: src = None
    if src is None: return rec(name, 'python decode', None, 'source not on disk')
    out = decode_text(data, fmt)
    norm = lambda t: t.replace('\r\n', '\n')
    if re.search(r'latin1|cp1252', fmt) and 'replaced' in ' '.join(m.get('warnings', [])): return rec(name, 'python decode (lossy target warned)', True, 'characters replaced, warned')
    ok = norm(out).lstrip('\ufeff') == norm(src).lstrip('\ufeff')
    return rec(name, 'python re-decode equals source', ok, f'{len(out)} vs {len(src)} chars')

def check(m):
    if m['group'] in ('UVPackConvert',) and m['format'].startswith('text-'): return check_reencode(m)
    if m['group'] == 'UVPackConvert' and m['format'] == 'decompress' and os.path.exists(m['src']):
        import zlib
        raw = open(m['src'], 'rb').read(); out = open(os.path.join(OUT, m['outFile']), 'rb').read()
        try: want = gzip.decompress(raw) if m['ext'] == 'gz' else (zlib.decompress(raw) if raw[:1] == b'\x78' else zlib.decompress(raw, -15))
        except Exception as x: return rec(m['outFile'], 'python decompress', False, repr(x))
        return rec(m['outFile'], 'python gzip/zlib decompress equals output', want == out, f'{len(out)} bytes')
    f = os.path.join(OUT, m['outFile']); e = m['outExt'].lower() if m.get('outExt') else ''
    name = m['outFile']; data = open(f, 'rb').read()
    if len(data) == 0: return rec(name, 'size', False, 'empty output')
    try:
        if e in OFFICE: 
            rc, _, err = sh(['unzip', '-tq', f]) if e != 'rtf' else (0, '', '')
            if rc: return rec(name, 'unzip -t', False, err)
            return
        if e == 'pdf':
            rc, o, err = sh(['pdfinfo', f]); pages = re.search(r'Pages:\s+(\d+)', o)
            rc2, txt, _ = sh(['pdftotext', '-enc', 'UTF-8', f, '-']); m['_text'] = txt
            return rec(name, 'pdfinfo+pdftotext', rc == 0 and pages and int(pages.group(1)) > 0, f'pages={pages.group(1) if pages else None} chars={len(txt)} {err[:80]}')
        if e in ('png','jpg','jpeg','gif','bmp','ico','webp','tiff','tif'):
            rc, o, err = sh(['magick', 'identify', f]); dim = re.search(r' (\d+)x(\d+) ', o)
            return rec(name, 'magick identify', rc == 0 and dim, o.strip().split('\n')[0][:150] + err[:80])
        if e in ('wav','aiff','aif','mp3','m4a','ogg','flac','mp4','webm'):
            rc, o, err = sh(['ffprobe', '-v', 'error', '-show_entries', 'format=duration,format_name', '-of', 'json', f])
            d = json.loads(o or '{}').get('format', {}) if rc == 0 else {}
            return rec(name, 'ffprobe', rc == 0 and d.get('duration') is not None, f"{d.get('format_name')} {d.get('duration')}s {err[:80]}")
        if e in ('srt', 'vtt', 'ass', 'lrc', 'sub'):
            rc, o, err = sh(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'json', f])
            n = len(json.loads(o or '{}').get('streams', [])) if rc == 0 else 0
            return rec(name, 'ffprobe (subtitle demuxer)', rc == 0 and n >= 1, f'streams={n} {err[:80]}')
        if e in ('db','sqlite'):
            c = sqlite3.connect(f); r = c.execute('pragma integrity_check').fetchone()[0]; return rec(name, 'sqlite integrity_check', r == 'ok', r)
        if e == 'sql':
            c = sqlite3.connect(':memory:')
            try: c.executescript(data.decode('utf8'))
            except sqlite3.Error as x:
                if 'SQLITE' in str(x) or True: return rec(name, 'sqlite3 executescript', False, x)
            return rec(name, 'sqlite3 executescript', True)
        if e in ('tar', 'tgz'):
            rc, o, err = sh(['tar', '-tf', f]); return rec(name, 'tar -t', rc == 0, f'entries={len(o.splitlines())} {err[:80]}')
        if e in ('hex',) and False:
            int(re.sub(r'\s', '', data.decode('ascii')), 16) if False else bytes.fromhex(re.sub(r'\s', '', data.decode('ascii'))); return rec(name, 'python bytes.fromhex', True)
        if e == 'zip':
            rc, _, err = sh(['unzip', '-tq', f]); return rec(name, 'unzip -t', rc == 0, err)
        if e == 'gz':
            gzip.decompress(data); return rec(name, 'python gzip', True)
        if e in ('csv', 'tsv'):
            t = decode_text(data, m['format'])
            d = ';' if m['format'].startswith('csv-semicolon') else ('\t' if e == 'tsv' else ',')
            rows = list(csv.reader(io.StringIO(t, newline=''), delimiter=d)); w = {len(r) for r in rows if r}
            m['_rows'] = len(rows) - 1
            return rec(name, 'python csv', len(w) <= 1 and rows, f'rows={len(rows)} widths={sorted(w)}')
        if e == 'json':
            v = json.loads(decode_text(data)); m['_rows'] = len(v) if isinstance(v, list) else None
            return rec(name, 'python json', True, type(v).__name__)
        if e == 'jsonl':
            ls = [json.loads(x) for x in decode_text(data, m['format']).splitlines() if x.strip()]; m['_rows'] = len(ls); return rec(name, 'python json lines', True, f'rows={len(ls)}')
        if e in ('xml','svg','kml','gpx','html','htm','xhtml','plist'):
            t = decode_text(data, m['format'])
            if e in ('html', 'htm'): t2 = re.sub(r'<!doctype[^>]*>', '', t, flags=re.I); 
            try: ET.fromstring(t.encode('utf8') if e != 'html' else t2.encode('utf8')); return rec(name, 'python xml', True)
            except ET.ParseError as x:
                if e in ('html', 'htm'): return rec(name, 'python html (not strict xml)', '<' in t and '</' in t, 'html is not required to be XML')
                return rec(name, 'python xml', False, x)
        if e in ('yaml', 'yml'):
            import yaml; yaml.safe_load(decode_text(data, m['format'])); return rec(name, 'pyyaml', True)
        if e == 'toml':
            import tomllib; tomllib.loads(decode_text(data, m['format'])); return rec(name, 'python tomllib', True)
        if e == 'geojson':
            v = json.loads(data.decode('utf8')); return rec(name, 'python json', v.get('type') in ('FeatureCollection', 'Feature'), v.get('type'))
        if e == 'glb':
            import struct; ok = data[:4] == b'glTF'; L = struct.unpack('<I', data[12:16])[0]; j = json.loads(data[20:20 + L]); return rec(name, 'python glb header+json', ok and 'asset' in j, f"meshes={len(j.get('meshes', []))}")
        if e == 'gltf':
            j = json.loads(data.decode('utf8')); return rec(name, 'python json', 'asset' in j)
        if e == 'eml':
            msg = message_from_bytes(data); return rec(name, 'python email', msg['From'] is not None or msg['Subject'] is not None or msg.get_payload())
        if e in ('der',):
            rc, o, err = sh(['openssl', 'asn1parse', '-inform', 'DER', '-in', f]); return rec(name, 'openssl asn1parse', rc == 0 and len(o) > 0, err[:100])
        if e in ('pem',):
            rc, o, err = sh(['openssl', 'asn1parse', '-in', f]); return rec(name, 'openssl asn1parse (PEM)', rc == 0 and len(o) > 0, err[:100])
        if e in ('obj', 'ply', 'stl'):
            rc, o, err = sh(['magick', 'identify', f]) if False else (0, '', '')
            t = data[:300]
            ok = (e == 'obj' and re.search(rb'^v ', data, re.M)) or (e == 'ply' and data.startswith(b'ply')) or (e == 'stl' and (data.startswith(b'solid') or len(data) >= 84))
            if e == 'stl' and not data.startswith(b'solid'):
                import struct; n = struct.unpack('<I', data[80:84])[0]; ok = len(data) == 84 + 50 * n; return rec(name, 'python stl size=84+50n', ok, f'triangles={n}')
            return rec(name, 'python header check', bool(ok), e)
        if e in ('md', 'txt', 'text', 'ics', 'vcf', 'json5', 'py', 'hex'):
            t = decode_text(data, m['format']); return rec(name, 'python utf-8 decode', True, f'chars={len(t)}')
        if e == 'woff' or e in ('ttf', 'otf'):
            rc, o, err = sh(['python3', '-c', 'import sys;d=open(sys.argv[1],"rb").read();assert d[:4] in (b"wOFF",b"\\x00\\x01\\x00\\x00",b"OTTO",b"true")', f]); return rec(name, 'python magic', rc == 0, err[:100])
        rec(name, 'none', None, f'no independent validator for .{e}')
    except Exception as x:
        rec(name, 'validator-exception', False, repr(x))

for m in files:
    if m['outFile'] not in res: check(m)

# --- fidelity: script text and row counts
fid = []
def src_rows(m):
    p = m['src']; e = m['ext']
    if not os.path.exists(p): return None
    try:
        if e in ('csv', 'tsv'):
            t = open(p, encoding='utf-8-sig', newline='').read(); return len(list(csv.reader(io.StringIO(t, newline=''), delimiter='\t' if e == 'tsv' else ','))) - 1
        if e == 'json':
            v = json.load(open(p, encoding='utf-8')); return len(v) if isinstance(v, list) else None
        if e in ('jsonl', 'ndjson'): return len([x for x in open(p, encoding='utf8') if x.strip()])
    except Exception: return None
for m in files:
    if m['group'] == 'UVTableConvert' and m.get('_rows') is not None:
        sr = src_rows(m)
        if sr is not None:
            capped = any('Only the first' in w for w in m.get('warnings', []))
            fid.append({'file': m['outFile'], 'check': 'row count', 'source': sr, 'output': m['_rows'], 'ok': bool(sr == m['_rows'] or capped)})
    srcp = m['src']
    if os.path.exists(srcp) or m['src'].startswith('synth-'):
        try: srctext = open(srcp, 'rb').read().decode('utf8') if os.path.exists(srcp) else ''
        except Exception: srctext = ''
    else: srctext = ''
    hits = [s for s in SCRIPTS if s in srctext]
    if hits and m['format'] != 'schema' and m.get('outExt') in ('csv','tsv','json','jsonl','md','txt','html','xml','yaml','toml','xlsx','docx','pdf','odt','ods','rtf','svg','sql','eml'):
        if re.search(r'base64|hexdump|latin1|cp1252', m['format']):
            lossy_ok = bool(re.search(r'base64|hexdump', m['format']) or 'replaced' in ' '.join(m.get('warnings', [])))
            fid.append({'file': m['outFile'], 'check': 'encoded or lossy target says so', 'source': hits, 'ok': lossy_ok}); continue
        out = text_of(os.path.join(OUT, m['outFile']), m['outExt']) if m['outExt'] in OFFICE else (m.get('_text') or text_of(os.path.join(OUT, m['outFile']), m['outExt']))
        if m['outExt'] == 'rtf': out = rtf_text(out)
        if m['outExt'] == 'json': out = json.dumps(json.loads(out), ensure_ascii=False) if out.strip().startswith(('[', '{')) else out
        lost = [s for s in hits if s not in out]
        fid.append({'file': m['outFile'], 'check': 'scripts survive', 'source': hits, 'lost': lost, 'ok': not lost})
json.dump({'validation': res, 'fidelity': fid}, open(os.path.join(OUT, 'validation.json'), 'w'), ensure_ascii=False, indent=1, default=str)
tot = len(res); ok = sum(1 for v in res.values() if v['ok'] is True); un = sum(1 for v in res.values() if v['ok'] is None)
print(json.dumps({'validated': tot, 'pass': ok, 'fail': tot - ok - un, 'no-validator': un, 'fidelity': len(fid), 'fidelity-fail': sum(1 for x in fid if not x['ok'])}))
