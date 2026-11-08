# Edge-case fixtures

Small real files for the password and damage tests. The password for every protected file is `secret`. All of them are real files made by an independent tool, not by the viewer's own code.

| File | How it was made |
|---|---|
| password-protected.pdf | Ghostscript, user password `secret`, owner password `owner` |
| owner-password-only.pdf | Ghostscript, owner password only (opens without a prompt) |
| password-protected.docx | Office Agile encryption (version 4.4, SHA-512, spinCount 100,000): the LibreOffice document of `standard-encryption.docx`, decrypted and encrypted again with msoffcrypto-tool 6.1.0 (MIT); msoffcrypto-tool itself verifies its HMAC |
| password-protected.xlsx | Office Agile encryption, msoffcrypto-tool |
| standard-encryption.docx | Office Standard encryption (version 3.2, AES-128 ECB), written by LibreOffice 26.8 through a macro; msoffcrypto-tool decrypts it and verifies the password |
| password-protected.odt, password-protected.ods | ODF 1.2 with AES-256-CBC, PBKDF2-HMAC-SHA-1 (100,000 iterations) and a SHA-256 start key, written by LibreOffice 26.8 with its ODF version set to 1.2 |
| odf14-argon2.odt | LibreOffice 26.8 default (ODF 1.4): AES-256-GCM with Argon2id. The viewer reports it as unsupported |
| odf11-blowfish.odt | LibreOffice 26.8 saving as ODF 1.0/1.1: Blowfish CFB. The viewer reports it as unsupported |
| password-protected.zip | `zip -P secret` (traditional ZipCrypto), one stored file |
| zipcrypto-deflate.zip | `zip -r -P secret` (ZipCrypto), a deflated file and a stored file |
| aes128.zip, aes192.zip, aes256.zip | WinZip AES (AE-2) written by pyzipper 0.4.0 (MIT), deflated, two files |
| aes256-stored.zip | WinZip AES-256 (AE-2), stored (no deflate) |
| aes256-ae1.zip | aes256.zip with the vendor version set to AE-1 and the real CRC-32 in the headers; pyzipper reads it |
| document__truncated.pdf | The first half of a valid PDF |

`scripts/make-edge-samples.mjs` rebuilds the LibreOffice, msoffcrypto-tool and pyzipper files (set `UV_PYTHON` to a Python that has the two packages) and builds damaged and protected variants of every sample type for manual testing. `soffice --convert-to` does not encrypt, so the script drives LibreOffice with a macro.

Not covered by a fixture: 7-Zip and RAR passwords. The vendored libarchive 3.7.2 cannot decrypt either format, whatever passphrase is set (see documentation/Overview.md).
