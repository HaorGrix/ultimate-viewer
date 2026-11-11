/* 3D and CAD viewer: meshes (STL, OBJ, PLY, glTF, GLB, 3MF, Collada, FBX, USD, usdz), point clouds (PCD, LAS), 2D DXF drawings
 * (drawn as SVG) and the structure of STEP, IGES, DWG and Blender files (header and counts; their geometry is not drawn).
 * three.js (vendored, loaded on first use) draws meshes and points with orbit controls. The scene is drawn on demand, not in a
 * loop, so an idle viewer uses no processor time. Without WebGL the viewer shows the statistics only.
 * Keyboard: arrow keys pan, Ctrl or Command with arrows rotates, plus and minus zoom, R resets, W toggles wireframe, G the grid.
 * Reading logic lives in structCore.js. Every value from the file is inserted as text. Loaded as a classic script (window.UVModelView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVModelView = factory();
        if (root.UVRegistry) root.UVModelView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EXTENSIONS = ['stl', 'obj', 'ply', 'pcd', 'gltf', 'glb', '3mf', 'dae', 'fbx', 'usd', 'usda', 'usdz', 'las', 'dxf', 'step', 'stp', 'iges', 'igs', 'dwg', 'blend'];
    const MAX_BYTES = 96 * 1024 * 1024;
    const REQUIRED = ['UVStructCore', 'UV3dKit'];
    const DEFAULT_UP_Z = new Set(['las', 'pcd']);

    function createModelView(ctx, win) {
        const S = win.UVStructCore;
        const K = win.UV3dKit;
        const doc = win.document;
        const t = ctx.t;
        const dom = K.createDom(doc);
        const { el } = dom;
        const rootEl = () => doc.getElementById('model-root');
        let epoch = 0;
        let gl = null;
        let blobUrl = null;
        let observer = null;
        let frame = 0;

        function release() {
            if (frame) win.cancelAnimationFrame(frame);
            frame = 0;
            if (observer) observer.disconnect();
            observer = null;
            if (gl) {
                gl.controls.dispose();
                gl.scene.traverse((o) => {
                    if (o.geometry) o.geometry.dispose();
                    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
                    mats.forEach((m) => { Object.values(m).forEach((v) => { if (v && v.isTexture) v.dispose(); }); m.dispose(); });
                });
                gl.renderer.dispose();
                if (gl.renderer.forceContextLoss) gl.renderer.forceContextLoss();
                gl = null;
            }
            if (blobUrl) win.URL.revokeObjectURL(blobUrl);
            blobUrl = null;
        }

        function destroy() {
            epoch++;
            release();
            dom.clear();
            const r = rootEl();
            if (r) r.textContent = '';
        }

        const cssVar = (name, fallback) => (win.getComputedStyle(doc.body).getPropertyValue(name).trim() || fallback);

        function webglAvailable() {
            try {
                const probe = doc.createElement('canvas');
                return !!(win.WebGLRenderingContext && (probe.getContext('webgl2') || probe.getContext('webgl')));
            } catch { return false; }
        }

        async function loadThree() {
            if (!win.UVThree) await K.loadScript(doc, K.libUrl(win, 'three-viewer.min.js'), t('The 3D library could not be loaded.'));
            if (!win.UVThree) throw new Error(t('The 3D library could not be loaded.'));
            return win.UVThree;
        }

        /** Loaders must never fetch: anything that is not embedded data is replaced by an empty data URL. */
        function offlineManager(T) {
            const manager = new T.LoadingManager();
            manager.setURLModifier((url) => (/^(data|blob):/i.test(url) ? url : 'data:,'));
            return manager;
        }

        function parseMesh(T, ext, bytes) {
            const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            const text = () => S.asText(bytes);
            const manager = offlineManager(T);
            const material = () => new T.MeshStandardMaterial({ color: new T.Color(0x9aa5b1), metalness: 0.1, roughness: 0.7, side: T.DoubleSide });
            const solid = (geometry) => { if (!geometry.attributes.normal) geometry.computeVertexNormals(); return new T.Mesh(geometry, material()); };
            switch (ext) {
                case 'stl': return solid(new T.STLLoader(manager).parse(buffer));
                case 'ply': {
                    const geometry = new T.PLYLoader(manager).parse(buffer);
                    if (geometry.index || /element\s+face\s+[1-9]/.test(S.asText(bytes.subarray(0, 4096)))) return solid(geometry);
                    return new T.Points(geometry, new T.PointsMaterial({ size: 0.01, sizeAttenuation: true, vertexColors: !!geometry.attributes.color, color: 0x9aa5b1 }));
                }
                case 'pcd': {
                    const points = new T.PCDLoader(manager).parse(buffer);
                    if (points.material) points.material.sizeAttenuation = true;
                    return points;
                }
                case 'obj': return new T.OBJLoader(manager).parse(text());
                case 'dae': return new T.ColladaLoader(manager).parse(text(), '').scene;
                case 'fbx': return new T.FBXLoader(manager).parse(buffer, '');
                case '3mf': return new T.ThreeMFLoader(manager).parse(buffer);
                case 'usd': case 'usda': case 'usdz': return new T.USDLoader(manager).parse(buffer);
                case 'gltf': case 'glb': return new Promise((resolve, reject) => new T.GLTFLoader(manager).parse(buffer, '', (g) => resolve(g.scene), (e) => reject(new Error(e && e.message ? e.message : t('The glTF file could not be read.')))));
                default: throw new Error(t('This 3D format is not drawn.'));
            }
        }

        /** Lets the page handle input and paint between the heavy steps of opening a large model. */
        const breathe = () => new Promise((resolve) => win.setTimeout(resolve, 0));

        function partsOf(object) {
            const parts = [];
            object.traverse((o) => {
                const g = o.geometry;
                if (!g || !g.attributes || !g.attributes.position || g.attributes.position.itemSize < 3) return;
                const pos = g.attributes.position;
                const array = pos.itemSize === 3 ? pos.array : Float32Array.from({ length: pos.count * 3 }, (_, i) => pos.array[Math.floor(i / 3) * pos.itemSize + (i % 3)]);
                parts.push({ kind: o.isPoints ? 'points' : o.isMesh ? 'mesh' : 'lines', positions: array, indexCount: g.index ? g.index.count : null });
            });
            return parts.filter((p) => p.kind !== 'lines');
        }

        function statRows(stats, box, extra) {
            const rows = [];
            if (stats.vertices) rows.push([t('Vertices'), K.fmt(stats.vertices)], [t('Faces'), K.fmt(stats.faces)]);
            if (stats.points) rows.push([t('Points'), K.fmt(stats.points)]);
            if (box) {
                rows.push([t('Bounds minimum'), box.min.map(K.dim).join(', ')], [t('Bounds maximum'), box.max.map(K.dim).join(', ')], [t('Size (x, y, z)'), box.size.map(K.dim).join(', ')]);
            }
            return rows.concat(extra || []);
        }

        function button(label, onClick, pressed) {
            const b = el('button', { type: 'button', class: 'm3-btn', 'aria-label': label, text: label });
            if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
            dom.listen(b, 'click', onClick);
            return b;
        }

        function startScene(T, object, ext, host, toolbar) {
            const upZ = DEFAULT_UP_Z.has(ext);
            const canvasBox = el('div', { class: 'm3-stage', tabindex: '0', role: 'group', 'aria-label': t('3D view. Arrow keys pan, Control or Command with arrows rotates, plus and minus zoom, R resets the view, W toggles the wireframe, G toggles the grid.') });
            host.append(canvasBox);
            const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
            renderer.setPixelRatio(Math.min(win.devicePixelRatio || 1, 2));
            canvasBox.append(renderer.domElement);
            renderer.domElement.setAttribute('aria-hidden', 'true');
            const scene = new T.Scene();
            const camera = new T.PerspectiveCamera(45, 1, 0.01, 1000);
            const group = new T.Group();
            group.add(object);
            if (upZ) group.rotation.x = -Math.PI / 2;
            scene.add(group);
            scene.add(new T.HemisphereLight(0xffffff, 0x555566, 1.6));
            const sun = new T.DirectionalLight(0xffffff, 1.6);
            scene.add(sun);
            const controls = new T.OrbitControls(camera, renderer.domElement);
            controls.enableDamping = false;
            controls.listenToKeyEvents(canvasBox);
            gl = { renderer, scene, controls, camera };
            let grid = null;
            let home = null;
            const wire = { on: false };

            const draw = () => { frame = 0; sun.position.copy(camera.position); renderer.render(scene, camera); };
            const request = () => { if (!frame) frame = win.requestAnimationFrame(draw); };
            controls.addEventListener('change', request);

            function fit() {
                group.updateMatrixWorld(true);
                const box = new T.Box3().setFromObject(group);
                const sphere = box.getBoundingSphere(new T.Sphere());
                const r = Math.max(sphere.radius, 1e-6);
                camera.near = r / 1000; camera.far = r * 100; camera.updateProjectionMatrix();
                camera.position.set(sphere.center.x + r * 1.6, sphere.center.y + r * 1.2, sphere.center.z + r * 2.2);
                controls.target.copy(sphere.center);
                controls.update();
                if (grid) { scene.remove(grid); grid.geometry.dispose(); grid.material.dispose(); }
                grid = new T.GridHelper(r * 4, 20, 0x888888, 0x555555);
                grid.position.set(sphere.center.x, box.min.y, sphere.center.z);
                scene.add(grid);
                home = { position: camera.position.clone(), target: controls.target.clone() };
                request();
            }
            function reset() { if (!home) return; camera.position.copy(home.position); controls.target.copy(home.target); controls.update(); request(); }
            function zoom(factor) { const d = camera.position.clone().sub(controls.target).multiplyScalar(factor); camera.position.copy(controls.target).add(d); controls.update(); request(); }
            function resize() {
                const w = Math.max(canvasBox.clientWidth, 1); const h = Math.max(canvasBox.clientHeight, 1);
                renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
                camera.aspect = w / h; camera.updateProjectionMatrix(); request();
            }

            const wireBtn = button(t('Wireframe'), () => toggleWire(), false);
            const gridBtn = button(t('Grid'), () => toggleGrid(), true);
            const upBtn = button(t('Z axis up'), () => { group.rotation.x = group.rotation.x === 0 ? -Math.PI / 2 : 0; upBtn.setAttribute('aria-pressed', String(group.rotation.x !== 0)); fit(); }, upZ);
            function toggleWire() {
                wire.on = !wire.on;
                scene.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.wireframe = wire.on; }); });
                wireBtn.setAttribute('aria-pressed', String(wire.on)); request();
            }
            function toggleGrid() { if (!grid) return; grid.visible = !grid.visible; gridBtn.setAttribute('aria-pressed', String(grid.visible)); request(); }
            toolbar.append(wireBtn, gridBtn, upBtn, button(t('Reset view'), reset), button(t('Zoom in'), () => zoom(0.8)), button(t('Zoom out'), () => zoom(1.25)));

            dom.listen(canvasBox, 'keydown', (e) => {
                const k = e.key;
                if (k === '+' || k === '=') zoom(0.8); else if (k === '-' || k === '_') zoom(1.25);
                else if (k === 'r' || k === 'R') reset(); else if (k === 'w' || k === 'W') toggleWire(); else if (k === 'g' || k === 'G') toggleGrid();
                else return;
                e.preventDefault();
            });
            if (win.ResizeObserver) { observer = new win.ResizeObserver(resize); observer.observe(canvasBox); }
            resize();
            fit();
            return { box: new T.Box3().setFromObject(group) };
        }

        function structureBlock(info) {
            const wrap = el('div', { class: 'm3-structure' });
            const header = Object.entries(info.header || {}).map(([k, v]) => [k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), v]);
            if (info.format === 'DWG') wrap.append(K.keyValueTable(dom, t('DWG header'), [[t('Version tag'), info.versionTag], [t('Release'), info.release], [t('Code page'), info.codePage], [t('File size (bytes)'), K.fmt(info.bytes)]]));
            else if (info.format === 'Blender') wrap.append(K.keyValueTable(dom, t('Blender header'), [[t('Version'), info.version], [t('Pointer size'), info.pointerSize], [t('Byte order'), info.byteOrder], [t('Compression'), info.compressed]]));
            else {
                wrap.append(K.keyValueTable(dom, t('{format} header', { format: info.format }), header.concat(info.start ? [[t('Description'), info.start]] : [])));
                wrap.append(K.keyValueTable(dom, t('Contents'), [[t('Entities'), K.fmt(info.entityTotal)], [t('Entity types'), K.fmt(info.entityTypes)]]));
                if (info.top && info.top.length) wrap.append(K.dataTable(dom, t('Entity counts'), [t('Type'), t('Count')], info.top.map((e) => [e.name, K.fmt(e.count)])));
            }
            return wrap;
        }

        const NOTES = {
            dwg: 'The drawing itself is not decoded. Only the header is read, because the open source DWG readers are GPL licensed and cannot be included.',
            blend: 'Only the file header is read. The scene is not decoded.',
            step: 'The geometry is not drawn: this viewer reads the structure only (header and entity counts), without a CAD kernel.',
            iges: 'The geometry is not drawn: this viewer reads the structure only (header and entity counts), without a CAD kernel.',
        };

        async function render() {
            const my = ++epoch;
            release();
            dom.clear();
            const fileData = ctx.fileData;
            const bytes = fileData.bytes;
            const ext = String(fileData.ext || '').toLowerCase();
            win.UVSkew.need(win, REQUIRED);
            if (!bytes) throw new Error(t('No file content loaded'));
            const family = S.FAMILY[ext];
            if (!family) throw new Error(t('This 3D format is not drawn.'));
            if (bytes.length > MAX_BYTES) throw new Error(t('This file is {size} MB. Files above {limit} MB are not opened here.', { size: Math.round(bytes.length / 1048576), limit: Math.round(MAX_BYTES / 1048576) }));
            const r = rootEl();
            r.textContent = '';
            const title = el('h2', { class: 'm3-title', text: fileData.name || ext.toUpperCase() });
            const toolbar = el('div', { class: 'm3-bar', role: 'toolbar', 'aria-label': t('3D view controls') });
            const status = el('p', { class: 'm3-status', role: 'status' });
            const body = el('div', { class: 'm3-body' });
            const side = el('div', { class: 'm3-side' });
            r.append(title, toolbar, status, body);
            body.append(side);
            const notes = [];
            let rows = [];
            let tables = [];

            if (family === 'structure') {
                const info = ext === 'dwg' ? S.parseDwg(bytes) : ext === 'blend' ? S.parseBlend(bytes) : (ext === 'step' || ext === 'stp') ? S.parseStep(S.asText(bytes)) : S.parseIges(S.asText(bytes));
                if (info.compressed) notes.push(t('This Blender file is {kind} compressed. The header is not read.', { kind: info.compressed }));
                body.prepend(el('div', { class: 'm3-main', tabindex: '0', role: 'region', 'aria-label': t('File structure') }, structureBlock(info)));
                notes.push(t(NOTES[ext === 'stp' ? 'step' : ext === 'igs' ? 'iges' : ext]));
            } else if (family === 'dxf') {
                const model = S.parseDxf(S.asText(bytes));
                const svg = S.dxfToSvg(model, { width: 1000, height: 700, stroke: cssVar('--uv-fg', '#888888') });
                const main = el('div', { class: 'm3-main m3-drawing', tabindex: '0', role: 'region', 'aria-label': t('Drawing') });
                if (svg) {
                    blobUrl = win.URL.createObjectURL(new win.Blob([svg], { type: 'image/svg+xml' }));
                    main.append(el('img', { src: blobUrl, alt: t('Drawing with {n} entities', { n: model.total }), class: 'm3-svg' }));
                } else notes.push(t('This drawing has no 2D entities that can be drawn.'));
                body.prepend(main);
                rows = [[t('Entities'), K.fmt(model.total)], [t('Drawn shapes'), K.fmt(model.shapes.length)]];
                if (model.bounds) rows.push([t('Extent (x, y)'), K.dim(model.bounds.maxX - model.bounds.minX) + ', ' + K.dim(model.bounds.maxY - model.bounds.minY)]);
                tables = [K.dataTable(dom, t('Entity counts'), [t('Type'), t('Count')], model.entityTypes.map((e) => [e.name, K.fmt(e.count)])), K.dataTable(dom, t('Layers'), [t('Layer'), t('Entities')], model.layers.map((l) => [l.name, K.fmt(l.count)]))];
                if (model.truncated) notes.push(t('The drawing is larger than the limits, so only part of it is shown.'));
                notes.push(t('Only 2D entities are drawn: lines, polylines, circles, arcs, ellipses and points. Text, hatches, blocks and 3D entities are counted but not drawn.'));
            } else {
                const T = await loadThree();
                if (my !== epoch) return;
                const main = el('div', { class: 'm3-main', tabindex: '0', role: 'region', 'aria-label': t('3D view') });
                body.prepend(main);
                let object; let parts;
                if (family === 'cloud') {
                    const las = S.parseLas(bytes);
                    if (las.note) notes.push(t(las.note));
                    object = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: !!las.colours, color: 0x9aa5b1 }));
                    object.geometry.setAttribute('position', new T.BufferAttribute(las.positions, 3));
                    if (las.colours) object.geometry.setAttribute('color', new T.BufferAttribute(las.colours, 3));
                    parts = [{ kind: 'points', positions: las.positions, indexCount: null }];
                    rows = [[t('LAS version'), las.header.version], [t('Point format'), las.header.pointFormat], [t('Points in file'), K.fmt(las.header.pointCount)], [t('Points drawn'), K.fmt(las.shown)]];
                    if (las.stride > 1) notes.push(t('The cloud is thinned: every {n}th point is drawn.', { n: las.stride }));
                    if (las.damaged) notes.push(t('The file is shorter than its header says, so only the points present are shown.'));
                } else {
                    if (ext === 'usdz') {
                        const zip = await win.JSZip.loadAsync(bytes);
                        const listing = S.listUsdz(zip);
                        tables.push(K.dataTable(dom, t('Files in the package'), [t('Name'), t('Bytes')], listing.entries.map((e) => [e.name, e.size === null ? '' : K.fmt(e.size)])));
                        rows.push([t('USD files'), listing.usd.length], [t('Textures'), listing.textures.length]);
                    }
                    if (ext === 'usda') { const u = S.parseUsda(S.asText(bytes)); rows.push([t('Up axis'), u.upAxis], [t('Default prim'), u.defaultPrim], [t('Prims'), K.fmt(u.primTotal)]); if (u.top.length) tables.push(K.dataTable(dom, t('Prim types'), [t('Type'), t('Count')], u.top.map((e) => [e.name, K.fmt(e.count)]))); }
                    if (ext === 'stl') { const k = S.stlKind(bytes); rows.push([t('STL kind'), k.kind === 'binary' ? t('Binary') : t('ASCII')]); }
                    try { object = await parseMesh(T, ext, bytes); } catch (error) {
                        if (ext !== 'usdz' && ext !== 'usd' && ext !== 'usda') throw error;
                        notes.push(t('The scene could not be drawn: {reason}', { reason: error.message }));
                    }
                    if (my !== epoch) return;
                    await breathe();
                    parts = object ? partsOf(object) : [];
                    await breathe();
                    if (object && !parts.length) notes.push(t('The file holds no mesh or point geometry.'));
                }
                if (object && parts.length) {
                    const stats = S.modelStats(parts);
                    await breathe();
                    let box = stats.bounds;
                    if (!box) notes.push(t('The file holds no geometry.'));
                    else if (!webglAvailable()) notes.push(t('WebGL is not available in this window, so only the statistics are shown.'));
                    else {
                        try {
                            const started = startScene(T, object, ext, main, toolbar);
                            box = { min: started.box.min.toArray(), max: started.box.max.toArray(), size: started.box.getSize(new T.Vector3()).toArray() };
                        } catch (error) {
                            release();
                            notes.push(t('3D drawing failed in this window, so only the statistics are shown: {reason}', { reason: error.message }));
                        }
                    }
                    rows = statRows(stats, box, rows);
                    if (!main.firstChild) main.append(el('p', { class: 'm3-empty', text: t('No 3D view is shown.') }));
                } else if (!main.firstChild) main.append(el('p', { class: 'm3-empty', text: t('No 3D view is shown.') }));
            }
            if (rows.length) side.append(K.keyValueTable(dom, t('Model statistics'), rows));
            tables.forEach((tb) => side.append(tb));
            const list = el('ul', { class: 'm3-notes' });
            notes.filter(Boolean).forEach((n) => list.append(el('li', { text: n })));
            if (list.childElementCount) side.append(list);
            if (!toolbar.childElementCount) toolbar.classList.add('hidden');
            ctx.showPane('model-viewer');
        }

        return { render, destroy, themeChanged: () => { if (blobUrl) void render().catch((e) => ctx.say(e.message)); } };
    }

    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createModelView(ctx, getWin());
            return view;
        };
        registry.register({
            id: 'model3d',
            extensions: EXTENSIONS,
            kinds: ['model3d'],
            paneId: 'model-viewer',
            claim: (ctx) => (EXTENSIONS.includes(String(ctx.fileData.ext || '').toLowerCase()) ? 'model3d' : null),
            extensionFor: (kind, current) => current,
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
            themeChanged: () => view && view.themeChanged(),
        });
    }

    return { createModelView, registerWith, EXTENSIONS, MAX_BYTES };
});
