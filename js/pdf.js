// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// A small PDF writer: one JPEG image per page, each page the image's proportions. No library: the pages are pictures
// the browser already encodes (JPEG goes into a PDF as it is, with the DCTDecode filter). Pure, no DOM.

const enc = new TextEncoder();

// An export error that carries a machine-readable `code` (and, where useful, the numbers behind it) so the caller
// can show the right message without parsing text.
function pdfError(code, info) {
  const e = new Error(code);
  e.code = code;
  if (info) Object.assign(e, info);
  return e;
}

// pages: [{ jpeg: Uint8Array, width, height }] (pixels) → the PDF's bytes. `longSide` is the page's longest side in
// points (842 pt is A4's). `maxBytes` is a defensive ceiling on the images' total size: it defaults to Infinity, so
// the output is byte-identical to before for every in-budget deck, and only a deck that passes it throws `too_big`
// (before any buffer is built). The real budget lives in the export path (encodePdfPages); this is a second line
// of defence so the pure writer can never be asked to concatenate an unbounded buffer.
export function makePdf(pages, { longSide = 842, title = '', maxBytes = Infinity } = {}) {
  if (!pages.length) throw new Error('no_pages');
  if (maxBytes !== Infinity) {
    let imageBytes = 0;
    for (const p of pages) imageBytes += p.jpeg.length;
    if (imageBytes > maxBytes) throw pdfError('too_big', { bytes: imageBytes, max: maxBytes });
  }
  const parts = [];
  const offsets = [];
  let size = 0;
  const push = (data) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    parts.push(bytes);
    size += bytes.length;
  };
  const obj = (n, body) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    for (const b of [].concat(body)) push(b);
    push('\nendobj\n');
  };
  // Objects: 1 catalog, 2 pages, 3 info; then per page: page, content, image.
  const n = pages.length;
  const pageObj = (i) => 4 + i * 3;
  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] >>`);
  const safeTitle = String(title).replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1').slice(0, 200);
  obj(3, `<< /Producer (bsketch) /Title (${safeTitle}) >>`);
  pages.forEach((p, i) => {
    const k = longSide / Math.max(p.width, p.height);
    const w = Math.round(p.width * k * 100) / 100;
    const h = Math.round(p.height * k * 100) / 100;
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(pageObj(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageObj(i) + 2} 0 R >> >> /Contents ${pageObj(i) + 1} 0 R >>`);
    obj(pageObj(i) + 1, [`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream']);
    obj(pageObj(i) + 2, [
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg,
      '\nendstream',
    ]);
  });
  const count = 4 + n * 3;
  const xref = size;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const b of parts) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

// The export's budget, as named constants.
// Pages: the engine already caps a drawing's slides at 500 (MAX_SLIDES), so this mirrors that ceiling and keeps
// pdf.js self-contained (it enforces it itself, independent of how many frames it is handed).
export const MAX_PDF_PAGES = 500;
// Bytes: the memory the accumulated (small) JPEG pages may use. This is the binding guard: a full-resolution page
// is freed as soon as its JPEG bytes are read, so peak memory is ≈ one page's pixels + this. 128 MiB of JPEG holds
// a few hundred ordinary slides; makePdf briefly doubles it while concatenating, which a tab handles comfortably,
// where an unbounded buffer froze or OOM'd it.
export const MAX_PDF_BYTES = 128 * 1024 * 1024;

// Encode a drawing's slides into PDF pages ONE AT A TIME, freeing each page's full-resolution bitmap before the
// next is rendered, so peak memory is bounded (≈ one page's pixels + the accumulated JPEG byte arrays, never all
// full-resolution bitmaps at once). Pure of the DOM: the caller injects the browser bits, which keeps this unit
// testable and keeps pdf.js dependency-free.
//   frames        the slides to render, in order (each is passed straight to renderPage; null = the whole drawing)
//   renderPage(frame, i) → a JPEG Blob (or a Blob-like with arrayBuffer()); a falsy result is a render failure
//   decode(blob)  → a bitmap-like { width, height, close?() } for the page's pixel size; close() frees it
//   onProgress(done, total)   called before each page is rendered (done is 1-based)
//   shouldCancel()            truthy → stop now (between pages), free everything and throw `cancelled`
//   yieldTo()                 awaited between pages so the UI can repaint and the cancel act (e.g. an rAF)
//   maxPages / maxBytes       the budget; exceeding them throws `too_many_pages` / `too_big`
//   totalPages                the drawing's TRUE page count for the page-budget check, when `frames` has already
//                             been capped elsewhere (the caller passes the un-capped count so an over-budget deck
//                             errors instead of silently exporting the capped subset); defaults to frames.length
// Returns [{ jpeg: Uint8Array, width, height }] ready for makePdf. Throws an Error with a `.code`.
export async function encodePdfPages(frames, {
  renderPage, decode, onProgress, shouldCancel, yieldTo, maxPages = MAX_PDF_PAGES, maxBytes = MAX_PDF_BYTES, totalPages,
} = {}) {
  const n = frames.length;
  if (!n) throw new Error('no_pages');
  const budgetPages = totalPages ?? n;
  if (budgetPages > maxPages) throw pdfError('too_many_pages', { pages: budgetPages, max: maxPages });
  const pages = [];
  let bytes = 0;
  for (let i = 0; i < n; i++) {
    if (shouldCancel && shouldCancel()) throw pdfError('cancelled');
    if (onProgress) onProgress(i + 1, n);
    const blob = await renderPage(frames[i], i);
    if (!blob) throw pdfError('render_failed');
    const bmp = await decode(blob);
    try {
      const jpeg = new Uint8Array(await blob.arrayBuffer());
      bytes += jpeg.length;
      if (bytes > maxBytes) throw pdfError('too_big', { bytes, max: maxBytes });
      pages.push({ jpeg, width: bmp.width, height: bmp.height });
    } finally {
      // Free this page's full-resolution bitmap before the next page is rendered — on success and on the
      // over-budget throw alike — so only one page's pixels are ever alive.
      bmp.close?.();
    }
    if (yieldTo) await yieldTo();
  }
  if (shouldCancel && shouldCancel()) throw pdfError('cancelled');
  return pages;
}
