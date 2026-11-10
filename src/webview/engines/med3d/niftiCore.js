/* NIfTI-1 and NIfTI-2 reader: header fields and axial, coronal and sagittal slices of the first volume. The data size is checked against the
 * bytes present before anything is allocated, and the picture size is capped. No DOM. Loaded as a classic script (window.UVNiftiCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./medCore.js'));
    else root.UVNiftiCore = factory(root.UVMedCore);
})(typeof self !== 'undefined' ? self : this, function (Med) {
    'use strict';

    /** Largest number of voxels in one volume the viewer reads. */
    const MAX_VOLUME_VOXELS = 256 * 1024 * 1024;
    const TYPES = {
        2: { name: 'uint8', bytes: 1 }, 4: { name: 'int16', bytes: 2 }, 8: { name: 'int32', bytes: 4 }, 16: { name: 'float32', bytes: 4 }, 64: { name: 'float64', bytes: 8 },
        128: { name: 'RGB24', bytes: 3 }, 256: { name: 'int8', bytes: 1 }, 512: { name: 'uint16', bytes: 2 }, 768: { name: 'uint32', bytes: 4 }, 1024: { name: 'int64', bytes: 8 }, 1280: { name: 'uint64', bytes: 8 },
    };
    const UNITS = { 0: 'unknown', 1: 'metre', 2: 'millimetre', 3: 'micron' };
    const XFORM = { 0: 'unknown', 1: 'scanner anatomical', 2: 'aligned anatomical', 3: 'Talairach', 4: 'MNI 152' };

    /** True when the bytes begin like a NIfTI-1 or NIfTI-2 header. */
    function looksLikeNifti(bytes) {
        if (!bytes || bytes.length < 348) return false;
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const a = dv.getInt32(0, true);
        const b = dv.getInt32(0, false);
        return a === 348 || b === 348 || ((a === 540 || b === 540) && bytes.length >= 540);
    }

    /** Parses the header. Returns { ok:true, header } or { ok:false, error }. */
    function parseNifti(bytes) {
        try {
            if (!looksLikeNifti(bytes)) return { ok: false, error: 'This is not a NIfTI file: the header size is not 348 or 540.' };
            const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const little = dv.getInt32(0, true) === 348 || dv.getInt32(0, true) === 540;
            const version = (little ? dv.getInt32(0, true) : dv.getInt32(0, false)) === 540 ? 2 : 1;
            const h = { version, little, dim: [], pixdim: [] };
            if (version === 1) {
                for (let i = 0; i < 8; i++) h.dim.push(dv.getInt16(40 + i * 2, little));
                h.datatype = dv.getInt16(70, little);
                h.bitpix = dv.getInt16(72, little);
                for (let i = 0; i < 8; i++) h.pixdim.push(dv.getFloat32(76 + i * 4, little));
                h.voxOffset = dv.getFloat32(108, little);
                h.slope = dv.getFloat32(112, little);
                h.intercept = dv.getFloat32(116, little);
                h.units = bytes[123];
                h.description = Med.cleanText(bytes.subarray(148, 228), 80);
                h.qform = dv.getInt16(252, little);
                h.sform = dv.getInt16(254, little);
                h.magic = Med.cleanText(bytes.subarray(344, 348), 4);
                if (h.magic !== 'n+1' && h.magic !== 'ni1') return { ok: false, error: 'The NIfTI-1 magic string is missing, so this is not a valid NIfTI file.' };
            } else {
                for (let i = 0; i < 8; i++) h.dim.push(Number(dv.getBigInt64(16 + i * 8, little)));
                h.datatype = dv.getInt16(12, little);
                h.bitpix = dv.getInt16(14, little);
                for (let i = 0; i < 8; i++) h.pixdim.push(dv.getFloat64(104 + i * 8, little));
                h.voxOffset = Number(dv.getBigInt64(168, little));
                h.slope = dv.getFloat64(176, little);
                h.intercept = dv.getFloat64(184, little);
                h.units = dv.getInt32(500, little) & 7;
                h.description = Med.cleanText(bytes.subarray(240, 320), 80);
                h.qform = dv.getInt32(344, little);
                h.sform = dv.getInt32(348, little);
                h.magic = Med.cleanText(bytes.subarray(4, 8), 4);
                if (h.magic !== 'n+2' && h.magic !== 'ni2') return { ok: false, error: 'The NIfTI-2 magic string is missing, so this is not a valid NIfTI file.' };
            }
            const ndim = h.dim[0];
            if (!(ndim >= 1 && ndim <= 7)) return { ok: false, error: 'The number of dimensions (' + ndim + ') is not valid.' };
            for (let i = 1; i <= ndim; i++) if (!(h.dim[i] >= 1 && Number.isSafeInteger(h.dim[i]))) return { ok: false, error: 'Dimension ' + i + ' is ' + h.dim[i] + ', which is not valid.' };
            h.ndim = ndim;
            h.type = TYPES[h.datatype] || null;
            h.dataOffset = Number.isFinite(h.voxOffset) && h.voxOffset >= (version === 1 ? 348 : 540) ? Math.floor(h.voxOffset) : (version === 1 ? 352 : 544);
            h.shape = h.dim.slice(1, ndim + 1);
            h.unitName = UNITS[h.units] || 'unknown';
            h.qformName = XFORM[h.qform] || String(h.qform);
            h.sformName = XFORM[h.sform] || String(h.sform);
            return { ok: true, header: h };
        } catch (error) {
            return { ok: false, error: 'The NIfTI header could not be read: ' + (error && error.message ? error.message : String(error)) };
        }
    }

    /**
     * Checks the voxel data against the bytes present. Returns { ok, nx, ny, nz, volumes, volumeBytes } or { ok:false, reason }.
     * Dimension products are computed with plain numbers and compared to the data length before any buffer is made.
     */
    function volumeLayout(header, length) {
        if (!header.type) return { ok: false, reason: 'Data type ' + header.datatype + ' is not drawn.' };
        if (header.ndim < 3) {
            if (header.ndim === 2) return layout(header, header.dim[1], header.dim[2], 1, length);
            return { ok: false, reason: 'A one dimensional file has no picture to draw.' };
        }
        return layout(header, header.dim[1], header.dim[2], header.dim[3], length);
    }

    function layout(header, nx, ny, nz, length) {
        const voxels = nx * ny * nz;
        if (!Number.isSafeInteger(voxels) || voxels > MAX_VOLUME_VOXELS) return { ok: false, reason: 'The volume has more voxels than the viewer reads (' + MAX_VOLUME_VOXELS.toLocaleString('en-US') + ').' };
        if (Math.max(nx, ny, nz) > 65535) return { ok: false, reason: 'A volume side is longer than the viewer draws.' };
        const volumeBytes = voxels * header.type.bytes;
        const available = length - header.dataOffset;
        if (!(available >= volumeBytes)) return { ok: false, reason: 'The file holds ' + Math.max(0, available) + ' bytes of voxel data but the header needs ' + volumeBytes + '. The file is cut off or the header is wrong.' };
        let volumes = 1;
        for (let i = 4; i <= header.ndim; i++) volumes *= header.dim[i];
        return { ok: true, nx, ny, nz, volumes: Math.min(volumes, Math.floor(available / volumeBytes)), volumeBytes };
    }

    function reader(dv, header) {
        const little = header.little;
        switch (header.datatype) {
            case 2: return (p) => dv.getUint8(p);
            case 256: return (p) => dv.getInt8(p);
            case 4: return (p) => dv.getInt16(p, little);
            case 512: return (p) => dv.getUint16(p, little);
            case 8: return (p) => dv.getInt32(p, little);
            case 768: return (p) => dv.getUint32(p, little);
            case 16: return (p) => dv.getFloat32(p, little);
            case 64: return (p) => dv.getFloat64(p, little);
            case 1024: return (p) => Number(dv.getBigInt64(p, little));
            case 1280: return (p) => Number(dv.getBigUint64(p, little));
            default: return null;
        }
    }

    const scaled = (header, v) => (header.slope && Number.isFinite(header.slope) && header.slope !== 0 ? v * header.slope + (Number.isFinite(header.intercept) ? header.intercept : 0) : v);

    /**
     * One slice of volume `volume`. axis: 'axial' (fix z), 'coronal' (fix y), 'sagittal' (fix x). The picture has the first axis across and the
     * second axis up. Returns { width, height, values (Float32Array), rgba (for RGB24), aspect (width over height in millimetres) }.
     */
    function getSlice(header, bytes, lay, axis, index, volume) {
        const { nx, ny, nz } = lay;
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const bpv = header.type.bytes;
        const base = header.dataOffset + (volume || 0) * lay.volumeBytes;
        const at = (x, y, z) => base + (x + nx * (y + ny * z)) * bpv;
        let width; let height; let fixed; let sample;
        if (axis === 'coronal') { width = nx; height = nz; fixed = Math.min(Math.max(index, 0), ny - 1); sample = (c, r) => at(c, fixed, nz - 1 - r); }
        else if (axis === 'sagittal') { width = ny; height = nz; fixed = Math.min(Math.max(index, 0), nx - 1); sample = (c, r) => at(fixed, c, nz - 1 - r); }
        else { width = nx; height = ny; fixed = Math.min(Math.max(index, 0), nz - 1); sample = (c, r) => at(c, ny - 1 - r, fixed); }
        const px = (n) => (Number.isFinite(header.pixdim[n]) && header.pixdim[n] > 0 ? header.pixdim[n] : 1);
        const sizes = axis === 'coronal' ? [px(1), px(3)] : axis === 'sagittal' ? [px(2), px(3)] : [px(1), px(2)];
        const aspect = (width * sizes[0]) / (height * sizes[1]);
        const out = { width, height, aspect, values: null, rgba: null };
        if (header.datatype === 128) {
            out.rgba = new Uint8ClampedArray(width * height * 4);
            for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
                const p = sample(c, r);
                const o = (r * width + c) * 4;
                out.rgba[o] = bytes[p]; out.rgba[o + 1] = bytes[p + 1]; out.rgba[o + 2] = bytes[p + 2]; out.rgba[o + 3] = 255;
            }
            return out;
        }
        const read = reader(dv, header);
        out.values = new Float32Array(width * height);
        for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) out.values[r * width + c] = scaled(header, read(sample(c, r)));
        return out;
    }

    /** Sample of the volume (at most about 65536 values) for the default window. */
    function volumeSample(header, bytes, lay, volume) {
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const read = reader(dv, header);
        if (!read) return new Float32Array(0);
        const total = lay.nx * lay.ny * lay.nz;
        const step = Math.max(1, Math.floor(total / 65536));
        const base = header.dataOffset + (volume || 0) * lay.volumeBytes;
        const out = [];
        for (let i = 0; i < total; i += step) out.push(scaled(header, read(base + i * header.type.bytes)));
        return Float32Array.from(out);
    }

    return { parseNifti, looksLikeNifti, volumeLayout, getSlice, volumeSample, MAX_VOLUME_VOXELS };
});
