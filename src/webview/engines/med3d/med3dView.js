/* Medical image and 3D scene viewer: DICOM (.dcm), NIfTI (.nii, .nii.gz), MRtrix tractography (.tck), Gaussian splats (.splat, .gsplat),
 * Babylon.js scenes (.babylon) and Blockbench models (.bbmodel). Pictures are drawn on a canvas with window and level controls (keys on the
 * canvas, sliders beside it). Scenes use the vendored three.js, drawn on demand; without WebGL only the tables are shown.
 * Patient identifying DICOM fields are never put in the page unless the person turns them on. Reading logic lives in dicomCore.js,
 * niftiCore.js and sceneCore.js; everything from a file is inserted as text. Loaded as a classic script (window.UVMed3dView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVMed3dView = factory();
        if (root.UVRegistry) root.UVMed3dView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const KINDS = ['dicom', 'nifti', 'tck', 'splat', 'babylon', 'bbmodel'];
    const EXTENSIONS = ['dcm', 'nii', 'tck', 'splat', 'gsplat', 'babylon', 'bbmodel'];
    const REQUIRED = ['UV3dKit', 'UVMedCore', 'UVDicomCore', 'UVNiftiCore', 'UVSceneCore'];
    const MAX_BYTES = 256 * 1024 * 1024;
    const MAX_TABLE_ROWS = 1000;
    const MAX_PREVIEW_CUBES = 5000;
    const KEY_HELP = 'Image. Up and Down arrows change the window level, Left and Right change the window width, Page Up and Page Down change the slice or frame, I inverts, R resets the window.';
    const SCENE_HELP = '3D view. Arrow keys pan, Control or Command with arrows rotates, plus and minus zoom, R resets the view.';

    const startsWith = (bytes, text) => { for (let i = 0; i < text.length; i++) if (bytes[i] !== text.charCodeAt(i)) return false; return true; };
    const firstText = (bytes) => { for (let i = 0; i < Math.min(bytes.length, 64); i++) { const c = bytes[i]; if (c === 0xef || c === 0xbb || c === 0xbf || c === 32 || c === 9 || c === 10 || c === 13) continue; return String.fromCharCode(c); } return ''; };

    function createMedView(ctx, win) {
        const K = win.UV3dKit;
        const doc = win.document;
        const t = ctx.t;
        const dom = K.createDom(doc);
        const { el } = dom;
        const rootEl = () => doc.getElementById('med3d-root');
        let epoch = 0;
        let gl = null;
        let observer = null;
        let frame = 0;
        let drawFrame = 0;
        let uid = 0;

        function release() {
            if (frame) win.cancelAnimationFrame(frame);
            if (drawFrame) win.cancelAnimationFrame(drawFrame);
            frame = 0; drawFrame = 0;
            if (observer) observer.disconnect();
            observer = null;
            if (gl) {
                gl.controls.dispose();
                gl.scene.traverse((o) => {
                    if (o.geometry) o.geometry.dispose();
                    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
                    mats.forEach((m) => m.dispose());
                });
                gl.renderer.dispose();
                if (gl.renderer.forceContextLoss) gl.renderer.forceContextLoss();
                gl = null;
            }
        }

        function destroy() {
            epoch++;
            release();
            dom.clear();
            const r = rootEl();
            if (r) r.textContent = '';
        }

        const webglAvailable = () => {
            try {
                const probe = doc.createElement('canvas');
                return !!(win.WebGLRenderingContext && (probe.getContext('webgl2') || probe.getContext('webgl')));
            } catch { return false; }
        };
        async function loadThree() {
            if (!win.UVThree) await K.loadScript(doc, K.libUrl(win, 'three-viewer.min.js'), t('The 3D library could not be loaded.'));
            if (!win.UVThree) throw new Error(t('The 3D library could not be loaded.'));
            return win.UVThree;
        }
        async function loadFflate() {
            if (!win.fflate) await K.loadScript(doc, K.libUrl(win, 'fflate.min.js'), t('The decompression library could not be loaded.'));
            if (!win.fflate) throw new Error(t('The decompression library could not be loaded.'));
            return win.fflate;
        }

        function button(label, onClick, pressed) {
            const b = el('button', { type: 'button', class: 'm3-btn', text: label });
            if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
            dom.listen(b, 'click', onClick);
            return b;
        }

        /** A labelled range input with a live value. Returns { box, input, set(value), range(min, max, step) }. */
        function slider(label, min, max, step, value, onInput, format) {
            const id = 'md3-s-' + (++uid);
            const fmt = format || ((v) => String(Math.round(v * 1000) / 1000));
            const out = el('output', { class: 'md3-out', for: id });
            const input = el('input', { type: 'range', id, class: 'md3-range', min: String(min), max: String(max), step: String(step), value: String(value) });
            const refresh = () => { out.textContent = fmt(Number(input.value)); };
            dom.listen(input, 'input', () => { refresh(); onInput(Number(input.value)); });
            refresh();
            return {
                box: el('div', { class: 'md3-row' }, el('label', { for: id, text: label }), input, out),
                input,
                set: (v) => { input.value = String(v); refresh(); },
                range: (lo, hi, st) => { input.min = String(lo); input.max = String(hi); input.step = String(st); refresh(); },
            };
        }

        function tableBox(node, label) { return el('div', { class: 'md3-scroll', tabindex: '0', role: 'region', 'aria-label': label }, node); }

        // ------------------------------------------------------------------ picture viewer (DICOM and NIfTI)

        /**
         * spec: { stage, side, planes?: {axial, coronal, sagittal}, count?: frames, volumes?, fetch(state) -> { width, height, aspect, values?, rgba? },
         *         range: {min,max}, window: {center,width}, invert, label }
         */
        function pictureUi(spec) {
            const state = { plane: 'axial', index: 0, volume: 0, frame: 0, center: spec.window.center, width: spec.window.width, invert: !!spec.invert };
            const home = { center: state.center, width: state.width };
            const span = Math.max(spec.range.max - spec.range.min, 1e-6);
            const step = span > 500 ? 1 : span / 500;
            const canvas = el('canvas', { class: 'md3-canvas', tabindex: '0', role: 'img', 'aria-label': t(KEY_HELP) });
            const status = el('p', { class: 'm3-status md3-readout', role: 'status', 'aria-live': 'polite' });
            spec.stage.append(canvas);
            const controls = el('div', { class: 'md3-controls', role: 'group', 'aria-label': t('Picture controls') });
            spec.side.prepend(controls);
            const planeSize = (plane) => (spec.planes ? spec.planes[plane] : 1);
            let sliceSlider = null;
            let center = null;
            let width = null;

            function draw() {
                drawFrame = 0;
                const img = spec.fetch(state);
                canvas.width = img.width;
                canvas.height = img.height;
                canvas.style.aspectRatio = String(Number.isFinite(img.aspect) && img.aspect > 0 ? img.aspect : img.width / img.height);
                const rgba = img.rgba || win.UVMedCore.windowToRgba(img.values, state.center, state.width, state.invert);
                canvas.getContext('2d').putImageData(new win.ImageData(rgba, img.width, img.height), 0, 0);
                const parts = [];
                if (spec.count > 1) parts.push(t('Frame {n} of {total}', { n: state.frame + 1, total: spec.count }));
                if (spec.planes) parts.push(t('{plane} slice {n} of {total}', { plane: t(state.plane), n: state.index + 1, total: planeSize(state.plane) }));
                if (spec.volumes > 1) parts.push(t('Volume {n} of {total}', { n: state.volume + 1, total: spec.volumes }));
                if (!img.rgba) parts.push(t('Level {c}, width {w}', { c: Math.round(state.center * 100) / 100, w: Math.round(state.width * 100) / 100 }));
                status.textContent = parts.join('. ');
            }
            const request = () => { if (!drawFrame) drawFrame = win.requestAnimationFrame(draw); };
            const syncWindow = () => { if (center) { center.set(state.center); width.set(state.width); } };
            const setSlice = (i) => {
                const total = spec.planes ? planeSize(state.plane) : spec.count;
                const next = Math.min(Math.max(i, 0), total - 1);
                if (spec.planes) state.index = next; else state.frame = next;
                if (sliceSlider) sliceSlider.set(next + 1);
                request();
            };

            if (spec.planes) {
                const bar = el('div', { class: 'm3-bar', role: 'group', 'aria-label': t('Plane') });
                const buttons = {};
                ['axial', 'coronal', 'sagittal'].forEach((plane) => {
                    buttons[plane] = button(t(plane), () => {
                        state.plane = plane;
                        state.index = Math.floor(planeSize(plane) / 2);
                        Object.entries(buttons).forEach(([p, b]) => b.setAttribute('aria-pressed', String(p === plane)));
                        sliceSlider.range(1, planeSize(plane), 1);
                        sliceSlider.set(state.index + 1);
                        request();
                    }, plane === 'axial');
                    bar.append(buttons[plane]);
                });
                controls.append(bar);
                state.index = Math.floor(planeSize('axial') / 2);
            }
            if (spec.planes || spec.count > 1) {
                const total = spec.planes ? planeSize('axial') : spec.count;
                sliceSlider = slider(spec.planes ? t('Slice') : t('Frame'), 1, total, 1, (spec.planes ? state.index : state.frame) + 1, (v) => setSlice(v - 1), (v) => String(Math.round(v)));
                controls.append(sliceSlider.box);
            }
            if (spec.volumes > 1) {
                controls.append(slider(t('Volume'), 1, spec.volumes, 1, 1, (v) => { state.volume = v - 1; request(); }, (v) => String(Math.round(v))).box);
            }
            if (!spec.fixedWindow) {
                center = slider(t('Window level'), spec.range.min - span * 0.25, spec.range.max + span * 0.25, step, state.center, (v) => { state.center = v; request(); });
                width = slider(t('Window width'), step, span * 1.5, step, state.width, (v) => { state.width = v; request(); });
                controls.append(center.box, width.box);
                const invertBtn = button(t('Invert'), () => { state.invert = !state.invert; invertBtn.setAttribute('aria-pressed', String(state.invert)); request(); }, state.invert);
                controls.append(el('div', { class: 'm3-bar' }, invertBtn, button(t('Reset window'), () => { state.center = home.center; state.width = home.width; syncWindow(); request(); })));
            }
            controls.append(status);

            dom.listen(canvas, 'keydown', (e) => {
                const k = e.key;
                const big = e.shiftKey ? 10 : 1;
                if (!spec.fixedWindow && (k === 'ArrowUp' || k === 'ArrowDown')) state.center += (k === 'ArrowUp' ? 1 : -1) * step * 5 * big;
                else if (!spec.fixedWindow && (k === 'ArrowRight' || k === 'ArrowLeft')) state.width = Math.max(step, state.width + (k === 'ArrowRight' ? 1 : -1) * step * 5 * big);
                else if (k === 'PageUp') { setSlice((spec.planes ? state.index : state.frame) + big); return e.preventDefault(); }
                else if (k === 'PageDown') { setSlice((spec.planes ? state.index : state.frame) - big); return e.preventDefault(); }
                else if (!spec.fixedWindow && (k === 'i' || k === 'I')) state.invert = !state.invert;
                else if (!spec.fixedWindow && (k === 'r' || k === 'R')) { state.center = home.center; state.width = home.width; }
                else return;
                syncWindow();
                request();
                e.preventDefault();
            });
            draw();
        }

        function identifyingBlock(dicom) {
            const hidden = dicom.tags.filter((x) => x.identifying);
            const box = el('div', { class: 'md3-identity' });
            if (!hidden.length) { box.append(el('p', { class: 'm3-status', text: t('This file has no patient or staff identifying fields in the list.') })); return box; }
            const holder = el('div');
            const toggle = button(t('Show identifying fields'), () => {
                const on = toggle.getAttribute('aria-pressed') !== 'true';
                toggle.setAttribute('aria-pressed', String(on));
                toggle.textContent = on ? t('Hide identifying fields') : t('Show identifying fields');
                holder.textContent = '';
                if (on) holder.append(tableBox(K.dataTable(dom, t('Identifying fields'), [t('Tag'), t('Name'), t('Value')], hidden.map((x) => ['(' + x.key.slice(0, 4) + ',' + x.key.slice(4) + ')', x.name, x.value])), t('Identifying fields')));
            }, false);
            box.append(el('p', { class: 'm3-status', text: t('{n} identifying fields (patient name, ID, birth date and similar) are hidden.', { n: hidden.length }) }), toggle, holder);
            return box;
        }

        async function renderDicom(bytes, ui) {
            const D = win.UVDicomCore;
            const r = D.parseDicom(bytes);
            if (!r.ok) throw new Error(r.error);
            const shown = r.tags.filter((x) => !x.identifying);
            const rows = [[t('Transfer syntax'), r.syntax.name], [t('Byte order'), r.syntax.little ? t('Little endian') : t('Big endian')], [t('Value representation'), r.syntax.explicit ? t('Explicit') : t('Implicit')]];
            const img = r.image;
            if (img) rows.push([t('Rows x columns'), img.rows + ' x ' + img.columns], [t('Bits allocated'), img.bitsAllocated], [t('Frames'), img.frames], [t('Photometric interpretation'), img.photometric]);
            ui.notes.push(...r.notes.map((n) => t(n)));
            const lay = D.frameLayout(img, r.pixel);
            if (lay.ok) {
                if (lay.frames < lay.declaredFrames) ui.notes.push(t('The file holds {n} of the {total} frames it declares.', { n: lay.frames, total: lay.declaredFrames }));
                let current = { index: -1, values: null, rgba: null };
                const fetchFrame = (index) => {
                    if (current.index !== index) {
                        current = lay.kind === 'mono' ? { index, values: D.monoValues(bytes, img, r.pixel, lay, index, r.little), rgba: null } : { index, values: null, rgba: D.rgbaOf(bytes, img, r.pixel, lay, index) };
                    }
                    return current;
                };
                let window0 = { center: 0.5, width: 1 };
                let range = { min: 0, max: 1 };
                if (lay.kind === 'mono') {
                    const first = fetchFrame(0).values;
                    let lo = Infinity; let hi = -Infinity;
                    for (let i = 0; i < first.length; i++) { const v = first[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
                    range = { min: lo, max: hi > lo ? hi : lo + 1 };
                    window0 = img.windowCenter !== null && img.windowWidth !== null && img.windowWidth > 0 ? { center: img.windowCenter, width: img.windowWidth } : win.UVMedCore.windowFromRange(range);
                }
                pictureUi({
                    stage: ui.stage, side: ui.side, count: lay.frames, range, window: window0, invert: img.photometric === 'MONOCHROME1', fixedWindow: lay.kind === 'rgb',
                    fetch: (state) => { const f = fetchFrame(state.frame); return { width: img.columns, height: img.rows, aspect: img.columns / img.rows, values: f.values, rgba: f.rgba }; },
                });
                rows.push([t('Frames drawn'), lay.frames]);
            } else {
                ui.notes.push(t(lay.reason));
                ui.stage.append(el('p', { class: 'm3-empty', text: t('No picture is shown.') }));
            }
            ui.side.append(K.keyValueTable(dom, t('Image'), rows));
            ui.side.append(identifyingBlock(r));
            ui.side.append(tableBox(K.dataTable(dom, t('Elements'), [t('Tag'), t('Name'), t('VR'), t('Value')], shown.slice(0, MAX_TABLE_ROWS).map((x) => ['(' + x.key.slice(0, 4) + ',' + x.key.slice(4) + ')', x.name, x.vr, x.value])), t('Elements')));
            if (shown.length > MAX_TABLE_ROWS) ui.notes.push(t('Only the first {n} elements are listed.', { n: MAX_TABLE_ROWS }));
        }

        async function renderNifti(input, ui) {
            const N = win.UVNiftiCore;
            const M = win.UVMedCore;
            let bytes = input;
            if (M.isGzip(bytes)) {
                const fflate = await loadFflate();
                try { bytes = M.gunzipCapped(fflate, bytes, M.MAX_INFLATED); } catch (error) { throw new Error(t(error.message), { cause: error }); }
                ui.notes.push(t('The file is gzip compressed and was unpacked in memory ({size} MB).', { size: Math.round(bytes.length / 1048576) }));
            }
            const parsed = N.parseNifti(bytes);
            if (!parsed.ok) throw new Error(parsed.error);
            const h = parsed.header;
            const rows = [
                [t('Version'), 'NIfTI-' + h.version], [t('Byte order'), h.little ? t('Little endian') : t('Big endian')], [t('Dimensions'), h.shape.join(' x ')],
                [t('Data type'), h.type ? h.type.name : String(h.datatype)], [t('Voxel size'), h.pixdim.slice(1, h.ndim + 1).map((n) => Math.round(n * 1000) / 1000).join(' x ') + ' ' + t(h.unitName)],
                [t('Scale slope and intercept'), h.slope + ', ' + h.intercept], [t('Data offset'), h.dataOffset], [t('Description'), h.description], [t('Coordinate system (qform)'), h.qformName], [t('Coordinate system (sform)'), h.sformName],
            ];
            const lay = N.volumeLayout(h, bytes.length);
            if (lay.ok) {
                if (h.ndim > 3 && lay.volumes < h.shape.slice(3).reduce((a, b) => a * b, 1)) ui.notes.push(t('The file holds {n} volumes but the header declares more.', { n: lay.volumes }));
                let range = { min: 0, max: 1 };
                let window0 = { center: 0.5, width: 1 };
                const colour = h.datatype === 128;
                if (!colour) {
                    const sample = N.volumeSample(h, bytes, lay, 0);
                    range = M.percentileRange(sample, 0, 1);
                    window0 = M.windowFromRange(M.percentileRange(sample, 0.02, 0.98));
                }
                pictureUi({
                    stage: ui.stage, side: ui.side, planes: { axial: lay.nz, coronal: lay.ny, sagittal: lay.nx }, volumes: lay.volumes, range, window: window0, fixedWindow: colour,
                    fetch: (state) => N.getSlice(h, bytes, lay, state.plane, state.index, state.volume),
                });
            } else {
                ui.notes.push(t(lay.reason));
                ui.stage.append(el('p', { class: 'm3-empty', text: t('No picture is shown.') }));
            }
            ui.side.append(K.keyValueTable(dom, t('NIfTI header'), rows));
        }

        // ------------------------------------------------------------------ 3D scenes

        function startScene(T, object, host, toolbar) {
            const stage = el('div', { class: 'm3-stage', tabindex: '0', role: 'group', 'aria-label': t(SCENE_HELP) });
            host.append(stage);
            const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
            renderer.setPixelRatio(Math.min(win.devicePixelRatio || 1, 2));
            stage.append(renderer.domElement);
            renderer.domElement.setAttribute('aria-hidden', 'true');
            const scene = new T.Scene();
            const camera = new T.PerspectiveCamera(45, 1, 0.01, 1000);
            scene.add(object);
            scene.add(new T.HemisphereLight(0xffffff, 0x555566, 1.6));
            const sun = new T.DirectionalLight(0xffffff, 1.6);
            scene.add(sun);
            const controls = new T.OrbitControls(camera, renderer.domElement);
            controls.enableDamping = false;
            controls.listenToKeyEvents(stage);
            gl = { renderer, scene, controls, camera };
            let home = null;
            const draw = () => { frame = 0; sun.position.copy(camera.position); renderer.render(scene, camera); };
            const request = () => { if (!frame) frame = win.requestAnimationFrame(draw); };
            controls.addEventListener('change', request);
            function fit() {
                const box = new T.Box3().setFromObject(object);
                const sphere = box.getBoundingSphere(new T.Sphere());
                const r = Math.max(sphere.radius, 1e-6);
                camera.near = r / 1000; camera.far = r * 100; camera.updateProjectionMatrix();
                camera.position.set(sphere.center.x + r * 1.6, sphere.center.y + r * 1.2, sphere.center.z + r * 2.2);
                controls.target.copy(sphere.center);
                controls.update();
                home = { position: camera.position.clone(), target: controls.target.clone() };
                request();
            }
            const reset = () => { if (!home) return; camera.position.copy(home.position); controls.target.copy(home.target); controls.update(); request(); };
            const zoom = (factor) => { const d = camera.position.clone().sub(controls.target).multiplyScalar(factor); camera.position.copy(controls.target).add(d); controls.update(); request(); };
            function resize() {
                const w = Math.max(stage.clientWidth, 1); const h = Math.max(stage.clientHeight, 1);
                renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
                camera.aspect = w / h; camera.updateProjectionMatrix(); request();
            }
            toolbar.append(button(t('Reset view'), reset), button(t('Zoom in'), () => zoom(0.8)), button(t('Zoom out'), () => zoom(1.25)));
            dom.listen(stage, 'keydown', (e) => {
                const k = e.key;
                if (k === '+' || k === '=') zoom(0.8); else if (k === '-' || k === '_') zoom(1.25); else if (k === 'r' || k === 'R') reset(); else return;
                e.preventDefault();
            });
            if (win.ResizeObserver) { observer = new win.ResizeObserver(resize); observer.observe(stage); }
            resize();
            fit();
        }

        const direction = (b, x, y, z) => {
            const n = (v, i) => (b.max[i] > b.min[i] ? (v - b.min[i]) / (b.max[i] - b.min[i]) : 0.5);
            return [0.25 + 0.75 * n(x, 0), 0.25 + 0.75 * n(y, 1), 0.25 + 0.75 * n(z, 2)];
        };

        function pointCloud(T, positions, colours) {
            const g = new T.BufferGeometry();
            g.setAttribute('position', new T.BufferAttribute(positions, 3));
            g.setAttribute('color', new T.BufferAttribute(colours, 3));
            return new T.Points(g, new T.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }));
        }

        function boxGeometry(T, from, to, origin) {
            const [x0, y0, z0] = [from[0] - origin[0], from[1] - origin[1], from[2] - origin[2]];
            const [x1, y1, z1] = [to[0] - origin[0], to[1] - origin[1], to[2] - origin[2]];
            const faces = [
                [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]],
                [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]],
                [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
            ];
            const pos = [];
            const idx = [];
            faces.forEach((f, i) => { f.forEach((v) => pos.push(...v)); idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
            const g = new T.BufferGeometry();
            g.setAttribute('position', new T.BufferAttribute(Float32Array.from(pos), 3));
            g.setIndex(idx);
            g.computeVertexNormals();
            return g;
        }

        const greyMaterial = (T) => new T.MeshStandardMaterial({ color: new T.Color(0x9aa5b1), metalness: 0.1, roughness: 0.7, side: T.DoubleSide });

        function boundsRows(b) {
            return b ? [[t('Bounds minimum'), b.min.map(K.dim).join(', ')], [t('Bounds maximum'), b.max.map(K.dim).join(', ')], [t('Size (x, y, z)'), b.max.map((v, i) => K.dim(v - b.min[i])).join(', ')]] : [];
        }

        /** Draws `build(T)` when WebGL is there; otherwise says so. */
        async function drawScene(ui, build, hasGeometry) {
            if (!hasGeometry) { ui.stage.append(el('p', { class: 'm3-empty', text: t('No 3D view is shown.') })); return; }
            if (!webglAvailable()) { ui.notes.push(t('WebGL is not available in this window, so only the statistics are shown.')); ui.stage.append(el('p', { class: 'm3-empty', text: t('No 3D view is shown.') })); return; }
            const T = await loadThree();
            try { startScene(T, build(T), ui.stage, ui.toolbar); } catch (error) {
                release();
                ui.stage.textContent = '';
                ui.notes.push(t('3D drawing failed in this window, so only the statistics are shown: {reason}', { reason: error.message }));
                ui.stage.append(el('p', { class: 'm3-empty', text: t('No 3D view is shown.') }));
            }
        }

        async function renderTck(bytes, ui) {
            const r = win.UVSceneCore.parseTck(bytes);
            if (!r.ok) throw new Error(r.error);
            if (r.truncated) ui.notes.push(t('The header declares {n} streamlines but only {found} are in the file.', { n: r.declared, found: r.streamlines }));
            if (r.step > 1) ui.notes.push(t('The tractogram is thinned: every {n}th point is drawn.', { n: r.step }));
            ui.notes.push(t('Streamlines are drawn as points along each line, coloured by position.'));
            ui.side.append(K.keyValueTable(dom, t('Tractogram'), [[t('Streamlines'), K.fmt(r.streamlines)], [t('Points'), K.fmt(r.points)], [t('Points drawn'), K.fmt(r.drawn)], [t('Mean points per streamline'), r.streamlines ? K.fmt(Math.round(r.points / r.streamlines)) : ''], ...boundsRows(r.bounds)]));
            ui.side.append(tableBox(K.dataTable(dom, t('Header'), [t('Field'), t('Value')], r.rows), t('Header')));
            await drawScene(ui, (T) => {
                const colours = new Float32Array(r.positions.length);
                for (let i = 0; i < r.drawn; i++) colours.set(direction(r.bounds, r.positions[i * 3], r.positions[i * 3 + 1], r.positions[i * 3 + 2]), i * 3);
                return pointCloud(T, r.positions, colours);
            }, r.drawn > 0);
        }

        async function renderSplat(bytes, ui) {
            const r = win.UVSceneCore.parseSplat(bytes);
            if (!r.ok) throw new Error(r.error);
            if (r.step > 1) ui.notes.push(t('The splat file is thinned: every {n}th splat is drawn.', { n: r.step }));
            if (r.trailing) ui.notes.push(t('{n} bytes at the end do not make a whole 32 byte record and are ignored.', { n: r.trailing }));
            if (r.invalid) ui.notes.push(t('{n} splats with a position that is not a number were skipped.', { n: r.invalid }));
            ui.notes.push(t('Each splat is drawn as one coloured point. Size, opacity and rotation are not rendered.'));
            ui.side.append(K.keyValueTable(dom, t('Splats'), [[t('Splats in file'), K.fmt(r.count)], [t('Points drawn'), K.fmt(r.drawn)], ...boundsRows(r.bounds)]));
            await drawScene(ui, (T) => pointCloud(T, r.positions, r.colours), r.drawn > 0);
        }

        async function renderBabylon(bytes, ui) {
            const r = win.UVSceneCore.parseBabylon(new win.TextDecoder().decode(bytes));
            if (!r.ok) throw new Error(r.error);
            if (r.skipped) ui.notes.push(t('{n} meshes were not drawn because their vertex or index data is not valid.', { n: r.skipped }));
            if (r.capped) ui.notes.push(t('The scene is larger than the drawing limits, so some meshes are left out.'));
            ui.notes.push(t('Meshes are drawn in one grey material with their own position, rotation and scaling. Parent nodes, materials, textures and animation are not applied.'));
            ui.side.append(K.keyValueTable(dom, t('Scene'), [...r.rows, ...r.counts.map(([k, v]) => [t(k), K.fmt(v)]), [t('Triangles drawn'), K.fmt(r.drawnTriangles)], ...boundsRows(r.bounds)]));
            if (r.meshes.length) ui.side.append(tableBox(K.dataTable(dom, t('Meshes'), [t('Name'), t('Vertices'), t('Triangles'), t('Material')], r.meshes), t('Meshes')));
            if (r.materials.length) ui.side.append(tableBox(K.dataTable(dom, t('Materials'), [t('Name'), t('Type'), t('Diffuse colour')], r.materials), t('Materials')));
            await drawScene(ui, (T) => {
                const g = new T.BufferGeometry();
                g.setAttribute('position', new T.BufferAttribute(r.positions, 3));
                g.setIndex(new T.BufferAttribute(r.indices, 1));
                g.computeVertexNormals();
                return new T.Mesh(g, greyMaterial(T));
            }, r.drawnTriangles > 0);
        }

        async function renderBbmodel(bytes, ui) {
            const r = win.UVSceneCore.parseBbmodel(new win.TextDecoder().decode(bytes));
            if (!r.ok) throw new Error(r.error);
            const preview = r.cubes.slice(0, MAX_PREVIEW_CUBES);
            if (r.cubes.length > preview.length) ui.notes.push(t('Only the first {n} cubes are drawn.', { n: preview.length }));
            ui.notes.push(t('Cubes are drawn in grey with their own origin and rotation. Groups, textures, meshes and animation are listed but not drawn.'));
            ui.side.append(K.keyValueTable(dom, t('Model'), [...r.rows, [t('Cubes'), K.fmt(r.cubeTotal)], [t('Other elements'), K.fmt(r.otherTotal)], [t('Textures'), K.fmt(r.textureTotal)], [t('Animations'), K.fmt(r.animationTotal)], ...boundsRows(r.bounds)]));
            if (r.elements.length) ui.side.append(tableBox(K.dataTable(dom, t('Elements'), [t('Name'), t('Type'), t('From'), t('Size')], r.elements), t('Elements')));
            if (r.textures.length) ui.side.append(tableBox(K.dataTable(dom, t('Textures'), [t('Name'), t('Size'), t('Source')], r.textures), t('Textures')));
            if (r.animations.length) ui.side.append(tableBox(K.dataTable(dom, t('Animations'), [t('Name'), t('Length (s)'), t('Loop'), t('Animators')], r.animations), t('Animations')));
            await drawScene(ui, (T) => {
                const group = new T.Group();
                const material = greyMaterial(T);
                preview.forEach((c) => {
                    const holder = new T.Group();
                    holder.position.set(c.origin[0], c.origin[1], c.origin[2]);
                    holder.rotation.set(c.rotation[0] * Math.PI / 180, c.rotation[1] * Math.PI / 180, c.rotation[2] * Math.PI / 180);
                    holder.add(new T.Mesh(boxGeometry(T, c.from, c.to, c.origin), material));
                    group.add(holder);
                });
                return group;
            }, preview.length > 0);
        }

        const RENDERERS = { dicom: renderDicom, nifti: renderNifti, tck: renderTck, splat: renderSplat, babylon: renderBabylon, bbmodel: renderBbmodel };

        async function render(kind) {
            const my = ++epoch;
            release();
            dom.clear();
            win.UVSkew.need(win, REQUIRED);
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error(t('No file content loaded'));
            if (bytes.length > MAX_BYTES) throw new Error(t('This file is {size} MB. Files above {limit} MB are not opened here.', { size: Math.round(bytes.length / 1048576), limit: Math.round(MAX_BYTES / 1048576) }));
            const run = RENDERERS[kind];
            if (!run) throw new Error(t('This format is not drawn.'));
            const r = rootEl();
            r.textContent = '';
            const toolbar = el('div', { class: 'm3-bar', role: 'toolbar', 'aria-label': t('3D view controls') });
            const stage = el('div', { class: 'm3-main md3-stage' });
            const side = el('div', { class: 'm3-side' });
            const body = el('div', { class: 'm3-body' }, stage, side);
            r.append(el('h2', { class: 'm3-title', text: ctx.fileData.name || kind }), toolbar, body);
            const ui = { stage, side, toolbar, notes: [] };
            await run(bytes, ui);
            if (my !== epoch) return;
            const list = el('ul', { class: 'm3-notes' });
            ui.notes.filter(Boolean).forEach((n) => list.append(el('li', { text: n })));
            if (list.childElementCount) side.append(list);
            if (!toolbar.childElementCount) toolbar.classList.add('hidden');
            ctx.showPane('med3d-viewer');
        }

        return { render, destroy };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createMedView(ctx, getWin());
            return view;
        };
        const claim = (ctx) => {
            const { bytes } = ctx.fileData;
            const ext = String(ctx.fileData.ext || '').toLowerCase();
            const name = String(ctx.fileData.name || '').toLowerCase();
            const w = getWin();
            if (!bytes || bytes.length < 4) return null;
            if (ext === 'dcm') return w.UVDicomCore && w.UVDicomCore.looksLikeDicom(bytes) ? 'dicom' : null;
            if (ext === 'nii') return w.UVNiftiCore && w.UVNiftiCore.looksLikeNifti(bytes) ? 'nifti' : null;
            if (ext === 'gz') return name.endsWith('.nii.gz') && bytes[0] === 0x1f && bytes[1] === 0x8b ? 'nifti' : null;
            if (ext === 'tck') return startsWith(bytes, 'mrtrix tracks') ? 'tck' : null;
            if (ext === 'splat' || ext === 'gsplat') return bytes.length >= 32 ? 'splat' : null;
            if (ext === 'babylon') return firstText(bytes) === '{' ? 'babylon' : null;
            if (ext === 'bbmodel') return firstText(bytes) === '{' ? 'bbmodel' : null;
            return null;
        };
        registry.register({
            id: 'med3d',
            extensions: EXTENSIONS,
            kinds: KINDS,
            paneId: 'med3d-viewer',
            claim,
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(ctx.kind),
            destroy: () => view && view.destroy(),
        });
    }

    return { createMedView, registerWith, EXTENSIONS, KINDS, MAX_BYTES };
});
