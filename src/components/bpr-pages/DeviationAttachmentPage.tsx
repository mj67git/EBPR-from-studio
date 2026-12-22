import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 7. DEVIATION & PRODUCTION STOP FORM ATTACHMENT (Form 6-1) */
export function DeviationAttachmentPage({ kit }: { kit: PageKit }) {
  const { product, page, digitalMode, onUpdateProduct, domIdPrefix, pageOverlay } = kit;
  const ov = product.fixedPages?.deviation;
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div className="flex-1 flex flex-col">
          <GmpHeader product={product} page={page} />

          <div className="border border-black flex-1 flex flex-col justify-between text-[11px]">
            <div>
              <div className="border-b border-black p-2 font-bold text-[12px]">
                <div>{ov?.titleFa ?? 'عنوان: الصاق فرم انحراف و فرم توقف تولید'}</div>
                <div className="text-right font-serif text-[11px]" dir="ltr">
                  {ov?.titleEn ?? '(Production Deviation Form & Production Stop Form Attachment)'}
                </div>
              </div>
              <div className="p-3 space-y-1">
                <div className="font-medium">
                  {ov?.instructionFa ??
                    'در صورت وجود انحراف و یا توقف در فرآیند تولید، فرم های مربوطه را به این صفحه پیوست کنید.'}
                </div>
                <div className="text-right font-serif text-[10.5px]" dir="ltr">
                  {ov?.instructionEn ??
                    '(In case of deviation or stop in the production process, attach the related forms to this page)'}
                </div>
              </div>

              {digitalMode && (
                <div className="px-4 py-2">
                  <textarea
                    rows={8}
                    value={product.digitalData.deviationNotes}
                    placeholder="در صورت وجود انحراف یا توقف در فرآیند تولید، شرح انحراف، شماره فرم و اقدامات اصلاحی را در این بخش ثبت نمایید..."
                    onChange={(e) =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        digitalData: { ...prev.digitalData, deviationNotes: e.target.value },
                      }))
                    }
                    className="w-full border border-dashed border-slate-300 rounded p-3 text-[11px] bg-blue-50/30 focus:bg-white outline-none print:border-none print:bg-transparent"
                  />
                </div>
              )}
            </div>

            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10.5px]"
                cellClassName="p-2 h-20 flex flex-col justify-between"
              />
            ) : (
              <div className="border-t border-black text-[10.5px]">
                <div className="grid grid-cols-2 border-b border-black h-20">
                  <div className="border-l border-black p-2 flex flex-col justify-between">
                    <div>امضاء مدیر تولید (Signature of the Production Manager):</div>
                    <div>تاریخ (Date):</div>
                  </div>
                  <div className="p-2 flex flex-col justify-between">
                    <div>امضاء مدیر کنترل کیفیت (Signature of the QC Manager):</div>
                    <div>تاریخ (Date):</div>
                  </div>
                </div>
                <div className="border-b border-black p-2 h-16 flex flex-col justify-between">
                  <div>امضاء مدیر برنامه ریزی و انبار ها (Planning & Warehouses Manager Signature):</div>
                  <div>تاریخ (Date):</div>
                </div>
                <div className="grid grid-cols-2 h-20">
                  <div className="border-l border-black p-2 flex flex-col justify-between">
                    <div>امضاء مدیر تضمین کیفیت (Signature of the QA Manager):</div>
                    <div>تاریخ (Date):</div>
                  </div>
                  <div className="p-2 flex flex-col justify-between">
                    <div>امضاء مسئول فنی (Qualified Person Signature):</div>
                    <div>تاریخ (Date):</div>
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
