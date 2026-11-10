import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(__filename);
const Info = require('../src/webview/engines/text/textInfo.js');
const Types = require('../src/webview/engines/text/textTypes.js');
const Tree = require('../src/webview/engines/text/treeParse.js');
const { validate } = require('../src/webview/engines/text/textValidate.js');
const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', 'text', name), 'utf8');

describe('lottieInfo', () => {
    it('reads size, rate, frames and layers', () => {
        const info = Info.lottieInfo(fixture('demo.lottie'));
        const facts = Object.fromEntries(info.facts.map((f: { label: string; value: string }) => [f.label, f.value]));
        expect(facts).toMatchObject({ Size: '200 x 100', 'Frame rate': '30', Frames: '60', 'Duration (seconds)': '2', Layers: '2', Version: '5.7.0' });
    });
    it('returns null for malformed, truncated, array and unrelated JSON', () => {
        for (const bad of ['', '{"w":', '[1,2]', '{"a":1}', 'null', '5']) expect(Info.lottieInfo(bad), bad).toBeNull();
        expect(Info.lottieInfo('x'.repeat(2000001))).toBeNull();
    });
    it('ignores wrong-typed fields', () => {
        const info = Info.lottieInfo('{"w":"a","h":1,"fr":null,"layers":{"x":1},"op":"9"}');
        expect(info).toBeNull();
    });
});

describe('slnProjects', () => {
    it('lists projects with path and upper-case GUID', () => {
        const r = Info.slnProjects(fixture('demo.sln'));
        expect(r.rows[0]).toEqual(['App', 'src\\App\\App.csproj', '11111111-2222-3333-4444-555555555555']);
        expect(r.rows).toHaveLength(2);
    });
    it('caps the rows and returns null without projects', () => {
        const many = Array.from({ length: 250 }, (_, i) => `Project("{A}") = "P${i}", "p${i}.csproj", "{B${i}}"`).join('\n');
        const r = Info.slnProjects(many);
        expect(r.rows).toHaveLength(200);
        expect(r.more).toBe(50);
        expect(Info.slnProjects('Project("{A}") = "x"')).toBeNull();
        expect(Info.slnProjects('')).toBeNull();
    });
});

describe('msbuildInfo', () => {
    it('reads frameworks, packages (attribute and child version) and project references', () => {
        const r = Info.msbuildInfo(fixture('demo.csproj'), 'csproj');
        expect(r.frameworks).toEqual(['net8.0', 'net6.0']);
        expect(r.tables[0].rows).toEqual([['Newtonsoft.Json', '13.0.3'], ['Serilog', '3.1.1']]);
        expect(r.tables[1].rows).toEqual([['..\\Core\\Core.csproj']]);
    });
    it('handles truncated input, other extensions and empty projects', () => {
        expect(Info.msbuildInfo('<Project><ItemGroup><PackageReference Include="A', 'csproj')).toBeNull();
        expect(Info.msbuildInfo(fixture('demo.csproj'), 'xml')).toBeNull();
        expect(Info.msbuildInfo('<Project/>', 'vcxproj')).toBeNull();
        expect(Info.msbuildInfo('<PackageReference Include="A" />'.repeat(1), 'fsproj').tables[0].rows).toEqual([['A', '']]);
    });
    it('stays fast on a hostile input', () => {
        const start = Date.now();
        Info.msbuildInfo('<PackageReference '.repeat(100000), 'csproj');
        Info.msbuildInfo('<PackageReference a>'.repeat(100000) + '</PackageReference>', 'csproj');
        expect(Date.now() - start).toBeLessThan(2000);
    });
});

describe('infoFor and registration of the new types', () => {
    it('chooses the summary by extension', () => {
        expect(Info.infoFor('lottie', fixture('demo.lottie')).title).toBe('Lottie animation');
        expect(Info.infoFor('sln', fixture('demo.sln')).tables).toHaveLength(1);
        expect(Info.infoFor('csproj', fixture('demo.csproj')).facts[0].value).toBe('net8.0, net6.0');
        expect(Info.infoFor('vue', '<template/>')).toBeNull();
    });
    it('maps languages, trees and checkers', () => {
        const xmlLike = ['sln_skip', 'csproj', 'vcxproj', 'fsproj', 'vbproj', 'props', 'targets', 'xaml', 'axaml', 'tmx', 'dtsx', 'sdf'].filter((e) => e !== 'sln_skip');
        for (const e of xmlLike) {
            expect(Types.languageFor(e), e).toBe('xml');
            expect(Types.validatorFor(e), e).toBe('xml');
            expect(Tree.kindFor(`a.${e}`, e), e).toEqual({ kind: 'xml', special: '' });
        }
        for (const e of ['lottie', 'babylon']) {
            expect(Types.languageFor(e)).toBe('json');
            expect(Types.validatorFor(e)).toBe('json');
            expect(Tree.kindFor(`a.${e}`, e)).toEqual({ kind: 'json', special: '' });
        }
        expect([Types.languageFor('vue'), Types.languageFor('qmd'), Types.languageFor('rmd'), Types.languageFor('sln'), Types.languageFor('hurl')]).toEqual(['xml', 'markdown', 'markdown', 'ini', 'http']);
        expect([Types.languageFor('scad'), Types.languageFor('asy'), Types.languageFor('sysml'), Types.languageFor('kerml')]).toEqual(['cpp', 'cpp', 'java', 'java']);
        expect(Types.validatorFor('vue')).toBeNull();
    });
    it('validates the new XML and JSON types', () => {
        expect(validate('xml', fixture('demo.csproj')).issues).toHaveLength(0);
        expect(validate('json', fixture('demo.lottie')).issues).toHaveLength(0);
        expect(validate('json', '{"w":').issues.length).toBeGreaterThan(0);
    });
});

describe('tsbuildinfo', () => {
    const record = JSON.stringify({
        version: '5.4.5',
        program: { fileNames: ['a.ts', 'b.ts', 'c.ts'], semanticDiagnosticsPerFile: ['a.ts', ['b.ts', [{ code: 1 }, { code: 2 }]], ['c.ts', [{ code: 3 }]]] },
    });
    it('reads version, file count and error count', () => {
        const info = Info.infoFor('tsbuildinfo', record);
        const facts = Object.fromEntries(info.facts.map((f: { label: string; value: string }) => [f.label, f.value]));
        expect(facts).toEqual({ 'TypeScript version': '5.4.5', Files: '3', Errors: '3' });
    });
    it('reads the older fileInfos form', () => {
        const info = Info.tsbuildinfoInfo('{"version":"4.9.5","program":{"fileInfos":{"a.ts":{},"b.ts":{}}}}');
        expect(info.facts).toEqual([{ label: 'TypeScript version', value: '4.9.5' }, { label: 'Files', value: '2' }]);
    });
    it('returns null for truncated, malformed and unrelated input', () => {
        for (const bad of ['', record.slice(0, 40), '[1]', 'null', '{"a":1}', '{"program":5}']) expect(Info.tsbuildinfoInfo(bad), bad).toBeNull();
        expect(Info.tsbuildinfoInfo('x'.repeat(2000001))).toBeNull();
    });
    it('is a text-engine type with a JSON tree and JSON validation', () => {
        expect(Types.EXTENSIONS).toContain('tsbuildinfo');
        expect(Tree.kindFor('tsconfig.tsbuildinfo', 'tsbuildinfo')).toEqual({ kind: 'json', special: '' });
        expect(Types.validatorFor('tsbuildinfo')).toBe('json');
        expect(validate('json', '{"version":').issues.length).toBeGreaterThan(0);
        expect(validate('json', record).issues).toHaveLength(0);
    });
});
