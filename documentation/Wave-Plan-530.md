# FileGrix wave plan: about 530 viewers, with editors and converters

Decided by the owner on 2026-11-10. Sources: `FileGrix-Viewer-File-Types-LOCKED.md` (314 types), `FileGrix-Scope-602-Viewer-Editor-Converter.csv` (504 real types with viewer, editor and converter plan), the plan-listed and proven extras, about 30 new proven types and 12 inspector views for opaque binaries. Counts are targets, not results. Nothing here is built until a wave is merged and its tests pass.

| Wave | Content | Types reached (approx.) |
|---|---|---|
| 4 (now) | Foundation and the biggest shared engines: the switch rule (button in every viewer and on every editor tab), the text and code viewer and editor (about 170 text and config types), the first converter engine (structured data, convert to Markdown, image and PDF-page conversion), secret protection for the agent tools, samples for the new types | +170 viewers, +60 editors, +25 converters |
| 5 | Structured views: JSON, YAML, TOML, XML trees, rendered HTML preview, diff and patch viewer, log viewer, subtitles, source maps, HTTP request files, certificates and keys, packages and disk images | +45 viewers |
| 6 | Science, ML and data files (NumPy, HDF5, NetCDF, MATLAB, R, Stata, SPSS, safetensors, GGUF, ONNX, DuckDB, ORC), binaries and debug files (header and structure views), executable inspectors | +50 viewers |
| 7 | 3D, CAD and maps, extra image formats (HEIC, JPEG XL, EXR, TGA, DDS and more), audio and video extras, text diagrams (PlantUML, BPMN, Excalidraw), legacy Office and e-books, email and calendar | +70 viewers |
| 8 | The remaining binary parsers, the 30 new proven types, the 12 inspector views | +70 viewers |
| 9 | Editors round 2 (grids and databases, archives, basic image edits), converters round 2 (3D, geo, certificates, fonts, media through an optional engine) | +80 editors, +80 converters |
| 10 | Hardening: full accessibility audit, hostile-file tests per parser, performance and size review, documentation, store assets, release | all |

Rules for every wave: one shared engine per group of types (not one viewer per type); strict limits and tests for every parser; no network; no native binaries; sample files for every type; the 26-theme audit green before a wave counts as done.
