/* Object identifier names for the certificates and keys viewer: algorithms, curves, name attributes, extensions and
 * PKCS#12 / PKCS#7 types. Unknown identifiers are shown as their dotted number.
 * Loaded as a classic script (window.UVKeysOids) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVKeysOids = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const NAMES = {
        // public key algorithms
        '1.2.840.113549.1.1.1': 'RSA',
        '1.2.840.113549.1.1.10': 'RSA-PSS',
        '1.2.840.10045.2.1': 'EC',
        '1.2.840.10040.4.1': 'DSA',
        '1.2.840.113549.1.3.1': 'DH',
        '1.3.101.110': 'X25519',
        '1.3.101.111': 'X448',
        '1.3.101.112': 'Ed25519',
        '1.3.101.113': 'Ed448',
        // signature algorithms
        '1.2.840.113549.1.1.4': 'md5WithRSAEncryption',
        '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
        '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
        '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
        '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
        '1.2.840.113549.1.1.14': 'sha224WithRSAEncryption',
        '1.2.840.10045.4.1': 'ecdsa-with-SHA1',
        '1.2.840.10045.4.3.1': 'ecdsa-with-SHA224',
        '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
        '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
        '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
        '1.2.840.10040.4.3': 'dsa-with-SHA1',
        '2.16.840.1.101.3.4.3.2': 'dsa-with-SHA256',
        // curves
        '1.2.840.10045.3.1.7': 'P-256 (prime256v1)',
        '1.3.132.0.34': 'P-384 (secp384r1)',
        '1.3.132.0.35': 'P-521 (secp521r1)',
        '1.3.132.0.10': 'secp256k1',
        '1.2.840.10045.3.1.1': 'P-192 (prime192v1)',
        '1.3.132.0.33': 'P-224 (secp224r1)',
        '1.3.36.3.3.2.8.1.1.7': 'brainpoolP256r1',
        '1.3.36.3.3.2.8.1.1.11': 'brainpoolP384r1',
        '1.3.36.3.3.2.8.1.1.13': 'brainpoolP512r1',
        // hash algorithms
        '1.3.14.3.2.26': 'SHA-1',
        '2.16.840.1.101.3.4.2.1': 'SHA-256',
        '2.16.840.1.101.3.4.2.2': 'SHA-384',
        '2.16.840.1.101.3.4.2.3': 'SHA-512',
        '2.16.840.1.101.3.4.2.4': 'SHA-224',
        '1.2.840.113549.2.5': 'MD5',
        '1.2.840.113549.2.7': 'HMAC-SHA1',
        '1.2.840.113549.2.9': 'HMAC-SHA256',
        '1.2.840.113549.2.10': 'HMAC-SHA384',
        '1.2.840.113549.2.11': 'HMAC-SHA512',
        // name attributes
        '2.5.4.3': 'CN', '2.5.4.4': 'SN', '2.5.4.5': 'serialNumber', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.9': 'street',
        '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.12': 'title', '2.5.4.42': 'GN', '2.5.4.43': 'initials', '2.5.4.46': 'dnQualifier',
        '2.5.4.15': 'businessCategory', '2.5.4.17': 'postalCode', '2.5.4.97': 'organizationIdentifier',
        '1.2.840.113549.1.9.1': 'emailAddress', '0.9.2342.19200300.100.1.25': 'DC', '0.9.2342.19200300.100.1.1': 'UID',
        '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC', '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionST', '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionL',
        // certificate extensions
        '2.5.29.14': 'Subject Key Identifier', '2.5.29.15': 'Key Usage', '2.5.29.17': 'Subject Alternative Name',
        '2.5.29.18': 'Issuer Alternative Name', '2.5.29.19': 'Basic Constraints', '2.5.29.30': 'Name Constraints',
        '2.5.29.31': 'CRL Distribution Points', '2.5.29.32': 'Certificate Policies', '2.5.29.35': 'Authority Key Identifier',
        '2.5.29.36': 'Policy Constraints', '2.5.29.37': 'Extended Key Usage', '2.5.29.54': 'Inhibit anyPolicy',
        '1.3.6.1.5.5.7.1.1': 'Authority Information Access', '1.3.6.1.5.5.7.1.12': 'Logotype', '1.3.6.1.4.1.11129.2.4.2': 'Signed Certificate Timestamps',
        '1.3.6.1.4.1.11129.2.4.3': 'CT Precertificate Poison', '1.3.6.1.5.5.7.1.24': 'TLS Feature', '2.16.840.1.113730.1.1': 'Netscape Certificate Type',
        '1.2.840.113549.1.9.14': 'Requested Extensions', '1.2.840.113549.1.9.7': 'Challenge Password', '1.3.6.1.4.1.311.20.2': 'Certificate Template Name',
        '1.3.6.1.4.1.311.21.7': 'Certificate Template',
        // extended key usages
        '1.3.6.1.5.5.7.3.1': 'TLS server authentication', '1.3.6.1.5.5.7.3.2': 'TLS client authentication', '1.3.6.1.5.5.7.3.3': 'Code signing',
        '1.3.6.1.5.5.7.3.4': 'Email protection', '1.3.6.1.5.5.7.3.8': 'Time stamping', '1.3.6.1.5.5.7.3.9': 'OCSP signing',
        '1.3.6.1.4.1.311.10.3.4': 'Encrypting File System', '1.3.6.1.4.1.311.20.2.2': 'Smart card logon', '2.5.29.37.0': 'Any extended key usage',
        '1.3.6.1.5.5.7.3.17': 'IPsec IKE', '1.3.6.1.5.5.7.3.5': 'IPsec end system', '1.3.6.1.5.5.7.3.6': 'IPsec tunnel', '1.3.6.1.5.5.7.3.7': 'IPsec user',
        // access methods
        '1.3.6.1.5.5.7.48.1': 'OCSP', '1.3.6.1.5.5.7.48.2': 'CA Issuers',
        // PKCS#7 / PKCS#12
        '1.2.840.113549.1.7.1': 'data', '1.2.840.113549.1.7.2': 'signedData', '1.2.840.113549.1.7.3': 'envelopedData', '1.2.840.113549.1.7.6': 'encryptedData',
        '1.2.840.113549.1.12.10.1.1': 'keyBag', '1.2.840.113549.1.12.10.1.2': 'pkcs8ShroudedKeyBag', '1.2.840.113549.1.12.10.1.3': 'certBag',
        '1.2.840.113549.1.12.10.1.4': 'crlBag', '1.2.840.113549.1.12.10.1.5': 'secretBag', '1.2.840.113549.1.12.10.1.6': 'safeContentsBag',
        '1.2.840.113549.1.9.22.1': 'x509Certificate', '1.2.840.113549.1.9.20': 'friendlyName', '1.2.840.113549.1.9.21': 'localKeyId',
        '1.3.6.1.4.1.311.17.1': 'Microsoft key storage provider',
        // password based encryption
        '1.2.840.113549.1.5.13': 'PBES2', '1.2.840.113549.1.5.12': 'PBKDF2', '1.2.840.113549.1.5.3': 'pbeWithMD5AndDES-CBC', '1.2.840.113549.1.5.10': 'pbeWithSHA1AndDES-CBC',
        '1.2.840.113549.1.12.1.1': 'pbeWithSHA1And128BitRC4', '1.2.840.113549.1.12.1.2': 'pbeWithSHA1And40BitRC4',
        '1.2.840.113549.1.12.1.3': 'pbeWithSHA1And3-KeyTripleDES-CBC', '1.2.840.113549.1.12.1.4': 'pbeWithSHA1And2-KeyTripleDES-CBC',
        '1.2.840.113549.1.12.1.5': 'pbeWithSHA1And128BitRC2-CBC', '1.2.840.113549.1.12.1.6': 'pbeWithSHA1And40BitRC2-CBC',
        '2.16.840.1.101.3.4.1.2': 'AES-128-CBC', '2.16.840.1.101.3.4.1.22': 'AES-192-CBC', '2.16.840.1.101.3.4.1.42': 'AES-256-CBC',
        '2.16.840.1.101.3.4.1.6': 'AES-128-GCM', '2.16.840.1.101.3.4.1.46': 'AES-256-GCM', '1.2.840.113549.3.7': 'DES-EDE3-CBC',
        '1.3.14.3.2.7': 'DES-CBC', '1.2.840.113549.3.2': 'RC2-CBC', '1.3.6.1.4.1.42.2.17.1.1': 'Sun JKS key protector',
    };

    /** Short form of a name for the name attribute table (CN, O, ...). The same table as NAMES; kept apart for clarity. */
    const name = (oid) => NAMES[oid] || oid;

    /** Key size in bits for a named curve OID, or 0 when unknown. */
    const CURVE_BITS = {
        '1.2.840.10045.3.1.7': 256, '1.3.132.0.34': 384, '1.3.132.0.35': 521, '1.3.132.0.10': 256, '1.2.840.10045.3.1.1': 192,
        '1.3.132.0.33': 224, '1.3.36.3.3.2.8.1.1.7': 256, '1.3.36.3.3.2.8.1.1.11': 384, '1.3.36.3.3.2.8.1.1.13': 512,
    };

    return { NAMES, name, CURVE_BITS };
});
