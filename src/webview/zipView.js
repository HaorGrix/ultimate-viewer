/* Archive viewer: a tree of the entries of a zip, tar or gzip file, with a bounded text or image preview of the
 * selected entry. The helpers are pure; createArchiveView wires them to the page and registers with UVRegistry.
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
        if (typeof fileObj.internalStream === 'function') return formats.readZipPrefix(fileObj, maxBytes);
        const data = await fileObj.async('uint8array');
        return { bytes: data.subarray(0, maxBytes), truncated: data.length > maxBytes };
    }

    /** Reads a whole archive entry, refusing entries larger than maxBytes. */
    async function readEntryBytes(formats, fileObj, maxBytes) {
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
        let current = null;
        let previewUrl = null;

        function releasePreview() {
            if (previewUrl) win.URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        }

        async function preview(path) {
            const emptyPane = $('zip-preview-empty');
            const textPane = $('zip-text-preview');
            const imagePane = $('zip-image-preview');
            [emptyPane, textPane, imagePane].forEach((el) => el.classList.add('hidden'));
            const fileObj = current.files[path];
            const ext = extensionOf(path);

            if (isPreviewImage(path)) {
                try {
                    const bytes = await readEntryBytes(win.UVFormats, fileObj, IMAGE_PREVIEW_LIMIT);
                    releasePreview();
                    previewUrl = win.URL.createObjectURL(new win.Blob([bytes], { type: imageMimeType(ext) }));
                    $('zip-preview-img').src = previewUrl;
                    imagePane.classList.remove('hidden');
                } catch (error) {
                    $('zip-code-block').textContent = error.message;
                    textPane.classList.remove('hidden');
                }
            } else {
                // Only the start of the entry is read, so a huge file inside the archive cannot exhaust memory.
                const prefix = await readEntryPrefix(win.UVFormats, fileObj, TEXT_PREVIEW_BYTES);
                $('zip-code-block').textContent = previewText(prefix.bytes, prefix.truncated);
                textPane.classList.remove('hidden');
            }
        }

        function renderTree() {
            const list = $('zip-tree');
            list.innerHTML = '';
            sortedNames(current).forEach((name) => {
                const entry = current.files[name];
                const li = doc.createElement('li');
                if (entry.dir) {
                    li.append('📁 ', Object.assign(doc.createElement('span'), { className: 'tree-folder', textContent: name }));
                } else {
                    // A real button, so the keyboard and screen readers can reach every file.
                    const button = doc.createElement('button');
                    button.type = 'button';
                    button.className = 'tree-item';
                    button.append('📄 ', Object.assign(doc.createElement('span'), { textContent: name.split('/').pop() || name }));
                    button.title = name;
                    li.style.paddingLeft = indentFor(name) + 'px';
                    li.appendChild(button);
                    button.addEventListener('click', () => {
                        doc.querySelectorAll('#zip-tree li').forEach((el) => { el.classList.remove('active'); el.firstElementChild?.removeAttribute('aria-current'); });
                        li.classList.add('active');
                        button.setAttribute('aria-current', 'true');
                        void preview(name);
                    });
                }
                list.appendChild(li);
            });
        }

        function show(zipLike) {
            current = zipLike;
            renderTree();
            ctx.showPane('zip-viewer');
        }

        async function renderTar(bytes) {
            const entries = win.UVFormats.listTar(bytes);
            if (entries.length === 0) throw new Error('The archive has no entries');
            show(win.UVDocs.tarAsZipLike(bytes, entries, win.UVFormats.readTarEntry));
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

        async function render() {
            if (ctx.kind === 'tar') return renderTar(fileData.bytes);
            if (ctx.kind === 'gzip') return renderGzip();
            if (!fileData.bytes) throw new Error('No file content loaded');
            show(await win.JSZip.loadAsync(fileData.bytes));
            return undefined;
        }

        return { render, destroy: releasePreview };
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
            extensions: ['zip', 'tar', 'gz', 'tgz'],
            kinds: ['zip', 'tar', 'gzip'],
            paneId: 'zip-viewer',
            extensionFor: (kind) => ({ gzip: 'gz' }[kind] || kind),
            render: (ctx) => get(ctx).render(),
            destroy: () => view && view.destroy(),
        });
    }

    return {
        createArchiveView, registerWith, previewText, readEntryPrefix, readEntryBytes,
        isPreviewImage, imageMimeType, sortedNames, indentFor, IMAGE_PREVIEW_LIMIT, TEXT_PREVIEW_BYTES, TEXT_PREVIEW_CHARS,
    };
});
