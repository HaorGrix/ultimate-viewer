/* Font viewer (ttf, otf, woff, woff2, ttc): a specimen with editable text and size, weight and variable-axis
 * sliders, a windowed glyph grid, a character map with code point details, and the font's names, licence, metrics,
 * scripts and features. The browser draws the specimen through the FontFace API from a blob of the file (Chromium
 * decodes all four containers, WOFF2 included). opentype.js, loaded on first use, reads the metadata and draws
 * glyph outlines for ttf, otf and woff; it cannot read WOFF2 or TTC (no decompressor is shipped), so those show
 * the container header and a character map drawn by the browser. Everything from the font is inserted as text.
 * Pure helpers are in fontCore.js. Loaded as a classic script (window.UVFontView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVFontView = factory();
        if (root.UVRegistry) root.UVFontView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const SAMPLE = 'The quick brown fox jumps over the lazy dog. 0123456789';
    const CELL_W = 72;
    const CELL_H = 84;
    const TABS = ['Specimen', 'Glyphs', 'Characters', 'Details'];
    let faceCounter = 0;

    function createFontView(ctx, win) {
        const C = win.UVFontCore;
        const doc = win.document;
        const t = ctx.t;
        const rootEl = () => doc.getElementById('font-root');
        let face = null;
        let family = '';
        let listeners = [];
        let epoch = 0;
        let pendingState = null;

        const el = (tag, props, ...children) => {
            const node = doc.createElement(tag);
            Object.entries(props || {}).forEach(([k, v]) => {
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k.startsWith('on')) { node.addEventListener(k.slice(2), v); listeners.push([node, k.slice(2), v]); } else node.setAttribute(k, v);
            });
            children.forEach((c) => node.append(c));
            return node;
        };

        function destroy() {
            epoch++;
            for (const [node, type, fn] of listeners) node.removeEventListener(type, fn);
            listeners = [];
            if (face && doc.fonts) doc.fonts.delete(face);
            face = null;
            const r = rootEl();
            if (r) r.textContent = '';
        }

        function loadScript(url) {
            return new Promise((resolve, reject) => {
                const s = doc.createElement('script');
                s.src = url;
                s.onload = resolve;
                s.onerror = () => reject(new Error('The font reader library could not be loaded.'));
                doc.head.appendChild(s);
            });
        }

        function libUrl(name) {
            return new win.URL((win.__uvLibBase || 'libs/') + name, win.location.href).href;
        }

        /** Plain-object summary of a parsed opentype.js font; every read is guarded because the file is hostile. */
        function collectInfo(font, kind) {
            const safe = (fn, fallback) => { try { const v = fn(); return v === undefined ? fallback : v; } catch { return fallback; } };
            const name = (key) => safe(() => font.getEnglishName(key), '');
            const tables = font.tables || {};
            const os2 = tables.os2 || {};
            const hhea = tables.hhea || {};
            const map = safe(() => tables.cmap && tables.cmap.glyphIndexMap, null);
            const axes = safe(() => (tables.fvar && tables.fvar.axes ? tables.fvar.axes.slice(0, 16).map((a) => ({
                tag: String(a.tag), min: Number(a.minValue), def: Number(a.defaultValue), max: Number(a.maxValue),
            })).filter((a) => Number.isFinite(a.min) && Number.isFinite(a.max) && a.min <= a.max) : []), []);
            const featureTags = (table) => safe(() => (table && table.features ? table.features.map((f) => String(f.tag)) : []), []);
            const scriptTags = (table) => safe(() => (table && table.scripts ? table.scripts.map((s) => String(s.tag)) : []), []);
            const unique = (list) => [...new Set(list)].slice(0, 200);
            return {
                family: name('fontFamily'), style: name('fontSubfamily'), fullName: name('fullName'), postScriptName: name('postScriptName'),
                version: name('version'), designer: name('designer'), manufacturer: name('manufacturer'), copyright: name('copyright'),
                trademark: name('trademark'), license: name('license'), licenseUrl: name('licenseURL'), description: name('description'),
                format: kind.toUpperCase() + (tables.cff ? ' (CFF outlines)' : ' (TrueType outlines)'),
                glyphCount: Math.min(C.MAX_GLYPHS, font.numGlyphs || 0),
                charCount: map ? Math.min(C.MAX_CHARS, Object.keys(map).length) : 0,
                unitsPerEm: font.unitsPerEm, ascender: font.ascender, descender: font.descender, lineGap: hhea.lineGap,
                capHeight: os2.sCapHeight, xHeight: os2.sxHeight, weightClass: os2.usWeightClass,
                axes, features: unique(featureTags(tables.gsub).concat(featureTags(tables.gpos))), scripts: unique(scriptTags(tables.gsub).concat(scriptTags(tables.gpos))),
                codePoints: map ? Object.keys(map).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 0x10ffff).sort((a, b) => a - b).slice(0, C.MAX_CHARS) : [],
                charToGlyph: map,
            };
        }

        const dl = (rows) => {
            const list = el('dl', { class: 'font-dl' });
            rows.forEach(([k, v]) => list.append(el('dt', { text: t(k) }), el('dd', { text: v })));
            return list;
        };

        /** A keyboard-navigable, windowed grid: only visible rows exist in the DOM. */
        function virtualGrid(options) {
            const { count, label, renderCell, onSelect } = options;
            const spacer = el('div', { class: 'font-grid-spacer' });
            const grid = el('div', { class: 'font-grid', role: 'listbox', tabindex: '0', 'aria-label': label }, spacer);
            let selected = 0;
            let cols = 8;
            const rowCount = () => Math.ceil(count / cols);
            const layout = () => { cols = C.columnsFor(grid.clientWidth || 600, CELL_W); spacer.style.height = rowCount() * CELL_H + 'px'; };
            function paint() {
                layout();
                const { first, last } = C.windowRange(grid.scrollTop, grid.clientHeight || 400, CELL_H, rowCount());
                spacer.textContent = '';
                for (let row = first; row <= last; row++) {
                    for (let col = 0; col < cols; col++) {
                        const i = row * cols + col;
                        if (i >= count) break;
                        const cell = el('div', { class: 'font-cell', role: 'option', 'aria-selected': String(i === selected), 'aria-posinset': String(i + 1), 'aria-setsize': String(count), id: 'font-cell-' + i });
                        cell.style.left = col * CELL_W + 'px';
                        cell.style.top = row * CELL_H + 'px';
                        renderCell(cell, i);
                        cell.addEventListener('click', () => select(i));
                        spacer.appendChild(cell);
                    }
                }
                grid.setAttribute('aria-activedescendant', 'font-cell-' + selected);
            }
            function select(i) {
                selected = Math.max(0, Math.min(count - 1, i));
                const row = Math.floor(selected / cols);
                if (row * CELL_H < grid.scrollTop) grid.scrollTop = row * CELL_H;
                else if ((row + 1) * CELL_H > grid.scrollTop + grid.clientHeight) grid.scrollTop = (row + 1) * CELL_H - grid.clientHeight;
                paint();
                onSelect(selected);
            }
            const onKey = (e) => {
                const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, PageDown: cols * 4, PageUp: -cols * 4 };
                if (e.key in moves) select(selected + moves[e.key]);
                else if (e.key === 'Home') select(0);
                else if (e.key === 'End') select(count - 1);
                else return;
                e.preventDefault();
            };
            grid.addEventListener('keydown', onKey);
            grid.addEventListener('scroll', paint);
            listeners.push([grid, 'keydown', onKey], [grid, 'scroll', paint]);
            return { node: grid, paint, select, current: () => selected };
        }

        async function render() {
            destroy();
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const mine = ++epoch;
            const container = rootEl();
            ctx.showPane('font-viewer');
            const kind = C.detectFont(bytes) || ctx.fileData.ext;
            const messages = el('div', { class: 'font-messages', role: 'alert' });
            container.appendChild(messages);
            const note = (text) => messages.appendChild(el('p', { text }));
            if (bytes.length > C.MAX_FONT_BYTES) {
                note(t('This font file is {size} MB. The viewer opens fonts up to {limit} MB.', { size: (bytes.length / 1048576).toFixed(1), limit: C.MAX_FONT_BYTES / 1048576 }));
                return;
            }

            // The browser's decoder and the metadata reader are independent; either may fail without the other.
            family = 'uv-font-' + ++faceCounter;
            let info = null;
            let font = null;
            let loadError = null;
            try {
                face = new win.FontFace(family, bytes.slice().buffer, { weight: '100 900' });
                await face.load();
                doc.fonts.add(face);
            } catch (error) {
                loadError = error;
                face = null;
            }
            if (mine !== epoch) return;
            if (loadError) note(t('The browser could not load this font: {reason}', { reason: String(loadError && loadError.message ? loadError.message : loadError).slice(0, 200) }));

            let woff2 = null;
            if (kind === 'woff2') woff2 = C.readWoff2Header(bytes);
            if (kind !== 'woff2' && kind !== 'ttc') {
                try {
                    if (!win.opentype) await loadScript(libUrl('opentype.min.js'));
                    font = win.opentype.parse(bytes.slice().buffer);
                    if (font.numGlyphs > C.MAX_GLYPHS) throw new Error('The glyph count in the file is not valid.');
                    info = collectInfo(font, kind);
                } catch (error) {
                    font = null;
                    note(t('The font details could not be read: {reason}', { reason: String(error && error.message ? error.message : error).slice(0, 200) }));
                }
            }
            if (mine !== epoch) return;
            if (!face && !font) return;

            const state = pendingState || {};
            pendingState = null;
            const axes = info ? info.axes : [];
            const values = {};
            axes.forEach((a) => { values[a.tag] = a.def; });
            const hasWght = axes.some((a) => a.tag === 'wght');

            // ---- specimen ----
            const specimen = el('div', { class: 'font-specimen', 'aria-label': t('Specimen preview'), role: 'group' });
            const textArea = el('textarea', { class: 'font-text', rows: '3', 'aria-label': t('Specimen text'), spellcheck: 'false' });
            textArea.value = typeof state.text === 'string' ? state.text.slice(0, 2000) : SAMPLE;
            const size = el('input', { type: 'range', min: '8', max: '200', value: String(state.size || 48), 'aria-label': t('Size in pixels') });
            const weight = el('input', { type: 'range', min: '100', max: '900', step: '100', value: '400', 'aria-label': t('Weight') });
            const sizeOut = el('output', { 'aria-hidden': 'true' });
            const weightOut = el('output', { 'aria-hidden': 'true' });
            const axisControls = el('div', { class: 'font-axes' });
            function applySpecimen() {
                specimen.textContent = textArea.value;
                specimen.style.fontFamily = face ? `"${family}"` : 'inherit';
                specimen.style.fontSize = size.value + 'px';
                specimen.style.fontWeight = weight.value;
                specimen.style.fontVariationSettings = axes.length ? C.variationSettings(axes, values) : 'normal';
                sizeOut.textContent = size.value + ' px';
                weightOut.textContent = weight.value;
            }
            [textArea, size, weight].forEach((n) => n.addEventListener('input', applySpecimen));
            listeners.push([textArea, 'input', applySpecimen], [size, 'input', applySpecimen], [weight, 'input', applySpecimen]);
            axes.forEach((a) => {
                const range = el('input', { type: 'range', min: String(a.min), max: String(a.max), step: a.max - a.min > 20 ? '1' : '0.01', value: String(a.def), 'aria-label': `${t('Axis')} ${a.tag}` });
                const out = el('output', { 'aria-hidden': 'true', text: String(a.def) });
                const onAxis = () => { values[a.tag] = Number(range.value); out.textContent = range.value; applySpecimen(); };
                range.addEventListener('input', onAxis);
                listeners.push([range, 'input', onAxis]);
                axisControls.appendChild(el('label', { class: 'font-field' }, el('span', { text: a.tag }), range, out));
            });
            const specimenPanel = el('div', { class: 'font-panel' },
                el('label', { class: 'font-field font-field-wide' }, el('span', { text: t('Text') }), textArea),
                el('label', { class: 'font-field' }, el('span', { text: t('Size') }), size, sizeOut),
                hasWght ? doc.createTextNode('') : el('label', { class: 'font-field' }, el('span', { text: t('Weight') }), weight, weightOut),
                axisControls, specimen);

            // ---- glyph and character grids ----
            const detail = el('div', { class: 'font-detail', 'aria-live': 'polite' });
            function describeGlyph(i) {
                detail.textContent = '';
                const g = font.glyphs.get(i);
                const unicodes = g.unicodes && g.unicodes.length ? g.unicodes.slice(0, 8).map(C.hex).join(', ') : t('none');
                detail.append(dl([['Glyph index', String(i)], ['Glyph name', C.cleanText(g.name || '') || t('none')], ['Unicode', unicodes], ['Advance width', String(g.advanceWidth)]]));
            }
            function describeChar(cp) {
                detail.textContent = '';
                const gi = info && info.charToGlyph ? info.charToGlyph[cp] : undefined;
                let name = '';
                if (font && gi !== undefined) { try { name = font.glyphs.get(gi).name; } catch { name = ''; } }
                detail.append(dl(C.codePointRows(cp, name, gi).map(([k, v]) => [k, v])));
            }
            function glyphCell(cell, i) {
                const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
                svg.setAttribute('viewBox', '0 0 48 48');
                svg.setAttribute('width', '48');
                svg.setAttribute('height', '48');
                svg.setAttribute('aria-hidden', 'true');
                const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
                try {
                    path.setAttribute('d', font.glyphs.get(i).getPath(6, 34, 32).toPathData(2));
                } catch {
                    path.setAttribute('d', '');
                }
                path.setAttribute('fill', 'currentColor');
                svg.appendChild(path);
                cell.append(svg, el('span', { class: 'font-cell-label', text: String(i) }));
                cell.setAttribute('aria-label', t('Glyph {n}', { n: i }));
            }
            let blockSelect = null;
            let charCodes = info ? info.codePoints : [];
            let charGrid = null;
            function charCell(cell, i) {
                const cp = charCodes[i];
                const glyph = el('span', { class: 'font-cell-char', 'aria-hidden': 'true', text: C.displayChar(cp) });
                glyph.style.fontFamily = face ? `"${family}"` : 'inherit';
                cell.append(glyph, ' ', el('span', { class: 'font-cell-label', text: C.hex(cp) }));
                cell.setAttribute('aria-label', C.displayChar(cp) + ' ' + C.hex(cp));
            }
            const glyphsPanel = el('div', { class: 'font-panel' });
            const charsPanel = el('div', { class: 'font-panel' });
            let glyphGrid = null;
            if (font && info.glyphCount > 0) {
                glyphGrid = virtualGrid({ count: info.glyphCount, label: t('Glyphs'), renderCell: glyphCell, onSelect: describeGlyph });
                glyphsPanel.append(glyphGrid.node);
            } else {
                glyphsPanel.append(el('p', { text: t('The glyph list needs the font details, which are not available for this file.') }));
            }
            if (!font) {
                // Without a parsed character map, show one Unicode block at a time as the browser draws it.
                blockSelect = el('select', { 'aria-label': t('Unicode block') });
                C.BLOCKS.forEach(([lo, hi, name], idx) => { if (hi - lo < 0x1000) blockSelect.appendChild(el('option', { value: String(idx), text: `${name} (${C.hex(lo)})` })); });
                const setBlock = () => {
                    const [lo, hi] = C.BLOCKS[Number(blockSelect.value)];
                    charCodes = [];
                    for (let cp = lo; cp <= hi; cp++) charCodes.push(cp);
                    const old = charsPanel.querySelector('.font-grid');
                    if (old) old.remove();
                    charGrid = virtualGrid({ count: charCodes.length, label: t('Characters'), renderCell: charCell, onSelect: (i) => describeChar(charCodes[i]) });
                    charsPanel.insertBefore(charGrid.node, detail.parentNode === charsPanel ? detail : null);
                    win.requestAnimationFrame(() => charGrid.paint());
                };
                blockSelect.addEventListener('change', setBlock);
                listeners.push([blockSelect, 'change', setBlock]);
                charsPanel.append(el('p', { class: 'font-note', text: t('Which characters this font covers is not known for this file type. Characters missing from the font appear in a fallback font.') }), el('label', { class: 'font-field' }, el('span', { text: t('Unicode block') }), blockSelect));
                setBlock();
            } else if (charCodes.length) {
                charGrid = virtualGrid({ count: charCodes.length, label: t('Characters'), renderCell: charCell, onSelect: (i) => describeChar(charCodes[i]) });
                charsPanel.append(charGrid.node);
            } else {
                charsPanel.append(el('p', { text: t('This font has no character map.') }));
            }
            charsPanel.append(detail);

            // ---- details ----
            const detailsPanel = el('div', { class: 'font-panel' });
            let rows;
            if (info) rows = C.infoRows(info);
            else rows = [['Format', kind.toUpperCase()]].concat(woff2 ? [['Version', woff2.version], ['Outlines', woff2.flavor], ['Tables', String(woff2.numTables)], ['Size when unpacked', win.UVImgFormats ? win.UVImgFormats.formatBytes(woff2.totalSfntSize) : String(woff2.totalSfntSize)]] : []);
            rows.unshift(['File size', (bytes.length / 1024).toFixed(1) + ' KB']);
            detailsPanel.append(dl(rows));
            if (!info) detailsPanel.append(el('p', { class: 'font-note', text: t('Names, licence, scripts and features cannot be read from this container. The browser still draws the font.') }));
            if (info && info.scripts.length) detailsPanel.append(el('h3', { text: t('Scripts') }), el('p', { text: info.scripts.map((s) => C.cleanText(s)).join(', ') }));
            if (info && info.features.length) {
                const list = el('ul', { class: 'font-features', 'aria-label': t('OpenType features') });
                info.features.forEach((tag) => list.appendChild(el('li', { text: C.featureLabel(tag) })));
                detailsPanel.append(el('h3', { text: t('OpenType features') }), list);
            }

            // ---- tabs ----
            const panels = { Specimen: specimenPanel, Glyphs: glyphsPanel, Characters: charsPanel, Details: detailsPanel };
            const tablist = el('div', { class: 'font-tabs', role: 'tablist', 'aria-label': t('Font views') });
            const buttons = {};
            let current = 'Specimen';
            function show(name) {
                current = name;
                TABS.forEach((n) => {
                    const on = n === name;
                    buttons[n].setAttribute('aria-selected', String(on));
                    buttons[n].tabIndex = on ? 0 : -1;
                    panels[n].hidden = !on;
                });
                if (name === 'Glyphs' && glyphGrid) { glyphGrid.paint(); glyphGrid.select(glyphGrid.current()); }
                if (name === 'Characters' && charGrid) { charGrid.paint(); charGrid.select(charGrid.current()); }
            }
            TABS.forEach((name, idx) => {
                const b = el('button', { type: 'button', role: 'tab', class: 'tb-btn font-tab', id: 'font-tab-' + name.toLowerCase(), 'aria-controls': 'font-panel-' + name.toLowerCase(), text: t(name) });
                const click = () => show(name);
                const key = (e) => {
                    const next = e.key === 'ArrowRight' ? idx + 1 : e.key === 'ArrowLeft' ? idx - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
                    if (next === null) return;
                    e.preventDefault();
                    const target = TABS[(next + TABS.length) % TABS.length];
                    show(target);
                    buttons[target].focus();
                };
                b.addEventListener('click', click);
                b.addEventListener('keydown', key);
                listeners.push([b, 'click', click], [b, 'keydown', key]);
                buttons[name] = b;
                tablist.appendChild(b);
                panels[name].setAttribute('role', 'tabpanel');
                panels[name].id = 'font-panel-' + name.toLowerCase();
                panels[name].setAttribute('aria-labelledby', b.id);
            });
            container.append(tablist, specimenPanel, glyphsPanel, charsPanel, detailsPanel);
            applySpecimen();
            show(TABS.includes(state.tab) ? state.tab : 'Specimen');
            api.capture = () => ({ tab: current, size: Number(size.value), text: textArea.value.slice(0, 2000) });
            api.restore = (saved) => {
                if (!saved || typeof saved !== 'object') return;
                if (typeof saved.text === 'string') textArea.value = saved.text.slice(0, 2000);
                if (Number.isFinite(saved.size)) size.value = String(Math.min(200, Math.max(8, saved.size)));
                applySpecimen();
                if (TABS.includes(saved.tab)) show(saved.tab);
            };
        }

        const api = { render, destroy, capture: () => null, restore: (s) => { pendingState = s && typeof s === 'object' ? s : null; } };
        const originalDestroy = destroy;
        api.destroy = () => { originalDestroy(); api.capture = () => null; api.restore = (s) => { pendingState = s && typeof s === 'object' ? s : null; }; };
        return api;
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createFontView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'font',
            extensions: ['ttf', 'otf', 'woff', 'woff2', 'ttc'],
            kinds: ['font'],
            paneId: 'font-viewer',
            detect: (ctx) => (ctx.fileData.bytes && getWin().UVFontCore.detectFont(ctx.fileData.bytes) ? 'font' : null),
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            captureState: () => (view ? view.capture() : null),
            restoreState: (state) => view && view.restore(state),
        });
    }

    return { createFontView, registerWith };
});
