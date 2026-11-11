// Conformance cases that are allowed to differ, keyed "<extension>/<fixture>". Every entry needs a written reason.
export const ALLOWED = {
  'aiff/valid': 'The editor\'s media player cannot decode AIFF audio. The viewer ends on the preview page with a plain reason, which is the intended result (the same file is on the expected-preview list of test/e2e/audit-all.mjs).',
  'gz/valid': 'A single gzip stream that holds one plain file is not an archive. The preview page with the unpacked text is the intended result (same list in test/e2e/audit-all.mjs).',
};

// The corpus holds a file with the right name but the wrong format. The valid result is not counted; the extension is reported as having no real sample.
export const CORPUS_DEFECTS = {
  msg: 'the sample is a Firebird message database, not an Outlook message (not an OLE file)',
  rdb: 'the sample is a LibreOffice registry XML file, not a Redis dump',
};
