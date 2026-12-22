import { GmpHeader } from '../GmpHeader';
import type { PageKit } from './pageKit';

/** 1. COVER PAGE (Page 1) */
export function CoverPage({ kit }: { kit: PageKit }) {
  const { product, page, domIdPrefix, pageOverlay } = kit;
  const ov = product.fixedPages?.cover;
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="gmp-outer-frame">
        <div className="gmp-inner-frame p-2">
          <GmpHeader product={product} page={page} />

          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-10 space-y-9">
            {/* The record's own title: a level-2 heading inside the page preview, under the screen's
                single h1 (same look: the base styles give every heading level the same size) */}
            <h2 className="text-[30px] font-serif font-bold tracking-wide" dir="ltr">
              {ov?.mainTitleEn ?? 'BATCH PRODUCTION RECORD (BPR)'}
            </h2>

            <div className="text-[28px] font-bold">
              {ov?.nameFaLabel ?? 'نام محصول:'} {product.nameFa}
            </div>

            <div className="text-[24px] font-serif font-medium" dir="ltr">
              {ov?.nameEnLabel ?? 'Product Name:'} {product.nameEn}
              {product.isReprocessBatch && !/reprocess/i.test(product.nameEn) && <div>(Reprocess)</div>}
              {product.isBlendBatch && !/mixed/i.test(product.nameEn) && <div>(Mixed)</div>}
            </div>

            <div className="text-[22px] font-serif" dir="ltr">
              {ov?.batchSizeLabel ?? 'Batch Size:'} <span className="font-mono-num">{product.batchSize}</span>
            </div>

            <div className="text-[22px] font-serif" dir="ltr">
              {ov?.batchNoLabel || (product.pelletRole === 'PRODUCTION' ? 'Lot No.' : 'Batch No.')}:{' '}
              <span className="font-mono-num">{product.batchNo}</span>
              {product.parentBatchNo && (
                <div className="text-[18px] mt-2">
                  Parent Batch No.: <span className="font-mono-num">{product.parentBatchNo}</span>
                </div>
              )}
            </div>

            <div className="text-[22px] font-serif pt-4" dir="ltr">
              {ov?.issueDateLabel ?? 'Issue Date:'} <span className="font-mono-num">{product.issueDateEn}</span>
            </div>
          </div>

          {/* Cover Bottom Sign-Off Box */}
          <div className="border-t border-black pt-3 pb-6 px-4 text-right text-[14px] space-y-4">
            <div className="font-semibold">
              {ov?.permissionTitleFa ?? 'مجوز شروع ساخت'}{' '}
              <span dir="ltr">{ov?.permissionTitleEn ?? '(Permission For Manufacture Start)'}</span>:
            </div>
            <div>
              {ov?.dateSignatureFa ?? 'تاریخ و امضاء'}{' '}
              <span dir="ltr">{ov?.dateSignatureEn ?? '(Date & Signature)'}</span>:{' '}
              <span className="font-mono-num">{product.permissionDateFa}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
