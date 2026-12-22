import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid, renderTemplateText } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 11. PROCESS EFFICIENCY & FINAL CONDITION OF PRODUCT (Form 10-1) */
export function EfficiencyAndFinalStatusPage({ kit }: { kit: PageKit }) {
  const { product, page, digitalMode, onUpdateProduct, domIdPrefix, pageOverlay, renderEditableText, renderCheckbox } = kit;
  const ov = product.fixedPages?.efficiency;
  const amountUnit = ov?.amountUnit ?? 'کیلوگرم';
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div className="flex-1 flex flex-col">
          <GmpHeader product={product} page={page} />

          <div className="border border-black flex-1 flex flex-col justify-between text-[10.5px]">
            <div>
              <div className="border-b border-black p-2 font-bold text-[12px]">
                {ov?.titleFa ?? 'عنوان: راندمان و وضعیت نهایی محصول'}{' '}
                <span className="font-serif text-[11px]" dir="ltr">
                  {ov?.titleEn ?? '(Process Efficiency & Condition of the Product)'}
                </span>
              </div>

              <table className="gmp-table text-center text-[11px]">
                <thead>
                  <tr className="bg-slate-50 print:bg-transparent font-bold">
                    <th>
                      <div>نام محصول</div>
                      <div dir="ltr" className="text-[9.5px]">
                        (Product Name)
                      </div>
                    </th>
                    <th>
                      <div>مقدار تولیدی</div>
                      <div dir="ltr" className="text-[9.5px]">
                        (Produced Amount)
                      </div>
                    </th>
                    <th>
                      <div>مقدار استاندارد</div>
                      <div dir="ltr" className="text-[9.5px]">
                        (Standard Amount)
                      </div>
                    </th>
                    <th>
                      <div>راندمان محصول</div>
                      <div dir="ltr" className="text-[9.5px]">
                        (Efficiency)
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="h-36">
                    <td className="font-bold text-[12px]">{product.nameFa}</td>
                    <td>
                      <div className="flex items-center justify-center gap-2">
                        {renderEditableText(
                          product.digitalData.producedAmount,
                          '...',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: { ...prev.digitalData, producedAmount: val },
                            })),
                          'w-20 text-center font-mono-num'
                        )}
                        <span>{amountUnit}</span>
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center justify-center gap-2">
                        {renderEditableText(
                          product.digitalData.standardExpectedAmount,
                          String(product.batchSizeNumeric),
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: { ...prev.digitalData, standardExpectedAmount: val },
                            })),
                          'w-20 text-center font-mono-num'
                        )}
                        <span>{amountUnit}</span>
                      </div>
                    </td>
                    <td className="font-bold text-[13px]">
                      <div className="flex items-center justify-center gap-1">
                        {renderEditableText(
                          product.digitalData.efficiencyPercent,
                          '...',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: { ...prev.digitalData, efficiencyPercent: val },
                            })),
                          'w-16 text-center font-mono-num'
                        )}
                        <span>%</span>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="border-b border-black p-1.5 text-center font-bold bg-slate-50 print:bg-transparent">
                <div>{ov?.calculationsTitleFa ?? 'محل انجام محاسبات'}</div>
                <div dir="ltr" className="text-[9.5px]">
                  {ov?.calculationsTitleEn ?? '(Calculations)'}
                </div>
              </div>
              <div className="border-b border-black h-28 p-2">
                {digitalMode && (
                  <textarea
                    rows={3}
                    value={product.digitalData.calculationNotes}
                    placeholder="فرمول و محاسبات راندمان بچ..."
                    onChange={(e) =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        digitalData: { ...prev.digitalData, calculationNotes: e.target.value },
                      }))
                    }
                    className="w-full h-full bg-blue-50/30 rounded p-1.5 outline-none print:bg-transparent"
                  />
                )}
              </div>

              <div className="border-b border-black p-1.5 text-center font-bold bg-slate-50 print:bg-transparent">
                <div>{ov?.finalStatusTitleFa ?? 'وضعیت نهایی محصول'}</div>
                <div dir="ltr" className="text-[9.5px]">
                  {ov?.finalStatusTitleEn ?? '(Product Final Conditions)'}
                </div>
              </div>

              <div className="divide-y divide-black text-[10.5px]">
                <div className="p-2">
                  {ov?.dispositionIntro !== undefined ? (
                    renderTemplateText(ov.dispositionIntro, { nameFa: product.nameFa, batchNo: product.batchNo })
                  ) : (
                    <>
                      بچ محصول <span className="font-bold">{product.nameFa}</span> به شماره{' '}
                      <span className="font-mono-num font-bold">{product.batchNo}</span> در تاریخ
                      .................................... با اعلام نظر آزمایشگاه کنترل کیفیت:
                    </>
                  )}
                </div>
                <div className="p-2">
                  {renderCheckbox(
                    product.digitalData.finalDisposition === 'APPROVED',
                    ov?.approvedText ?? 'تایید نهایی شد و در تاریخ ........................................ تحویل انبار محصول گردید.',
                    () =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        digitalData: {
                          ...prev.digitalData,
                          finalDisposition:
                            prev.digitalData.finalDisposition === 'APPROVED' ? null : 'APPROVED',
                        },
                      }))
                  )}
                </div>
                <div className="p-2 grid grid-cols-3">
                  <div className="flex items-end">
                    {ov?.deliveryWeightLabel ?? 'وزن تحویلی به انبار:'}
                    <span className="bpr-write-line bpr-write-line-inline" />
                    {amountUnit}
                  </div>
                  <div className="flex items-end">
                    {ov?.deliveryCountLabel ?? 'تعداد بسته بندی:'}
                    <span className="bpr-write-line bpr-write-line-inline" />
                    {ov?.deliveryCountUnit ?? 'بشکه'}
                  </div>
                  <div className="flex items-end">
                    {ov?.deliveryTypeLabel ?? 'نوع بسته بندی:'}
                    <span className="bpr-write-line bpr-write-line-inline" />
                    {ov?.deliveryTypeUnit ?? 'کیلوگرمی'}
                  </div>
                </div>
                <div className="p-2 grid grid-cols-12 items-center">
                  <div className="col-span-6">
                    {renderCheckbox(
                      product.digitalData.finalDisposition === 'BLENDED',
                      ov?.blendedText ?? 'تایید شد و جهت رسیدن به بچ سایز مورد نظر در فرآیند ادغامی مورد استفاده قرار می گیرد.',
                      () =>
                        onUpdateProduct((prev) => ({
                          ...prev,
                          digitalData: {
                            ...prev.digitalData,
                            finalDisposition:
                              prev.digitalData.finalDisposition === 'BLENDED' ? null : 'BLENDED',
                          },
                        }))
                    )}
                  </div>
                  <div className="col-span-6 flex justify-between gap-2">
                    <span className="flex items-end">
                      مقدار:<span className="bpr-write-line bpr-write-line-inline bpr-write-line-short" />
                      {amountUnit}
                    </span>
                    <span className="flex items-end">شماره بچ:<span className="bpr-write-line bpr-write-line-inline bpr-write-line-short" /></span>
                  </div>
                </div>
                <div className="p-2 grid grid-cols-12 items-center">
                  <div className="col-span-6">
                    {renderCheckbox(
                      product.digitalData.finalDisposition === 'REJECTED',
                      ov?.rejectedText ?? 'مورد تایید واقع نشد (Reject) و ری پروسس می گردد.',
                      () =>
                        onUpdateProduct((prev) => ({
                          ...prev,
                          digitalData: {
                            ...prev.digitalData,
                            finalDisposition:
                              prev.digitalData.finalDisposition === 'REJECTED' ? null : 'REJECTED',
                          },
                        }))
                    )}
                  </div>
                  <div className="col-span-6 flex justify-between gap-2">
                    <span className="flex items-end">
                      مقدار:<span className="bpr-write-line bpr-write-line-inline bpr-write-line-short" />
                      {amountUnit}
                    </span>
                    <span className="flex items-end">شماره بچ:<span className="bpr-write-line bpr-write-line-inline bpr-write-line-short" /></span>
                  </div>
                </div>
                <div className="p-2 grid grid-cols-12 items-center">
                  <div className="col-span-6">
                    {renderCheckbox(
                      product.digitalData.finalDisposition === 'HOLD',
                      ov?.holdText ?? 'مورد تایید واقع نشد (Hold) ، نیاز به بررسی بیشتر دارد.',
                      () =>
                        onUpdateProduct((prev) => ({
                          ...prev,
                          digitalData: {
                            ...prev.digitalData,
                            finalDisposition:
                              prev.digitalData.finalDisposition === 'HOLD' ? null : 'HOLD',
                          },
                        }))
                    )}
                  </div>
                  <div className="col-span-6 flex justify-between gap-2">
                    <span className="flex items-end">
                      مقدار:<span className="bpr-write-line bpr-write-line-inline bpr-write-line-short" />
                      {amountUnit}
                    </span>
                    <span className="flex items-end">شماره بچ:<span className="bpr-write-line bpr-write-line-inline bpr-write-line-short" /></span>
                  </div>
                </div>
                <div className="p-2 h-14">{ov?.remarksLabel ?? 'توضیحات:'}</div>
              </div>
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
                  <div>رئیس تولید (Production Chief):</div>
                  <div>تاریخ/ امضاء (Date & Signature)</div>
                </div>
                <div className="p-2 flex flex-col justify-between">
                  <div>مدیر تولید (Production Manager):</div>
                  <div>تاریخ/ امضاء (Date & Signature)</div>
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
