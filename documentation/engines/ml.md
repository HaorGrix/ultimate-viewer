# Machine-learning file engine

FileGrix opens machine-learning model and array files and shows their metadata and structure. It never loads the weights, never runs a model, and never runs anything stored in a file.

## What it opens

| Type | Extensions | What is shown |
|---|---|---|
| NumPy array | `.npy` | Header (element type, shape, byte order, memory order), size checks, and the first 16 values of a plain numeric array. |
| NumPy archive | `.npz` | A zip of `.npy` files: name, element type, shape, size and storage of every array. |
| Safetensors | `.safetensors` | The JSON header: every tensor with type, shape and byte offsets, totals, parameter count, metadata. Offsets are checked against the file and against shape times type size. |
| GGUF | `.gguf` | Version, key-value metadata (architecture, context length, layers), tensor list with quantisation type, parameter count and data size. Large arrays such as tokenizer vocabularies are counted, not listed. |
| ONNX | `.onnx` | Model header, opsets, graph inputs and outputs (initializers excluded from inputs), operator counts, initializers with type, shape and size, metadata. |
| TensorFlow Lite | `.tflite` | Schema version, description, operator codes, subgraph inputs and outputs, operator counts, size of weight buffers, metadata names. |
| Core ML | `.mlmodel` | Specification version, model type, description (inputs, outputs, author, licence, user metadata), layer count for neural networks. |
| Pickle family | `.pkl`, `.pickle`, `.joblib` | Every module and class the pickle references, how often each is called, dangerous names flagged, the top-level object and its entries. |
| PyTorch | `.pth`, `.pt`, `.ckpt` | Zip checkpoints: archive entries, version, storage files, and the tensor names, shapes and types read from `data.pkl`. Older non-zip files are read as a sequence of pickles. TorchScript archives are recognised but their code is not shown. |

The readers are in `src/webview/engines/ml/`. The pure parsers return a plain display model (`{ format, summary, sections, warnings }`); `mlView.js` only draws it. `mlDetect.js` picks the reader from the extension and then checks the content (for example a `.pt` that is really a zip, or an `.npz` that is a single `.npy`).

## Pickle safety

A pickle is a small program. Loading one in Python can run any code it names. FileGrix therefore only WALKS the opcode stream (`mlPickle.js`):

- It keeps a symbolic stack of strings, numbers, containers and "call" records. No module is imported, no function is called, nothing is evaluated.
- Every `GLOBAL`, `STACK_GLOBAL`, `INST` and `OBJ` reference is recorded with how often it is called.
- Names that can run commands, load code or reach files or the network are flagged. Critical: `os`, `posix`, `subprocess`, `pty`, `runpy`, `code`, `ctypes`, `importlib`, `marshal`, `pickle`, `multiprocessing`, `asyncio`, and the builtins `eval`, `exec`, `compile`, `open`, `__import__`, `getattr`, `setattr`, `input`, `breakpoint`. Caution: `sys`, `socket`, `urllib`, `http`, `requests`, `shutil`, `tempfile`, `pathlib`, `base64`, `codecs.decode`, `io.open`, and similar.
- A critical name produces a security warning at the top of the page, and a "Dangerous calls" table with the first text argument of each call.
- A name without a flag is not proof of safety. The page says so.
- NumPy object arrays (`dtype=object`) are pickles inside an `.npy`; they are flagged and scanned the same way.
- Compressed pickles (gzip, zlib, bzip2, xz, zstd, lz4, common for joblib) are reported as compressed and not opened.

## Limits

All limits are in `LIMITS` in `mlBytes.js`.

- Table rows listed: 2000 (the page says how many exist).
- Metadata key-values: 1000. Header text per value: 400 characters.
- Safetensors header: 32 MB. ONNX and Core ML: 2 million protobuf fields. TFLite: 64 subgraphs, 2 million operators.
- Pickle: 20 million opcodes, a stack of 200000 values, 1 million memo slots, 200000 items per container, the first 64 MB of a file, at most 5 chained pickles. A stream that goes past a limit stops with a message and the partial result is shown.
- Zip (npz, pth, pt, ckpt): 5000 entries listed. Only the central directory is read; for an array header only the first 64 KB of an entry is inflated, and a `data.pkl` is read up to 32 MB. Encrypted entries are not read.
- Every read is bounds-checked. A file that is cut off or damaged gives a plain message, never a crash. If a TFLite structure cannot be read safely, the header and size are shown.
- The extension host decides the largest file the viewer is sent (`ultimateViewer.maxFileSizeMB`, default 100 MB). Larger model files are not opened by this engine.

## Not decoded

Tensor values (except the 16-value `.npy` preview), model weights, ONNX operators inside nested sub-graphs and model functions, Core ML layer definitions and ML programs, TFLite metadata content, TorchScript code, TensorFlow `.ckpt` index files (they are not pickles; the viewer says the file is not recognised), and compressed pickles.

## Settings and keys

No new settings. The types are one family, "Machine-learning files", in the opt-out list (`workbench.editorAssociations` can send them to the text editor). The tables scroll and take keyboard focus; tables of 12 rows or more have a filter box.

## Tests

- `test/ml.test.ts`: unit tests for every reader, including truncated, damaged and oversized input, and a sweep that cuts or damages each valid sample and asserts only `MlParseError` is ever thrown. Fixtures: `test/fixtures/ml/` (small real NumPy and pickle files) and `builders.cjs` (hand-built zip, safetensors, GGUF, protobuf, FlatBuffers and pickle).
- `test/e2e/ml.e2e.mjs`: browser tests for the page, the filter, the security warning, a zip checkpoint, and the fallback for a damaged file.
