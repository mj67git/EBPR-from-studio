import type { Response } from 'express';
import { DocumentDoesNotFitError } from '../pdf';

/**
 * Renders and sends a PDF download. Returns the page count, or null when the document was
 * refused because content does not fit the A4 pages (the response is then a 422).
 */
export async function sendPdf(
  res: Response,
  render: () => Promise<{ pdf: Buffer; totalPages: number }>,
  fileLabel: string
): Promise<number | null> {
  try {
    const { pdf, totalPages } = await render();
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdf.length),
        'Content-Disposition': `attachment; filename="TEMAD_BPR_${fileLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}_${totalPages}Pages.pdf"`,
        'X-BPR-Total-Pages': String(totalPages),
        'Cache-Control': 'no-store',
      })
      .send(pdf);
    return totalPages;
  } catch (err) {
    if (err instanceof DocumentDoesNotFitError) {
      res.status(422).json({
        error: `محتوای صفحه ${err.pageNumbers.join('، ')} در کادر A4 جا نمی‌شود؛ PDF تولید نشد.`,
        code: 'DOES_NOT_FIT',
      });
      return null;
    }
    throw err;
  }
}
