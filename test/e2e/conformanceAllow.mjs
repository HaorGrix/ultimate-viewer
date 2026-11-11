// Conformance cases that are allowed to differ, keyed "<extension>/<fixture>". Every entry needs a written reason.
export const ALLOWED = {
  'aiff/valid': 'The editor\'s media player cannot decode AIFF audio. The viewer ends on the preview page with a plain reason, which is the intended result (the same file is on the expected-preview list of test/e2e/audit-all.mjs).',
  'nib/valid': 'Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it.',
  'scpt/valid': 'Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it.',
  'stat/valid': 'Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it.',
  'len/valid': 'Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it.',
  'priors/valid': 'Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it.',
  'tab_i/valid': 'Registered so the file opens in the preview page (text or hex view) with the plain sentence that there is no dedicated viewer; the feature matrix lists no viewer for it.',
  'gz/valid': 'A single gzip stream that holds one plain file is not an archive. The preview page with the unpacked text is the intended result (same list in test/e2e/audit-all.mjs).',
};

// The corpus holds a file with the right name but the wrong format. The valid result is not counted; the extension is reported as having no real sample.
export const CORPUS_DEFECTS = {
  msg: 'the sample is a Firebird message database, not an Outlook message (not an OLE file)',
  pth: 'the sample is a Python path-configuration text file, not a PyTorch checkpoint',
  pt: 'the sample is a Portuguese text file, not a PyTorch checkpoint',
  ott: 'the sample is a LibreOffice template with styles only and no content.xml, so it holds no document',
  mlmodel: 'the hand-built sample is two bytes and is not a Core ML model',
  xlsb: 'the hand-built sample is a zip with invented binary parts, not a readable Excel binary workbook',
  exr: 'ImageMagick has no OpenEXR delegate here, so the generated file is a PPM image under an .exr name',
  jp2: 'ImageMagick has no JPEG 2000 delegate here, so the generated file is a PPM image under a .jp2 name',
  jxl: 'ImageMagick has no JPEG XL delegate here, so the generated file is a PPM image under a .jxl name',
  xcf: 'ImageMagick has no GIMP delegate here, so the generated file is a PPM image under an .xcf name',
  ptx: 'the sample is a Bluetooth firmware binary named .ptx, not text',
  las: 'the hand-built 227-byte header is rejected by the LAS parser; no real LAS file exists here to confirm which side is wrong',
  rdb: 'the sample is a LibreOffice registry XML file, not a Redis dump',
};
