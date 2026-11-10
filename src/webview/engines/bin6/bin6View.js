/* Viewer registration for riv, binlog, ytd, nex, sna, s7dcl and udt. It draws the model a bin6Formats parser returns with
 * the small-format viewer (UVMiscView.createMiscView, pane misc-viewer). A binary log is gzip, so it is unpacked first with
 * UVFormats.gunzip (size limited there). Loaded as a classic script (window.UVBin6View). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVBin6View = factory();
        if (root.UVRegistry && root.UVMiscView) root.UVBin6View.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const FORMATS = [
        { id: 'riv', parse: 'parseRiv', label: 'Rive animation' },
        { id: 'binlog', parse: 'parseBinlogStream', label: 'MSBuild binary log' },
        { id: 'ytd', parse: 'parseYtd', label: 'GTA V texture dictionary' },
        { id: 'nex', parse: 'parseNex', label: 'NeuroExplorer data' },
        { id: 'sna', parse: 'parseSna', label: 'ZX Spectrum snapshot' },
        { id: 's7dcl', parse: 'inspect', label: 'File inspector' },
        { id: 'udt', parse: 'inspect', label: 'File inspector' },
    ];

    function registerWith(registry, getWin) {
        const win = getWin();
        let view = null;
        const render = async (ctx, format) => {
            const lib = win.UVBin6Formats;
            let bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            let parse = (b) => lib[format.parse](b, ctx.fileData.name);
            if (format.id === 'binlog') {
                const packed = bytes.length;
                bytes = await win.UVFormats.gunzip(bytes);
                parse = (b) => lib.parseBinlogStream(b, { compressed: packed, inflated: b.length });
            }
            const shim = { document: win.document, UVRegistry: win.UVRegistry, UVBin6Run: { run: parse } };
            const inner = Object.assign({}, ctx, { fileData: Object.assign({}, ctx.fileData, { bytes }) });
            if (view) view.destroy();
            view = win.UVMiscView.createMiscView(inner, shim);
            return view.render({ id: format.id, module: 'UVBin6Run', parse: 'run', label: format.label });
        };
        FORMATS.forEach((format) => {
            const claim = (ctx) => (ctx.fileData.ext === format.id ? format.id : null);
            registry.register({
                id: 'bin6-' + format.id,
                extensions: [format.id],
                kinds: [format.id],
                paneId: 'misc-viewer',
                claim,
                detect: claim,
                detectText: claim,
                extensionFor: (kind, current) => current,
                render: (ctx) => render(ctx, format),
                destroy: () => view && view.destroy(),
            });
        });
    }

    return { registerWith, FORMATS };
});
