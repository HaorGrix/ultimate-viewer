/* Entry point of the scientific array engine: tells the formats apart by content (not only by name, because a .nc
 * file may be classic NetCDF or NetCDF-4, and a .mat file may be Level 4, Level 5 or HDF5) and returns one tree model
 * for the view. The model is { format, title, summary: [[label, value]], notes: [string], root, truncated } where
 * root is a tree of nodes (see sciBytes.makeNode). Pure code. Loaded as a classic script (window.UVSciCore) and
 * through require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./sciBytes.js'), require('./sciHdf5.js'), require('./sciNetcdf.js'), require('./sciMat.js'), require('./sciFits.js'));
    } else root.UVSciCore = factory(root.UVSciBytes, root.UVSciHdf5, root.UVSciNetcdf, root.UVSciMat, root.UVSciFits);
})(typeof self !== 'undefined' ? self : this, function (B, H5, NC, MAT, FITS) {
    'use strict';

    const EXTENSIONS = ['hdf5', 'h5', 'hdf', 'nc', 'netcdf', 'mat', 'fits'];
    const HDF4 = [0x0e, 0x03, 0x13, 0x01];

    /** The kind of scientific file the bytes are: hdf5, netcdf, mat73, mat5, mat4, hdf4, fits, or null. */
    function detect(bytes, ext) {
        if (!bytes || bytes.length < 4) return null;
        if (MAT.isV73(bytes) && H5.findSignature(bytes) >= 0) return 'mat73';
        if (H5.findSignature(bytes) >= 0) return ext === 'nc' || ext === 'netcdf' ? 'netcdf4' : 'hdf5';
        if (NC.isClassic(bytes)) return 'netcdf';
        if (FITS.isFits(bytes)) return 'fits';
        if (MAT.isV5(bytes)) return 'mat5';
        if (HDF4.every((b, i) => bytes[i] === b)) return 'hdf4';
        if (ext === 'mat' && MAT.v4ByteOrder(bytes)) return 'mat4';
        return null;
    }

    /** Parses the file. `deps.inflate(bytes, max)` is needed only for compressed MATLAB variables. */
    async function parse(bytes, ext, deps) {
        const kind = detect(bytes, ext);
        if (kind === 'hdf5' || kind === 'netcdf4') return H5.parseHdf5(bytes, kind);
        if (kind === 'mat73') {
            const model = H5.parseHdf5(bytes, 'mat73');
            model.summary.push(['Header', B.cleanText(B.text(bytes, 0, 116, true).trim(), 120)]);
            return model;
        }
        if (kind === 'netcdf') return NC.parseNetcdf(bytes);
        if (kind === 'fits') return FITS.parseFits(bytes);
        if (kind === 'mat5') return MAT.parseV5(bytes, deps && deps.inflate);
        if (kind === 'mat4') return MAT.parseV4(bytes);
        if (kind === 'hdf4') {
            const root = B.makeNode('group', '');
            B.assignPaths(root, null);
            return { format: 'HDF4', title: 'HDF4', summary: [['Format', 'HDF4 (older HDF format)'], ['File size', bytes.length + ' bytes']], notes: ['This is an HDF4 file, a different and older format than HDF5. Its contents are not decoded.'], root, truncated: false };
        }
        throw new B.SciError('The file does not look like HDF5, NetCDF, MATLAB or FITS data.');
    }

    return { EXTENSIONS, detect, parse };
});
