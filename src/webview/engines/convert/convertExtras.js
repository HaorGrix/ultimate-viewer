/* Converter groups: a script adds an object whose global field names its module to window.UVConvertGroups (create the array if absent); the module behind it has
 * targetsFor(ext, bytes) and convert(ext, format, bytes) as the built-in groups do (bytes is the open file, for a group that lists items from its content). No other file needs to change.
 * The Convert menu items for 3D models, map files, certificates and keys, and statistics files. It joins the pure converters
 * (UVMeshConvert, UVGeoConvert, UVKeyConvert, UVStatConvert) to the Convert button: each item converts the open file's bytes, and
 * the result goes through the same loss dialog and Save dialog as every other converter (api.deliver in convertUi.js). Nothing is
 * written here and nothing leaves the page. Classic script (window.UVConvertExtras). */
(function (root) {
    'use strict';

    const BUILT_IN = [
        { global: 'UVMeshConvert' },
        { global: 'UVGeoConvert' },
        { global: 'UVKeyConvert' },
        { global: 'UVStatConvert' },
    ];
    /** The built-in groups plus every group a script registered in window.UVConvertGroups (each entry names a global with targetsFor and convert). */
    const groups = () => BUILT_IN.concat(Array.isArray(root.UVConvertGroups) ? root.UVConvertGroups : []);

    /**
     * @param {string} ext  extension of the open file, lower case
     * @param {{deliver: Function, run?: Function, say: (message: string) => void, getFile: () => {name: string, bytes: Uint8Array | null}}} api  from convertUi.js
     * @param {(key: string, vars?: object) => string} t
     * @returns {Array<{label: string, run: () => void}>}
     */
    function items(ext, api, t) {
        const GROUPS = groups();
        root.UVSkew.need(root, GROUPS.map((g) => g.global));
        const out = [];
        for (const group of GROUPS) {
            const module = root[group.global];
            for (const option of module.targetsFor(ext, api.getFile().bytes)) {
                out.push({
                    label: t('Convert to {format}...', { format: option.label }),
                    run: () => {
                        void (async () => {
                            const file = api.getFile();
                            if (!file.bytes) { api.say(t('The file is not loaded yet.')); return; }
                            const outcome = api.run ? await api.run(option.label, (signal) => module.convert(ext, option.format, file.bytes, { signal })) : { cancelled: false, value: await module.convert(ext, option.format, file.bytes) };
                            if (outcome.cancelled) return;
                            const result = outcome.value;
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
