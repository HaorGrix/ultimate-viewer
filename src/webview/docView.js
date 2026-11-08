/* Renders the results of the extra format parsers (formats.js) as readable pages, and adapts tar archives
 * to the zip viewer. All text is inserted with textContent; HTML from e-books and email goes through the
 * sanitiser passed in by the caller. Loaded as a classic script (window.UVDocs) and in Node tests.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDocs = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function el(doc, tag, props, children) {
        const node = doc.createElement(tag);
        if (props) {
            for (const [key, value] of Object.entries(props)) {
                if (key === 'text') node.textContent = value;
                else node.setAttribute(key, value);
            }
        }
        (children || []).forEach((child) => node.appendChild(child));
        return node;
    }

    /** Replaces images (which cannot load from a webview) with their alt text, so nothing reaches the network. */
    function neutraliseImages(fragmentRoot, t) {
        fragmentRoot.querySelectorAll('img, picture, video, audio, source').forEach((node) => {
            const label = node.getAttribute('alt') || t('Image');
            node.replaceWith(el(fragmentRoot.ownerDocument, 'span', { class: 'doc-image-placeholder', text: `[${label}]` }));
        });
    }

    function sanitisedBlock(doc, html, deps) {
        const wrapper = el(doc, 'div', { class: 'doc-html' });
        wrapper.innerHTML = deps.sanitize(html);
        neutraliseImages(wrapper, deps.t);
        wrapper.querySelectorAll('a[href]').forEach((a) => {
            const href = a.getAttribute('href') || '';
            if (!/^(https?:|mailto:|#)/i.test(href)) a.removeAttribute('href');
            a.setAttribute('rel', 'noopener noreferrer');
        });
        return wrapper;
    }

    /**
     * Fills `container` with the parsed document.
     * @param {string} kind rtf, odt, odp, epub or eml
     * @param {object} parsed result of the matching UVFormats parser
     * @param {HTMLElement} container empty element to fill
     * @param {{t: Function, sanitize: (html: string) => string}} deps
     */
    function renderDocument(kind, parsed, container, deps) {
        const doc = container.ownerDocument;
        const t = deps.t;
        container.textContent = '';

        if (kind === 'rtf' || kind === 'odt') {
            (parsed.paragraphs || []).forEach((text) => container.appendChild(el(doc, 'p', { text })));
            if (!container.firstChild) container.appendChild(el(doc, 'p', { class: 'doc-empty', text: t('This document has no text.') }));
            return;
        }

        if (kind === 'odp') {
            (parsed.slides || []).forEach((slide, index) => {
                const card = el(doc, 'section', { class: 'doc-slide', role: 'group', 'aria-label': t('Slide {n} of {total}', { n: index + 1, total: parsed.slides.length }) });
                card.appendChild(el(doc, 'h2', { text: slide.title || t('Slide {n}', { n: index + 1 }) }));
                slide.paragraphs.forEach((text) => card.appendChild(el(doc, 'p', { text })));
                container.appendChild(card);
            });
            return;
        }

        if (kind === 'epub') {
            container.appendChild(el(doc, 'h1', { text: parsed.title || t('Untitled') }));
            if (parsed.author) container.appendChild(el(doc, 'p', { class: 'doc-meta', text: parsed.author }));
            (parsed.chapters || []).forEach((chapter) => {
                const section = el(doc, 'section', { class: 'doc-chapter' });
                if (chapter.title) section.appendChild(el(doc, 'h2', { text: chapter.title }));
                section.appendChild(sanitisedBlock(doc, chapter.html, deps));
                container.appendChild(section);
            });
            return;
        }

        if (kind === 'eml') {
            const table = el(doc, 'dl', { class: 'doc-headers' });
            [['From', parsed.headers.from], ['To', parsed.headers.to], ['Cc', parsed.headers.cc], ['Date', parsed.headers.date]].forEach(([label, value]) => {
                if (!value) return;
                table.append(el(doc, 'dt', { text: t(label) }), el(doc, 'dd', { text: value }));
            });
            container.appendChild(el(doc, 'h1', { text: parsed.headers.subject || t('(no subject)') }));
            container.appendChild(table);
            if (parsed.bodyText) container.appendChild(el(doc, 'pre', { class: 'doc-mail-body', text: parsed.bodyText }));
            else if (parsed.bodyHtml) container.appendChild(sanitisedBlock(doc, parsed.bodyHtml, deps));
            if (parsed.attachments && parsed.attachments.length) {
                container.appendChild(el(doc, 'h2', { text: t('Attachments') }));
                const list = el(doc, 'ul', { class: 'doc-attachments' });
                parsed.attachments.forEach((a) => list.appendChild(el(doc, 'li', { text: `${a.name} (${a.type}, ${a.size} B)` })));
                container.appendChild(list);
            }
        }
    }

    // ---- tar -> zip-like adapter ------------------------------------------

    function bytesToBase64(bytes) {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(binary);
    }

    /**
     * Presents tar entries through the same small interface JSZip offers ({ files: { name: { dir, async(type) } } }),
     * so the archive viewer works for both without special cases.
     * @param {Uint8Array} bytes the tar bytes
     * @param {Array<{name:string,size:number,isDir:boolean}>} entries result of UVFormats.listTar
     * @param {(bytes: Uint8Array, name: string) => Uint8Array|null} readEntry UVFormats.readTarEntry
     */
    function tarAsZipLike(bytes, entries, readEntry) {
        const files = Object.create(null);
        entries.forEach((entry) => {
            files[entry.name] = {
                dir: entry.isDir,
                size: entry.size,
                date: Number.isFinite(entry.mtime) && entry.mtime > 0 ? new Date(entry.mtime) : null,
                async(type) {
                    const data = readEntry(bytes, entry.name) || new Uint8Array(0);
                    if (type === 'uint8array') return Promise.resolve(data);
                    if (type === 'base64') return Promise.resolve(bytesToBase64(data));
                    return Promise.resolve(new TextDecoder().decode(data));
                },
            };
        });
        return { files };
    }

    // ---- Word text fallback -------------------------------------------------

    /**
     * Pulls the plain paragraphs out of a .docx when the full renderer fails.
     * @returns {Promise<string[]>}
     */
    async function docxParagraphs(JSZipLib, bytes) {
        const zip = await JSZipLib.loadAsync(bytes);
        const file = zip.file('word/document.xml');
        if (!file) return [];
        const xml = await file.async('string');
        const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
        return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [])
            .map((p) => decode((p.match(/<w:t[^>]*>[^<]*<\/w:t>|<w:tab\/>/g) || []).map((m) => (m === '<w:tab/>' ? '\t' : m.replace(/<[^>]+>/g, ''))).join('')))
            .filter((text) => text.trim().length > 0);
    }

    return { renderDocument, tarAsZipLike, docxParagraphs, bytesToBase64 };
});
