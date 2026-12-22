import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 9. IN-PROCESS ANALYSIS (Form 8-1) */
export function InProcessAnalysisPage({ kit }: { kit: PageKit }) {
  const { product, page, onUpdateProduct, domIdPrefix, pageOverlay, renderEditableText, renderCheckbox } = kit;
  const ov = product.fixedPages?.inProcessAnalysis;
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10.5px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: آزمایشات حین فرآیند'}{' '}
              <span dir="ltr">{ov?.titleEn ?? '(In Process Analysis)'}</span>
            </div>

            <table className="gmp-table text-[10px] text-center">
              <thead>
                <tr className="bg-slate-50 print:bg-transparent font-bold">
                  <th>مرحله عملیات (Operation Stage)</th>
                  <th>نوع آزمایش (Test Type)</th>
                  <th>شماره درخواست (Request No.)</th>
                  <th>نتایج (Results)</th>
                  <th>آزمایش کننده (Analyzer)</th>
                  <th>امضاء (Signature)</th>
                </tr>
              </thead>
              <tbody>
                {product.ipqcTests.map((row) => (
                  <tr key={row.id} className="h-11">
                    <td>
                      {renderEditableText(
                        row.operationStage,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            ipqcTests: prev.ipqcTests.map((r) =>
                              r.id === row.id ? { ...r, operationStage: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.testType,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            ipqcTests: prev.ipqcTests.map((r) =>
                              r.id === row.id ? { ...r, testType: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.requestNo,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            ipqcTests: prev.ipqcTests.map((r) =>
                              r.id === row.id ? { ...r, requestNo: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.results,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            ipqcTests: prev.ipqcTests.map((r) =>
                              r.id === row.id ? { ...r, results: val } : r
                            ),
                          })),
                        'w-full text-center'
                      )}
                    </td>
                    <td>
                      {renderEditableText(
                        row.analyzer,
                        '',
                        (val) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            ipqcTests: prev.ipqcTests.map((r) =>
                              r.id === row.id ? { ...r, analyzer: val } : r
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
                            ipqcTests: prev.ipqcTests.map((r) =>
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

            <div className="grid grid-cols-12 border-t border-black">
              <div className="col-span-9 border-l border-black">
                <div className="border-b border-black p-2 flex items-center justify-between">
                  <span className="font-semibold">{ov?.testResultLabel ?? 'نتیجه آزمایش (Test Result):'}</span>
                  <div className="flex items-center gap-8 pl-8" dir="ltr">
                    {renderCheckbox(
                      product.digitalData.ipqcOverallResult === 'PASS',
                      'Pass',
                      () =>
                        onUpdateProduct((prev) => ({
                          ...prev,
                          digitalData: {
                            ...prev.digitalData,
                            ipqcOverallResult:
                              prev.digitalData.ipqcOverallResult === 'PASS' ? null : 'PASS',
                          },
                        })),
                      'left'
                    )}
                    {renderCheckbox(
                      product.digitalData.ipqcOverallResult === 'REJECT',
                      'Reject',
                      () =>
                        onUpdateProduct((prev) => ({
                          ...prev,
                          digitalData: {
                            ...prev.digitalData,
                            ipqcOverallResult:
                              prev.digitalData.ipqcOverallResult === 'REJECT' ? null : 'REJECT',
                          },
                        })),
                      'left'
                    )}
                  </div>
                </div>
                <div className="p-2 h-20">{ov?.remarksLabel ?? 'ملاحظات (Remarks):'}</div>
              </div>
              <div className="col-span-3 p-2 flex flex-col items-center justify-start font-semibold">
                <div>{ov?.stampTitleFa ?? 'مهر آزمایشگاه'}</div>
                <div dir="ltr" className="text-[9.5px]">
                  {ov?.stampTitleEn ?? '(Laboratory Stamp)'}
                </div>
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
                  <div>مدیر کنترل کیفیت (QC Manager):</div>
                  <div>تاریخ/ امضاء (Date & Signature):</div>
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
