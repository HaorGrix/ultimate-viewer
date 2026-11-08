import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';

const webview = join(import.meta.dirname, '..', 'src', 'webview');
const PNG = 'image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const t = (key, vars) => (vars ? key.replace(/\{(\w+)\}/g, (m, k) => String(vars[k])) : key);

/** A jsdom window with the module loaded and blob URLs stubbed (jsdom has none). */
function boot() {
    const dom = new JSDOM('<!DOCTYPE html><body><div id="c"></div></body>', { runScripts: 'outside-only' });
    const { window } = dom;
    let n = 0;
    const live = new Set();
    window.URL.createObjectURL = () => { const u = 'blob:test/' + n++; live.add(u); return u; };
    window.URL.revokeObjectURL = (u) => live.delete(u);
    window.eval(readFileSync(join(webview, 'theme.js'), 'utf8'));
    window.eval(readFileSync(join(webview, 'pptxView.js'), 'utf8'));
    return { window, live, container: window.document.getElementById('c') };
}

async function sampleDeck() {
    const p = new PptxGenJS();
    const s1 = p.addSlide();
    s1.addText('Quarterly Review', { x: 1, y: 1, w: 8, h: 1, fontSize: 40, bold: true, italic: true, underline: { style: 'sng' }, color: 'FF0000', align: 'center' });
    const s2 = p.addSlide();
    s2.addText([
        { text: 'First bullet', options: { bullet: true, breakLine: true } },
        { text: 'Second bullet', options: { bullet: { type: 'number' } } },
    ], { x: 1, y: 1, w: 8, h: 2 });
    s2.addNotes('Remember the churn story.');
    const s3 = p.addSlide();
    s3.addTable([['Region', 'Sales'], ['North', '120']], { x: 1, y: 1, w: 6 });
    s3.addImage({ data: PNG, x: 1, y: 3, w: 2, h: 1, altText: 'A picture' });
    return new Uint8Array(await p.write({ outputType: 'uint8array' }));
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SLIDE_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="' + REL + '"';

/** Hand-built minimal deck; `slides` are slide XML strings in order. */
async function miniDeck(slides) {
    const zip = new JSZip();
    zip.file('ppt/presentation.xml', `<p:presentation ${SLIDE_NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`);
    zip.file('ppt/_rels/presentation.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`);
    slides.forEach((x, i) => zip.file(`ppt/slides/slide${i + 1}.xml`, x));
    return zip.generateAsync({ type: 'uint8array' });
}

const goodSlide = (text) => `<p:sld ${SLIDE_NS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="514350"/><a:ext cx="4572000" cy="914400"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;

async function renderBytes(bytes) {
    const env = boot();
    const result = await env.window.UVPptx.render(JSZip, bytes, env.container, { t });
    return { ...env, result };
}

describe('UVPptx.render', () => {
    it('renders generated decks: count, text, labels, notes, table, picture', async () => {
        const { container, result, window } = await renderBytes(await sampleDeck());
        expect(result.slideCount).toBe(3);
        const cards = container.querySelectorAll('.uv-pptx-slide');
        expect(cards).toHaveLength(3);
        expect(container.getAttribute('role')).toBe('region');
        expect(container.getAttribute('aria-label')).toBe('Slides');
        expect(cards[1].getAttribute('role')).toBe('group');
        expect(cards[1].getAttribute('aria-label')).toBe('Slide 2 of 3');
        expect(cards[0].textContent).toContain('Quarterly Review');
        const run = cards[0].querySelector('span');
        expect(run.style.fontWeight).toBe('700');
        expect(run.style.fontStyle).toBe('italic');
        expect(run.style.textDecoration).toContain('underline');
        expect(cards[1].textContent).toContain('First bullet');
        expect(cards[1].querySelectorAll('.uv-pptx-bullet').length).toBe(2);
        expect(container.querySelector('details.uv-pptx-notes').textContent).toContain('Remember the churn story.');
        expect(cards[2].querySelectorAll('table td')).toHaveLength(4);
        expect(cards[2].textContent).toContain('North');
        expect(cards[2].querySelector('img').alt).toBe('A picture');
        expect(window.document.querySelector('script')).toBeNull();
    });

    it('renders a hand-built minimal deck with percent positions', async () => {
        const { container, result } = await renderBytes(await miniDeck([goodSlide('Hello')]));
        expect(result.slideCount).toBe(1);
        const shape = container.querySelector('.uv-pptx-shape');
        expect(shape.style.left).toBe('10%');
        expect(shape.style.width).toBe('50%');
        expect(shape.textContent).toBe('Hello');
    });

    it('keeps rendering when one slide has invalid XML', async () => {
        const { container, result } = await renderBytes(await miniDeck([goodSlide('One'), '<p:sld><broken', goodSlide('Three')]));
        expect(result.slideCount).toBe(3);
        const cards = container.querySelectorAll('.uv-pptx-slide');
        expect(cards[1].classList.contains('uv-pptx-failed')).toBe(true);
        expect(cards[1].textContent).toBe('Slide 2 could not be displayed');
        expect(cards[2].textContent).toBe('Three');
    });

    it('shows a labelled placeholder for charts', async () => {
        const chart = `<p:sld ${SLIDE_NS}><p:cSld><p:spTree><p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Sales Chart"/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="1000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>`;
        const { container } = await renderBytes(await miniDeck([chart]));
        expect(container.querySelector('.uv-pptx-unsupported').textContent).toBe('Unsupported content: Sales Chart');
    });

    it('rejects files that are not decks', async () => {
        const env = boot();
        await expect(env.window.UVPptx.render(JSZip, new Uint8Array([1, 2, 3, 4]), env.container, { t })).rejects.toThrow(/^Not a PowerPoint file/);
        const other = new JSZip();
        other.file('hello.txt', 'x');
        const bytes = await other.generateAsync({ type: 'uint8array' });
        await expect(env.window.UVPptx.render(JSZip, bytes, env.container, { t })).rejects.toThrow(/^Not a PowerPoint file/);
    });

    it('emits no script elements or event handler attributes, even for hostile text', async () => {
        const hostile = '&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;';
        const { container } = await renderBytes(await miniDeck([goodSlide(hostile)]));
        expect(container.querySelector('script')).toBeNull();
        expect(container.querySelector('img')).toBeNull();
        for (const el of container.querySelectorAll('*')) {
            for (const attr of el.attributes) expect(attr.name.startsWith('on')).toBe(false);
        }
        expect(container.textContent).toContain('<script>alert(1)</script>');
    });

    it('revokes blob URLs and clears the container on destroy', async () => {
        const { result, live, container } = await renderBytes(await sampleDeck());
        expect(live.size).toBe(1);
        result.destroy();
        expect(live.size).toBe(0);
        expect(container.children).toHaveLength(0);
    });

    it('revokes every blob URL when the render fails part way', async () => {
        const env = boot();
        const pptx = new PptxGenJS();
        pptx.addSlide().addImage({ data: PNG, x: 1, y: 1, w: 2, h: 1, altText: 'A picture' });
        pptx.addSlide().addText('Second', { x: 1, y: 1, w: 4, h: 1 });
        const bytes = new Uint8Array(await pptx.write({ outputType: 'uint8array' }));
        const flaky = (key, vars) => {
            if (key.startsWith('Slide {n} of') && vars.n === 2) throw new Error('boom');
            return t(key, vars);
        };
        await expect(env.window.UVPptx.render(JSZip, bytes, env.container, { t: flaky })).rejects.toThrow('boom');
        expect(env.live.size).toBe(0);
        expect(env.container.children).toHaveLength(0);
    });
});
