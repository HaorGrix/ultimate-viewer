# Certificates and keys engine

Shows what a certificate, key, key store or encrypted-file header contains, without ever showing a secret. It is read only: no editing, no saving, no network, and no revocation or online lookups of any kind. Web addresses found inside a certificate (OCSP, CRL, CA issuers) are printed as text and never contacted.

## What it opens
| Type | Content |
| --- | --- |
| `pem`, `crt`, `cer`, `csr`, `pub`, `asc`, `sops`, `age`, `jwt` | Text types. Opened by the viewer when the "open supported text files" convenience applies, like Markdown and CSV. |
| `der`, `p12`, `pfx`, `jks`, `gpg`, `pgp` | Binary types. Always opened by the viewer. |

The content decides, not only the extension. A PEM file with several blocks (a certificate chain, a certificate plus a key) lists every block. DER, PKCS#7 bundles (`BEGIN PKCS7`), OpenPGP packets and age files are recognised whatever the extension is.

## What is shown
- **X.509 certificates:** subject, issuer, self-signed or not, version, serial number, validity dates with a status in words ("Valid, expires in N days", "Expires soon" within 30 days, "Expired N days ago", "Not valid yet"), key type and size (RSA bits, EC curve, Ed25519, DSA), signature algorithm, key usage, extended key usage, basic constraints, subject and issuer alternative names (DNS, IP, email, URI, directory), key identifiers, authority information access and CRL addresses (text only), other extensions by name, and SHA-1 and SHA-256 fingerprints of the whole certificate (computed with WebCrypto in the page). Weak signature hashes (MD5, SHA-1) and RSA keys under 2048 bits get a warning.
- **Certificate requests (CSR):** subject, key, signature algorithm, requested extensions, and a SHA-256 of the public key. A challenge password is reported as present and never read.
- **Public keys:** PEM `PUBLIC KEY` and `RSA PUBLIC KEY`, and OpenSSH `.pub` lines, with algorithm, size and fingerprint (SHA-256 of the key info; `SHA256:` base64 form for OpenSSH).
- **PEM block list:** label, size and state of every block (ok, damaged, no END line, encrypted, OpenPGP checksum).
- **PKCS#12 (`p12`, `pfx`):** version, integrity check algorithm and iteration count (not verified), each container, and for readable containers every certificate (full certificate view), key and bag name. Containers encrypted with a password are listed as encrypted with the algorithm and iteration count (PBES2 and the older PKCS#12 methods) and are not opened.
- **Java key stores (`jks`):** version, every entry with alias and date, the certificate chains in full, and the size of each protected key. JCEKS is recognised and not decoded.
- **OpenPGP (`gpg`, `pgp`, `asc`):** the packets of a key, signature or message: tag, user IDs, key algorithm, size or curve, creation date, the version 4 fingerprint (SHA-1), signature type, hash and issuer key ID, recipient key IDs of an encrypted message. The armour checksum is verified.
- **SOPS:** format (YAML, JSON, dotenv), version, last modified, who can decrypt (age recipients, PGP fingerprints, KMS, Azure, Vault), encryption rules, a count of encrypted values and of values stored in clear text, and the top-level key names. It never decrypts.
- **age:** header version, recipient stanzas (X25519, scrypt, SSH and plugin types) and payload size, from binary or armoured files. Age key files list public keys and count secret ones.
- **JWT:** decoded header and claims with dates for `exp`, `nbf` and `iat`, an expired or unsigned warning, and the signature size. The signature is not verified.

## Secrets
Private key material is never displayed, copied or put into the page model. A private key shows "private key present (not shown)" with algorithm and size only (PKCS#8, PKCS#1, SEC1, OpenSSH, PKCS#12 key bags, OpenPGP secret keys, age secret keys). Encrypted keys are reported as encrypted. The model is built in `analyze.js` and drawn with `textContent` only, so nothing from a file can become markup.

## Passwords
The viewer does not ask for a password. Decrypting PKCS#12 correctly means the PKCS#12 key derivation and 3DES or RC2 for older files, and a wrong or partial decryption would be worse than none, so encrypted parts show their structure and say they are encrypted.

## Limits
- Files up to 16 MB; PEM text is read up to 8 MB, 500 blocks and 4 MB per block.
- ASN.1 nesting depth 24 and at most 60,000 elements; strings cut at 2,048 characters; at most 100 extensions, 500 alternative names, 5,000 Java key store entries and 2,000 OpenPGP packets.
- Not decoded (named as such in the view): X.509 CRLs, certificate policies, Signed Certificate Timestamps, other-name alternative names, version 5 and 6 OpenPGP key fingerprints, PKCS#7 signatures.

## Files
`src/webview/engines/crypto/`: `asn1.js` (hostile-safe DER and BER reader), `oids.js`, `pem.js` (PEM, armour, base64, CRC-24), `x509.js` (certificate, CSR, keys, PKCS#7), `keystores.js` (PKCS#12, JKS), `pgp.js`, `sops.js`, `keyText.js` (age, OpenSSH, JWT), `analyze.js` (content detection and the display model), `cryptoView.js` and `cryptoView.css`. Tests: `test/crypto.test.js`, `test/cryptoView.test.js`, fixtures in `test/fixtures/crypto/` (public data from throwaway keys; private keys are generated inside the tests).
