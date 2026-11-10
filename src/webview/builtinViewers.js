/* Registers the read-only viewers whose drawing code lives in other files: PDF (pdfView.js), PowerPoint
 * (pptxView.js) and the document formats RTF, OpenDocument, EPUB and email (docView.js). Each entry only
 * connects the file to its renderer and releases what the renderer holds when the viewer is replaced.
 * Loaded as a classic script (window.UVBuiltinViewers). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.UVBuiltinViewers = factory();
        if (root.UVRegistry) root.UVBuiltinViewers.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DOCUMENT_KINDS = ['rtf', 'odt', 'odp', 'epub', 'eml'];
    const OBJECT_MARKER = /\d+\s+\d+\s+obj\b/;

    /** True when the start of a PDF has at least one object, the minimum any reader needs to find pages. */
    function hasPdfObjects(bytes) {
        return OBJECT_MARKER.test(new TextDecoder('latin1').decode(bytes.subarray(0, 524288)));
    }

    function registerWith(registry, getWin) {
        let pdfHandle = null;
        let pptxHandle = null;
        let pptxNav = null;

        registry.register({
            id: 'pdf',
            extensions: ['pdf'],
            kinds: ['pdf'],
            paneId: 'pdf-viewer',
            appearance: true,
            async render(ctx) {
                const win = getWin();
                const { fileData } = ctx;
                // A PDF with no objects at all cannot be opened by any reader; say so at once instead of waiting.
                if (fileData.bytes && !hasPdfObjects(fileData.bytes)) throw new Error('It has no readable pages.');
                // Streamed PDFs are read by pdf.js from their URL; others arrive as bytes.
                if (!fileData.resourceUri && !fileData.bytes) throw new Error('No file content loaded');
                // pdf.js hands the bytes to its worker and leaves the array it was given empty, so it gets a copy: the original is
                // still needed for the preview page when the PDF turns out to be damaged or locked.
                const source = fileData.resourceUri ? { url: fileData.resourceUri } : { data: fileData.bytes.slice() };
                // The pane must be visible first so page sizes and fit-to-width can be measured.
                ctx.showPane('pdf-viewer');
                const pdfjs = await win.__pdfjsReady;
                pdfHandle = await win.UVPdf.open(pdfjs, source, {
                    t: ctx.t,
                    fileName: fileData.name,
                    editing: !fileData.readOnly,
                    editBlocked: fileData.editBlocked,
                    editLimitMb: fileData.editLimitMb,
                    size: fileData.bytes ? fileData.bytes.byteLength : null,
                    post: (message, transfer) => ctx.postMessage(message, transfer),
                    bytes: fileData.bytes || null,
                    viewSettings: fileData.pdfView || null,
                });
                if (win.UVConvertMedia && win.UVConvertMedia.active) win.UVConvertMedia.active.setPdf(pdfHandle);
            },
            async save(ctx) {
                // Only an annotatable PDF has anything to save; a read-only one never gets here with edits.
                if (pdfHandle && pdfHandle.editable) ctx.postSave(await pdfHandle.save());
            },
            /** The PDF as it is now: the annotated bytes when it can be annotated, otherwise the file itself. */
            async print(ctx) {
                if (pdfHandle && pdfHandle.editable) return { kind: 'pdf', bytes: await pdfHandle.save() };
                const { fileData } = ctx;
                if (fileData.bytes && fileData.bytes.byteLength) return { kind: 'pdf', bytes: fileData.bytes };
                if (!fileData.resourceUri) throw new Error('No file content loaded');
                const response = await getWin().fetch(fileData.resourceUri);
                if (!response.ok) throw new Error('The PDF could not be read.');
                return { kind: 'pdf', bytes: new Uint8Array(await response.arrayBuffer()) };
            },
            undoRedo(kind) {
                if (pdfHandle) pdfHandle[kind]();
            },
            destroy() {
                const media = getWin().UVConvertMedia;
                if (media && media.active) media.active.setPdf(null);
                if (pdfHandle) pdfHandle.destroy();
                pdfHandle = null;
            },
            locations: ['page'],
            async goTo(ctx, location) {
                if (!pdfHandle) return false;
                const result = await pdfHandle.goToLocation(location);
                if (!result.ok) ctx.say(ctx.t('Could not find page {n}. The document has {total} pages.', { n: location.page, total: result.pageCount }));
                return result.ok;
            },
            currentLocation: () => (pdfHandle ? pdfHandle.getLocation() : null),
            captureState: () => (pdfHandle && pdfHandle.getState ? pdfHandle.getState() : null),
            restoreState: (state) => { if (pdfHandle && pdfHandle.restoreState) pdfHandle.restoreState(state); },
        });

        registry.register({
            id: 'pptx',
            extensions: ['pptx', 'pptm', 'ppsx', 'potx'],
            kinds: ['pptx'],
            paneId: 'pptx-viewer',
            async render(ctx) {
                const win = getWin();
                if (!ctx.fileData.bytes) throw new Error('No file content loaded');
                const rootEl = win.document.getElementById('pptx-root');
                if (pptxNav) pptxNav.destroy();
                if (pptxHandle) pptxHandle.destroy();
                pptxHandle = null;
                pptxNav = null;
                rootEl.textContent = '';
                ctx.showPane('pptx-viewer');
                pptxHandle = await win.UVPptx.render(win.JSZip, ctx.fileData.bytes, rootEl, { t: ctx.t });
                win.UVSkew.need(win, ['UVPptxNav']);
                if (pptxHandle.slideCount > 0) {
                    pptxNav = win.UVPptxNav.attach({ doc: win.document, pane: win.document.getElementById('pptx-viewer'), rootEl, handle: pptxHandle, t: ctx.t });
                }
            },
            locations: ['slide'],
            goTo(ctx, location) {
                if (!pptxHandle) return false;
                if (pptxHandle.goToSlide(location.slide)) return true;
                ctx.say(ctx.t('Could not find slide {n}. The deck has {total} slides.', { n: location.slide, total: pptxHandle.slideCount }));
                return false;
            },
            currentLocation: () => (pptxHandle && pptxHandle.currentSlide() > 0 ? { slide: pptxHandle.currentSlide() } : null),
            destroy() {
                if (pptxNav) pptxNav.destroy();
                if (pptxHandle) pptxHandle.destroy();
                pptxNav = null;
                pptxHandle = null;
            },
        });

        registry.register({
            id: 'documents',
            extensions: DOCUMENT_KINDS,
            kinds: DOCUMENT_KINDS,
            paneId: 'doc-viewer',
            async render(ctx) {
                const win = getWin();
                const { fileData } = ctx;
                if (!fileData.bytes) throw new Error('No file content loaded');
                const kind = ctx.kind;
                const sanitize = (html) => win.DOMPurify.sanitize(html, win.UVMarkdown.SANITIZE_OPTIONS);
                let parsed;
                if (kind === 'rtf') parsed = win.UVFormats.parseRtf(fileData.bytes);
                else if (kind === 'eml') parsed = win.UVFormats.parseEml(fileData.bytes);
                else if (kind === 'epub') parsed = await win.UVFormats.parseEpub(win.JSZip, fileData.bytes);
                else parsed = await win.UVFormats.parseOpenDocument(win.JSZip, fileData.bytes);
                win.UVDocs.renderDocument(kind, parsed, win.document.getElementById('doc-body'), { t: ctx.t, sanitize });
                ctx.showDocumentPane();
            },
        });
    }

    return { registerWith, hasPdfObjects, DOCUMENT_KINDS };
});
