/* Small DOM helpers shared by the 3D and map viewers: element builder with listener tracking, key/value and data tables,
 * and the loader for the lazily loaded vendored libraries. Loaded as a classic script (window.UV3dKit). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UV3dKit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** A builder bound to one document. `listeners` collects every handler so destroy() can remove them. */
    function createDom(doc) {
        const listeners = [];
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
        const listen = (node, type, fn) => { node.addEventListener(type, fn); listeners.push([node, type, fn]); };
        const clear = () => { for (const [node, type, fn] of listeners) node.removeEventListener(type, fn); listeners.length = 0; };
        return { el, listen, clear };
    }

    /** A two column table of label and value. Values are inserted as text. */
    function keyValueTable(dom, caption, rows) {
        const body = dom.el('tbody');
        rows.filter((r) => r[1] !== '' && r[1] !== undefined && r[1] !== null).forEach(([k, v]) => body.append(dom.el('tr', {}, dom.el('th', { scope: 'row', text: k }), dom.el('td', { text: String(v) }))));
        return dom.el('table', { class: 'm3-table' }, dom.el('caption', { text: caption }), body);
    }

    /** A table with a header row. `rows` is an array of arrays of text. */
    function dataTable(dom, caption, columns, rows) {
        const head = dom.el('tr', {}, ...columns.map((c) => dom.el('th', { scope: 'col', text: c })));
        const body = dom.el('tbody');
        rows.forEach((r) => body.append(dom.el('tr', {}, ...r.map((v) => dom.el('td', { text: String(v) })))));
        return dom.el('table', { class: 'm3-table' }, dom.el('caption', { text: caption }), dom.el('thead', {}, head), body);
    }

    function loadScript(doc, url, failure) {
        return new Promise((resolve, reject) => {
            const s = doc.createElement('script');
            s.src = url;
            s.onload = resolve;
            s.onerror = () => reject(new Error(failure));
            doc.head.appendChild(s);
        });
    }

    const libUrl = (win, name) => new win.URL((win.__uvLibBase || 'libs/') + name, win.location.href).href;
    const fmt = (n) => (Number.isFinite(n) ? Number(n).toLocaleString('en-US') : String(n));
    const dim = (v) => (Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : String(v));

    return { createDom, keyValueTable, dataTable, loadScript, libUrl, fmt, dim };
});
