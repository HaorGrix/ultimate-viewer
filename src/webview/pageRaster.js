/* One page of print or PDF export to a canvas, drawn by the browser itself.
 *
 * html2canvas re-implements text layout and measures with its own font metrics, which overprinted words and cut
 * table columns. This module instead serialises the page into an SVG <foreignObject> and loads it as an image: the
 * browser lays the page out and paints it with the same engine and fonts that drew it on screen.
 *
 * An SVG image is a separate document with no network and no access to the page's style sheets, so everything it
 * needs travels inside it: the page's CSS in a style block, every picture as a data: URI (canvases are read back
 * as PNG, blob: URLs are read into data: URIs), and embedded fonts as data: URIs. Anything that would need a
 * fetch is removed. Under the webview policy (img-src data: blob:) this draws without tainting the canvas, provided the image itself is a data: URL.
 *
 * Classic script (window.UVPageRaster) and CommonJS for Node tests of the pure parts. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPageRaster = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const XHTML = 'http://www.w3.org/1999/xhtml';
    const SVG_NS = 'http://www.w3.org/2000/svg';
    /** Largest embedded font or picture read into the page image, in bytes. */
    const MAX_ASSET_BYTES = 12 * 1024 * 1024;

    class RasterError extends Error {}

    /** Characters that are not allowed in XML 1.0 and would make the serialised page unparsable. */
    // eslint-disable-next-line no-control-regex
    const XML_ILLEGAL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;

    /** The SVG document that holds one page. Pure, so it is tested in Node. */
    function svgDocument(xhtml, width, height) {
        return '<svg xmlns="' + SVG_NS + '" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' +
            '<foreignObject x="0" y="0" width="' + width + '" height="' + height + '">' + xhtml + '</foreignObject></svg>';
    }

    /** CSS url() references that point at anything other than a data: URI or a fragment. */
    function externalUrls(css) {
        const found = [];
        css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (all, quote, url) => {
            if (!/^(?:data:|#)/i.test(url.trim())) found.push(url.trim());
            return all;
        });
        return found;
    }

    function blobToDataUri(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error || new Error('read failed'));
            reader.readAsDataURL(blob);
        });
    }

    /** Reads a blob: or data: URL into a data: URI. Resolves null for anything else or anything too large. */
    async function toDataUri(win, url) {
        if (/^data:/i.test(url)) return url;
        if (!/^blob:/i.test(url)) return null;
        const response = await win.fetch(url);
        if (!response.ok) return null;
        const blob = await response.blob();
        if (blob.size > MAX_ASSET_BYTES) return null;
        return blobToDataUri(blob);
    }

    /** Replaces each url() in CSS with a data: URI, or removes the declaration's url when it cannot be embedded. */
    async function inlineCssUrls(win, css) {
        const urls = Array.from(new Set(externalUrls(css)));
        if (!urls.length) return css;
        const map = new Map();
        for (const url of urls) {
            let data;
            try { data = await toDataUri(win, url); } catch { data = null; }
            map.set(url, data);
        }
        return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (all, quote, url) => {
            const key = url.trim();
            if (!map.has(key)) return all;
            return map.get(key) ? 'url("' + map.get(key) + '")' : 'none';
        });
    }

    /** Makes the clone self-contained: pictures as data: URIs, canvases as pictures, nothing that needs a fetch. */
    async function embedAssets(win, original, clone) {
        const doc = win.document;
        const sourceCanvases = Array.from(original.querySelectorAll('canvas'));
        Array.from(clone.querySelectorAll('canvas')).forEach((canvas, index) => {
            const source = sourceCanvases[index];
            const picture = doc.createElement('img');
            try { picture.setAttribute('src', source.toDataURL('image/png')); } catch { /* a tainted canvas draws as nothing */ }
            if (source.className) picture.className = source.className;
            picture.setAttribute('style', (canvas.getAttribute('style') || '') + ';width:' + source.clientWidth + 'px;height:' + source.clientHeight + 'px;');
            picture.setAttribute('alt', '');
            canvas.replaceWith(picture);
        });
        const pictures = Array.from(clone.querySelectorAll('img'));
        for (const picture of pictures) {
            const src = picture.getAttribute('src') || '';
            let data;
            try { data = await toDataUri(win, src); } catch { data = null; }
            if (data) picture.setAttribute('src', data); else picture.removeAttribute('src');
            picture.removeAttribute('srcset');
            picture.removeAttribute('loading');
        }
        // Embedded fonts (Word documents carry them as blob: URLs) must travel inside the image too.
        for (const sheet of Array.from(clone.querySelectorAll('style'))) sheet.textContent = await inlineCssUrls(win, sheet.textContent || '');
        for (const element of Array.from(clone.querySelectorAll('[style*="url("]'))) {
            element.setAttribute('style', await inlineCssUrls(win, element.getAttribute('style') || ''));
        }
        // An inline SVG may reference pictures or other documents; only fragments and data: URIs survive.
        clone.querySelectorAll('image, use').forEach((el) => {
            ['href', 'xlink:href'].forEach((name) => {
                const value = el.getAttribute(name);
                if (value && !/^(?:data:|#)/i.test(value.trim())) el.removeAttribute(name);
            });
        });
    }

    function loadImage(win, url) {
        return new Promise((resolve, reject) => {
            const image = new win.Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new RasterError('The page image could not be loaded.'));
            image.src = url;
        });
    }

    /**
     * The Bengali font as a data: URI @font-face, when the page holds Bengali text and the person has not chosen their own font.
     * The page image is a separate document that cannot reach the extension's files, so the font must travel inside it. Pages
     * with no Bengali carry nothing extra.
     */
    async function contentFontFace(win, clone) {
        if (!/[\u0980-\u09FF]/.test(clone.textContent || '')) return '';
        if (win.UVSkew) win.UVSkew.need(win, ['UVContentFont']);
        const face = await win.UVContentFont.embeddedFontFace(win);
        return face ? '\n' + face : '';
    }

    /**
     * Draws one page element to a canvas.
     * @param {Window} win
     * @param {HTMLElement} page  an element of known width and height in CSS pixels; it is cloned, not changed
     * @param {{ width: number, height: number, scale: number, css: string, background?: string }} options
     *   `css` is everything the page needs: the document's style sheets do not apply inside the image
     * @returns {Promise<HTMLCanvasElement>} the caller releases it (width = height = 0) when done with it
     */
    async function rasterize(win, page, options) {
        const doc = win.document;
        const clone = page.cloneNode(true);
        await embedAssets(win, page, clone);
        const style = doc.createElement('style');
        style.textContent = await inlineCssUrls(win, options.css) + await contentFontFace(win, clone);
        const holder = doc.createElement('div');
        holder.setAttribute('xmlns', XHTML);
        holder.style.cssText = 'width:' + options.width + 'px;height:' + options.height + 'px;overflow:hidden;background:' + (options.background || '#ffffff') + ';';
        holder.append(style, clone);
        const xhtml = new win.XMLSerializer().serializeToString(holder).replace(XML_ILLEGAL, '');
        // A data: URL, not a blob: URL: Chromium marks a canvas that drew a blob: SVG with foreignObject as tainted
        // (measured in Chromium and in VS Code), which makes it unreadable. A data: SVG with no external reference is clean.
        const image = await loadImage(win, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgDocument(xhtml, options.width, options.height)));
        const canvas = doc.createElement('canvas');
        canvas.width = Math.max(1, Math.round(options.width * options.scale));
        canvas.height = Math.max(1, Math.round(options.height * options.scale));
        const context = canvas.getContext('2d');
        context.fillStyle = options.background || '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    /**
     * Draws a page with the browser's own layout. Only if that image cannot be made or read back (for example an old
     * editor that taints the canvas) does it fall back to html2canvas through html2pdf, so a page is never lost.
     * The fallback warning names the reason only, never the content.
     * @returns {Promise<HTMLCanvasElement>}
     */
    async function drawPage(win, page, options) {
        try {
            const canvas = await rasterize(win, page, { width: options.width, height: options.height, scale: options.scale, css: '' });
            // Reading a pixel proves the canvas is not tainted; a tainted one would fail later, at encoding.
            canvas.getContext('2d').getImageData(0, 0, 1, 1);
            return canvas;
        } catch (error) {
            win.console.warn('Page drawing fell back to html2canvas: ' + String((error && error.name) || 'error'));
            return win.html2pdf().set({
                margin: 0,
                html2canvas: { scale: options.scale, useCORS: false, logging: false, backgroundColor: '#ffffff', ignoreElements: (el) => el.id === 'app-container' },
            }).from(page).toCanvas().get('canvas');
        }
    }

    return { rasterize, drawPage, svgDocument, externalUrls, inlineCssUrls, RasterError, MAX_ASSET_BYTES };
});
