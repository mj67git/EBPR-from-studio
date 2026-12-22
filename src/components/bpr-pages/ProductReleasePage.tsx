import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid, renderTemplateText } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** PRODUCT RELEASE FORM: regulatory review of the completed record (last page) */
export function ProductReleasePage({ kit }: { kit: PageKit }) {
  const { product, page, domIdPrefix, pageOverlay } = kit;
  const ov = product.fixedPages?.productRelease;
  const box = (label: string) => (
    <span className="inline-flex items-center gap-1">
      <span className="inline-block w-3 h-3 border border-black" />
      {label}
    </span>
  );
  const heading = (fa: string, en: string) => (
    <>
      <div>{fa}</div>
      <div dir="ltr" className="text-[9.5px]">
        ({en})
      </div>
    </>
  );
  const documents = ov?.documents ?? [
    'Production Documents',
    'Analysis Documents',
    'Packing/ Reconciliation Sheet',
    'Release Stamp',
  ];
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div className="flex-1 flex flex-col">
          <GmpHeader product={product} page={page} />

          <div className="border border-black flex-1 flex flex-col justify-between text-[10.5px]">
            <div>
              <div className="border-b border-black p-2 font-bold text-[12px]">
                {ov?.titleFa ?? 'عنوان: فرم آزادسازی محصول'}{' '}
                <span className="font-serif text-[11px]" dir="ltr">
                  {ov?.titleEn ?? '(Product Release Form)'}
                </span>
              </div>
              <div className="border-b border-black p-2 font-bold">{ov?.subHeading ?? 'بررسی و کنترل بچ رکورد:'}</div>

              <table className="gmp-table text-center text-[11px]">
                <thead>
                  <tr className="bg-slate-50 print:bg-transparent font-bold">
                    <th className="w-[26%]">{heading('عنوان', 'Title')}</th>
                    <th colSpan={2}>{heading('وضعیت', 'Status')}</th>
                    <th className="w-[26%]">{heading('شرح نواقص', 'Missing')}</th>
                    <th>{heading('تاریخ تکمیل نواقص', 'Completion Date')}</th>
                    <th>{heading('وضعیت', 'Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((title, idx) => (
                    <tr key={`${title}-${idx}`} className="h-16">
                      <td className="font-serif font-bold" dir="ltr">
                        {title}
                      </td>
                      <td>{box('کامل')}</td>
                      <td>{box('ناقص')}</td>
                      <td />
                      <td />
                      <td>{box('کامل')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="p-3 space-y-4 leading-7">
                <p>
                  {ov?.deliveryParagraph !== undefined ? (
                    renderTemplateText(ov.deliveryParagraph, { nameFa: product.nameFa, batchNo: product.batchNo })
                  ) : (
                    <>
                      بچ رکورد تکمیل شده مربوط به شماره سری ساخت{' '}
                      <span className="font-mono-num font-bold">{product.batchNo || '..............................'}</span> در
                      تاریخ ............................................... به واحد رگولاتوری تحویل و پس از کنترل و بررسی
                      محتویات {box('ناقص')} {box('کامل')} ارزیابی گردید.
                    </>
                  )}
                </p>
                <p>
                  {ov?.defectClearanceParagraph !== undefined ? (
                    renderTemplateText(ov.defectClearanceParagraph, { nameFa: product.nameFa, batchNo: product.batchNo })
                  ) : (
                    <>
                      نواقص بچ رکورد به شماره سری ساخت{' '}
                      <span className="font-mono-num font-bold">{product.batchNo || '..............................'}</span> در
                      تاریخ ........................................... رفع و بایگانی گردید.
                    </>
                  )}
                </p>
              </div>
            </div>

            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10.5px]"
                cellClassName="p-2 h-24 flex flex-col justify-between"
              />
            ) : (
              <div className="grid grid-cols-2 border-t border-black h-24 text-[10.5px]">
                <div className="border-l border-black p-2 flex flex-col justify-between">
                  <div>کارشناس / رئیس رگولاتوری (Regulatory Chief/Expert):</div>
                  <div>تاریخ/ امضاء (Date & Signature):</div>
                </div>
                <div className="p-2 flex flex-col justify-between">
                  <div>مسئول فنی/ مدیر تضمین کیفیت (Qualified Person/QA Manager):</div>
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
