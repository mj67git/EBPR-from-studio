import { toPersianDigits } from '../../utils/pagination';
import { richText } from '../../utils/richText';
import { formatAmount } from '../../domain/recipe';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** PELLET PACKAGING: PACKAGING MATERIALS + MIXED LOTS TABLE */
export function MixedLotsPage({ kit }: { kit: PageKit }) {
  const { product, page, domIdPrefix, pageOverlay } = kit;
  const ov = product.fixedPages?.mixedLotsMeta;
  const lots = product.mixedLots ?? [];
  const kg = (n: number) => formatAmount(n, Math.min((String(n).split('.')[1] ?? '').length, 3));
  const total = lots.reduce((sum, l) => sum + l.weight, 0);
  const intermediateName = product.nameFa.replace(/\s*\(\s*بسته[\s\u200c]*بندی\s*\)\s*/, ' ').trim();
  const lotCells = (n: number) => {
    const lot = lots[n - 1];
    return (
      <>
        <td>{toPersianDigits(n)}</td>
        <td className="font-mono-num" dir="ltr">
          {lot?.batchNo ?? ''}
        </td>
        <td className="font-mono-num">{lot ? kg(lot.weight) : ''}</td>
      </>
    );
  };
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div className="space-y-3">
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: مواد بسته بندی مصرفی'}{' '}
              <span dir="ltr">{ov?.titleEn ?? '(Packaging Materials)'}</span>
            </div>
            <table className="gmp-table text-[9.5px] text-center">
              <thead>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th rowSpan={2}>نام مواد بسته بندی (Name of the Packaging Materials)</th>
                  <th rowSpan={2} className="w-16">
                    واحد (Unit)
                  </th>
                  <th colSpan={2} className="w-36">
                    مقدار (Amount)
                  </th>
                  <th rowSpan={2} className="w-24">
                    شماره آزمایشگاه (Lab No.)
                  </th>
                  <th rowSpan={2} className="w-36">
                    توضیحات (در صورت مغایرت بین تحویل شده و درخواستی)
                  </th>
                </tr>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th>استاندارد (Standard)</th>
                  <th>تحویل شده (Delivered)</th>
                </tr>
              </thead>
              <tbody>
                {[...product.packagingMaterials, null].map((row, i) => (
                  <tr key={row?.id ?? `blank-${i}`} className="h-6">
                    <td className="text-right px-1.5">{row ? richText(row.materialName) : ''}</td>
                    <td>{row?.unit ?? ''}</td>
                    <td className="font-bold">{row?.requestedAmount ?? ''}</td>
                    <td />
                    <td />
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10px]"
                cellClassName="p-2 h-12 flex flex-col justify-between"
              />
            ) : (
              <div className="border-t border-black p-2 h-12 flex items-start justify-between">
                <span>
                  نام و نام خانوادگی تایید کننده <span dir="ltr">(First Name & Last Name of the Approver)</span>:
                </span>
                <span>
                  تاریخ و امضاء <span dir="ltr">(Date & Signature)</span>
                </span>
              </div>
            )}
          </div>

          <div className="border border-black text-[10px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              عنوان: جدول اطلاعات بچ های مخلوطی محصول میانی{' '}
              <span className="font-serif text-[11px]" dir="ltr">
                (Information Table of Intermediate Product Mixed Batches)
              </span>
            </div>
            <div className="border-b border-black p-1.5">
              نام محصول: <span className="font-bold">{intermediateName}</span>
            </div>
            <table className="gmp-table text-[10px] text-center">
              <thead>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th className="w-10">ردیف</th>
                  <th>شماره بچ</th>
                  <th className="w-28">مقدار (کیلوگرم)</th>
                  <th className="w-10">ردیف</th>
                  <th>شماره بچ</th>
                  <th className="w-28">مقدار (کیلوگرم)</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 10 }, (_, i) => (
                  <tr key={i} className="h-6">
                    {lotCells(i + 1)}
                    {lotCells(i + 11)}
                  </tr>
                ))}
                <tr className="h-7 font-bold">
                  <td colSpan={4} className="text-right px-1.5">
                    جمع وزن لات‌ها = وزن بچ بسته‌بندی <span dir="ltr">(Total)</span>
                  </td>
                  <td colSpan={2} className="font-mono-num">
                    {lots.length ? `${kg(total)} کیلوگرم` : ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="text-left text-[10px] font-serif mt-1" dir="ltr">
          {page.formCode}
        </div>
      </div>
    </div>
  );
}
