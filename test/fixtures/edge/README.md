# Edge-case fixtures

Small real files for the password and damage tests. The password for every protected file is `secret`.

| File | How it was made |
|---|---|
| password-protected.pdf | Ghostscript, user password `secret`, owner password `owner` |
| owner-password-only.pdf | Ghostscript, owner password only (opens without a prompt) |
| password-protected.docx, password-protected.xlsx | msoffcrypto-tool (MIT) encrypting an unprotected sample with Office agile encryption; the result is a compound file holding `EncryptionInfo` and `EncryptedPackage` |
| password-protected.odt | A real OpenDocument text file whose `META-INF/manifest.xml` declares `manifest:encryption-data` for `content.xml` and whose `content.xml` is random bytes, which is how LibreOffice writes an encrypted file |
| password-protected.zip | `zip -P secret` (traditional ZipCrypto) |
| document__truncated.pdf | The first half of a valid PDF |

`scripts/make-edge-samples.mjs` builds the damaged and protected variants of every sample type for manual testing.
