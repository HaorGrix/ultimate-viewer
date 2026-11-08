/* Slide mode for Markdown: splitting a document into slides, and the full-window presentation view.
 * Slides split at horizontal rules (---, ***, ___) and at level 1 and 2 headings. Speaker notes ("Note:" lines and
 * <!-- notes: ... --> comments) are removed from the slide and never shown.
 * Loaded in the webview as a classic script (window.UVMdSlides) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMdSlides = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** A document with more slides than this is cut off; the rest is dropped and `truncated` is set. */
    const MAX_SLIDES = 500;
    const FENCE = /^ {0,3}(`{3,}|~{3,})/;
    const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
    const HEADING = /^ {0,3}#{1,2}(?:[ \t]|$)/;
    const NOTE_LINE = /^ {0,3}notes?:[ \t]*(.*)$/i;
    const COMMENT_NOTE_OPEN = /^ {0,3}<!--[ \t]*(?:speaker[ \t]+)?notes?:[ \t]*/i;

    /**
     * Splits Markdown (without front matter) into slides.
     * @param {string} markdown
     * @returns {{ slides: { source: string, notes: string }[], truncated: boolean }}
     */
    function splitSlides(markdown) {
        const lines = String(markdown).replace(/\r\n?/g, '\n').split('\n');
        const slides = [];
        let current = [];
        let notes = [];
        let fence = null;
        let inMath = false;
        let inNotes = false;
        let inCommentNote = false;
        let previous = '';

        const push = () => {
            const source = current.join('\n').trim();
            if (source) slides.push({ source, notes: notes.join('\n').trim() });
            current = [];
            notes = [];
            inNotes = false;
        };

        for (let at = 0; at < lines.length; at++) {
            let line = lines[at];
            // "<!--" alone on a line, with the notes starting on the next one: treat as one line.
            if (!fence && !inCommentNote && /^ {0,3}<!--[ \t]*$/.test(line) && at + 1 < lines.length && /^[ \t]*(?:speaker[ \t]+)?notes?:/i.test(lines[at + 1])) {
                line = '<!-- ' + lines[at + 1].trim();
                at += 1;
            }
            if (inCommentNote) {
                const end = line.indexOf('-->');
                notes.push(end === -1 ? line : line.slice(0, end));
                if (end !== -1) inCommentNote = false;
                previous = '';
                continue;
            }
            if (fence) {
                current.push(line);
                const close = FENCE.exec(line);
                if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
                previous = line;
                continue;
            }
            const open = FENCE.exec(line);
            if (open) {
                fence = open[1];
                inNotes = false;
                current.push(line);
                previous = line;
                continue;
            }
            if (/^ {0,3}\$\$/.test(line) && line.indexOf('$$', line.indexOf('$$') + 2) === -1) {
                inMath = !inMath;
                current.push(line);
                previous = line;
                continue;
            }
            if (inMath) {
                current.push(line);
                previous = line;
                continue;
            }
            const commentNote = COMMENT_NOTE_OPEN.exec(line);
            if (commentNote) {
                const rest = line.slice(commentNote[0].length);
                const end = rest.indexOf('-->');
                notes.push(end === -1 ? rest : rest.slice(0, end));
                if (end === -1) inCommentNote = true;
                continue;
            }
            const noteLine = NOTE_LINE.exec(line);
            if (noteLine && (previous.trim() === '' || inNotes)) {
                inNotes = true;
                notes.push(noteLine[1]);
                previous = line;
                continue;
            }
            const setext = /^ {0,3}-+[ \t]*$/.test(line) && previous.trim() !== '' && !HEADING.test(previous) && !RULE.test(previous) && !inNotes;
            if (RULE.test(line) && !setext) {
                push();
                previous = '';
                continue;
            }
            if (HEADING.test(line)) {
                if (current.some((l) => l.trim() !== '')) push();
                inNotes = false;
            }
            if (inNotes) {
                if (line.trim() === '') { inNotes = false; current.push(line); } else notes.push(line);
            } else {
                current.push(line);
            }
            previous = line;
        }
        push();
        const truncated = slides.length > MAX_SLIDES;
        return { slides: truncated ? slides.slice(0, MAX_SLIDES) : slides, truncated };
    }

    // ---- the presentation view ---------------------------------------------------

    const MIN_SCALE = 0.55;

    /** The key bindings, as data so the tests and the help text agree. Returns the action for a key event, or null. */
    function actionForKey(event) {
        if (event.ctrlKey || event.metaKey || event.altKey) return null;
        switch (event.key) {
            case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Enter': return 'next';
            case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': return 'previous';
            case 'Home': return 'first';
            case 'End': return 'last';
            case 'f': case 'F': return 'fullscreen';
            case 'Escape': return 'close';
            default: return null;
        }
    }

    /**
     * Opens the slide view over the page.
     * @param {Document} doc
     * @param {{
     *   slides: { html: string }[],
     *   t: (key: string, vars?: object) => string,
     *   enhance?: (container: HTMLElement) => Promise<void>,
     *   onClose?: () => void,
     *   truncated?: boolean
     * }} options `html` must already be sanitised; `enhance` draws diagrams inside one slide
     * @returns {{ element: HTMLElement, go: (index: number) => void, index: () => number, close: () => void }}
     */
    function openSlideshow(doc, options) {
        const t = options.t;
        const count = options.slides.length;
        const opener = doc.activeElement;
        let index = 0;
        let closed = false;
        const drawn = new Set();

        const overlay = doc.createElement('div');
        overlay.className = 'uv-slides';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', t('Slide show'));
        overlay.tabIndex = -1;

        const stage = doc.createElement('div');
        stage.className = 'uv-slides-stage';
        const sections = options.slides.map((slide, i) => {
            const section = doc.createElement('section');
            section.className = 'uv-slide markdown-body';
            section.setAttribute('aria-roledescription', t('slide'));
            section.setAttribute('aria-label', t('Slide {n} of {total}', { n: i + 1, total: count }));
            section.hidden = i !== 0;
            section.innerHTML = slide.html;
            stage.appendChild(section);
            return section;
        });

        const bar = doc.createElement('div');
        bar.className = 'uv-slides-bar';
        const button = (label, text, action) => {
            const el = doc.createElement('button');
            el.type = 'button';
            el.className = 'tb-btn uv-slides-button';
            el.setAttribute('aria-label', label);
            el.title = label;
            el.textContent = text;
            el.addEventListener('click', action);
            return el;
        };
        const previousButton = button(t('Previous slide'), '‹', () => go(index - 1));
        const nextButton = button(t('Next slide'), '›', () => go(index + 1));
        const fullscreenButton = button(t('Full screen (F)'), '⛶', () => toggleFullscreen());
        const closeButton = button(t('Close slide show (Escape)'), '✕', () => close());
        const position = doc.createElement('span');
        position.className = 'uv-slides-position';
        position.setAttribute('role', 'status');
        position.setAttribute('aria-live', 'polite');
        const progress = doc.createElement('div');
        progress.className = 'uv-slides-progress';
        progress.setAttribute('role', 'progressbar');
        progress.setAttribute('aria-label', t('Slide progress'));
        progress.setAttribute('aria-valuemin', '1');
        progress.setAttribute('aria-valuemax', String(count));
        const fill = doc.createElement('div');
        fill.className = 'uv-slides-progress-fill';
        progress.appendChild(fill);
        bar.append(previousButton, position, nextButton, fullscreenButton, closeButton);
        overlay.append(stage, bar, progress);
        if (options.truncated) {
            const note = doc.createElement('p');
            note.className = 'uv-visually-hidden';
            note.textContent = t('Only the first {n} slides are shown.', { n: count });
            overlay.appendChild(note);
        }

        function fit(section) {
            section.style.removeProperty('--uv-slide-scale');
            let scale = 1;
            while (scale > MIN_SCALE && section.scrollHeight > stage.clientHeight + 1) {
                scale = Math.round((scale - 0.05) * 100) / 100;
                section.style.setProperty('--uv-slide-scale', String(scale));
            }
        }

        async function draw(i) {
            if (drawn.has(i) || closed) return;
            drawn.add(i);
            if (options.enhance) {
                try { await options.enhance(sections[i]); } catch { /* the diagram shows its own error */ }
            }
            if (i === index && !closed) fit(sections[i]);
        }

        function go(next) {
            if (closed) return;
            const target = Math.max(0, Math.min(count - 1, next));
            sections[index].hidden = true;
            index = target;
            sections[index].hidden = false;
            position.textContent = t('Slide {n} of {total}', { n: index + 1, total: count });
            progress.setAttribute('aria-valuenow', String(index + 1));
            fill.style.width = (count > 1 ? (index / (count - 1)) * 100 : 100) + '%';
            previousButton.disabled = index === 0;
            nextButton.disabled = index === count - 1;
            stage.scrollTop = 0;
            fit(sections[index]);
            void draw(index);
        }

        function toggleFullscreen() {
            const el = overlay;
            try {
                if (doc.fullscreenElement) void doc.exitFullscreen();
                else if (el.requestFullscreen) Promise.resolve(el.requestFullscreen()).catch(() => {});
            } catch { /* not allowed here: the slide view already fills the window */ }
        }
        if (!overlay.requestFullscreen) fullscreenButton.hidden = true;

        function onKey(event) {
            if (event.key === 'Tab') {
                const items = Array.from(overlay.querySelectorAll('button:not([disabled])'));
                if (!items.length) { event.preventDefault(); return; }
                const first = items[0];
                const last = items[items.length - 1];
                if (event.shiftKey && (doc.activeElement === first || doc.activeElement === overlay)) { event.preventDefault(); last.focus(); }
                else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
                return;
            }
            const action = actionForKey(event);
            if (!action) return;
            // A focused button keeps Enter and Space for itself.
            if ((event.key === 'Enter' || event.key === ' ') && event.target && event.target.tagName === 'BUTTON') return;
            event.preventDefault();
            event.stopPropagation();
            if (action === 'next') go(index + 1);
            else if (action === 'previous') go(index - 1);
            else if (action === 'first') go(0);
            else if (action === 'last') go(count - 1);
            else if (action === 'fullscreen') toggleFullscreen();
            else close();
        }

        function close() {
            if (closed) return;
            closed = true;
            doc.removeEventListener('keydown', onKey, true);
            if (doc.fullscreenElement === overlay) { try { void doc.exitFullscreen(); } catch { /* already out */ } }
            overlay.remove();
            if (opener && opener.focus) opener.focus();
            if (options.onClose) options.onClose();
        }

        doc.addEventListener('keydown', onKey, true);
        doc.body.appendChild(overlay);
        go(0);
        overlay.focus();
        // Draw the remaining slides one by one in the background so printing shows finished diagrams.
        (function background(next) {
            if (closed || next >= count) return;
            setTimeout(() => { void draw(next).then(() => background(next + 1)); }, 30);
        })(1);

        return { element: overlay, go, index: () => index, close };
    }

    return { MAX_SLIDES, splitSlides, actionForKey, openSlideshow };
});
