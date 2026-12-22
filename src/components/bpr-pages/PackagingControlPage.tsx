import { resolveForms } from '../../domain/recipe';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid, renderTemplateText } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 8. PACKAGING CONTROL (Form 7-1) */
export function PackagingControlPage({ kit }: { kit: PageKit }) {
  const { product, page, onUpdateProduct, domIdPrefix, pageOverlay, renderEditableText, renderCheckbox } = kit;
  const ov = product.fixedPages?.packagingControl;
  // Pellet packaging records print their packaging materials with the lots table
  const materialsOnLotsPage = resolveForms(product).includes('MIXED_LOTS');
  const preChecks = ov?.preChecks ?? [
    '۱) نظافت و تمیزی وسایل بسته بندی هنگام ورود به بخش',
    '۲) نظافت و تمیزی بخش بسته بندی و محل نگهداری ظروف',
    '۳) بررسی آماده سازی ظروف بسته بندی',
    '۴) شرایط محیطی بخش بسته بندی (نظافت، دما، رطوبت و ...)',
    '۵) کنترل کالیبراسیون ترازو',
    '۶) بررسی مجوز تاییدیه کیفیت آزمایشگاه (میکروبی و شیمیایی)',
  ];

  const postChecks = ov?.postChecks ?? [
    '۱) نظافت و تمیزی جدار خارجی ظروف بسته بندی و کنترل وزن آنها',
    '۲) الصاق مناسب لیبل و هلوگرام و پلمپ درب ظروف بسته بندی',
    '۳) اجرای صحیح روش استاندارد کاری بسته بندی',
  ];

  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: کنترل بسته بندی'}{' '}
              <span dir="ltr">{ov?.titleEn ?? '(Packaging Control)'}</span>
            </div>

            <div className="p-2">
              {!materialsOnLotsPage && (
              <table className="gmp-table text-[9.5px] text-center">
                <thead>
                  <tr className="bg-slate-50 print:bg-transparent font-bold">
                    <th colSpan={6}>مواد بسته بندی مصرفی (Packaging Materials)</th>
                  </tr>
                  <tr className="bg-slate-50 print:bg-transparent font-bold">
                    <th rowSpan={2}>نام مواد بسته بندی (Name of the Packaging Materials)</th>
                    <th rowSpan={2} className="w-16">
                      واحد (Unit)
                    </th>
                    <th rowSpan={2} className="w-24">
                      شماره آزمایشگاه (Lab No.)
                    </th>
                    <th colSpan={2} className="w-36">
                      مقدار (Amount)
                    </th>
                    <th rowSpan={2} className="w-20">
                      امضاء (Signature)
                    </th>
                  </tr>
                  <tr className="bg-slate-50 print:bg-transparent font-bold">
                    <th>درخواستی (Requested)</th>
                    <th>مصرفی (Consumed)</th>
                  </tr>
                </thead>
                <tbody>
                  {product.packagingMaterials.map((row) => (
                    <tr key={row.id} className="bpr-fill-row">
                      <td>
                        {renderEditableText(
                          row.materialName,
                          '',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              packagingMaterials: prev.packagingMaterials.map((r) =>
                                r.id === row.id ? { ...r, materialName: val } : r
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
                              packagingMaterials: prev.packagingMaterials.map((r) =>
                                r.id === row.id ? { ...r, unit: val } : r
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
                              packagingMaterials: prev.packagingMaterials.map((r) =>
                                r.id === row.id ? { ...r, labNo: val } : r
                              ),
                            })),
                          'w-full text-center'
                        )}
                      </td>
                      <td>
                        {renderEditableText(
                          row.requestedAmount,
                          '',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              packagingMaterials: prev.packagingMaterials.map((r) =>
                                r.id === row.id ? { ...r, requestedAmount: val } : r
                              ),
                            })),
                          'w-full text-center'
                        )}
                      </td>
                      <td>
                        {renderEditableText(
                          row.consumedAmount,
                          '',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              packagingMaterials: prev.packagingMaterials.map((r) =>
                                r.id === row.id ? { ...r, consumedAmount: val } : r
                              ),
                            })),
                          'w-full text-center'
                        )}
                      </td>
                      <td>
                        {renderEditableText(
                          row.signature,
                          '',
                          (val) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              packagingMaterials: prev.packagingMaterials.map((r) =>
                                r.id === row.id ? { ...r, signature: val } : r
                              ),
                            })),
                          'w-full text-center'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              )}

              {/* Pre-Packaging Control */}
              <div className="mt-2 space-y-1 text-[10px]">
                <div className="font-bold">{ov?.preTitle ?? 'کنترل پیش از بسته بندی :'}</div>
                {preChecks.map((label, idx) => {
                  const state = product.digitalData.prePackagingChecks[idx + 1];
                  return (
                    <div key={idx} className="grid grid-cols-12 items-center">
                      <div className="col-span-7">{label}</div>
                      <div className="col-span-5 flex items-center gap-6">
                        {renderCheckbox(state === 'APPROVED', 'تایید', () =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            digitalData: {
                              ...prev.digitalData,
                              prePackagingChecks: {
                                ...prev.digitalData.prePackagingChecks,
                                [idx + 1]: state === 'APPROVED' ? null : 'APPROVED',
                              },
                            },
                          }))
                        )}
                        {renderCheckbox(state === 'REJECTED', 'عدم تایید', () =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            digitalData: {
                              ...prev.digitalData,
                              prePackagingChecks: {
                                ...prev.digitalData.prePackagingChecks,
                                [idx + 1]: state === 'REJECTED' ? null : 'REJECTED',
                              },
                            },
                          }))
                        )}
                      </div>
                    </div>
                  );
                })}

                <div className="pt-2 leading-relaxed">
                  {ov?.permitText !== undefined ? (
                    renderTemplateText(ov.permitText, { nameFa: product.nameFa, batchNo: product.batchNo })
                  ) : (
                    <>
                      با کنترل موارد فوق، تعداد ............................ عدد لیبل تایید محصول{' '}
                      <span className="font-semibold">{product.nameFa}</span> بهمراه ............................ هلوگرام
                      تحویل نماینده تولید گردید و مجوز بسته بندی سری ساخت به شماره{' '}
                      <span className="font-mono-num font-semibold">{product.batchNo}</span> صادر گردید.
                    </>
                  )}
                </div>
                <div className="text-left pl-8 pt-1 font-semibold">
                  <div>{ov?.preSignerTitle ?? 'مسئول بسته بندی'}</div>
                  <div>{ov?.preSignerSub ?? 'تاریخ / امضاء'}</div>
                </div>
              </div>

              {/* Post-Packaging Control */}
              <div className="mt-2 space-y-1 text-[10px]">
                <div className="font-bold">{ov?.postTitle ?? 'کنترل پس از بسته بندی :'}</div>
                {postChecks.map((label, idx) => {
                  const state = product.digitalData.postPackagingChecks[idx + 1];
                  return (
                    <div key={idx} className="grid grid-cols-12 items-center">
                      <div className="col-span-7">{label}</div>
                      <div className="col-span-5 flex items-center gap-6">
                        {renderCheckbox(state === 'APPROVED', 'تایید', () =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            digitalData: {
                              ...prev.digitalData,
                              postPackagingChecks: {
                                ...prev.digitalData.postPackagingChecks,
                                [idx + 1]: state === 'APPROVED' ? null : 'APPROVED',
                              },
                            },
                          }))
                        )}
                        {renderCheckbox(state === 'REJECTED', 'عدم تایید', () =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            digitalData: {
                              ...prev.digitalData,
                              postPackagingChecks: {
                                ...prev.digitalData.postPackagingChecks,
                                [idx + 1]: state === 'REJECTED' ? null : 'REJECTED',
                              },
                            },
                          }))
                        )}
                      </div>
                    </div>
                  );
                })}
                <div className="pt-1">
                  {ov?.labelSummaryLine !== undefined ? (
                    ov.labelSummaryLine
                  ) : (
                    <>
                      ۴) لیبل مورد استفاده : .................. عدد &nbsp;&nbsp; لیبل ضایع شده : .................. عدد
                      &nbsp;&nbsp; لیبل عودت داده شده : .................. عدد
                    </>
                  )}
                </div>
                <div className="text-left pl-8 pt-1 font-semibold">
                  <div>{ov?.postSignerTitle ?? 'اپراتور بسته بندی'}</div>
                  <div>{ov?.postSignerSub ?? 'تاریخ / امضاء'}</div>
                </div>
              </div>
            </div>

            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10px]"
                cellClassName="p-1.5 h-16 flex flex-col justify-between"
              />
            ) : (
              <div className="border-t border-black grid grid-cols-3 text-[10px] h-16">
                <div className="border-l border-black p-1.5 flex flex-col justify-between">
                  <div>رئیس/ کارشناس تولید (Production Chief/ Expert):</div>
                  <div>تاریخ/ امضاء (Date & Signature)</div>
                </div>
                <div className="border-l border-black p-1.5 flex flex-col justify-between">
                  <div>رئیس IPQC (IPQC Chief):</div>
                  <div>تاریخ/ امضاء (Date & Signature)</div>
                </div>
                <div className="p-1.5 flex flex-col justify-between">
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
