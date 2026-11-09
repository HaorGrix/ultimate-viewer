/* global CSS, AbortController */
/* PDF annotation and form filling, built on pdf.js's own annotation layer and annotation editor.
 * Loaded as a classic script (window.UVPdfAnnotate). pdfView.js calls it once a document is open.
 *
 * What it adds to a page: the annotation layer (links and form fields), a draw layer for highlights, and the
 * annotation editor layer (highlight, text, drawing, image). Edits live in pdf.js's annotation storage;
 * `save()` asks pdf.js for an incremental update, so the original bytes stay untouched. Underline and strikethrough
 * (pdfMarkup.js) are added to that update afterwards by pdfMarkupCore.js, which needs pdf-lib.
 *
 * Scripting stays off everywhere: no JavaScript from a PDF can run (see pdfView.js getDocument options). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pdfAnnotateCore.js'), null, null, null);
    else root.UVPdfAnnotate = factory(root.UVPdfAnnotateCore, root.UVPdfMarkup, root.UVPdfMarkupCore, root);
})(typeof self !== 'undefined' ? self : this, function (core, markupUi, markupCore, scope) {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';

    /** Text for the ids pdf.js puts in data-l10n-id. English strings go through the viewer's translator. */
    const L10N = {
        'pdfjs-editor-remove-freetext-button': ['Remove text box', 'a'],
        'pdfjs-editor-remove-highlight-button': ['Remove highlight', 'a'],
        'pdfjs-editor-remove-ink-button': ['Remove drawing', 'a'],
        'pdfjs-editor-remove-stamp-button': ['Remove image', 'a'],
        'pdfjs-editor-colorpicker-button': ['Change colour', 'a'],
        'pdfjs-editor-colorpicker-dropdown': ['Colour choices', 'a'],
        'pdfjs-editor-colorpicker-yellow': ['Yellow', 'a'],
        'pdfjs-editor-colorpicker-green': ['Green', 'a'],
        'pdfjs-editor-colorpicker-blue': ['Blue', 'a'],
        'pdfjs-editor-colorpicker-pink': ['Pink', 'a'],
        'pdfjs-editor-colorpicker-red': ['Red', 'a'],
        'pdfjs-editor-color-picker-free-text-input': ['Text colour', 'a'],
        'pdfjs-editor-color-picker-ink-input': ['Drawing colour', 'a'],
        'pdfjs-editor-resizer-top-left': ['Resize from the top left corner', 'a'],
        'pdfjs-editor-resizer-top-middle': ['Resize from the top edge', 'a'],
        'pdfjs-editor-resizer-top-right': ['Resize from the top right corner', 'a'],
        'pdfjs-editor-resizer-middle-right': ['Resize from the right edge', 'a'],
        'pdfjs-editor-resizer-bottom-right': ['Resize from the bottom right corner', 'a'],
        'pdfjs-editor-resizer-bottom-middle': ['Resize from the bottom edge', 'a'],
        'pdfjs-editor-resizer-bottom-left': ['Resize from the bottom left corner', 'a'],
        'pdfjs-editor-resizer-middle-left': ['Resize from the left edge', 'a'],
        'pdfjs-editor-highlight-editor': ['Highlight', 'a'],
        'pdfjs-editor-ink-editor': ['Drawing', 'a'],
        'pdfjs-editor-stamp-editor': ['Image', 'a'],
        'pdfjs-free-text2': ['Text box', 'd'],
        'pdfjs-editor-highlight-added-alert': ['Highlight added', 'c'],
        'pdfjs-editor-freetext-added-alert': ['Text box added', 'c'],
        'pdfjs-editor-ink-added-alert': ['Drawing added', 'c'],
        'pdfjs-editor-stamp-added-alert': ['Image added', 'c'],
    };

    const ICONS = {
        highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
        text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
        draw: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
        image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
        remove: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
        undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
        redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>',
    };

    function icon(name) {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'ic');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        // The icon markup is a constant above, never file content.
        svg.innerHTML = ICONS[name];
        return svg;
    }

    function isSafeWebLink(url) {
        try {
            const protocol = new URL(url).protocol;
            return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:';
        } catch {
            return false;
        }
    }

    /** CSS round() needs Chromium 125. pdf.js sizes its layers with it, so older editors get plain calc(). */
    function supportsCssRound() {
        return typeof CSS !== 'undefined' && CSS.supports('width', 'round(down, 10px, 1px)');
    }

    /**
     * @param {object} o
     * @param {object} o.pdfjs        the pdf.js module namespace
     * @param {object} o.pdf          the open PDFDocumentProxy
     * @param {HTMLElement} o.host    the PDF pane (the toolbar is added under its controls)
     * @param {HTMLElement} o.pagesEl the scrolling container that holds the pages
     * @param {Function} o.t          translator
     * @param {boolean} o.requested   editing is enabled for this document
     * @param {number | null} o.size  byte length, null when the file is streamed
     * @param {string | null} o.editBlocked reason the host refused editing
     * @param {number | null} o.editLimitMb the size limit the host applied, in megabytes
     * @param {Function} o.post       sends a message to the extension host
     * @param {Function} o.relayout   re-renders every page
     * @param {Function} o.goToDestination
     * @param {Function} o.goToPage
     * @param {(num: number) => object | undefined} o.entry the page record of pdfView (wrap, viewport)
     */
    function create(o) {
        const { pdfjs, pdf, host, pagesEl, t } = o;
        const limit = o.editLimitMb ? o.editLimitMb * 1048576 : core.MAX_EDIT_BYTES;
        const decision = core.decideEditing({ requested: o.requested, size: o.size, limit, blocked: o.editBlocked });
        const editable = decision.editable;
        const TYPE = pdfjs.AnnotationEditorType;
        const PARAM = pdfjs.AnnotationEditorParamsType;
        const roundOk = supportsCssRound();
        const eventBus = core.createEventBus();
        const abort = new AbortController();
        const layers = new Map();
        let uiManager = null;
        let mode = TYPE.NONE;
        let currentPage = 1;
        let bar = null;
        let statusEl = null;
        let alertEl = null;
        let observer = null;
        let fileInput = null;
        const buttons = {};
        const swatches = [];
        let markup = null;
        let actionSeq = 0;
        let lastUiSeq = 0;
        let lastStates = { hasSomethingToUndo: false, hasSomethingToRedo: false, hasSelectedEditor: false };
        /** Which kind of action was undone last, newest at the end, so redo can put them back in order. */
        const undoneKinds = [];
        const nextSeq = () => ++actionSeq;

        // ---- text for pdf.js widgets ------------------------------------

        function applyL10n(el) {
            const id = el.getAttribute('data-l10n-id');
            const entry = id && L10N[id];
            if (!entry) return;
            const [english, kind] = entry;
            const text = t(english);
            if (kind === 'a') { el.setAttribute('aria-label', text); el.setAttribute('title', text); }
            else if (kind === 'd') { el.setAttribute('aria-label', text); el.setAttribute('default-content', t('Type here')); }
            else if (kind === 'c') el.textContent = text;
        }

        function applyTree(node) {
            if (node.nodeType !== 1) return;
            applyL10n(node);
            node.querySelectorAll('[data-l10n-id]').forEach(applyL10n);
        }

        const l10n = {
            getLanguage: () => document.documentElement.lang || 'en',
            getDirection: () => 'ltr',
            async get(id) { const entry = L10N[id]; return entry ? t(entry[0]) : id; },
            async translate(el) { applyTree(el); },
            async translateOnce(el) { applyTree(el); },
            pause() { /* the observer below is cheap; nothing to pause */ },
            resume() { /* see pause */ },
            destroy() { /* nothing is held */ },
        };

        function watchL10n(target) {
            observer = new MutationObserver((records) => {
                for (const r of records) {
                    if (r.type === 'attributes') applyTree(r.target);
                    else r.addedNodes.forEach(applyTree);
                }
            });
            observer.observe(target, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-l10n-id'] });
        }

        // ---- announcements and notices ----------------------------------

        function say(message) {
            if (statusEl) statusEl.textContent = message;
        }

        const noticeText = {
            'too-large': () => t('Editing is off: this PDF is larger than {mb} MB.', { mb: Math.round(limit / 1048576) }),
            streamed: () => t('Editing is off for this PDF because it is streamed from disk.'),
        };

        // ---- link service for the annotation layer ----------------------

        const linkService = {
            eventBus,
            externalLinkEnabled: true,
            isInPresentationMode: false,
            pagesCount: pdf.numPages,
            addLinkAttributes(link, url) {
                if (isSafeWebLink(url)) {
                    link.href = url;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer nofollow';
                    link.onclick = (event) => { event.preventDefault(); o.post({ type: 'openLink', url }); return false; };
                } else {
                    link.href = '#';
                    link.onclick = () => false;
                }
            },
            getDestinationHash() { return '#'; },
            getAnchorUrl() { return '#'; },
            goToDestination(dest) { o.goToDestination(dest); },
            executeNamedAction(action) {
                const total = pdf.numPages;
                if (action === 'NextPage') o.goToPage(currentPage + 1);
                else if (action === 'PrevPage') o.goToPage(currentPage - 1);
                else if (action === 'FirstPage') o.goToPage(1);
                else if (action === 'LastPage') o.goToPage(total);
            },
            executeSetOCGState() { /* optional content switches are not supported */ },
            async getAttachmentContent() { return null; },
        };

        // ---- layers -----------------------------------------------------

        // The editor layer asks the structure tree for the alt text of an existing stamp. There is no
        // structure tree here, so the answer is always "none"; without it opening a stamp throws.
        const noStructTree = { async getAriaAttributes() { return null; } };

        function fixDimensions(div, viewport) {
            if (roundOk) return;
            const { pageWidth, pageHeight } = viewport.rawDims;
            div.style.width = `calc(var(--total-scale-factor) * ${pageWidth}px)`;
            div.style.height = `calc(var(--total-scale-factor) * ${pageHeight}px)`;
        }

        // pdf.js caches which existing annotations were changed (the ones to leave off the page canvas, because
        // their editor draws them) and never clears that cache itself. It is cleared before every page render,
        // so a page drawn after an edit, an undo or a delete skips exactly the annotations changed right now.
        function renderOptions(entry) {
            if (pdf.annotationStorage) pdf.annotationStorage.resetModifiedIds();
            entry.annotMap = new Map();
            return {
                annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
                annotationCanvasMap: entry.annotMap,
                isEditing: editable && mode !== TYPE.NONE,
            };
        }

        function disableFields(div) {
            div.querySelectorAll('input, select, textarea').forEach((el) => { el.disabled = true; });
        }

        /** Gives every form control the field's own alternative text or name, so assistive technology can announce it. */
        function labelFields(div, annotations) {
            for (const annotation of annotations) {
                if (annotation.subtype !== 'Widget') continue;
                const name = String(annotation.alternativeText || annotation.fieldName || '').trim() || t('Form field');
                const section = div.querySelector('section[data-annotation-id="' + annotation.id + '"]');
                if (!section) continue;
                section.querySelectorAll('input, select, textarea').forEach((el) => { if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', name); });
            }
        }

        /** Names what pdf.js leaves unnamed in the annotation layer: note icons without alternative text and links without text. */
        function labelOthers(div) {
            div.querySelectorAll('img:not([alt])').forEach((img) => img.setAttribute('alt', t('Annotation')));
            div.querySelectorAll('a:not([aria-label])').forEach((a) => { if (!(a.textContent || '').trim()) a.setAttribute('aria-label', a.getAttribute('title') || t('Link')); });
        }

        async function attachLayers(entry, page, viewport, textLayerDiv) {
            const generation = entry.annotGeneration = (entry.annotGeneration || 0) + 1;
            const stale = () => entry.annotGeneration !== generation || abort.signal.aborted;
            const wrap = entry.wrap;
            const scale = String(viewport.scale);
            wrap.style.setProperty('--scale-factor', scale);
            wrap.style.setProperty('--total-scale-factor', scale);
            wrap.style.setProperty('--scale-round-x', '1px');
            wrap.style.setProperty('--scale-round-y', '1px');

            const pageIndex = entry.num - 1;
            const flat = viewport.clone({ dontFlip: true });
            const drawHost = document.createElement('div');
            drawHost.className = 'canvasWrapper';
            wrap.insertBefore(drawHost, textLayerDiv);
            const drawLayer = new pdfjs.DrawLayer({ pageIndex: entry.num, filterFactory: page.filterFactory });
            drawLayer.setParent(drawHost);

            const annotationDiv = document.createElement('div');
            annotationDiv.className = 'annotationLayer';
            wrap.appendChild(annotationDiv);
            const parts = { drawLayer, drawHost, annotationDiv, annotationLayer: null, editorLayer: null, editorDiv: null };
            entry.annotParts = parts;

            const [annotations, optionalContentConfig] = await Promise.all([
                page.getAnnotations({ intent: 'display' }),
                pdf.getOptionalContentConfig({ intent: 'display' }),
            ]);
            if (stale()) return;

            const annotationLayer = new pdfjs.AnnotationLayer({
                div: annotationDiv,
                accessibilityManager: null,
                annotationCanvasMap: entry.annotMap,
                annotationEditorUIManager: editable ? uiManager : null,
                annotationStorage: pdf.annotationStorage,
                page,
                viewport: flat,
                structTreeLayer: null,
                commentManager: null,
                linkService,
            });
            parts.annotationLayer = annotationLayer;
            if (annotations.length > 0) {
                await annotationLayer.render({
                    annotations,
                    imageResourcesPath: '',
                    renderForms: true,
                    downloadManager: null,
                    enableComment: false,
                    enableAnnotationEditing: editable,
                    enableScripting: false,
                    hasJSActions: false,
                    fieldObjects: null,
                    optionalContentConfig,
                });
            } else {
                pdfjs.setLayerDimensions(annotationDiv, flat);
            }
            if (stale()) return;
            fixDimensions(annotationDiv, flat);
            labelFields(annotationDiv, annotations);
            labelOthers(annotationDiv);
            if (!editable) { disableFields(annotationDiv); return; }

            const editorDiv = document.createElement('div');
            editorDiv.className = 'annotationEditorLayer';
            editorDiv.hidden = true;
            editorDiv.dir = uiManager.direction;
            wrap.appendChild(editorDiv);
            parts.editorDiv = editorDiv;
            const editorLayer = new pdfjs.AnnotationEditorLayer({
                uiManager,
                div: editorDiv,
                structTreeLayer: noStructTree,
                accessibilityManager: null,
                pageIndex,
                l10n,
                viewport: flat,
                annotationLayer,
                textLayer: { div: textLayerDiv },
                drawLayer,
            });
            parts.editorLayer = editorLayer;
            layers.set(pageIndex, editorLayer);
            await editorLayer.render({ viewport: flat, intent: 'display' });
            if (stale()) return;
            fixDimensions(editorDiv, flat);
            if (!editorLayer.isInvisible) editorDiv.hidden = false;
        }

        function detachPage(entry) {
            entry.annotGeneration = (entry.annotGeneration || 0) + 1;
            const parts = entry.annotParts;
            entry.annotParts = null;
            entry.annotMap = null;
            if (!parts) return;
            if (parts.editorLayer) {
                layers.delete(entry.num - 1);
                try { parts.editorLayer.destroy(); } catch (error) { console.warn('[UltimateViewer] Editor layer cleanup failed:', error); }
            }
            try { if (parts.annotationLayer) parts.annotationLayer.destroy(); } catch (error) { console.warn('[UltimateViewer] Annotation layer cleanup failed:', error); }
            try { parts.drawLayer.destroy(); } catch (error) { console.warn('[UltimateViewer] Draw layer cleanup failed:', error); }
            for (const el of [parts.drawHost, parts.annotationDiv, parts.editorDiv]) if (el) el.remove();
        }

        // ---- modes and toolbar ------------------------------------------

        const MODE_NAME = { [TYPE.HIGHLIGHT]: 'highlight', [TYPE.FREETEXT]: 'text', [TYPE.INK]: 'draw', [TYPE.STAMP]: 'image' };
        const MODE_ON = {
            [TYPE.HIGHLIGHT]: 'Highlight mode on. Select text to highlight it.',
            [TYPE.FREETEXT]: 'Text mode on. Click the page, or press Enter on it, to add a text box.',
            [TYPE.INK]: 'Drawing mode on. Drag on the page to draw.',
            [TYPE.STAMP]: 'Image mode on.',
        };

        function syncButtons() {
            for (const [name, button] of Object.entries(buttons)) {
                if (button.dataset.mode !== undefined) button.setAttribute('aria-pressed', String(Number(button.dataset.mode) === mode));
                else if (name === 'undo' || name === 'redo' || name === 'remove') { /* set from editing state */ }
            }
        }

        async function setMode(next, fromKeyboard) {
            if (!editable || !uiManager) return;
            const target = mode === next ? TYPE.NONE : next;
            const wasEditing = mode !== TYPE.NONE;
            await uiManager.updateMode(target, null, true, Boolean(fromKeyboard));
            mode = target;
            syncButtons();
            say(target === TYPE.NONE ? t('Annotation mode off.') : t(MODE_ON[target]));
            eventBus.dispatch('annotationeditormodechanged', { source: null, mode: target });
            if ((target !== TYPE.NONE) !== wasEditing) {
                const before = layers.get(currentPage - 1);
                o.relayout();
                // The relayout redraws every page and drops the text box the keyboard shortcut just added, so add it again once the page is back.
                if (fromKeyboard && target === TYPE.FREETEXT) await addTextBoxWhenPageReady(before);
            }
        }

        /** Waits for the current page to get a fresh editor layer after a relayout, then adds an empty text box on it. */
        async function addTextBoxWhenPageReady(staleLayer) {
            const deadline = Date.now() + 10000;
            while (Date.now() < deadline && !abort.signal.aborted) {
                const layer = layers.get(currentPage - 1);
                if (layer && layer !== staleLayer) {
                    if (mode === TYPE.FREETEXT) uiManager.addNewEditorFromKeyboard();
                    return;
                }
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
        }

        function selectionInTextLayer() {
            const selection = document.getSelection();
            if (!selection || selection.isCollapsed || !selection.anchorNode) return false;
            const node = selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement;
            return Boolean(node && node.closest('.textLayer'));
        }

        async function onHighlight(event) {
            const keyboard = event.detail === 0;
            if (selectionInTextLayer()) {
                // Text is already selected: highlight it now. The mode switch finishes the highlight via the bus.
                uiManager.highlightSelection('toolbar');
                return;
            }
            await setMode(TYPE.HIGHLIGHT, keyboard);
        }

        function pickImage() {
            if (!fileInput) {
                fileInput = document.createElement('input');
                fileInput.type = 'file';
                fileInput.accept = core.IMAGE_TYPES.join(',');
                fileInput.hidden = true;
                fileInput.setAttribute('aria-hidden', 'true');
                fileInput.tabIndex = -1;
                fileInput.addEventListener('change', onImageChosen, { signal: abort.signal });
                host.appendChild(fileInput);
            }
            fileInput.value = '';
            fileInput.click();
        }

        async function onImageChosen() {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            const problem = core.checkImageFile(file);
            if (problem === 'type') { say(t('Choose a PNG, JPEG, WebP or GIF image.')); return; }
            if (problem === 'size') { say(t('That image is larger than {mb} MB.', { mb: Math.round(core.MAX_IMAGE_BYTES / 1048576) })); return; }
            if (problem) { say(t('That image file is empty.')); return; }
            const layer = layers.get(currentPage - 1) || layers.values().next().value;
            if (!layer) { say(t('Scroll to a page first.')); return; }
            try {
                const wasEditing = mode !== TYPE.NONE;
                await layer.pasteEditor({ mode: TYPE.STAMP }, { bitmapFile: file });
                mode = TYPE.STAMP;
                syncButtons();
                if (!wasEditing) o.relayout();
                say(t('Image added. Drag it into place, then press Delete to remove it.'));
            } catch (error) {
                console.error('[UltimateViewer] Adding the image failed:', error);
                say(t('The image could not be added.'));
            }
        }

        function makeButton(name, label, onClick, modeValue) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tb-btn';
            button.id = 'pdf-annotate-' + name;
            const text = t(label);
            button.title = text;
            button.setAttribute('aria-label', text);
            if (modeValue !== undefined) { button.dataset.mode = String(modeValue); button.setAttribute('aria-pressed', 'false'); }
            button.appendChild(icon(MODE_NAME[modeValue] || name));
            button.addEventListener('click', onClick, { signal: abort.signal });
            buttons[name] = button;
            return button;
        }

        function applyColour(entry) {
            uiManager.updateParams(PARAM.HIGHLIGHT_COLOR, entry.value);
            swatches.forEach((s) => s.button.setAttribute('aria-pressed', String(s.value === entry.value)));
            say(t('Highlight colour: {name}', { name: t(entry.label) }));
        }

        function buildToolbar() {
            bar = document.createElement('div');
            bar.id = 'pdf-annotate-bar';
            bar.className = 'pdf-controls pdf-annotate-bar';
            bar.setAttribute('role', 'toolbar');
            bar.setAttribute('aria-label', t('Annotate'));
            bar.append(
                makeButton('highlight', 'Highlight text', onHighlight, TYPE.HIGHLIGHT),
                ...markup.buttons,
                makeButton('text', 'Add text', (e) => setMode(TYPE.FREETEXT, e.detail === 0), TYPE.FREETEXT),
                makeButton('draw', 'Draw', (e) => setMode(TYPE.INK, e.detail === 0), TYPE.INK),
                makeButton('image', 'Add image', pickImage),
                makeButton('remove', 'Delete selected annotation', () => { uiManager.delete(); say(t('Annotation deleted.')); }),
                makeButton('undo', 'Undo annotation', () => undo()),
                makeButton('redo', 'Redo annotation', () => redo()),
            );
            for (const name of ['remove', 'undo', 'redo']) buttons[name].disabled = true;

            const group = document.createElement('span');
            group.className = 'pdf-swatches';
            group.setAttribute('role', 'group');
            group.setAttribute('aria-label', t('Highlight colour'));
            core.PALETTE.forEach((entry, index) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'pdf-swatch';
                button.style.backgroundColor = entry.value;
                const label = t(entry.label);
                button.title = label;
                button.setAttribute('aria-label', label);
                button.setAttribute('aria-pressed', String(index === 0));
                button.addEventListener('click', () => applyColour(entry), { signal: abort.signal });
                swatches.push({ button, value: entry.value });
                group.appendChild(button);
            });
            bar.appendChild(group);

            statusEl = document.createElement('span');
            statusEl.id = 'pdf-annotate-status';
            statusEl.className = 'pdf-total';
            statusEl.setAttribute('role', 'status');
            statusEl.setAttribute('aria-live', 'polite');
            bar.appendChild(statusEl);

            const controls = host.querySelector('.pdf-controls');
            controls.after(bar);
        }

        function syncUndoButtons() {
            buttons.undo.disabled = !(lastStates.hasSomethingToUndo || markup.canUndo());
            buttons.redo.disabled = !(lastStates.hasSomethingToRedo || markup.canRedo());
            buttons.remove.disabled = !lastStates.hasSelectedEditor;
        }

        function onStates(event) {
            lastStates = event.details;
            syncUndoButtons();
        }

        // Underline and strikethrough have their own list, so undo takes back whichever of the two lists changed last.
        function undo() {
            if (!uiManager) return;
            if (markup.canUndo() && (!lastStates.hasSomethingToUndo || markup.latestSeq() > lastUiSeq)) {
                markup.undo();
                undoneKinds.push('markup');
            } else {
                uiManager.undo();
                undoneKinds.push('ui');
            }
            syncUndoButtons();
        }

        function redo() {
            if (!uiManager) return;
            const kind = undoneKinds.pop();
            if (kind === 'markup' && markup.canRedo()) markup.redo();
            else uiManager.redo();
            syncUndoButtons();
        }

        // In VS Code, Ctrl+Z reaches the editor twice: pdf.js handles the key, and the host calls back with an
        // undo message. The key is swallowed here (outside form fields) so only the host's call undoes.
        function interceptUndoKeys(event) {
            const mod = event.ctrlKey || event.metaKey;
            const key = event.key.toLowerCase();
            if (!mod || (key !== 'z' && key !== 'y')) return;
            const target = event.target;
            if (target instanceof HTMLElement && (target.closest('input, textarea, select') || target.isContentEditable)) return;
            event.stopImmediatePropagation();
        }

        // ---- setup ------------------------------------------------------

        function setup() {
            if (!editable) {
                if (decision.reason) {
                    const message = document.createElement('div');
                    message.id = 'pdf-annotate-notice';
                    message.className = 'doc-note';
                    message.setAttribute('role', 'status');
                    message.textContent = noticeText[decision.reason]();
                    host.querySelector('.pdf-controls').after(message);
                    bar = message;
                }
                return;
            }
            alertEl = document.createElement('div');
            alertEl.className = 'uv-visually-hidden';
            alertEl.setAttribute('role', 'status');
            host.appendChild(alertEl);
            scope.UVSkew.need(scope, ['UVPdfMarkup', 'UVPdfMarkupCore', 'PDFLib']);
            markup = markupUi.create({
                entry: o.entry, pageCount: pdf.numPages, t, say, nextSeq, signal: abort.signal,
                onChange: () => { undoneKinds.length = 0; syncUndoButtons(); o.post({ type: 'contentChanged' }); },
            });
            buildToolbar();
            watchL10n(host);

            window.addEventListener('keydown', interceptUndoKeys, { capture: true, signal: abort.signal });
            uiManager = new pdfjs.AnnotationEditorUIManager(
                pagesEl, pagesEl, alertEl, null, null, null, eventBus, pdf, null,
                core.highlightColorString(), false, false, false, null, null, false, false,
            );
            const addCommands = uiManager.addCommands.bind(uiManager);
            uiManager.addCommands = (params) => { lastUiSeq = nextSeq(); undoneKinds.length = 0; addCommands(params); o.post({ type: 'contentChanged' }); };
            pdf.annotationStorage.onSetModified = () => o.post({ type: 'contentChanged' });

            eventBus.on('editingstateschanged', onStates);
            // Clicking an existing stamp asks to switch to image mode, which has no toggle button and would end the
            // selection with a page redraw. An editing mode that is already on keeps editing the stamp as it is.
            eventBus.on('switchannotationeditormode', (e) => {
                if (e.mode === TYPE.STAMP && mode !== TYPE.NONE) return;
                void setMode(e.mode);
            });
            eventBus.on('showannotationeditorui', (e) => { if (mode !== e.mode) void setMode(e.mode); else eventBus.dispatch('annotationeditormodechanged', { source: null, mode }); });
            eventBus.on('annotationeditorparamschanged', (e) => {
                for (const [type, value] of e.details) {
                    if (type === PARAM.HIGHLIGHT_COLOR) swatches.forEach((s) => s.button.setAttribute('aria-pressed', String(String(s.value).toUpperCase() === String(value).toUpperCase())));
                }
            });
            eventBus.dispatch('scalechanging', { scale: 1.25 / pdfjs.PixelsPerInch.PDF_TO_CSS_UNITS });
            applyColour(core.PALETTE[0]);
            say('');
        }

        setup();

        // ---- document bytes ---------------------------------------------

        /** Writes the document with its annotations and form values as an incremental update. */
        async function save() {
            if (!editable) throw new Error(t('Editing is off for this PDF, so there is nothing to save.'));
            uiManager.commitOrRemove();
            const original = await pdf.getData();
            const saved = await pdf.saveDocument();
            const check = await core.verifyIncrementalSave(original, saved, () => new Promise((resolve) => setTimeout(resolve, 0)));
            if (!check.ok) throw new Error(t('The saved PDF did not keep the original file intact, so nothing was written.'));
            const marks = markup.list();
            if (!marks.length) return saved;
            try {
                return await markupCore.appendMarkups(scope.PDFLib, saved, marks);
            } catch (error) {
                console.error('[UltimateViewer] Writing underline and strikethrough failed:', error);
                if (error && error.code === 'encrypted') throw new Error(t('Underline and strikethrough cannot be saved into a password-protected PDF, so nothing was written.'), { cause: error });
                throw new Error(t('Underline and strikethrough could not be written, so nothing was written.'), { cause: error });
            }
        }

        function destroy() {
            abort.abort();
            if (observer) observer.disconnect();
            if (pdf.annotationStorage) pdf.annotationStorage.onSetModified = null;
            if (uiManager) { try { uiManager.destroy(); } catch (error) { console.warn('[UltimateViewer] Annotation manager cleanup failed:', error); } }
            for (const el of [bar, alertEl, fileInput]) if (el) el.remove();
            layers.clear();
        }

        return {
            editable,
            blockedReason: decision.reason,
            renderOptions,
            async attachPage(entry, page, viewport, textLayerDiv) {
                try {
                    await attachLayers(entry, page, viewport, textLayerDiv);
                } finally {
                    if (markup) markup.attachPage(entry);
                }
            },
            detachPage(entry) {
                if (markup) markup.detachPage(entry);
                detachPage(entry);
            },
            setScale(scale) {
                if (uiManager) eventBus.dispatch('scalechanging', { scale: scale / pdfjs.PixelsPerInch.PDF_TO_CSS_UNITS });
            },
            setRotation(rotation) {
                if (uiManager) eventBus.dispatch('rotationchanging', { pagesRotation: rotation });
            },
            setPage(num) {
                currentPage = num;
                if (uiManager) eventBus.dispatch('pagechanging', { pageNumber: num });
            },
            save,
            undo,
            redo,
            destroy,
        };
    }

    return { create, isSafeWebLink };
});
