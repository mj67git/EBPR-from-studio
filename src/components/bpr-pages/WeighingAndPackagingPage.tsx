import { toPersianDigits } from '../../utils/pagination';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 13. WEIGHING & PACKAGING (Form 12-1 - 32 Pack Containers per Page) */
export function WeighingAndPackagingPage({ kit }: { kit: PageKit }) {
  const { product, page, onUpdateProduct, domIdPrefix, pageOverlay, renderEditableText } = kit;
  const ov = product.fixedPages?.weighingPackagingMeta;
  const packRows = page.packagingChunk?.rows || [];
  // Two halves side by side, each as tall as the page's containers need (at least the 16 rows
  // of the blank form): the page holds as many containers as fit above its footer
  const rowsPerSide = Math.max(16, Math.ceil(packRows.length / 2));
  const rightColRows = packRows.slice(0, rowsPerSide);
  const leftColRows = packRows.slice(rowsPerSide, rowsPerSide * 2);

  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: توزین و بسته بندی'}{' '}
              <span dir="ltr">{ov?.titleEn ?? '(Weighing & Packaging)'}</span>
            </div>

            <div className="grid grid-cols-3 border-b border-black text-[10px]">
              <div className="border-l border-black p-1.5">
                <div className="font-bold">تاریخ بسته بندی:</div>
                <div dir="ltr" className="text-right text-[9px]">
                  (Packing Date)
                </div>
              </div>
              <div className="border-l border-black p-1.5">
                <div className="font-bold">شیفت:</div>
                <div dir="ltr" className="text-right text-[9px]">
                  (Shift)
                </div>
              </div>
              <div className="p-1.5">
                <div className="font-bold">محل بسته بندی:</div>
                <div dir="ltr" className="text-right text-[9px]">
                  (Packaging Location)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 border-b border-black text-[10px]">
              <div className="border-l border-black p-1.5">
                <div className="font-bold">وزن کل بچ:</div>
                <div dir="ltr" className="text-right text-[9px]">
                  (Total Batch Weight)
                </div>
              </div>
              <div className="border-l border-black p-1.5">
                <div className="font-bold">نوع بسته بندی:</div>
                <div dir="ltr" className="text-right text-[9px]">
                  (Packaging Type)
                </div>
              </div>
              <div className="p-1.5">
                <div className="font-bold">تعداد بسته بندی:</div>
                <div dir="ltr" className="text-right text-[9px]">
                  (Number of Packages)
                </div>
              </div>
            </div>

            {/* Two halves side by side: the first half of the page's containers on the right, the rest on the left */}
            <table className="gmp-table text-[8.5px] text-center">
              <thead>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  {/* Right Half Headers (1..16) */}
                  <th>شماره ظرف (Pack No.)</th>
                  <th>وزن ناخالص (Gross Wt) (kg)</th>
                  <th>وزن ظرف (Pack Wt) (kg)</th>
                  <th>وزن خالص (Net Wt) (kg)</th>
                  <th>اپراتور (Operator)</th>
                  <th>مسئول بخش (Department Head)</th>
                  <th>توزین مجدد (Reweight)</th>
                  {/* Left Half Headers (17..32) */}
                  <th>شماره ظرف (Pack No.)</th>
                  <th>وزن ناخالص (Gross Wt) (kg)</th>
                  <th>وزن ظرف (Pack Wt) (kg)</th>
                  <th>وزن خالص (Net Wt) (kg)</th>
                  <th>اپراتور (Operator)</th>
                  <th>مسئول بخش (Department Head)</th>
                  <th>توزین مجدد (Reweight)</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: rowsPerSide }, (_, rowIdx) => {
                  const rightItem = rightColRows[rowIdx];
                  const leftItem = leftColRows[rowIdx];
                  return (
                    <tr key={rowIdx} className="bpr-fill-row">
                      {/* Right Pack (1..16) */}
                      <td className="font-bold">
                        {rightItem ? toPersianDigits(rightItem.packNo) : ''}
                      </td>
                      <td>
                        {rightItem &&
                          renderEditableText(
                            rightItem.grossWeight,
                            '',
                            (val) =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                finalPackContainers: prev.finalPackContainers.map((c) =>
                                  c.packNo === rightItem.packNo ? { ...c, grossWeight: val } : c
                                ),
                              })),
                            'w-full text-center'
                          )}
                      </td>
                      <td>
                        {rightItem &&
                          renderEditableText(
                            rightItem.tareWeight,
                            '',
                            (val) =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                finalPackContainers: prev.finalPackContainers.map((c) =>
                                  c.packNo === rightItem.packNo ? { ...c, tareWeight: val } : c
                                ),
                              })),
                            'w-full text-center'
                          )}
                      </td>
                      <td>
                        {rightItem &&
                          renderEditableText(
                            rightItem.netWeight,
                            '',
                            (val) =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                finalPackContainers: prev.finalPackContainers.map((c) =>
                                  c.packNo === rightItem.packNo ? { ...c, netWeight: val } : c
                                ),
                              })),
                            'w-full text-center'
                          )}
                      </td>
                      <td></td>
                      <td></td>
                      <td></td>

                      {/* Left Pack (17..32) */}
                      <td className="font-bold">
                        {leftItem ? toPersianDigits(leftItem.packNo) : ''}
                      </td>
                      <td>
                        {leftItem &&
                          renderEditableText(
                            leftItem.grossWeight,
                            '',
                            (val) =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                finalPackContainers: prev.finalPackContainers.map((c) =>
                                  c.packNo === leftItem.packNo ? { ...c, grossWeight: val } : c
                                ),
                              })),
                            'w-full text-center'
                          )}
                      </td>
                      <td>
                        {leftItem &&
                          renderEditableText(
                            leftItem.tareWeight,
                            '',
                            (val) =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                finalPackContainers: prev.finalPackContainers.map((c) =>
                                  c.packNo === leftItem.packNo ? { ...c, tareWeight: val } : c
                                ),
                              })),
                            'w-full text-center'
                          )}
                      </td>
                      <td>
                        {leftItem &&
                          renderEditableText(
                            leftItem.netWeight,
                            '',
                            (val) =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                finalPackContainers: prev.finalPackContainers.map((c) =>
                                  c.packNo === leftItem.packNo ? { ...c, netWeight: val } : c
                                ),
                              })),
                            'w-full text-center'
                          )}
                      </td>
                      <td></td>
                      <td></td>
                      <td></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="border-t border-black p-2 h-16 text-[10px]">
              {ov?.remarksLabel ?? 'توضیحات (در صورت عدم بسته بندی محصول):'}
            </div>

            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10.5px]"
                cellClassName="p-2 h-20 flex flex-col justify-between"
              />
            ) : (
              <div className="grid grid-cols-2 border-t border-black h-20 text-[10.5px]">
                <div className="border-l border-black p-2 flex flex-col justify-between">
                  <div>نماینده تولید (Production representative):</div>
                  <div>تاریخ/ امضاء (Date & Signature):</div>
                </div>
                <div className="p-2 flex flex-col justify-between">
                  <div>کارشناس IPQC (IPQC Expert):</div>
                  <div>تاریخ/ امضاء (Date & Signature):</div>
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
