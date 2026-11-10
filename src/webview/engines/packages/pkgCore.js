/* Entry point of the package and disk image readers: picks the parser from the file extension, enforces the file size
 * limit and turns every failure into a plain message. Loaded as a classic script (window.UVPkgCore) and in Node tests
 * through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pkgUtil.js'), require('./pkgDisk.js'), require('./pkgLinux.js'), require('./pkgMsi.js'), require('./pkgData.js'), require('./pkgMac.js'));
    else root.UVPkgCore = factory(root.UVPkgUtil, root.UVPkgDisk, root.UVPkgLinux, root.UVPkgMsi, root.UVPkgData, root.UVPkgMac);
})(typeof self !== 'undefined' ? self : this, function (U, Disk, Linux, Msi, Data, Mac) {
    'use strict';

    /** Extensions this reader opens. aab and egg are zip files and go to the archive viewer instead. */
    const PARSERS = {
        iso: Disk.parseIso, img: Disk.parseImg, dmg: Disk.parseDmg, snap: Disk.parseSnap,
        rpm: Linux.parseRpm, gem: Linux.parseGem, msi: Msi.parseMsi,
        asar: Data.parseAsar, pak: Data.parsePak, rdb: Data.parseRdb,
        pkg: Mac.parsePkg, nib: Mac.parseNib, scpt: Mac.parseScpt,
    };

    const EXTENSIONS = Object.keys(PARSERS);

    /** Parses a file. Resolves to { ok: true, result } or { ok: false, message }; never throws. */
    async function open(ext, bytes) {
        const parse = PARSERS[String(ext).toLowerCase()];
        if (!parse) return { ok: false, message: 'This file type is not handled by the package reader.' };
        if (bytes.length > U.MAX_FILE_BYTES) return { ok: false, message: 'This file is ' + U.formatSize(bytes.length) + '. The package reader opens files up to ' + U.formatSize(U.MAX_FILE_BYTES) + '.' };
        try {
            return { ok: true, result: await parse(bytes) };
        } catch (error) {
            if (error instanceof U.PkgError) return { ok: false, message: error.message };
            return { ok: false, message: 'The file could not be read: ' + (error && error.message ? String(error.message).slice(0, 200) : 'unknown error') + '.' };
        }
    }

    return { EXTENSIONS, open };
});
