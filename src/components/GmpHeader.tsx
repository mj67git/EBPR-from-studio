import React from 'react';
import { BprProduct, RenderedBprPage } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';

interface GmpHeaderProps {
  product: BprProduct;
  page: RenderedBprPage;
}

export const GmpHeader: React.FC<GmpHeaderProps> = ({ product, page }) => {
  const isRequestPage = page.pageType === 'REQUEST_AND_TOC';
  const hdr = product.fixedPages?.header;

  return (
    <div className="w-full border border-black mb-2 select-none">
      <div className="grid grid-cols-12 items-stretch text-[11px] leading-tight">
        {/* Right Box (in RTL): Date, Batch No., Dynamic Page X of Y */}
        <div className="col-span-3 border-l border-black p-1.5 flex flex-col justify-between text-right font-medium">
          <div className="flex items-center justify-between gap-1">
            <span>تاریخ (Date):</span>
            <span className="font-mono-num dir-ltr">{product.issueDateFa}</span>
          </div>
          <div className="flex items-center justify-between gap-1 my-0.5" dir="ltr">
            <span className="font-semibold">Batch No.:</span>
            <span className="font-mono-num font-bold">{product.batchNo}</span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="font-bold text-blue-950 print:text-black">
              شماره صفحه: {toPersianDigits(page.pageNumber)} از {toPersianDigits(page.totalPages)}
            </span>
            <span className="text-[10px]" dir="ltr">
              (Page)
            </span>
          </div>
        </div>

        {/* Center Box: Company Name + BPR Title */}
        <div className="col-span-6 border-l border-black flex flex-col justify-between text-center">
          <div className="border-b border-black py-1 px-2">
            <div className="font-bold text-[12px]">
              {hdr?.companyFa ?? 'شرکت تولید مواد اولیه داروپخش (تماد)'}
            </div>
            <div className="font-bold text-[11px] tracking-tight" dir="ltr">
              {hdr?.companyEn ?? 'TEMAD Active Pharmaceutical Ingredients Co.'}
            </div>
          </div>
          <div className="py-1 px-2 flex flex-col justify-center flex-1 bg-slate-50/40 print:bg-transparent">
            {isRequestPage ? (
              <div className="font-bold text-[12px]">
                {hdr?.requestHeaderFa ?? 'فرم درخواست بچ رکورد'}{' '}
                <span dir="ltr">{hdr?.requestHeaderEn ?? '(BPR Request Form)'}</span>
              </div>
            ) : (
              <>
                <div className="font-bold text-[12px]">بچ رکورد {product.nameFa}</div>
                <div className="font-bold text-[11px]" dir="ltr">
                  BPR for {product.nameEn}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Left Box (in RTL): TEMAD Brand Logo */}
        <div className="col-span-3 p-1 flex items-center justify-center gap-1.5">
          <img
            src="/brand/temad-logo.png"
            alt="لوگوی شرکت تولید مواد اولیه داروپخش (تماد) - Temad"
            referrerPolicy="no-referrer"
            className="h-[19mm] w-auto object-contain select-none"
          />
        </div>
      </div>
    </div>
  );
};
