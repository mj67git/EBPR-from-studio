import { effectiveFormCodeOf } from '../../domain/fixedPages';
import { toPersianDigits } from '../../utils/pagination';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 2. REQUEST FORM & DYNAMIC TABLE OF CONTENTS (Page 2) */
export function RequestAndTocPage({ kit }: { kit: PageKit }) {
  const { product, page, tocEntries, onUpdateProduct, onJumpToPage, domIdPrefix, pageOverlay, renderEditableText, renderCheckbox } = kit;
  const ov = product.fixedPages?.requestAndToc;
  const analysisRows = ov?.analysisDocs
    ? ov.analysisDocs.map((title, idx) => ({
        code: `${toPersianDigits(idx + 1)}-۲`,
        key: `2-${idx + 1}`,
        title,
      }))
    : [
        { code: '۱-۲', key: '2-1', title: 'آزمایش های حین فرآیند تولید' },
        { code: '۲-۲', key: '2-2', title: 'نتایج آنالیز های فیزیکی و شیمیایی' },
        { code: '۳-۲', key: '2-3', title: 'نتایج آنالیز میکروبی' },
      ];
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          {/* Top Box: BPR Request Form (TEM-QA-SOP-022/F.01.00) */}
          <div className="border border-black text-[11px] mb-1">
            <div className="p-2.5 space-y-2">
              <div className="grid grid-cols-12 items-center">
                <div className="col-span-3 font-bold text-right">نام بچ رکورد:</div>
                <div className="col-span-9 text-center font-bold text-[12px]">{product.nameFa}</div>
              </div>
              <div className="grid grid-cols-12 items-center">
                <div className="col-span-3 font-bold text-right">شماره بچ / سری ساخت:</div>
                <div className="col-span-9 text-center font-mono-num font-bold text-[12px]" dir="ltr">
                  {product.batchNo}
                </div>
              </div>
              <div className="grid grid-cols-12 items-center">
                <div className="col-span-3 font-bold text-right">نوع محصول:</div>
                <div className="col-span-9 flex items-center justify-center gap-12">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <span>اصلی</span>
                    <span className="inline-block w-3 h-3 border border-black bg-black">
                      {product.isMainProduct ? '' : ''}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <span>حدواسط</span>
                    <span
                      className={`inline-block w-3 h-3 border border-black ${
                        !product.isMainProduct ? 'bg-black' : 'bg-white'
                      }`}
                    />
                  </span>
                </div>
              </div>
              <div className="pt-1 pb-2">
                <span className="font-bold">توضیحات: </span>
                {renderEditableText(
                  product.requestRemarks || ov?.defaultRemarks || '',
                  'توضیحات درخواست بچ...',
                  (val) =>
                    onUpdateProduct((prev) => ({
                      ...prev,
                      requestRemarks: val,
                    })),
                  'w-96'
                )}
              </div>
            </div>

            <div className="border-t border-black grid grid-cols-3 p-2 text-[11px]">
              <div>
                <span className="font-bold">{ov?.requesterLabel ? `${ov.requesterLabel} ` : 'درخواست کننده: '}</span>
                <span>{product.requesterName}</span>
              </div>
              <div className="text-center">
                <span className="font-bold">سمت : </span>
                <span>{product.requesterRole}</span>
              </div>
              <div className="text-left pl-4">تاریخ/ امضاء</div>
            </div>

            <div className="border-t border-black grid grid-cols-3 p-2 text-[11px]">
              <div>
                <span className="font-bold">{ov?.approverLabel ? `${ov.approverLabel} ` : 'تایید کننده: '}</span>
                <span>{product.approverName}</span>
              </div>
              <div className="text-center">
                <span className="font-bold">سمت : </span>
                <span>{product.approverRole}</span>
              </div>
              <div className="text-left pl-4">تاریخ/ امضاء</div>
            </div>
          </div>

          <div className="text-left text-[10px] font-serif mb-1.5" dir="ltr">
            {effectiveFormCodeOf(product, 'REQUEST')}
          </div>

          {/* Bottom Box: Production & Laboratory Documents Checklist (TOC) */}
          <div className="border border-black text-[11px]">
            <div className="border-b border-black p-1.5 text-right font-bold text-[12px] bg-slate-50 print:bg-transparent">
              {ov?.checklistTitleFa ?? 'عنوان: چک لیست مدارک تولید و آزمایشگاه'}{' '}
              <span className="text-[11px] font-serif" dir="ltr">
                {ov?.checklistTitleEn ?? '(Production & Laboratory Documents Checklist)'}
              </span>
            </div>

            <table className="gmp-table text-[10.5px] text-center">
              <thead>
                <tr className="bg-zinc-200/80 print:bg-zinc-200 font-bold">
                  <th className="w-14">
                    <div>ردیف</div>
                    <div dir="ltr" className="text-[9.5px]">
                      (No.)
                    </div>
                  </th>
                  <th>
                    <div>نام مدرک</div>
                    <div dir="ltr" className="text-[9.5px]">
                      (Document Name)
                    </div>
                  </th>
                  <th className="w-40">
                    <div>وضعیت</div>
                    <div dir="ltr" className="text-[9.5px]">
                      (Status)
                    </div>
                  </th>
                  <th className="w-24">
                    <div>شماره صفحه</div>
                    <div dir="ltr" className="text-[9.5px]">
                      (Page)
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* Section 1 Header */}
                <tr className="font-bold bg-slate-50/70 print:bg-transparent">
                  <td>۱</td>
                  <td colSpan={3} className="text-center">
                    {ov?.section1TitleFa ?? 'مدارک تولید'}{' '}
                    <span dir="ltr">{ov?.section1TitleEn ?? '(Production Documents)'}</span>
                  </td>
                </tr>

                {/* Dynamic TOC Rows 1-1 through 12-1 */}
                {tocEntries.map((entry) => {
                  const isChecked = Boolean(product.digitalData.tocStatus[entry.codeEn]);
                  const isMultiPage = entry.pageCount > 1;
                  return (
                    <tr
                      key={entry.codeEn}
                      onClick={() => onJumpToPage && onJumpToPage(entry.startPage)}
                      className="hover:bg-blue-50/60 print:hover:bg-transparent cursor-pointer transition-colors"
                      title={`پرش به صفحه ${toPersianDigits(entry.startPage)} (${entry.titleFa})`}
                    >
                      <td className="font-semibold">{entry.code}</td>
                      <td className="text-right pr-2 font-medium">
                        <span>{entry.titleFa}</span>
                        {isMultiPage && (
                          <span className="no-print mr-2 text-[9.5px] text-blue-700 font-semibold">
                            ({toPersianDigits(entry.pageCount)} صفحه: {toPersianDigits(entry.startPage)} تا{' '}
                            {toPersianDigits(entry.endPage)})
                          </span>
                        )}
                      </td>
                      <td
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        {renderCheckbox(
                          isChecked,
                          'موجود است',
                          () =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: {
                                ...prev.digitalData,
                                tocStatus: {
                                  ...prev.digitalData.tocStatus,
                                  [entry.codeEn]: !isChecked,
                                },
                              },
                            })),
                          'left'
                        )}
                      </td>
                      <td className="font-bold text-[11.5px] text-blue-950 print:text-black">
                        {toPersianDigits(entry.startPage)}
                      </td>
                    </tr>
                  );
                })}

                {/* Section 2 Header: Analysis Documents */}
                <tr className="font-bold bg-slate-50/70 print:bg-transparent">
                  <td>۲</td>
                  <td colSpan={3} className="text-center">
                    {ov?.section2TitleFa ?? 'مدارک آنالیز'}{' '}
                    <span dir="ltr">{ov?.section2TitleEn ?? '(Analysis Documents)'}</span>
                  </td>
                </tr>
                {analysisRows.map((item) => {
                  const isChecked = Boolean(product.digitalData.tocStatus[item.key]);
                  return (
                    <tr key={item.key}>
                      <td className="font-semibold">{item.code}</td>
                      <td className="text-right pr-2 font-medium">{item.title}</td>
                      <td colSpan={2}>
                        {renderCheckbox(
                          isChecked,
                          'موجود است',
                          () =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: {
                                ...prev.digitalData,
                                tocStatus: {
                                  ...prev.digitalData.tocStatus,
                                  [item.key]: !isChecked,
                                },
                              },
                            })),
                          'left'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Sign-Off Footer for TOC */}
            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10.5px]"
                cellClassName="p-2 h-16 flex flex-col justify-between"
              />
            ) : (
              <div className="grid grid-cols-2 border-t border-black text-[10.5px]">
                <div className="border-l border-black p-2 h-16 flex flex-col justify-between">
                  <div className="font-semibold">
                    رئیس رگولاتوری <span dir="ltr">(Regulatory Chief)</span>:
                  </div>
                  <div>
                    تاریخ و امضا <span dir="ltr">(Date & Signature)</span>:
                  </div>
                </div>
                <div className="p-2 h-16 flex flex-col justify-between">
                  <div className="font-semibold">
                    مدیر کنترل کیفیت <span dir="ltr">(QC Manager)</span>:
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
          {effectiveFormCodeOf(product, 'CHECKLIST')}
        </div>
      </div>
    </div>
  );
}
