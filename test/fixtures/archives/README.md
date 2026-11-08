# Archive fixtures

Small real archives for `test/archives.test.js` and `test/e2e/archives.e2e.mjs`.

Made by `node scripts/make-archive-fixtures.mjs` (needs bsdtar, xz, bzip2 and zstd):
`sample.7z`, `sample.tar.xz`, `sample.tar.bz2`, `sample.tar.zst`, `single.txt.zst`, `single.txt.xz`, `single.txt.bz2`, `nested.7z` (a zip inside a 7z), `hostile-names.tar.xz` and `hostile-names.7z` (traversal, absolute, HTML, control character, `__proto__` and symlink names), `too-many-entries.tar.xz` (5,100 entries), `deeply-nested.zip` (six levels), `bomb.7z` (1.3 GB of zeros, 192 KB), `bomb.zst` (the same as zstd, 42 KB), and the damaged files `truncated.7z`, `garbage.7z`, `truncated.tar.xz`, `truncated.zst`.

Copied from the libarchive test suite (BSD-2-Clause, https://github.com/libarchive/libarchive, `libarchive/test/*.uu`, decoded with uudecode). There is no permissive RAR writer, so these are the only real RAR files:

| File | Upstream name |
|---|---|
| `rar4-basic.rar` | `test_read_format_rar.rar.uu` (RAR 4, a file, a symlink, folders) |
| `rar5-compressed.rar` | `test_read_format_rar5_compressed.rar.uu` (RAR 5, compressed, 1,200 bytes) |
| `rar5-multiple.rar` | `test_read_format_rar5_multiple_files.rar.uu` |
| `rar5-encrypted.rar` | `test_read_format_rar5_encrypted.rar.uu` |
| `rar5-symlink.rar` | `test_read_format_rar5_symlink.rar.uu` |
| `encrypted.7z` | `test_read_format_7zip_encryption.7z.uu` |
| `sample.cab` | `test_read_format_cab_1.cab.uu` |
