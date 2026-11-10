# Small compiler and font artefacts (small engine)

Six extensions open by default in the small-format pane (`misc-viewer`), plus one text-engine addition. Parsers are in `src/webview/engines/small/smallFormats.js`; `smallView.js` registers them and draws through `UVMiscView.createMiscView`. Files are claimed by extension through the registry `claim` hook. Header and structure only. Nothing is run, fetched or opened.

| Extension | Format (source) | Shown | Not decoded |
|---|---|---|---|
| tsbuildinfo | TypeScript incremental build record (JSON text). Text engine, Code and Tree modes, JSON validation | A summary above the code: compiler version, file count, error count | Hashes and signatures |
| cff | Bare Compact Font Format (Adobe Technical Note 5176) | Header, font names, Top DICT facts (name-keyed or CID-keyed, charstring count and type, bounding box, matrix), custom strings for full name, family, version, notice, weight, string and subroutine counts | Outlines, charset, encodings, private dictionaries. Not handed to the font viewer, which needs an OpenType wrapper to draw |
| swiftmodule | Swift serialized module. Signature E2 9C A8 0E and the LLVM bitstream layout, confirmed against real compiler output | Signature, module name, target, compiler string, format version, block list with sizes | Declarations, types, identifier table, index |
| swiftdoc | Swift module documentation. Signature E2 9C A8 07 | Signature, block list with sizes | Comments and source locations |
| swiftdeps | Swift dependency record. Newer compilers write a bitstream with the letters DDEP; older ones write text with keys | Binary: block list. Text: top level keys with list item counts | Nodes, edges, and what each key means |
| rsc, zi | Not identified. No public documentation confirms one format for either extension (several unrelated tools use them) | Generic inspector: size, entropy, text or binary, strings, first bytes | Everything format specific |

mecab and unidic are dictionary directories, not single files, so there is nothing to open. They are skipped.

## Limits
Bitstream: 4,096 blocks, 200,000 items, 8 levels, 4,096 abbreviations per block, 512 operands per abbreviation. Blocks other than the control block are skipped by their length word, so a large module opens quickly. CFF: 1,000 fonts, 4,096 dictionary items, offsets checked against the file. A damaged file shows "The file ends before the structure it describes is complete." or a specific message in the same pane. A signature with no block after it counts as truncated.

## Tests
`test/small.test.js` (a hand-built CFF, a real compiler-built module and documentation file, truncation at every length, wrong signatures, bit flips), `test/textInfo.test.ts` (tsbuildinfo summary and text-engine registration), `test/e2e/small-formats.e2e.mjs` (browser). Fixtures: `test/fixtures/small/`. One rule was broken on purpose (the module-name record code) and the module test failed as it should.
