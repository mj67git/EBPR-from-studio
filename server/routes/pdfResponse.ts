import type { Response } from 'express';
import { DocumentDoesNotFitError, RenderAbortedError } from '../pdf';

/**
 * Renders and sends a PDF download. Returns the page count, or null when the document was
 * refused because content does not fit the A4 pages (422) or the client disconnected early.
 */
export async function sendPdf(
  res: Response,
  render: (signal: AbortSignal) => Promise<{ pdf: Buffer; totalPages: number }>,
  fileLabel: string
): Promise<number | null> {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) controller.abort();
  };
  res.once('close', onClose);
  try {
    const { pdf, totalPages } = await render(controller.signal);
    if (controller.signal.aborted || res.writableEnded) return null;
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
    if (err instanceof RenderAbortedError || controller.signal.aborted) return null;
    if (err instanceof DocumentDoesNotFitError) {
      res.status(422).json({
        error: `محتوای صفحه ${err.pageNumbers.join('، ')} در کادر A4 جا نمی‌شود؛ PDF تولید نشد.`,
        code: 'DOES_NOT_FIT',
      });
      return null;
    }
    throw err;
  } finally {
    res.off('close', onClose);
  }
}
