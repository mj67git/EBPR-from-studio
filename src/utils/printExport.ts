import { BprProduct } from '../types/bpr';

export function pdfFileName(document: BprProduct, totalPages: number): string {
  const safe = (v: string) => v.replace(/[^a-zA-Z0-9_-]/g, '_');
  const id = document.isSpecimen ? `${safe(document.code)}_MBR-v${document.mbrVersion}_SPECIMEN` : safe(document.batchNo);
  return `TEMAD_BPR_${id}_${totalPages}Pages.pdf`;
}
