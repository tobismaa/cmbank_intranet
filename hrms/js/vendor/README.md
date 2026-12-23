# Analytics export dependencies

Loaded locally and only when an export is requested. Report data stays in the browser.

- PptxGenJS 4.0.1: `pptxgenjs-4.0.1.bundle.js` from https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js. MIT license in `pptxgenjs-LICENSE`; bundled dependencies retain their notices.
- jsPDF 4.2.1: `jspdf-4.2.1.umd.min.js` from https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js. MIT license in `jspdf-LICENSE`.

PowerPoint uses editable text and shapes plus raster chart images. PDF uses page images to preserve chart styling and Unicode text, including currency symbols.
