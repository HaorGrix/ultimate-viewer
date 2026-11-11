// Conformance cases that are allowed to differ, keyed "<extension>/<fixture>". Every entry needs a written reason and the file that proves it.
export const ALLOWED = {
  'gz/valid': 'A single gzip stream holding one plain file is not an archive: src/webview/archiveCore.js (the "single compressed file is not a tar archive" case) and src/webview/zipView.js list only archives with entries. The preview page with the unpacked text is the intended result, and test/e2e/audit-all.mjs lists the same case as an expected preview.',
};

// Corpus files with the right name but the wrong format. The valid result is not counted and the extension is reported as having no real sample.
export const CORPUS_DEFECTS = {};
