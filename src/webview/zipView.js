/* Archive viewer: a tree of the entries of a zip, tar, gzip, 7z, RAR, CAB, xz, bzip2 or zstd file, with a bounded text or
 * image preview of the selected entry and nested archives opened inside the viewer (nothing is written to disk). The
 * helpers are pure; createArchiveView wires them to the page and registers with UVRegistry. Formats beyond zip, tar and
 * gzip are read through archiveBackend.js and limited by archiveCore.js.
 * Loaded as a classic script (window.UVArchiveView) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVArchiveView = factory();
        if (root.UVRegistry) root.UVArchiveView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const IMAGE_PREVIEW_LIMIT = 20 * 1024 * 1024;
    const TEXT_PREVIEW_BYTES = 256 * 1024;
    const TEXT_PREVIEW_CHARS = 50000;
    const TRUNCATED_NOTE = '\n\n--- PREVIEW TRUNCATED ---';
    const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'];
    const IMAGE_MIME = { svg: 'image/svg+xml', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

    const extensionOf = (path) => path.split('.').pop().toLowerCase();
    const isPreviewImage = (path) => IMAGE_EXTENSIONS.includes(extensionOf(path));
    const imageMimeType = (ext) => IMAGE_MIME[ext] || 'image/jpeg';
    const sortedNames = (zip) => Object.keys(zip.files).sort();
    /** Left padding in pixels for a tree row: 12 per folder level. */
    const indentFor = (name) => (name.split('/').length - 1) * 12 + 6;

    /** The text shown for the start of an entry: capped in characters, with a note when anything was cut. */
    function previewText(bytes, truncated) {
        const text = new TextDecoder('utf-8').decode(bytes);
        return text.length > TEXT_PREVIEW_CHARS ? text.substring(0, TEXT_PREVIEW_CHARS) + TRUNCATED_NOTE : text + (truncated ? TRUNCATED_NOTE : '');
    }

    /** Reads at most maxBytes from an archive entry. Real zip entries stop inflating at the limit; tar entries are already in memory. */
    async function readEntryPrefix(formats, fileObj, maxBytes) {
        if (typeof fileObj.uvRead === 'function') return fileObj.uvRead(maxBytes, 'prefix');
        if (typeof fileObj.internalStream === 'function') return formats.readZipPrefix(fileObj, maxBytes);
        const data = await fileObj.async('uint8array');
        return { bytes: data.subarray(0, maxBytes), truncated: data.length > maxBytes };
    }

    /** Reads a whole archive entry, refusing entries larger than maxBytes. */
    async function readEntryBytes(formats, fileObj, maxBytes) {
        if (typeof fileObj.uvRead === 'function') return fileObj.uvRead(maxBytes, 'all');
        if (typeof fileObj.internalStream === 'function') return formats.readZipBytes(fileObj, maxBytes);
        const data = await fileObj.async('uint8array');
        if (data.length > maxBytes) throw new Error('An item inside this archive is too large to read');
        return data;
    }

    /** Builds the archive viewer bound to the shared viewer context (see registry.js). `win` is the page's global object. */
    function createArchiveView(ctx, win) {
        const { fileData } = ctx;
        const doc = win.document;
        const $ = (id) => doc.getElementById(id);
        const t = (key, vars) => ctx.t(key, vars);
        /** Open levels, outermost first: { label, zipLike, backend }. Level 0 is the file itself. */
        let levels = [];
        let current = null;
        let previewUrl = null;
        let pending = null;
        /** Rows of the tree on screen by entry path, and the path of the one the person picked. */
        let rows = new Map();
        let selectedPath = null;

        const core = () => win.UVArchiveCore;
        /** Search box, checkboxes and extraction; absent when the extraction scripts are not loaded (older cached pages). */
        const extractUi = win.UVArchiveExtractUi && win.UVArchiveExtract ? win.UVArchiveExtractUi.createExtractUi(ctx, win, {
            files: () => current.files,
            readEntry: (path, maxBytes) => readEntryBytes(win.UVFormats, current.files[path], maxBytes),
            archiveName: () => (levels.length ? levels[levels.length - 1].label : fileData.name),
            picked: () => selectedPath,
            rows: () => rows,
        }) : null;

        const EDIT_EXTENSIONS = win.UVArchiveEditCore ? win.UVArchiveEditCore.EDITABLE_EXTENSIONS : [];
        /** Rename, delete, add and save-as-new-zip controls; absent when the editor scripts are not loaded (older cached pages). */
        const editUi = win.UVArchiveEditUi && win.UVArchiveEditCore ? win.UVArchiveEditUi.create(ctx, win, {
            zip: () => current,
            editable: () => levels.length === 1 && ctx.kind === 'zip' && String(fileData.originalExt || '').toLowerCase() !== 'crx' && EDIT_EXTENSIONS.includes(String(fileData.ext).toLowerCase()) && Boolean(current) && typeof current.generateAsync === 'function' && !levels[0].encrypted,
            selected: () => selectedPath,
            refresh: () => renderTree(),
            readEntry: (entry, maxBytes) => readEntryBytes(win.UVFormats, entry, maxBytes),
            sizeOf: (entry) => (typeof entry.size === 'number' ? entry.size : entry._data && typeof entry._data.uncompressedSize === 'number' ? entry._data.uncompressedSize : 0),
            reload: async () => {
                const level = { label: fileData.name, zipLike: await win.JSZip.loadAsync(fileData.bytes), backend: null, encrypted: false };
                levels = [level];
                show(level);
            },
        }) : null;

        const TAR_EDIT_EXTENSIONS = win.UVTarEditCore ? win.UVTarEditCore.EDITABLE_EXTENSIONS : [];
        /** Rename, delete, add and save-as-new-tar controls for tarballs; absent when the editor scripts are not loaded (older cached pages). */
        const tarEditUi = win.UVTarEditUi && win.UVTarEditCore ? win.UVTarEditUi.create(ctx, win, {
            level: () => levels[0] || null,
            editable: () => levels.length === 1 && TAR_EDIT_EXTENSIONS.includes(String(fileData.ext).toLowerCase()) && Boolean(levels[0].tarBytes || levels[0].backend) && !levels[0].encrypted,
            selected: () => selectedPath,
            setZip: (zipLike) => { levels[0].zipLike = zipLike; current = zipLike; renderTree(); },
            readEntry: (entry, maxBytes) => readEntryBytes(win.UVFormats, entry, maxBytes),
            reload: () => render(),
        }) : null;

        function releasePreview() {
            if (previewUrl) win.URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        }

        function setStatus(text, cancel) {
            const status = $('zip-status');
            if (!status) return;
            $('zip-status-text').textContent = text ? t(text) : '';
            $('zip-cancel').classList.toggle('hidden', !cancel);
            status.classList.toggle('hidden', !text);
            pending = cancel || null;
        }

        function setNotice(text) {
            const notice = $('zip-notice');
            notice.textContent = text ? t(text) : '';
            notice.classList.toggle('hidden', !text);
        }

        function hidePreviewPanes() {
            ['zip-preview-empty', 'zip-text-preview', 'zip-image-preview', 'zip-entry-note'].forEach((id) => $(id).classList.add('hidden'));
        }

        function showNote(message, nestedPath) {
            hidePreviewPanes();
            $('zip-entry-note-text').textContent = message;
            const open = $('zip-open-nested');
            open.classList.toggle('hidden', !nestedPath);
            open.onclick = nestedPath ? () => void openNested(nestedPath) : null;
            $('zip-entry-note').classList.remove('hidden');
        }

        async function preview(path) {
            hidePreviewPanes();
            const textPane = $('zip-text-preview');
            const imagePane = $('zip-image-preview');
            const fileObj = current.files[path];
            const ext = extensionOf(path);

            if (fileObj.symlink) return showNote(t('This item is a symbolic link. It is shown but never followed.'));
            if (fileObj.special) return showNote(t('This item is a special file and has no content to preview.'));
            if (fileObj.duplicate) return showNote(t('This name appears more than once in the archive. Only the first item can be opened.'));
            if (win.UVArchiveCore && core().isArchiveName(path) && levels.length <= core().LIMITS.maxDepth) {
                return showNote(t('This item is an archive. Open it here to browse its contents.'), path);
            }
            try {
                if (isPreviewImage(path)) {
                    const bytes = await readEntryBytes(win.UVFormats, fileObj, IMAGE_PREVIEW_LIMIT);
                    releasePreview();
                    previewUrl = win.URL.createObjectURL(new win.Blob([bytes], { type: imageMimeType(ext) }));
                    $('zip-preview-img').src = previewUrl;
                    imagePane.classList.remove('hidden');
                } else {
                    // Only the start of the entry is read, so a huge file inside the archive cannot exhaust memory.
                    const prefix = await readEntryPrefix(win.UVFormats, fileObj, TEXT_PREVIEW_BYTES);
                    $('zip-code-block').textContent = previewText(prefix.bytes, prefix.truncated);
                    textPane.classList.remove('hidden');
                }
            } catch (error) {
                $('zip-code-block').textContent = error.message;
                textPane.classList.remove('hidden');
            }
            return undefined;
        }

        /** Size and date of a tree entry, for the row. JSZip keeps the size in its internal data object. */
        function entryMeta(entry) {
            const size = typeof entry.size === 'number' ? entry.size : entry._data && typeof entry._data.uncompressedSize === 'number' ? entry._data.uncompressedSize : null;
            const date = entry.date instanceof Date && !Number.isNaN(entry.date.getTime()) ? entry.date.toISOString().slice(0, 10) : '';
            return [size === null || entry.dir ? '' : win.UVArchiveCore ? core().formatSize(size) : String(size), date].filter(Boolean).join('  ');
        }

        function badge(text) {
            return Object.assign(doc.createElement('span'), { className: 'tree-badge', textContent: t(text) });
        }

        function renderTree() {
            const list = $('zip-tree');
            list.textContent = '';
            rows = new Map();
            selectedPath = null;
            const display = win.UVArchiveCore ? core().displayName : (name) => name;
            sortedNames(current).forEach((name) => {
                const entry = current.files[name];
                const li = doc.createElement('li');
                const shown = display(name);
                // A real button, so the keyboard and screen readers can reach every file and folder.
                const button = doc.createElement('button');
                button.type = 'button';
                button.className = 'tree-item';
                if (entry.dir) {
                    button.append('📁 ', Object.assign(doc.createElement('span'), { className: 'tree-folder', textContent: shown }));
                } else {
                    button.append('📄 ', Object.assign(doc.createElement('span'), { textContent: display(name.split('/').pop() || name) }));
                    if (entry.symlink) button.append(' ', badge('symlink'));
                    if (entry.unsafe) button.append(' ', badge('unsafe path'));
                    if (entry.duplicate) button.append(' ', badge('duplicate name'));
                    const meta = entryMeta(entry);
                    if (meta) button.append(' ', Object.assign(doc.createElement('span'), { className: 'tree-meta', textContent: meta }));
                    button.title = shown;
                    li.style.paddingLeft = indentFor(name) + 'px';
                }
                if (extractUi) li.appendChild(extractUi.checkbox(name, shown));
                li.appendChild(button);
                rows.set(name, { li, button });
                button.addEventListener('click', () => {
                    selectedPath = name;
                    doc.querySelectorAll('#zip-tree li').forEach((node) => { node.classList.remove('active'); node.querySelector('.tree-item')?.removeAttribute('aria-current'); });
                    li.classList.add('active');
                    button.setAttribute('aria-current', 'true');
                    if (extractUi) extractUi.updateButtons();
                    if (entry.dir) {
                        hidePreviewPanes();
                        $('zip-preview-empty').classList.remove('hidden');
                    } else {
                        void preview(name);
                    }
                });
                list.appendChild(li);
            });
            if (extractUi) { extractUi.reset(); extractUi.bind(); }
        }

        function renderCrumbs() {
            const nav = $('zip-crumbs');
            nav.classList.toggle('hidden', levels.length < 2);
            $('zip-crumb-path').textContent = levels.map((level) => (win.UVArchiveCore ? core().displayName(level.label) : level.label)).join(' > ');
        }

        function show(level) {
            current = level.zipLike;
            hidePreviewPanes();
            $('zip-preview-empty').classList.remove('hidden');
            renderTree();
            renderCrumbs();
            setNotice(level.encrypted ? 'This archive is encrypted. Passwords are not supported in this version.' : '');
            ctx.showPane('zip-viewer');
            if (editUi) editUi.sync();
            if (tarEditUi) tarEditUi.sync();
        }

        function push(level) {
            levels.push(level);
            show(level);
        }

        function closeLevel(level) {
            if (level.backend) level.backend.close();
        }

        function back() {
            if (levels.length < 2) return;
            closeLevel(levels.pop());
            show(levels[levels.length - 1]);
        }

        function backendUrls() {
            const urls = win.__archiveLib;
            if (!urls || !urls.main || !urls.worker || !urls.wasm || !urls.shim) throw new Error('7-Zip, RAR and compressed archives are not available in this editor');
            // The worker runs from a blob URL, where a relative URL has no base, so every address is made absolute here.
            const absolute = (url) => new win.URL(url, win.location.href).href;
            return { main: absolute(urls.main), worker: absolute(urls.worker), wasm: absolute(urls.wasm), shim: absolute(urls.shim) };
        }

        /** Opens bytes read through the libarchive backend. Returns the level; the caller pushes it. */
        async function openWithBackend(bytes, label, kind) {
            const backend = win.UVArchiveBackend.createLibarchiveBackend(win, backendUrls());
            const cancel = () => backend.close();
            setStatus('Reading the archive...', cancel);
            try {
                const result = await backend.open(bytes, { onStatus: (text) => setStatus(text, cancel) });
                const table = core().normaliseEntries(result.entries);
                if (table.entries.length === 0) {
                    throw new (core().ArchiveError)('unsupported', kind === 'xz' || kind === 'bzip2'
                        ? 'This is a single compressed file, not a tar archive. Opening single .xz and .bz2 files is not supported in this version.'
                        : 'This archive is empty, damaged, or uses a feature the viewer cannot list.');
                }
                return { label, zipLike: core().toZipLike(table.entries, backend), backend, encrypted: result.encrypted === true };
            } catch (error) {
                backend.close();
                throw error;
            } finally {
                setStatus('');
            }
        }

        function tarLevel(bytes, label) {
            const entries = win.UVFormats.listTar(bytes);
            if (entries.length === 0) throw new Error('The archive has no entries');
            const zipLike = win.UVDocs.tarAsZipLike(bytes, entries, win.UVFormats.readTarEntry);
            return { label, zipLike, backend: null, encrypted: false, tarBytes: bytes };
        }

        function singleFileLevel(name, bytes, label) {
            const entry = { path: name, source: name, dir: false, symlink: false, special: false, size: bytes.length, unsafe: false, duplicate: false };
            return { label, zipLike: core().toZipLike([entry], { read: async () => bytes }), backend: null, encrypted: false };
        }

        const stripCompressionExtension = (name) => name.replace(/\.(gz|tgz|zst|tzst|xz|txz|bz2|tbz2|tbz)$/i, '');

        /** Opens any archive from bytes, for the file itself and for nested entries. */
        async function openBytes(bytes, name, depth) {
            if (depth > core().LIMITS.maxDepth) throw new core().ArchiveError('too-deep', 'Archives are nested too deeply to open here');
            const kind = (await win.UVFormats.sniff(bytes, name, win.JSZip)).kind;
            if (core().BACKEND_KINDS.includes(kind)) return openWithBackend(bytes, name, kind);
            if (kind === 'tar') return tarLevel(bytes, name);
            if (kind === 'gzip' || kind === 'zstd') {
                setStatus('Reading the archive...');
                try {
                    const raw = kind === 'gzip' ? await win.UVFormats.gunzip(bytes) : await core().decompressZstd(win.fzstd, bytes, { onProgress: (f) => setStatus(t('Reading the archive... {percent}%', { percent: Math.round(f * 100) }) ) });
                    const inner = (await win.UVFormats.sniff(raw, stripCompressionExtension(name), win.JSZip)).kind;
                    return inner === 'tar' ? tarLevel(raw, name) : singleFileLevel(stripCompressionExtension(name), raw, name);
                } finally {
                    setStatus('');
                }
            }
            if (['zip', 'epub', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'].includes(kind)) {
                await win.UVFormats.assertZipBudget(win.JSZip, bytes, core().LIMITS.maxTotalBytes);
                return { label: name, zipLike: await win.JSZip.loadAsync(bytes), backend: null, encrypted: false };
            }
            throw new core().ArchiveError('unsupported', 'This item is not an archive the viewer can open');
        }

        async function openNested(path) {
            const entry = current.files[path];
            try {
                const bytes = await readEntryBytes(win.UVFormats, entry, core().LIMITS.maxNestedBytes);
                push(await openBytes(bytes, path.split('/').pop() || path, levels.length));
            } catch (error) {
                showNote(error.message);
            }
        }

        async function renderTar(bytes) {
            const level = tarLevel(bytes, fileData.name);
            levels = [level];
            show(level);
        }

        async function renderGzip() {
            if (!fileData.bytes) throw new Error('No file content loaded');
            const raw = await win.UVFormats.gunzip(fileData.bytes);
            const inner = (await win.UVFormats.sniff(raw, fileData.name.replace(/\.(gz|tgz)$/i, ''), win.JSZip)).kind;
            if (inner === 'tar') return renderTar(raw);
            fileData.bytes = raw;
            fileData.name = fileData.name.replace(/\.(gz|tgz)$/i, '');
            fileData.ext = fileData.name.split('.').pop().toLowerCase();
            return ctx.renderAs(await ctx.detectKind());
        }

        /** zstd and the libarchive kinds. A zstd file that is not a tarball opens like a gzip one: as the file inside. */
        async function renderContainer(kind) {
            if (!fileData.bytes) throw new Error('No file content loaded');
            ctx.showPane('zip-viewer');
            const name = fileData.name;
            if (kind === 'zstd') {
                setStatus('Reading the archive...');
                let raw;
                try {
                    raw = await core().decompressZstd(win.fzstd, fileData.bytes, { onProgress: (f) => setStatus(t('Reading the archive... {percent}%', { percent: Math.round(f * 100) })) });
                } finally {
                    setStatus('');
                }
                const innerName = stripCompressionExtension(name);
                const inner = (await win.UVFormats.sniff(raw, innerName, win.JSZip)).kind;
                if (inner === 'tar') return renderTar(raw);
                fileData.bytes = raw;
                fileData.name = innerName;
                fileData.ext = innerName.split('.').pop().toLowerCase();
                return ctx.renderAs(await ctx.detectKind());
            }
            const level = await openWithBackend(fileData.bytes, name, kind);
            levels = [level];
            show(level);
            return undefined;
        }

        async function render() {
            destroyLevels();
            $('zip-back').onclick = back;
            $('zip-cancel').onclick = () => { if (pending) pending(); };
            if (ctx.kind === 'tar') return renderTar(fileData.bytes);
            if (ctx.kind === 'gzip') return renderGzip();
            if (win.UVArchiveCore && (core().BACKEND_KINDS.includes(ctx.kind) || ctx.kind === 'zstd')) return renderContainer(ctx.kind);
            if (!fileData.bytes) throw new Error('No file content loaded');
            const level = { label: fileData.name, zipLike: await win.JSZip.loadAsync(fileData.bytes), backend: null, encrypted: false };
            levels = [level];
            show(level);
            return undefined;
        }

        function destroyLevels() {
            if (pending) pending();
            pending = null;
            levels.forEach(closeLevel);
            levels = [];
            current = null;
        }

        /** Selects an entry of the open archive by its path and shows it. Says why and returns false when there is no such entry. */
        function goTo(location) {
            if (!current) return false;
            const wanted = location.entry.replace(/\/+$/, '');
            const path = [wanted, wanted + '/'].find((candidate) => rows.has(candidate));
            if (path === undefined) {
                ctx.say(ctx.t('Could not find {name} in this archive.', { name: location.entry }));
                return false;
            }
            const row = rows.get(path);
            if (row.button) row.button.click();
            row.li.scrollIntoView({ block: 'nearest' });
            return true;
        }

        return { render, goTo, currentLocation: () => (selectedPath === null ? null : { entry: selectedPath }), destroy() { releasePreview(); destroyLevels(); } };
    }

    /** True for a Chrome extension package: the .crx name and the "Cr24" marker at the start. */
    function isCrx(data) {
        const bytes = data.bytes;
        return String(data.ext).toLowerCase() === 'crx' && Boolean(bytes) && bytes.length > 4 && bytes[0] === 0x43 && bytes[1] === 0x72 && bytes[2] === 0x32 && bytes[3] === 0x34;
    }

    /** Registers archives with a registry. `getWin` returns the page's global object, looked up when first needed. */
    function registerWith(registry, getWin) {
        let view = null;
        const get = (ctx) => {
            if (!view) view = createArchiveView(ctx, getWin());
            return view;
        };
        return registry.register({
            id: 'archive',
            extensions: ['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'cab', 'xz', 'txz', 'bz2', 'tbz2', 'tbz', 'zst', 'tzst', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'ear', 'aar', 'crx', 'cbz', 'kmz', 'ipa', 'appx', 'msix', 'aab', 'egg'],
            kinds: ['zip', 'tar', 'gzip', '7z', 'rar', 'cab', 'xz', 'bzip2', 'zstd'],
            paneId: 'zip-viewer',
            extensionFor: (kind) => ({ gzip: 'gz', bzip2: 'bz2', zstd: 'zst' }[kind] || kind),
            // A Chrome extension (.crx) is a short "Cr24" header followed by a zip, so the content does not look like a zip to the sniffer.
            detect: (ctx) => (isCrx(ctx.fileData) ? 'zip' : null),
            locations: ['entry'],
            goTo: (ctx, location) => (view ? view.goTo(location) : false),
            currentLocation: () => (view ? view.currentLocation() : null),
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
        });
    }

    return {
        createArchiveView, registerWith, isCrx, previewText, readEntryPrefix, readEntryBytes,
        isPreviewImage, imageMimeType, sortedNames, indentFor, IMAGE_PREVIEW_LIMIT, TEXT_PREVIEW_BYTES, TEXT_PREVIEW_CHARS,
    };
});
