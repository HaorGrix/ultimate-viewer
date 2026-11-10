# Binary streams (streams)

Thirteen extensions open by default in the small-format pane (`misc-viewer`). Parsers are in `src/webview/engines/streams/`, one file per responsibility; `streamView.js` registers them and draws through `UVMiscView.createMiscView`. Header and structure only. Nothing is run, fetched or opened. Files are claimed by extension through the registry `claim` hook, so a gzip stream or a text file is not sent to another viewer first. Every viewer has an Open as hex button.

| Extension | Shown | Not decoded |
|---|---|---|
| bin, dat, dic, dump | Signature from a list of about 80 known magic bytes (including offset signatures such as tar and ISO 9660), size, entropy of the first 1 MiB, share of printable bytes, text strings, first 32 bytes. Text is reported as text and not guessed further | Everything format specific. A file with no known signature is reported as unidentified |
| hex | Intel HEX (record count, address ranges, bytes covered, overlaps, checksum errors with line numbers, entry point) or Motorola S-record (same, plus header text). Chosen from the first line | The meaning of the data bytes |
| msgpack | Flattened tree: path, type, value. Timestamp extension decoded; other extension types named with their number. Integers above 2^53 shown exactly | A file that is not MessagePack can decode as nonsense because the format has no signature |
| pb | Field numbers, wire types, values (unsigned, signed and zigzag views, float and double views), text and nested-message guesses, labelled as guesses | Field names and types (no schema), packed lists |
| pcap, pcapng | Header, link types, packet count, first 500 packets with time, lengths, protocol, source, destination, info. Ethernet (with VLAN), IPv4, IPv6, TCP flags, UDP, ICMP, ICMPv6, ARP, DNS question names | Payloads, TCP reassembly, IPv6 extension headers, IP fragments after the first, Wi-Fi and other link types |
| pcm | Assumed sample rate, channels and bit depth (changeable), frames and duration, waveform of the first channel, a player built from an in-memory WAV | Everything about the real encoding: a raw file does not say. Samples are little-endian; 8-bit is unsigned |
| gzip | Header fields (flags, time, system, level, name, comment), stored CRC-32 and size, a CRC and size check against the decompressed bytes, paged text or hex preview of the decompressed content | A gzip file of several members can show a mismatch for the check although it is intact (the note says so) |
| deflate | Whether the first bytes are a zlib header (window, level, dictionary flag, Adler-32) or a raw stream (first block type), and a paged hex preview of the first 1 MB | The compressed content (not decoded) |
| lzma | The 13-byte LZMA-alone header (lc, lp, pb, dictionary size, size), and a paged hex preview of the first 1 MB | The compressed content (not decoded) |

## Limits
Intel HEX and S-record read 32 MiB, 200 listed errors. MessagePack: depth 32, 20,000 rows, 100 top-level values, a container that claims more items than bytes remain is refused. Protocol Buffers: depth 6, 20,000 fields, 64 MiB. Capture files: 5 million records walked, 262,144 bytes per packet, 500 packets listed. PCM: first 64 MiB used. gzip: decompression stops at 100 MB (`UVFormats.gunzip`). Strings: first 4 MiB, 200 strings. Previews page 16 KiB at a time up to the first 1 MB.

## Interface
The PCM controls are three select lists (sample rate, channels, bit depth) with labels; the waveform canvas has a text alternative and the player is the native audio control. The layout works from 320 px. Colours come from theme tokens (`--uv-surface`, `--uv-accent`). English `t()` keys only.

## Tests
`test/streams.test.js` (41 tests: truncation at every length for each parser, malformed and oversized input, depth and row caps). Builders for generated fixtures are in `test/streamFixtures.js`; nothing is read from disk. `test/e2e/streams.e2e.mjs` (browser, about 15 s, includes axe in Dark+ and Light+). Samples: `FileGrix-File-Type-Samples/<ext>/sample.<ext>`.

## Known issue at this base
The browser harness logs one `Unexpected token '.'` page error on every file, which also fails the existing `misc-formats` test. The stream e2e checks policy (CSP) errors only.
