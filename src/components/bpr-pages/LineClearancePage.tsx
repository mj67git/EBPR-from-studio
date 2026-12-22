import { LINE_CLEARANCE_ITEMS, SECONDARY_WEIGHING_ITEMS } from '../../data/mockProducts';
import { toPersianDigits } from '../../utils/pagination';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 5. LINE CLEARANCE & SECONDARY WEIGHING CHECKLIST (Form 4-1) */
export function LineClearancePage({ kit }: { kit: PageKit }) {
  const { product, page, onUpdateProduct, domIdPrefix, pageOverlay, renderCheckbox } = kit;
  const ov = product.fixedPages?.lineClearance;
  const clearanceItems = ov?.clearanceItems ?? LINE_CLEARANCE_ITEMS;
  const secondaryItems = ov?.secondaryItems ?? SECONDARY_WEIGHING_ITEMS;
  const sectionName = product.sectionName || ov?.defaultSectionName || '';
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10px]">
            <div className="border-b border-black p-1.5 text-right font-bold text-[11.5px]">
              <div>{ov?.titleFa ?? 'عنوان: چک لیست پاکسازی خطوط و انجام توزین ثانویه'}</div>
              <div className="font-serif text-[10px]" dir="ltr">
                {ov?.titleEn ?? '(Secondary Weighing Lines Cleaning and Secondary Weighing Performing Checklist)'}
              </div>
            </div>

            <div className="border-b border-black p-1">
              نام بخش (Section Name): <span className="font-semibold">{sectionName}</span>
            </div>
            <div className="grid grid-cols-2 border-b border-black p-1">
              <div className="flex items-end gap-1 pl-2"><span>تاریخ شروع پاکسازی (Start Date):</span><span className="bpr-write-line" /></div>
              <div className="flex items-end gap-1 border-r border-black pr-2"><span>تاریخ پایان پاکسازی (End Date):</span><span className="bpr-write-line" /></div>
            </div>
            <div className="grid grid-cols-2 border-b border-black p-1">
              <div className="flex items-end gap-1 pl-2"><span>ساعت شروع پاکسازی (Start Time):</span><span className="bpr-write-line" /></div>
              <div className="flex items-end gap-1 border-r border-black pr-2"><span>ساعت پایان پاکسازی (End Time):</span><span className="bpr-write-line" /></div>
            </div>
            <div className="border-b border-black p-1">
              نام و شماره بچ محصول قبلی (Name & Batch Number of the Last Product):{' '}
              <span className="font-semibold">{product.previousProductNameAndBatch}</span>
            </div>
            <div className="border-b border-black p-1">
              نام و شماره بچ محصول فعلی (Name & Batch Number of the Current Product):{' '}
              <span className="font-semibold">
                {product.nameFa} - {product.batchNo}
              </span>
            </div>

            {/* Part 1: Line Clearance */}
            <table className="gmp-table text-[9.5px] text-center">
              <thead>
                <tr className="font-bold bg-slate-50 print:bg-transparent">
                  <th className="w-10">ردیف (No.)</th>
                  <th>{ov?.clearanceTitle ?? 'چک لیست پاکسازی خطوط (Line Clearance Checklist)'}</th>
                  <th className="w-28">وضعیت (Status)</th>
                </tr>
              </thead>
              <tbody>
                {clearanceItems.map((text, idx) => {
                  const current = product.digitalData.lineClearanceChecks[idx + 1];
                  return (
                    <tr key={idx}>
                      <td className="font-semibold">{toPersianDigits(idx + 1)}</td>
                      <td className="text-right pr-2 py-1">{text}</td>
                      <td>
                        <div className="flex items-center justify-center gap-3">
                          {renderCheckbox(
                            current === 'YES',
                            'بلی',
                            () =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                digitalData: {
                                  ...prev.digitalData,
                                  lineClearanceChecks: {
                                    ...prev.digitalData.lineClearanceChecks,
                                    [idx + 1]: current === 'YES' ? null : 'YES',
                                  },
                                },
                              })),
                            'left'
                          )}
                          {renderCheckbox(
                            current === 'NO',
                            'خیر',
                            () =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                digitalData: {
                                  ...prev.digitalData,
                                  lineClearanceChecks: {
                                    ...prev.digitalData.lineClearanceChecks,
                                    [idx + 1]: current === 'NO' ? null : 'NO',
                                  },
                                },
                              })),
                            'left'
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {ov?.clearanceSignatures ? (
              <CustomSignaturesGrid
                signatures={ov.clearanceSignatures}
                wrapperClassName="border-b border-black text-[10px]"
                cellClassName="p-1.5 h-12 flex flex-col justify-between"
              />
            ) : (
              <div className="grid grid-cols-2 border-b border-black p-1.5 h-12">
                <div className="border-l border-black">
                  نام و امضاء سرپرست بخش (Name & Signature of the Head):
                </div>
                <div className="pr-2">
                  نام و امضاء نماینده IPQC (Name & Signature of the IPQC Representative):
                </div>
              </div>
            )}

            {/* Part 2: Secondary Weighing */}
            <div className="grid grid-cols-2 border-b border-black p-1">
              <div className="flex items-end gap-1 pl-2"><span>تاریخ شروع توزین ثانویه (Start Date):</span><span className="bpr-write-line" /></div>
              <div className="flex items-end gap-1 border-r border-black pr-2"><span>تاریخ پایان توزین ثانویه (End Date):</span><span className="bpr-write-line" /></div>
            </div>
            <div className="grid grid-cols-2 border-b border-black p-1">
              <div className="flex items-end gap-1 pl-2"><span>ساعت شروع توزین ثانویه (Start Time):</span><span className="bpr-write-line" /></div>
              <div className="flex items-end gap-1 border-r border-black pr-2"><span>ساعت پایان توزین ثانویه (End Time):</span><span className="bpr-write-line" /></div>
            </div>

            <table className="gmp-table text-[9.5px] text-center">
              <thead>
                <tr className="font-bold bg-slate-50 print:bg-transparent">
                  <th className="w-10">ردیف (No.)</th>
                  <th>{ov?.secondaryTitle ?? 'چک لیست توزین ثانویه (Secondary Weighing Checklist)'}</th>
                  <th className="w-28">وضعیت (Status)</th>
                </tr>
              </thead>
              <tbody>
                {secondaryItems.flatMap((item, idx) => {
                  // An item of two questions is two rows under one number, each with its own Yes / No
                  const parts = Array.isArray(item) ? item : [item];
                  return parts.map((text, part) => {
                    const key = part === 0 ? idx + 1 : `${idx + 1}-${part + 1}`;
                    const current = product.digitalData.secondaryWeighingChecks[key];
                    const set = (value: 'YES' | 'NO') =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        digitalData: {
                          ...prev.digitalData,
                          secondaryWeighingChecks: {
                            ...prev.digitalData.secondaryWeighingChecks,
                            [key]: current === value ? null : value,
                          },
                        },
                      }));
                    return (
                      <tr key={key}>
                        {part === 0 && (
                          <td rowSpan={parts.length} className="font-semibold">
                            {toPersianDigits(idx + 1)}
                          </td>
                        )}
                        <td className="text-right pr-2 py-1">{text}</td>
                        <td>
                          <div className="flex items-center justify-center gap-3">
                            {renderCheckbox(current === 'YES', 'بلی', () => set('YES'), 'left')}
                            {renderCheckbox(current === 'NO', 'خیر', () => set('NO'), 'left')}
                          </div>
                        </td>
                      </tr>
                    );
                  });
                })}
              </tbody>
            </table>

            {ov?.secondarySignatures ? (
              <CustomSignaturesGrid
                signatures={ov.secondarySignatures}
                wrapperClassName="border-t border-black text-[10px]"
                cellClassName="p-1.5 h-12 flex flex-col justify-between"
              />
            ) : (
              <div className="grid grid-cols-2 border-t border-black p-1.5 h-12">
                <div className="border-l border-black">
                  نام و امضاء سرپرست بخش (Name & Signature of the Head):
                </div>
                <div className="pr-2">
                  نام و امضاء نماینده IPQC (Name & Signature of the IPQC Representative):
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
