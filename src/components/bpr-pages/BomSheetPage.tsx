import { toPersianDigits } from '../../utils/pagination';
import { directionText, richText } from '../../utils/richText';
import { describeTolerance, formatAmount, withDecimalPoint } from '../../domain/recipe';
import { BLEND_BLANK_BOM_ROWS } from '../../domain/blend';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 3. BATCH SHEET FORM / BOM (Page 3, or multi-page if > 24 rows) */
export function BomSheetPage({ kit }: { kit: PageKit }) {
  const { product, page, onUpdateProduct, domIdPrefix, pageOverlay, renderEditableText } = kit;
  const ov = product.fixedPages?.bomMeta;
  const items = page.bomChunk?.items || [];
  const startIndex = page.bomChunk?.startIndex || 0;
  // A blended batch's sheet is filled by hand: blank numbered rows, as on the paper form
  const isLastBomChunk = !page.totalChunks || page.chunkIndex === page.totalChunks;
  const blankRows =
    (product.isBlendBatch || product.pelletRole) && isLastBomChunk ? Math.max(0, BLEND_BLANK_BOM_ROWS - (startIndex + items.length)) : 0;

  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10.5px]">
            <div className="border-b border-black p-1.5 text-right font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: فرم بچ شیت'}{' '}
              <span className="font-serif text-[11px]" dir="ltr">
                {ov?.titleEn ?? '(Batch Sheet Form)'}
              </span>
              {page.totalChunks && page.totalChunks > 1 && (
                <span className="mr-2 text-[10px] font-normal text-slate-600">
                  (بخش {toPersianDigits(page.chunkIndex)} از {toPersianDigits(page.totalChunks)})
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 border-b border-black p-1.5 text-[10.5px]">
              <div>
                <span className="font-semibold">نام محصول (Product Name): </span>
                <span className="font-bold">{product.nameFa}</span>
              </div>
              <div>
                <span className="font-semibold">شماره بچ (Batch No.): </span>
                <span className="font-mono-num font-bold" dir="ltr">
                  {product.batchNo}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 border-b border-black p-1.5 text-[10.5px]">
              <div>
                <span className="font-semibold">شماره سند (Document No.): </span>
                <span className="font-mono-num" dir="ltr">
                  {product.documentNo}
                </span>
              </div>
              <div>
                <span className="font-semibold">تاریخ سند (Document Date): </span>
                <span className="font-mono-num">{product.issueDateFa}</span>
              </div>
            </div>
            {product.scaleFactor !== undefined && product.scaleFactor !== 1 && (
              <div className="border-b border-black px-1.5 py-1 text-[9.5px]">
                مقادیر استاندارد برای سایز بچ <span className="font-mono-num" dir="ltr">{product.batchSize}</span>{' '}
                محاسبه شده است (ضریب <span className="font-mono-num">{formatAmount(product.scaleFactor, 4)}</span> نسبت به
                سایز مرجع فرمول ساخت).
              </div>
            )}

            <table className="gmp-table text-[10px] text-center">
              <thead>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th rowSpan={2} className="w-9">
                    <div>ردیف</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (No.)
                    </div>
                  </th>
                  <th rowSpan={2} className="w-24">
                    <div>کد کالا</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (Material No.)
                    </div>
                  </th>
                  <th rowSpan={2}>
                    <div>نام کالا</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (Material Name)
                    </div>
                  </th>
                  <th rowSpan={2} className="w-16">
                    <div>واحد سنجش</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (Unit)
                    </div>
                  </th>
                  <th colSpan={2} className="w-32">
                    <div>مقدار</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (Amount)
                    </div>
                  </th>
                  <th rowSpan={2} className="w-20">
                    <div>شناسه آزمایشگاهی</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (LAB No.)
                    </div>
                  </th>
                  <th rowSpan={2} className="w-36">
                    <div>توضیحات</div>
                    <div className="text-[8.5px] font-normal">
                      (در صورت مغایرت بین تحویل شده و مصرف شده)
                    </div>
                  </th>
                </tr>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th className="w-16">
                    <div>استاندارد</div>
                    <div dir="ltr" className="text-[8px]">
                      (Standard)
                    </div>
                  </th>
                  <th className="w-16">
                    <div>تحویل شده</div>
                    <div dir="ltr" className="text-[8px]">
                      (Delivered)
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const globalIdx = startIndex + idx;
                  return (
                    <tr key={item.id} className="bpr-fill-row" data-edit-ref={`bom:${item.id}`}>
                      <td>{toPersianDigits(globalIdx + 1)}</td>
                      {/* Persian digits in the document's own font, like the standard amount column */}
                      <td className="text-[10.5px]">{toPersianDigits(item.materialCode)}</td>
                      <td className="text-center font-medium">{richText(item.materialName)}</td>
                      <td>{directionText(item.unit)}</td>
                      {!item.amountGroupHidden && (
                        <td
                          rowSpan={item.amountGroupSpan || 1}
                          className="font-bold text-[10.5px]"
                        >
                          <div>{withDecimalPoint(item.standardAmount)}</div>
                          {item.quantity && describeTolerance(item.quantity) && (
                            // Acceptable range, so the weigher can check the delivered amount
                            <div className="font-normal text-[8px] leading-none mt-0.5 whitespace-nowrap">
                              {withDecimalPoint(describeTolerance(item.quantity)!)}
                            </div>
                          )}
                        </td>
                      )}
                      <td>
                        {renderEditableText(
                          item.deliveredAmount,
                          '...',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              bomItems: prev.bomItems.map((b) =>
                                b.id === item.id ? { ...b, deliveredAmount: val } : b
                              ),
                            })),
                          'w-full text-center'
                        )}
                      </td>
                      <td>
                        {renderEditableText(
                          item.labNo,
                          'LAB...',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              bomItems: prev.bomItems.map((b) =>
                                b.id === item.id ? { ...b, labNo: val } : b
                              ),
                            })),
                          'w-full text-center font-mono-num'
                        )}
                      </td>
                      <td>
                        {renderEditableText(
                          item.remarks,
                          '',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              bomItems: prev.bomItems.map((b) =>
                                b.id === item.id ? { ...b, remarks: val } : b
                              ),
                            })),
                          'w-full'
                        )}
                      </td>
                    </tr>
                  );
                })}
                {Array.from({ length: blankRows }, (_, idx) => (
                  <tr key={`blank-${idx}`} className="bpr-fill-row h-7">
                    <td>{toPersianDigits(startIndex + items.length + idx + 1)}</td>
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          {/* Bottom 3-Column Sign-off Box */}
          {ov?.signatures ? (
            <CustomSignaturesGrid
              signatures={ov.signatures}
              wrapperClassName="border border-black text-[10px] mt-2"
              cellClassName="p-2 h-20 flex flex-col justify-between"
              boldLabel
            />
          ) : (
            <div className="border border-black grid grid-cols-3 text-[10px] mt-2">
              <div className="border-l border-black p-2 h-20 flex flex-col justify-between">
                <div>
                  <div className="font-semibold">نام نماینده انبار:</div>
                  <div dir="ltr" className="text-right text-[9px]">
                    (Warehouse Representative Name)
                  </div>
                </div>
                <div>
                  تاریخ و امضاء <span dir="ltr">(Date & Signature)</span>:
                </div>
              </div>
              <div className="border-l border-black p-2 h-20 flex flex-col justify-between">
                <div>
                  <div className="font-semibold">نام نماینده تولید:</div>
                  <div dir="ltr" className="text-right text-[9px]">
                    (Production Representative Name)
                  </div>
                </div>
                <div>
                  تاریخ و امضاء <span dir="ltr">(Date & Signature)</span>:
                </div>
              </div>
              <div className="p-2 h-20 flex flex-col justify-between">
                <div>
                  <div className="font-semibold">نام نماینده IPQC:</div>
                  <div dir="ltr" className="text-right text-[9px]">
                    (IPQC Representative Name)
                  </div>
                </div>
                <div>
                  تاریخ و امضاء <span dir="ltr">(Date & Signature)</span>:
                </div>
              </div>
            </div>
          )}
          <div className="text-left text-[10px] font-serif mt-1" dir="ltr">
            {page.formCode}
          </div>
        </div>
      </div>
    </div>
  );
}
