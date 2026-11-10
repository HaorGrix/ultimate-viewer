/* Chooses the reader for a statistics or database file by extension and content, with the file size limit applied
 * first. Returns a promise of the result described in statCore.js. Loaded as window.UVStatParse and through
 * module.exports in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./statCore.js'), require('./dtaReader.js'), require('./savReader.js'), require('./sasReader.js'), require('./xptReader.js'), require('./rReader.js'), require('./dbReaders.js'));
    } else root.UVStatParse = factory(root.UVStatCore, root.UVDtaReader, root.UVSavReader, root.UVSasReader, root.UVXptReader, root.UVRReader, root.UVDbReaders);
})(typeof self !== 'undefined' ? self : this, function (Core, Dta, Sav, Sas, Xpt, R, Db) {
    'use strict';

    const EXTENSIONS = ['dta', 'sav', 'sas7bdat', 'xpt', 'rds', 'rdata', 'rda', 'orc', 'duckdb', 'accdb', 'mdb'];

    /** The reader kind for the bytes and extension, or null. Content wins over the extension when both are known. */
    function kindOf(bytes, ext) {
        const e = String(ext || '').toLowerCase();
        if (Sav.detect(bytes)) return 'sav';
        if (Sas.detect(bytes)) return 'sas7bdat';
        if (Xpt.detect(bytes)) return 'xpt';
        if (Db.orcDetect(bytes)) return 'orc';
        if (Db.duckDetect(bytes)) return 'duckdb';
        if (Db.jetDetect(bytes)) return e === 'mdb' ? 'mdb' : 'accdb';
        if (Dta.detect(bytes) && (e === 'dta' || bytes[0] === 0x3c)) return 'dta';
        if ((e === 'rds' || e === 'rdata' || e === 'rda') && R.detect(bytes)) return 'r';
        return null;
    }

    async function parse(bytes, ext) {
        if (bytes.length > Core.LIMITS.maxFileBytes) {
            throw new Core.StatError('This file is ' + Core.sizeText(bytes.length) + '. The viewer opens files up to ' + Core.sizeText(Core.LIMITS.maxFileBytes) + '.', 'too-large');
        }
        const kind = kindOf(bytes, ext);
        switch (kind) {
            case 'dta': return Dta.parse(bytes);
            case 'sav': return Sav.parse(bytes);
            case 'sas7bdat': return Sas.parse(bytes);
            case 'xpt': return Xpt.parse(bytes);
            case 'r': return R.parse(bytes, String(ext || '').toLowerCase());
            case 'orc': return Db.orcParse(bytes);
            case 'duckdb': return Db.duckParse(bytes);
            case 'accdb': case 'mdb': return Db.jetParse(bytes);
            default: throw new Core.StatError('The content does not match a ' + String(ext || '').toUpperCase() + ' file.', 'invalid');
        }
    }

    return { EXTENSIONS, kindOf, parse };
});
