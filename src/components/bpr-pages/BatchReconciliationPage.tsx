import { toPersianDigits } from '../../utils/pagination';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 12. BATCH RECONCILIATION FORM (Form 11-1 - Supports Multi-Page Chunking) */
export function BatchReconciliationPage({ kit }: { kit: PageKit }) {
  const { product, page, onUpdateProduct, domIdPrefix, pageOverlay, renderEditableText } = kit;
  const ov = product.fixedPages?.reconciliationMeta;
  const rows = page.reconciliationChunk?.rows || [];
  const startIndex = page.reconciliationChunk?.startIndex || 0;

  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page a4-landscape" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[11px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان : فرم تطبیق بچ'}{' '}
              <span dir="ltr">{ov?.titleEn ?? '(Batch reconciliation)'}</span>
              {page.totalChunks && page.totalChunks > 1 && (
                <span className="mr-2 text-[10px] font-normal text-slate-600">
                  (صفحه {toPersianDigits(page.chunkIndex)} از {toPersianDigits(page.totalChunks)})
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 border-b border-black p-1.5 font-bold text-[11.5px]">
              <div>نام محصول: {product.nameFa}</div>
              <div className="text-center">
                شماره بچ: <span className="font-mono-num">{product.batchNo}</span>
              </div>
              <div>راندمان بچ:</div>
            </div>

            <table className="gmp-table text-[10.5px] text-center">
              <thead>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th className="w-8">ردیف</th>
                  <th className="w-40">نام کالا</th>
                  <th className="w-24">شماره بچ / Lab No.</th>
                  <th className="w-20">مقدار استاندارد (BOM)</th>
                  <th className="w-16">واحد سنجش</th>
                  <th className="w-20">مقدار دریافتی از انبار (A)</th>
                  <th className="w-20">مقدار مصرف شده واقعی (B)</th>
                  <th className="w-20">مقدار مازاد درخواستی (E)</th>
                  <th className="w-20">مقدار ضایعات (C)</th>
                  <th className="w-16">راندمان</th>
                  <th className="w-16">تطبیق بچ</th>
                  <th className="w-20">مقدار قابل برگشت به انبار (D)</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={row.id} className="h-8">
                    <td>{toPersianDigits(startIndex + idx + 1)}</td>
                    <td>
                      {renderEditableText(
                        row.materialName,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, materialName: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.labNo,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, labNo: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.standardBomAmount,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, standardBomAmount: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.unit,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, unit: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.receivedFromWarehouseA,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, receivedFromWarehouseA: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.actualConsumedB,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, actualConsumedB: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.excessRequestedE,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, excessRequestedE: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.wasteAmountC,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, wasteAmountC: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.yieldPercent,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, yieldPercent: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.reconciliationResult,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, reconciliationResult: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.returnableToWarehouseD,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, returnableToWarehouseD: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.remarks,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            reconciliationRows: prev.reconciliationRows.map((r) =>
                              r.id === row.id ? { ...r, remarks: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="border-t border-black bg-zinc-200/80 print:bg-zinc-200 p-1.5 flex items-center justify-between font-bold text-[10.5px]">
              <span>{ov?.formula1 ?? '۱. بازده (٪) = (مقدار واقعی / مقدار استاندارد) × ۱۰۰'}</span>
              <span>
                {ov?.formula2 ?? '۲. تطبیق بچ = [ (دریافتی A + مازاد E) − (مصرف شده B + قابل برگشت D + ضایعات C) ]'}
              </span>
            </div>

            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10.5px]"
                cellClassName="p-2 h-16 flex flex-col justify-between"
              />
            ) : (
              <div className="grid grid-cols-3 border-t border-black h-16 text-[10.5px]">
                <div className="border-l border-black p-2 flex flex-col justify-between">
                  <div>مدیر تولید (Production Manager):</div>
                  <div>تاریخ/ امضاء (Date & Signature):</div>
                </div>
                <div className="border-l border-black p-2 flex flex-col justify-between">
                  <div>امضاء مدیر برنامه ریزی و انبار ها (Planning & Warehouses Manager Signature):</div>
                  <div>تاریخ (Date):</div>
                </div>
                <div className="p-2 flex flex-col justify-between">
                  <div>مسئول فنی (Qualified Person):</div>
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
