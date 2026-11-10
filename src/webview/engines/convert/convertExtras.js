/* The Convert menu items for 3D models, map files, certificates and keys, and statistics files. It joins the pure converters
 * (UVMeshConvert, UVGeoConvert, UVKeyConvert, UVStatConvert) to the Convert button: each item converts the open file's bytes, and
 * the result goes through the same loss dialog and Save dialog as every other converter (api.deliver in convertUi.js). Nothing is
 * written here and nothing leaves the page. Classic script (window.UVConvertExtras). */
(function (root) {
    'use strict';

    const GROUPS = [
        { global: 'UVMeshConvert' },
        { global: 'UVGeoConvert' },
        { global: 'UVKeyConvert' },
        { global: 'UVStatConvert' },
    ];

    /**
     * @param {string} ext  extension of the open file, lower case
     * @param {{deliver: Function, say: (message: string) => void, getFile: () => {name: string, bytes: Uint8Array | null}}} api  from convertUi.js
     * @param {(key: string, vars?: object) => string} t
     * @returns {Array<{label: string, run: () => void}>}
     */
    function items(ext, api, t) {
        root.UVSkew.need(root, GROUPS.map((g) => g.global));
        const out = [];
        for (const group of GROUPS) {
            const module = root[group.global];
            for (const option of module.targetsFor(ext)) {
                out.push({
                    label: t('Convert to {format}...', { format: option.label }),
                    run: () => {
                        void (async () => {
                            const file = api.getFile();
                            if (!file.bytes) { api.say(t('The file is not loaded yet.')); return; }
                            const result = await module.convert(ext, option.format, file.bytes);
                            if (!result.ok) { api.say(t('The conversion failed: {reason}', { reason: t(result.error.message) })); return; }
                            await api.deliver({ label: option.label, warnings: result.warnings, ext: result.ext, data: result.data });
                        })();
                    },
                });
            }
        }
        return out;
    }

    root.UVConvertExtras = { items };
})(typeof self !== 'undefined' ? self : this);
