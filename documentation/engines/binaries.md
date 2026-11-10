# Binary engine

Shows the structure of executable and binary files, and inspects binary files of unknown type. It is read only. Nothing in a file is run, disassembled or sent anywhere, and no signature is verified. The files are in `src/webview/engines/binaries/`; the viewer entry is `binary` (pane `binary-viewer`, kind `binfile`).

## Types it opens (25)
Structure viewers (14): `exe`, `dll` (PE), `so`, `elf`, `core` (ELF), `o`, `dylib` (Mach-O and universal binaries; the content decides, so a `.so` made on macOS is read as Mach-O), `a`, `lib` (ar archives), `pdb`, `class`, `dex`, `wasm`, `pyc`. `smali` is plain text and stays with the text engine.

Generic inspector (11): `crdownload`, `crf`, `del`, `len`, `priors`, `stat`, `tab_i`, `nbc`, `nbi`, `keystream`, `ap_`. A structure type whose content does not match its extension also falls back to the inspector, with a note.

The extension list is kept in `binAnalyze.js` (`EXTENSIONS`), `binView.js` (registration), `package.json` (selector of `ultimateViewer.preview`), `src/takeoverRules.ts` and `src/typeOptOut.ts` (family "Executables, libraries and other binary files").

## What each parser shows
- PE: DOS and COFF headers, machine, timestamp (with a note when it looks like a reproducible-build hash), optional header, subsystem, DLL flags, data directories, sections with entropy, imports, delay-loaded imports, exports (with forwarders), the resource tree as a list (type, name, language, size; contents are not decoded), the PDB path and GUID from the debug directory, whether an Authenticode certificate table is present, and whether it is a .NET assembly.
- ELF: header, program headers, section headers, symbol and dynamic symbol tables, needed libraries, RPATH and RUNPATH, interpreter, build ID, notes. For core files: thread count, process name and first signal (64-bit), mapped files. Registers and memory are not decoded.
- Mach-O: header, flags, load commands, segments and sections, linked libraries, UUID, build version, entry point, source version, encryption flag, code signature present or not, symbols. Universal binaries list each architecture and decode up to 8 slices.
- ar (`a`, `lib`): member list with size, date and mode, the symbol index (GNU, BSD and Windows forms) with the owning member, and Windows import library entries (symbol, DLL, kind). Thin archives list names only.
- PDB: the MSF 7 header, stream list and the identity in the PDB info stream (version, time, age, GUID). Portable PDB lists its metadata streams. Symbols and types are not decoded.
- Java class: version, constant pool counts and text entries, access flags, this and super class, interfaces, fields, methods with code size, class attributes. Bytecode is not disassembled.
- DEX: header, section map, string and class lists. Bytecode is not disassembled.
- WebAssembly: version, sections, function types, imports, exports, memories, custom sections. Function bodies are not decoded.
- pyc: magic number to Python version (a range table; development builds share ranges), header flags, source time and size or hash, and the code object tree (module, classes, functions, lambdas) read from the marshal data. Python 2 files show the version only.
- Inspector (every file): size, detected content from about 60 signatures, overall entropy, an entropy chart (up to 256 blocks), printable ASCII and UTF-16 strings with minimum length choice and search, a 512 byte hex preview and a link to the full hex view.

## Limits
- Every read is range checked; a parser that hits bad data keeps what it found and adds one plain note. Table lists are cut at 5,000 rows (symbols and strings at 20,000) and the tables say when they were cut.
- Marshal data (pyc) is limited to 48 levels and 200,000 objects. Strings are scanned in the first 64 MiB.
- Files streamed without bytes (over the size setting) fall back to the preview page. The normal file size limit (`ultimateViewer.maxFileSizeMB`) applies.
- Tables draw 300 rows at a time with a Show more button and a filter box.

## Keys and accessibility
Tabs follow the tab pattern (arrow keys, Home and End). Tables have captions, a filter box and a labelled scroll region. The entropy chart has a text description. Colours come from theme tokens only; no new contrast pairs.

## Settings
None of its own.

## Tests
`test/binaries.test.js` (unit, including truncated and corrupted input and a marshal bomb), `test/e2e/binaries.e2e.mjs` (browser), fixtures in `test/fixtures/binaries/`.
