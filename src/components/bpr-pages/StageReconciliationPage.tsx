import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** PELLET PACKAGING: BATCH RECONCILIATION OF THE PRODUCTION STAGES */
export function StageReconciliationPage({ kit }: { kit: PageKit }) {
  const { product, page, domIdPrefix, pageOverlay } = kit;
  const ov = product.fixedPages?.stageReconciliation;
  const rows: Array<[string, string?]> = ov?.rows
    ? ov.rows.map((r) => [r.label, r.sub])
    : [
        ['تاریخ / ساعت شروع (Date & Time of Starting)'],
        ['تاریخ / ساعت پایان (Date & Time of Ending)'],
        ['مقدار تئوری (M) (Theoritical Value of M)', '(بر اساس بچ شیت)'],
        ['مقدار خروجی (V) (Delivered Amount of V)'],
        ['بازده نهایی (Final Effciency)', '(V/M)×100'],
        ['نام و امضا کارشناس تولید (Production Expert Name & Signature)'],
      ];
  const stageHeaders = ov?.stageHeaders;
  const stageColumns = stageHeaders ? Math.max(1, stageHeaders.length) : 6;
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div className="space-y-3">
          <GmpHeader product={product} page={page} />
          <div className="border border-black text-[10px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: فرم Batch Reconciliation مراحل مختلف تولید'}
              {ov?.titleEn && (
                <>
                  {' '}
                  <span dir="ltr">{ov.titleEn}</span>
                </>
              )}
            </div>
            <table className="gmp-table text-[10px] text-center table-fixed">
              <colgroup>
                <col className="w-44" />
                {Array.from({ length: stageColumns }, (_, i) => (
                  <col key={i} />
                ))}
              </colgroup>
              <thead>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th>{ov?.paramHeader ?? 'پارامتر های کنترلی'}</th>
                  {stageHeaders ? (
                    stageHeaders.map((h, i) => <th key={i}>{h}</th>)
                  ) : (
                    <>
                      <th>
                        الک و بسته بندی <span dir="ltr">(Sieving & Packaging)</span>
                      </th>
                      {Array.from({ length: stageColumns - 1 }, (_, i) => (
                        <th key={i} />
                      ))}
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, sub], rIdx) => (
                  <tr key={`${label}-${rIdx}`} className="h-14">
                    <td className="text-right px-1.5 font-semibold">
                      <div>{label}</div>
                      {sub && <div className="font-normal text-[9px]">{sub}</div>}
                    </td>
                    {Array.from({ length: stageColumns }, (_, i) => (
                      <td key={i} />
                    ))}
                  </tr>
                ))}
                <tr className="h-20">
                  <td className="text-right px-1.5 font-semibold align-top">
                    {ov?.remarksLabel !== undefined ? (
                      ov.remarksLabel
                    ) : (
                      <>
                        توضیحات <span dir="ltr">(Remarks)</span>:
                      </>
                    )}
                  </td>
                  <td colSpan={stageColumns} />
                </tr>
              </tbody>
            </table>
            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10px]"
                cellClassName="p-2 h-16 flex flex-col justify-between"
              />
            ) : (
              <div className="grid grid-cols-2 border-t border-black h-16">
                <div className="border-l border-black p-2 flex flex-col justify-between">
                  <div>
                    نام رئیس تولید <span dir="ltr">(Production Chief Name)</span>:
                  </div>
                  <div>
                    تاریخ و امضا <span dir="ltr">(Date & Signature)</span>:
                  </div>
                </div>
                <div className="p-2 flex flex-col justify-between">
                  <div>
                    نام مدیر تولید <span dir="ltr">(Production Manager Name)</span>:
                  </div>
                  <div>
                    تاریخ و امضا <span dir="ltr">(Date & Signature)</span>:
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="text-left text-[10px] font-serif mt-1" dir="ltr">
          {page.formCode}
        </div>
      </div>
    </div>
  );
}
