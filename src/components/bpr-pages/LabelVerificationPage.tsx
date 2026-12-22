import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 10. LABEL VERIFICATION FORM (Form 9-1) */
export function LabelVerificationPage({ kit }: { kit: PageKit }) {
  const { product, page, domIdPrefix, pageOverlay } = kit;
  const ov = product.fixedPages?.labelVerification;
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div className="flex-1 flex flex-col">
          <GmpHeader product={product} page={page} />

          <div className="border border-black flex-1 flex flex-col justify-between">
            <div className="border-b border-black p-2 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: فرم تایید مندرجات لیبل'}{' '}
              <span dir="ltr">{ov?.titleEn ?? '(Label Verification Form)'}</span>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="font-bold text-[13px]">{ov?.areaTitleFa ?? 'محل الصاق نمونه لیبل'}</div>
              <div className="font-serif text-[12px] mt-1" dir="ltr">
                {ov?.areaTitleEn ?? '(Sticking Area for Label Sample)'}
              </div>
            </div>

            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10.5px]"
                cellClassName="p-2 h-24 flex flex-col justify-between"
                boldLabel
              />
            ) : (
              <div className="grid grid-cols-2 border-t border-black h-24 text-[10.5px]">
                <div className="border-l border-black p-2 flex flex-col justify-between">
                  <div>
                    <div className="font-semibold">نام و امضاء رییس بخش:</div>
                    <div dir="ltr" className="text-right text-[9.5px]">
                      (Name & Signature of the Department Chief)
                    </div>
                  </div>
                  <div>تاریخ (Date):</div>
                </div>
                <div className="p-2 flex flex-col justify-between">
                  <div>
                    <div className="font-semibold">نام و امضاء رییس IPQC:</div>
                    <div dir="ltr" className="text-right text-[9.5px]">
                      (Name & Signature of the IPQC Chief)
                    </div>
                  </div>
                  <div>تاریخ (Date):</div>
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
