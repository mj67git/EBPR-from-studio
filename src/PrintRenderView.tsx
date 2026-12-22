import { useEffect } from 'react';
import { BprPageRenderer } from './components/BprPageRenderer';
import { useFittedPagination } from './hooks/useFittedPagination';
import type { ControlledCopyInfo } from './domain/issuance';
import { BprProduct } from './types/bpr';

/**
 * Contract with the server-side PDF renderer (server/pdf.ts): the server injects the document
 * as `window.__BPR_RENDER_PAYLOAD__` before load, then waits for `window.__BPR_RENDER_STATUS__`.
 */
export interface BprRenderPayload {
  document: BprProduct;
  /** Present when printing an issued controlled copy */
  controlledCopy?: ControlledCopyInfo;
}

export type BprRenderStatus =
  | { state: 'READY'; totalPages: number }
  | { state: 'ERROR'; message: string; pageNumbers?: number[] };

declare global {
  interface Window {
    __BPR_RENDER_PAYLOAD__?: BprRenderPayload;
    __BPR_RENDER_STATUS__?: BprRenderStatus;
  }
}

const noop = () => undefined;

function FittedDocument({ document, controlledCopy }: { document: BprProduct; controlledCopy?: ControlledCopyInfo }) {
  const { pagination, fitStatus, probe } = useFittedPagination(document, controlledCopy);

  useEffect(() => {
    if (fitStatus.state === 'MEASURING') return;
    let cancelled = false;
    // Measurement already waited for fonts; also wait for images (logo) before signalling
    Promise.all(
      Array.from(window.document.images).map((img) =>
        img.complete ? null : new Promise((resolve) => img.addEventListener('load', resolve, { once: true }))
      )
    ).then(() => {
      if (cancelled) return;
      window.__BPR_RENDER_STATUS__ =
        fitStatus.state === 'FITTED'
          ? { state: 'READY', totalPages: pagination.totalPages }
          : {
              state: 'ERROR',
              message: 'Content does not fit on A4 pages',
              pageNumbers: fitStatus.pageNumbers,
            };
    });
    return () => {
      cancelled = true;
    };
  }, [fitStatus, pagination.totalPages]);

  return (
    <>
      <div className="print-container">
        {pagination.pages.map((page) => (
          <BprPageRenderer
            key={page.pageNumber}
            product={document}
            page={page}
            tocEntries={pagination.tocEntries}
            digitalMode={false}
            onUpdateProduct={noop}
            controlledCopy={controlledCopy}
          />
        ))}
      </div>
      {probe}
    </>
  );
}

export function PrintRenderView() {
  const payload = window.__BPR_RENDER_PAYLOAD__;

  useEffect(() => {
    if (!payload?.document) {
      window.__BPR_RENDER_STATUS__ = { state: 'ERROR', message: 'Missing render payload' };
    } else {
      window.document.title = `BPR ${payload.document.nameEn} ${payload.document.batchNo}`;
    }
  }, [payload]);

  if (!payload?.document) return null;
  return (
    <div className="print-root-wrapper bg-white" dir="rtl">
      <FittedDocument document={payload.document} controlledCopy={payload.controlledCopy} />
    </div>
  );
}
