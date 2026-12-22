/**
 * Reads page QR codes from a scanned PDF of the returned batch record, in the browser.
 * pdf.js renders each page to a canvas (about 150 dpi, enough for the 15 mm codes) and
 * jsQR decodes it. Loaded on demand: both libraries are large.
 */
export interface DecodedScan {
  pageCount: number;
  codes: string[];
  /** 1-based pages of the scan where no code was found */
  unreadablePages: number[];
}

export async function decodeScannedPdf(
  file: File,
  onProgress?: (page: number, total: number) => void
): Promise<DecodedScan> {
  const [pdfjs, { default: workerUrl }, { default: jsQR }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    import('jsqr'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await loadingTask.promise;
  const codes: string[] = [];
  const unreadablePages: number[] = [];
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;

  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress?.(i, pdf.numPages);
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' });
    if (found?.data) codes.push(found.data);
    else unreadablePages.push(i);
    page.cleanup();
  }
  await loadingTask.destroy();
  return { pageCount: codes.length + unreadablePages.length, codes, unreadablePages };
}
