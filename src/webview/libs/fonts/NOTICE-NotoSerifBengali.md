# Noto Serif Bengali (subset)

Ultimate Viewer ships a subset of Noto Serif Bengali so that Bengali text renders the same on every machine, including machines that have no Bengali font installed.

- Licence: SIL Open Font License 1.1. The full text is in `OFL-NotoSerifBengali.txt` (copyright 2022 The Noto Project Authors). The licence declares no Reserved Font Name, so a subset may be redistributed under a different file name.
- Upstream project: https://github.com/notofonts/bengali (font version 3.000)
- Distribution used: the Google Fonts repository, pinned to commit 8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5
  - Font: https://raw.githubusercontent.com/google/fonts/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/notoserifbengali/NotoSerifBengali%5Bwdth%2Cwght%5D.ttf
  - Licence: https://raw.githubusercontent.com/google/fonts/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/notoserifbengali/OFL.txt
- SHA-256 of the upstream font file: `083180a7b47cf3b101ed55a8724aa1b38869daa9baf23b7cf198f9d225365aba` (981,812 bytes)
- SHA-256 of the licence file: `754f0e221aa7d5a915489f3bf1f20fe53ddc35ab2834a4d91656d78f9622de70`
- Shipped file: `NotoSerifBengali-subset.woff2`, 129,968 bytes, SHA-256 `b73b2e53ad3ae97583b90846c3430fd27bb9a8cdb8604514754917e857a3e755` (also pinned in `../MANIFEST.json`).

## How the subset was made

1. Fixed the width axis at 100 and limited the weight axis to 400 to 700 with `fontTools.varLib.instancer`. The result is one variable-weight font, so regular, medium, semibold and bold all come from one file.
2. Subset with `fontTools.subset` (fontTools 4.63.0) to these code points: the Bengali block U+0980-09FF, danda and double danda U+0964-0965, zero-width non-joiner and joiner U+200C-200D, dotted circle U+25CC, no-break space, Basic Latin U+0020-007E, and the typographic punctuation that appears in Bengali text (en dash, em dash, curly quotes, ellipsis, rupee sign).
3. Kept every OpenType layout feature (`--layout-features=*` with layout closure), so GSUB and GPOS tables that build conjuncts, reph, vowel-sign reordering and mark positioning are intact. Dropped hinting and the unused `meta`, `vhea`, `vmtx`, `VVAR`, `prep` and `gasp` tables.
4. Wrote WOFF2. The build machine had no Python `brotli` module, so a one-file shim that calls Node's built-in `zlib.brotliCompressSync` (quality 11) supplied the Brotli codec to fontTools. The output was reopened with fontTools to confirm the tables, the weight axis and the layout features.

The full upstream font is not stored in this repository.
