import { PRIMARY_WEIGHING_CHECKLIST_ITEMS } from '../../data/mockProducts';
import { toPersianDigits } from '../../utils/pagination';
import { richText } from '../../utils/richText';
import { GmpHeader } from '../GmpHeader';
import { CustomSignaturesGrid } from './fixedOverrides';
import type { PageKit } from './pageKit';

/** 4. PRIMARY WEIGHING CHECKLIST (Form 3-1) */
export function PrimaryWeighingPage({ kit }: { kit: PageKit }) {
  const { product, page, onUpdateProduct, domIdPrefix, pageOverlay, renderCheckbox } = kit;
  const ov = product.fixedPages?.primaryWeighing;
  const items = ov?.items
    ? ov.items.map((item, idx) => ({ no: idx + 1, ...item }))
    : PRIMARY_WEIGHING_CHECKLIST_ITEMS;
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10.5px]">
            <div className="border-b border-black p-1.5 font-bold text-[12px]">
              {ov?.titleFa ?? 'عنوان: چک لیست توزین اولیه'}{' '}
              <span className="font-serif text-[11px]" dir="ltr">
                {ov?.titleEn ?? '(Primary Weighing Checklist)'}
              </span>
            </div>

            <div className="grid grid-cols-2 border-b border-black px-1 pt-2.5 pb-1 text-[10px]">
              <div className="flex items-end gap-1 pl-2"><span>تاریخ شروع کار (Start Date):</span><span className="bpr-write-line" /></div>
              <div className="flex items-end gap-1 border-r border-black pr-2"><span>تاریخ پایان کار (End Date):</span><span className="bpr-write-line" /></div>
            </div>
            <div className="grid grid-cols-2 border-b border-black px-1 pt-2.5 pb-1 text-[10px]">
              <div className="flex items-end gap-1 pl-2"><span>ساعت شروع کار (Start Time):</span><span className="bpr-write-line" /></div>
              <div className="flex items-end gap-1 border-r border-black pr-2"><span>ساعت پایان کار (End Time):</span><span className="bpr-write-line" /></div>
            </div>

            <table className="gmp-table text-[10px] text-center">
              <thead>
                <tr className="font-bold bg-slate-50 print:bg-transparent">
                  <th className="w-10">
                    <div>ردیف</div>
                    <div dir="ltr">(No.)</div>
                  </th>
                  <th>چک لیست (Checklist)</th>
                  <th className="w-20">
                    <div>انبار</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (Warehouse)
                    </div>
                  </th>
                  <th className="w-20">
                    <div>تولید</div>
                    <div dir="ltr" className="text-[8.5px]">
                      (Production)
                    </div>
                  </th>
                  <th className="w-20" dir="ltr">
                    IPQC
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const state = product.digitalData.primaryWeighingChecks[item.no] || {};
                  return (
                    <tr key={item.no} className="leading-snug">
                      <td className="font-semibold">{toPersianDigits(item.no)}</td>
                      <td className="text-right pr-2 py-1">{richText(item.text)}</td>
                      <td>
                        <div className="flex flex-col items-center gap-0.5">
                          {renderCheckbox(state.warehouse === 'YES', 'بلی', () =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: {
                                ...prev.digitalData,
                                primaryWeighingChecks: {
                                  ...prev.digitalData.primaryWeighingChecks,
                                  [item.no]: {
                                    ...state,
                                    warehouse: state.warehouse === 'YES' ? null : 'YES',
                                  },
                                },
                              },
                            }))
                          )}
                          {renderCheckbox(state.warehouse === 'NO', 'خیر', () =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: {
                                ...prev.digitalData,
                                primaryWeighingChecks: {
                                  ...prev.digitalData.primaryWeighingChecks,
                                  [item.no]: {
                                    ...state,
                                    warehouse: state.warehouse === 'NO' ? null : 'NO',
                                  },
                                },
                              },
                            }))
                          )}
                        </div>
                      </td>
                      <td>
                        {item.hasProductionCheck ? (
                          <div className="flex flex-col items-center gap-0.5">
                            {renderCheckbox(state.production === 'YES', 'بلی', () =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                digitalData: {
                                  ...prev.digitalData,
                                  primaryWeighingChecks: {
                                    ...prev.digitalData.primaryWeighingChecks,
                                    [item.no]: {
                                      ...state,
                                      production: state.production === 'YES' ? null : 'YES',
                                    },
                                  },
                                },
                              }))
                            )}
                            {renderCheckbox(state.production === 'NO', 'خیر', () =>
                              onUpdateProduct((prev) => ({
                                ...prev,
                                digitalData: {
                                  ...prev.digitalData,
                                  primaryWeighingChecks: {
                                    ...prev.digitalData.primaryWeighingChecks,
                                    [item.no]: {
                                      ...state,
                                      production: state.production === 'NO' ? null : 'NO',
                                    },
                                  },
                                },
                              }))
                            )}
                          </div>
                        ) : (
                          <span>-</span>
                        )}
                      </td>
                      <td>
                        <div className="flex flex-col items-center gap-0.5">
                          {renderCheckbox(state.ipqc === 'YES', 'بلی', () =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: {
                                ...prev.digitalData,
                                primaryWeighingChecks: {
                                  ...prev.digitalData.primaryWeighingChecks,
                                  [item.no]: {
                                    ...state,
                                    ipqc: state.ipqc === 'YES' ? null : 'YES',
                                  },
                                },
                              },
                            }))
                          )}
                          {renderCheckbox(state.ipqc === 'NO', 'خیر', () =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              digitalData: {
                                ...prev.digitalData,
                                primaryWeighingChecks: {
                                  ...prev.digitalData.primaryWeighingChecks,
                                  [item.no]: {
                                    ...state,
                                    ipqc: state.ipqc === 'NO' ? null : 'NO',
                                  },
                                },
                              },
                            }))
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="border-t border-black p-1.5 text-[10px]">
              {ov?.remarksLabel ?? 'توضیحات (Remarks):'}
            </div>

            {ov?.signatures ? (
              <CustomSignaturesGrid
                signatures={ov.signatures}
                wrapperClassName="border-t border-black text-[10px]"
                cellClassName="p-2 h-16 flex flex-col justify-between"
              />
            ) : (
              <div className="border-t border-black grid grid-cols-3 text-[10px]">
                <div className="border-l border-black p-2 h-16 flex flex-col justify-between">
                  <div>نام نماینده انبار (Warehouse Representative Name):</div>
                  <div>تاریخ و امضاء (Date & Signature):</div>
                </div>
                <div className="border-l border-black p-2 h-16 flex flex-col justify-between">
                  <div>نام نماینده تولید (Production Representative Name):</div>
                  <div>تاریخ و امضاء (Date & Signature):</div>
                </div>
                <div className="p-2 h-16 flex flex-col justify-between">
                  <div>نام نماینده IPQC (IPQC Representative Name):</div>
                  <div>تاریخ و امضاء (Date & Signature):</div>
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
