/* Viewer registration for cff, swiftmodule, swiftdoc, swiftdeps, rsc and zi. It draws the model a smallFormats parser returns
 * with the small-format viewer (UVMiscView.createMiscView, pane misc-viewer). Files are claimed by extension only.
 * Loaded as a classic script (window.UVSmallView). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.UVSmallView = factory();
        if (root.UVRegistry && root.UVMiscView) root.UVSmallView.registerWith(root.UVRegistry, () => root);
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const FORMATS = [
        { id: 'cff', parse: 'parseCff', label: 'Compact Font Format' },
        { id: 'swiftmodule', parse: 'parseSwiftmodule', label: 'Swift module' },
        { id: 'swiftdoc', parse: 'parseSwiftdoc', label: 'Swift module documentation' },
        { id: 'swiftdeps', parse: 'parseSwiftdeps', label: 'Swift dependency record' },
        { id: 'rsc', parse: 'inspect', label: 'File inspector' },
        { id: 'zi', parse: 'inspect', label: 'File inspector' },
    ];

    function registerWith(registry, getWin) {
        const win = getWin();
        let view = null;
        const render = (ctx, format) => {
            const lib = win.UVSmallFormats;
            const bytes = ctx.fileData.bytes;
            if (!bytes) throw new Error('No file content loaded');
            const shim = { document: win.document, UVRegistry: win.UVRegistry, UVSmallRun: { run: (b) => lib[format.parse](b, ctx.fileData.name) } };
            if (view) view.destroy();
            view = win.UVMiscView.createMiscView(ctx, shim);
            return view.render({ id: format.id, module: 'UVSmallRun', parse: 'run', label: format.label });
        };
        FORMATS.forEach((format) => {
            const claim = (ctx) => (ctx.fileData.ext === format.id ? format.id : null);
            registry.register({
                id: 'small-' + format.id,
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
