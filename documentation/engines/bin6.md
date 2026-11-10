# Binary and special types (bin6)

Seven extensions open by default in the small-format pane (`misc-viewer`). Parsers are in `src/webview/engines/bin6/bin6Formats.js`; `bin6View.js` registers them and draws through `UVMiscView.createMiscView`. Header and structure only. Nothing is run, fetched or opened. Files are claimed by extension through the registry `claim` hook.

| Extension | Format (source) | Shown | Not decoded |
|---|---|---|---|
| riv | Rive animation. Header layout from the Rive runtime source (`runtime_header.hpp`) | Version, file id, property key table with storage type | The object stream, so no object counts |
| binlog | MSBuild binary log. Framing from the dotnet/msbuild reader source | gzip sizes, format version, minimum reader version, count of each record kind, whether the end record was reached | Event content. Logs older than format version 18 show the version only |
| ytd | GTA V texture dictionary (RSC7 resource header) | Version, flags, payload size, first payload bytes | Texture count and names: they are inside a compressed, often encrypted payload |
| nex | The extension is shared by three formats. NeuroExplorer NEX1 is decoded. NEXUS (text) and ZX Spectrum Next are only named | Header, frequency, variable list (type, name, offset, count) | Timestamps, waveforms, other variable fields |
| sna | ZX Spectrum snapshot, 49179 bytes (48K) or 131103 and 147487 bytes (128K) | Registers, interrupt mode, border, stack pointer, program counter, banks | Memory contents |
| s7dcl, udt | No public documentation found that confirms these as Siemens file formats | Generic inspector: size, entropy, text or binary, strings, first bytes. Text content is reported as text | Everything format specific |

## Limits
Reads are range checked and a short file shows a truncation message. Property table 4,096 keys, 5 million log records, 5,000 NEX variables, 200 strings. The binlog is unpacked by `UVFormats.gunzip` (100 MB cap).

## Tests
`test/bin6.test.js` (truncation at every length, wrong signatures, bad counts). Fixtures in `test/fixtures/bin6/`.
