import React from 'react';
import { ManufacturingStep } from '../../types/bpr';
import { toPersianDigits } from '../../utils/pagination';
import { richText } from '../../utils/richText';
import { parseResultPrompt } from '../../utils/resultPrompt';
import { parameterLines, resolveDescription } from '../../domain/recipe';
import { GmpHeader } from '../GmpHeader';
import { GridTable } from './GridTable';
import type { PageKit } from './pageKit';
import { effectiveStepColumnWidths, leafStepColumnWidths } from '../../domain/stepColumns';

/** Alignment set on a cell of a step table in the editor, over the printed default */

/**
 * A target written as «label = value» with a number or Latin unit after «=» («آب_{RO} = 15 lit»):
 * printed left to right like the results column, so a Persian label does not reverse it.
 */
const isLabelledValue = (text: string) => /^[^=]{1,40}=\s*\S*[0-9A-Za-z]/.test(text.trim());

/**
 * Lines between the parameters of one step, in the results and final adjustment columns: light
 * and dashed, so the solid lines keep marking the steps (gmp-table in index.css)
 */
const paramEdges = (subIdx: number, count: number) =>
  `${subIdx > 0 ? 'bpr-param-next' : ''} ${subIdx < count - 1 ? 'bpr-param-more' : ''}`;

/** 6. MANUFACTURING STEPS (Form 5-1 - Multi-Page Dynamic Chunking) */
export function ManufacturingStepsPage({ kit }: { kit: PageKit }) {
  const { product, page, digitalMode, onUpdateProduct, domIdPrefix, pageOverlay, renderEditableText } = kit;
  const chunk = page.stepsChunk;
  const steps: ManufacturingStep[] = chunk?.steps || [];
  const customWidths = effectiveStepColumnWidths(product.stepColumnWidths, page.chunkIndex);
  const leafWidths = customWidths ? leafStepColumnWidths(customWidths) : undefined;

  // Compute vertical rowSpan for consecutive steps sharing the same equipmentGroupKey on this page
  const equipmentRowSpans: number[] = new Array(steps.length).fill(1);
  const equipmentHidden: boolean[] = new Array(steps.length).fill(false);

  for (let i = 0; i < steps.length; i++) {
    if (equipmentHidden[i] || steps[i].remarksRow) continue;
    const key = steps[i].equipmentGroupKey;
    const subRowsCountI = Math.max(1, steps[i].measurements?.length || 1);
    let totalSpan = subRowsCountI;

    if (key) {
      for (let j = i + 1; j < steps.length; j++) {
        // A section heading row or the notes row in between ends the merged equipment cell
        if (steps[j].equipmentGroupKey === key && !steps[j].sectionTitleFa && !steps[j].remarksRow) {
          totalSpan += Math.max(1, steps[j].measurements?.length || 1);
          equipmentHidden[j] = true;
        } else {
          break;
        }
      }
    }
    equipmentRowSpans[i] = totalSpan;
  }

  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <GmpHeader product={product} page={page} />

          <div className="border border-black text-[10.5px] flex-1 flex flex-col justify-between">
            <div>
              {/* Optional Top Sign-Off Box (as on Page 10 of Codeine Synthesis) */}
              {chunk?.includeTopSignOff && (
                <div className="grid grid-cols-2 border-b border-black text-[10.5px] h-16">
                  <div className="border-l border-black p-2 flex flex-col justify-between">
                    <div className="font-semibold">
                      کارشناس/ رئیس تولید <span dir="ltr">(Production Expert/ Chief)</span>
                    </div>
                    <div>
                      تاریخ/ امضاء <span dir="ltr">(Date & Signature)</span>
                    </div>
                  </div>
                  <div className="p-2 flex flex-col justify-between">
                    <div className="font-semibold">
                      مدیر تولید <span dir="ltr">(Production Manager)</span>:
                    </div>
                    <div>
                      تاریخ/ امضاء <span dir="ltr">(Date & Signature)</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Optional Process Section Banner (e.g. First / Second Purification Method) */}
              {chunk?.sectionTitleFa && (
                <div className="border-b border-black py-1.5 px-2 text-center bg-slate-50/70 print:bg-transparent">
                  <div className="font-bold text-[12px]">{chunk.sectionTitleFa}</div>
                  {chunk.sectionTitleEn && (
                    <div className="font-bold font-serif text-[11px]" dir="ltr">
                      {chunk.sectionTitleEn}
                    </div>
                  )}
                </div>
              )}

              <table className={leafWidths ? 'gmp-table table-fixed text-[10px] text-center' : 'gmp-table text-[10px] text-center'}>
                {leafWidths && (
                  <colgroup>
                    {leafWidths.map((w, i) => (
                      <col key={i} style={{ width: `${w}%` }} />
                    ))}
                  </colgroup>
                )}
                <thead>
                  <tr className="bg-slate-50 print:bg-transparent font-bold">
                    <th rowSpan={2} className={leafWidths ? undefined : 'w-20'}>
                      <div>نام تجهیزات</div>
                      <div dir="ltr" className="text-[9px] font-serif">
                        (Equipment)
                      </div>
                    </th>
                    <th colSpan={2} className={leafWidths ? undefined : 'w-24'}>
                      <div>تاریخ</div>
                      <div dir="ltr" className="text-[9px] font-serif">
                        (Date)
                      </div>
                    </th>
                    <th rowSpan={2}>
                      <div>شرح عملیات</div>
                      <div dir="ltr" className="text-[9px] font-serif">
                        (Operation Description)
                      </div>
                    </th>
                    <th colSpan={2} className={leafWidths ? undefined : 'w-48'}>
                      <div>اندازه گیری و کنترل</div>
                      <div dir="ltr" className="text-[9px] font-serif">
                        (Measurement & Control)
                      </div>
                    </th>
                    <th rowSpan={2} className={leafWidths ? undefined : 'w-28'}>
                      <div>نام و امضاء اپراتور</div>
                      <div dir="ltr" className="text-[8.5px] font-serif">
                        (Operator&apos;s Name & Signature)
                      </div>
                    </th>
                  </tr>
                  <tr className="bg-slate-50 print:bg-transparent font-bold">
                    <th className={leafWidths ? undefined : 'w-12'}>
                      <div>زمان شروع</div>
                      <div dir="ltr" className="text-[8px] font-serif">
                        (Start Time)
                      </div>
                    </th>
                    <th className={leafWidths ? undefined : 'w-12'}>
                      <div>زمان پایان</div>
                      <div dir="ltr" className="text-[8px] font-serif">
                        (End Time)
                      </div>
                    </th>
                    <th className={leafWidths ? undefined : 'w-28'}>
                      <div>ثبت نتایج</div>
                      <div dir="ltr" className="text-[8.5px] font-serif">
                        (Results Record)
                      </div>
                    </th>
                    <th className={leafWidths ? undefined : 'w-22'}>
                      <div>تنظیم نهایی</div>
                      <div dir="ltr" className="text-[8.5px] font-serif">
                        (Final Adjustment)
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {steps.map((step, stepIdx) => [
                    // A section starting under other steps of the page: its heading as a row, kept with its first step
                    stepIdx > 0 && step.sectionTitleFa ? (
                      <tr key={`${step.id}-section`} data-edit-ref={`step:${step.id}`}>
                        <td colSpan={7} className="py-1.5 px-2 text-center bg-slate-50/70 print:bg-transparent">
                          <div className="font-bold text-[12px]">{step.sectionTitleFa}</div>
                          {step.sectionTitleEn && (
                            <div className="font-bold font-serif text-[11px]" dir="ltr">
                              {step.sectionTitleEn}
                            </div>
                          )}
                        </td>
                      </tr>
                    ) : null,
                    ((): React.ReactNode => {
                    const subRows =
                      step.measurements && step.measurements.length > 0
                        ? step.measurements
                        : [{ id: `${step.id}-default`, resultPrompt: '-', finalAdjustment: '-' }];
                    const stepSpan = subRows.length;

                    // The notes row of the table («توضیحات Remarks:»): one row across it, room to write
                    if (step.remarksRow) {
                      return (
                        <tr key={step.id} data-edit-ref={`step:${step.id}`}>
                          <td colSpan={7} className="h-12 px-2 py-1.5 text-right align-top font-semibold">
                            {richText(step.operationDescription)}
                          </td>
                        </tr>
                      );
                    }

                    // A blank control chart printed across the operation and measurement columns
                    if (step.chart) {
                      const chart = step.chart;
                      return (
                        <tr key={step.id} className="leading-snug" data-edit-ref={`step:${step.id}`}>
                          {!equipmentHidden[stepIdx] && !chart.grid?.fullWidth && (
                            <td rowSpan={equipmentRowSpans[stepIdx]} className="font-semibold text-[10px] px-1 align-middle">
                              <div>{step.equipmentName}</div>
                              <div className="flex mt-2 mb-1 mx-1">
                                <span className="bpr-write-line" />
                              </div>
                            </td>
                          )}
                          {chart.grid ? (
                            // The chart as in the Word form, operator signature cells included, flush with this table;
                            // a full-width grid also covers the equipment column (its row labels)
                            <td colSpan={chart.grid.fullWidth ? 7 : 6} className="p-0 align-top">
                              <GridTable grid={chart.grid} style={{ margin: -1, width: 'calc(100% + 2px)' }} />
                            </td>
                          ) : (
                          <td colSpan={6} className="p-1.5 text-[9.5px]">
                            <div className="font-bold text-[10.5px] text-center mb-1">{richText(chart.title)}</div>
                            {chart.notesBefore.length > 0 && (
                              <div className="flex flex-wrap justify-between gap-x-6 mb-1 text-right">
                                {chart.notesBefore.map((note, i) => (
                                  <span key={i} className="min-w-[35%]">
                                    {richText(note)}
                                  </span>
                                ))}
                              </div>
                            )}
                            <table className="gmp-table text-[8.5px] text-center">
                              <thead>
                                {(() => {
                                  // «دما (Temp) — تنظیم شده (S.V)»: a group title over its sub-columns, as in the Word form
                                  const parts = chart.columns.map((c) => c.split(' — '));
                                  const grouped = parts.some((p) => p.length > 1);
                                  const groups: Array<{ title: string; span: number; sub: boolean }> = [];
                                  for (const p of parts) {
                                    const last = groups[groups.length - 1];
                                    if (p.length > 1 && last?.sub && last.title === p[0]) last.span++;
                                    else groups.push({ title: p[0], span: 1, sub: p.length > 1 });
                                  }
                                  return (
                                    <>
                                      <tr className="font-bold">
                                        {groups.map((g, i) => (
                                          <th key={i} colSpan={g.span} rowSpan={grouped && !g.sub ? 2 : 1} className="px-0.5">
                                            {richText(g.title)}
                                          </th>
                                        ))}
                                      </tr>
                                      {grouped && (
                                        <tr className="font-bold">
                                          {parts
                                            .filter((p) => p.length > 1)
                                            .map((p, i) => (
                                              <th key={i} className="px-0.5">
                                                {richText(p.slice(1).join(' — '))}
                                              </th>
                                            ))}
                                        </tr>
                                      )}
                                    </>
                                  );
                                })()}
                              </thead>
                              <tbody>
                                {Array.from({ length: chart.rows }, (_, r) => (
                                  <tr key={r} className="h-5">
                                    {chart.columns.map((c, i) => {
                                      const written = chart.cellTexts?.find((t) => t.row === r && t.column === i)?.text;
                                      return (
                                        <td key={i} className={written ? 'text-right px-1' : undefined}>
                                          {written ? richText(written) : /^ردیف|\(No\.\)/.test(c) ? toPersianDigits(r + 1) : ''}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            {chart.notesAfter.map((note, i) => (
                              <div key={i} className="text-right mt-1 h-5">
                                {richText(note)}
                              </div>
                            ))}
                          </td>
                          )}
                        </tr>
                      );
                    }

                    return subRows.map((sub, subIdx) => (
                      <tr key={sub.id} className="leading-snug" data-edit-ref={`step:${step.id}`}>
                        {/* Equipment Cell (merged across consecutive steps sharing equipmentGroupKey) */}
                        {subIdx === 0 && !equipmentHidden[stepIdx] && (
                          <td
                            rowSpan={equipmentRowSpans[stepIdx]}
                            className="font-semibold text-[10px] px-1 align-middle"
                          >
                            <div>{step.equipmentName}</div>
                            {!digitalMode && (
                              <div className="flex mt-2 mb-1 mx-1">
                                <span className="bpr-write-line" />
                              </div>
                            )}
                            {digitalMode && (
                              <input
                                type="text"
                                value={step.equipmentNoValue || ''}
                                placeholder="شماره..."
                                onChange={(e) =>
                                  onUpdateProduct((prev) => ({
                                    ...prev,
                                    manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                      s.id === step.id
                                        ? { ...s, equipmentNoValue: e.target.value }
                                        : s
                                    ),
                                  }))
                                }
                                className="mt-1 w-full text-center text-[9.5px] bg-blue-50/70 rounded border border-blue-200 px-1 py-0.5 print:border-none print:bg-transparent"
                              />
                            )}
                          </td>
                        )}

                        {/* Date / Start Time / End Time */}
                        {subIdx === 0 && (
                          <>
                            <td rowSpan={stepSpan} className="p-0 align-top">
                              <div className="border-b border-black py-0.5 text-[9px] font-mono-num" dir="ltr">
                                {digitalMode ? (
                                  <input
                                    type="text"
                                    value={step.startDate || ''}
                                    placeholder="  /  /  "
                                    onChange={(e) =>
                                      onUpdateProduct((prev) => ({
                                        ...prev,
                                        manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                          s.id === step.id ? { ...s, startDate: e.target.value } : s
                                        ),
                                      }))
                                    }
                                    className="w-full text-center bg-transparent outline-none"
                                  />
                                ) : (
                                  step.startDate || '  /  /  '
                                )}
                              </div>
                              <div className="py-1 text-[9.5px] font-mono-num">
                                {renderEditableText(
                                  step.startTime,
                                  '00:00',
                                  (val) =>
                                    onUpdateProduct((prev) => ({
                                      ...prev,
                                      manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                        s.id === step.id ? { ...s, startTime: val } : s
                                      ),
                                    })),
                                  'w-full text-center'
                                )}
                              </div>
                            </td>
                            <td rowSpan={stepSpan} className="p-0 align-top">
                              <div className="border-b border-black py-0.5 text-[9px] text-transparent select-none">
                                /
                              </div>
                              <div className="py-1 text-[9.5px] font-mono-num">
                                {renderEditableText(
                                  step.endTime,
                                  '00:00',
                                  (val) =>
                                    onUpdateProduct((prev) => ({
                                      ...prev,
                                      manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                        s.id === step.id ? { ...s, endTime: val } : s
                                      ),
                                    })),
                                  'w-full text-center'
                                )}
                              </div>
                            </td>
                          </>
                        )}

                        {/* Operation Description */}
                        {subIdx === 0 && (
                          <td
                            rowSpan={stepSpan}
                            className="text-justify [text-align-last:right] px-2 py-1.5 font-medium text-[10.5px] leading-relaxed"
                          >
                            {step.critical && <span className="bpr-critical-mark">◆ مرحله بحرانی </span>}
                            {richText(resolveDescription(step))}
                          </td>
                        )}

                        {/* Measurement: Results Record — label, blank for the hand-written value, unit */}
                        <td className={`px-1.5 py-1 h-[6mm] align-bottom font-mono-num text-[9.5px] ${paramEdges(subIdx, stepSpan)}`} dir="ltr">
                          {(() => {
                            const prompt = parseResultPrompt(sub.resultPrompt);
                            if (!prompt) return <span>{richText(sub.resultPrompt)}</span>;
                            return (
                              // Blank and unit stay together; under a long label they move to the next line, inside the cell
                              <div className="flex flex-wrap items-end gap-x-1 text-left">
                                <span className="min-w-0 break-words">{richText(prompt.label)}</span>
                                {/* A set blank length (resultLineMm) keeps blank and unit as short as chosen, so a long label and its unit fit one line */}
                                <span className={`flex items-end gap-1 ${sub.resultLineMm ? '' : 'flex-1 min-w-[12mm]'}`}>
                                {digitalMode ? (
                                  <input
                                    type="text"
                                    value={sub.resultValue || ''}
                                    placeholder="مقدار"
                                    onChange={(e) =>
                                      onUpdateProduct((prev) => ({
                                        ...prev,
                                        manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                          s.id === step.id
                                            ? {
                                                ...s,
                                                measurements: s.measurements.map((m) =>
                                                  m.id === sub.id ? { ...m, resultValue: e.target.value } : m
                                                ),
                                              }
                                            : s
                                        ),
                                      }))
                                    }
                                    className="min-w-0 flex-1 bg-blue-50/80 border border-blue-200 rounded px-1 text-center text-blue-950 font-bold print:border-none print:bg-transparent"
                                  />
                                ) : sub.noResultLine ? null : (
                                  <span
                                    className="bpr-write-line bpr-write-line-compact min-w-[6mm]!"
                                    style={sub.resultLineMm ? { flex: 'none', width: `${sub.resultLineMm}mm`, minWidth: 0 } : undefined}
                                  />
                                )}
                                {prompt.unit && <span className="shrink-0">{richText(prompt.unit)}</span>}
                                </span>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Measurement: Final Adjustment */}
                        {/* Target value and unit on one line; dir="auto" keeps Persian entries
                            (e.g. «کاغذ فیلتر= ۱۰۰ عدد») right-to-left and Latin ones left-to-right */}
                        <td
                          className={`px-1.5 py-1 font-mono-num text-[9.5px] font-semibold ${leafWidths ? 'break-words' : 'whitespace-nowrap'} ${paramEdges(subIdx, stepSpan)}`}
                          dir={sub.parameter || isLabelledValue(sub.finalAdjustment) ? 'ltr' : 'auto'}
                        >
                          {sub.parameter?.critical && <span className="bpr-cpp-badge">CPP</span>}
                          {sub.parameter
                            ? parameterLines(sub.parameter).map((line, i) => (
                                <span key={i} className={i === 0 ? '' : 'block text-[8.5px] font-normal'}>
                                  {richText(line)}
                                </span>
                              ))
                            : richText(sub.finalAdjustment.replace(/\s+/g, ' ').trim(), { ltr: isLabelledValue(sub.finalAdjustment) })}
                        </td>

                        {/* Operator Signature */}
                        {subIdx === 0 && (
                          <td rowSpan={stepSpan} className="px-1">
                            {step.critical && !digitalMode ? (
                              // Critical step: performed by one operator, checked by a second person
                              <div className="flex flex-col gap-2 text-[8.5px] text-right py-0.5">
                                <div className="flex items-end gap-1">
                                  <span>انجام:</span>
                                  <span className="bpr-write-line" />
                                </div>
                                <div className="flex items-end gap-1">
                                  <span>تأیید:</span>
                                  <span className="bpr-write-line" />
                                </div>
                              </div>
                            ) : renderEditableText(
                              step.operatorSignature,
                              'امضاء...',
                              (val) =>
                                onUpdateProduct((prev) => ({
                                  ...prev,
                                  manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                    s.id === step.id ? { ...s, operatorSignature: val } : s
                                  ),
                                })),
                              'w-full text-center text-[9.5px]'
                            )}
                          </td>
                        )}
                      </tr>
                    ));
                  })(),
                  ])}
                </tbody>
              </table>
            </div>

            {/* Mandatory Repeating Sign-Off Box at the bottom of EVERY Manufacturing Steps Page */}
            <div className="grid grid-cols-2 border-t border-black text-[10.5px] h-20">
              <div className="border-l border-black p-2 flex flex-col justify-between">
                <div className="font-semibold">
                  کارشناس/ رئیس تولید <span dir="ltr">(Production Expert/ Chief)</span>
                </div>
                <div>
                  تاریخ/ امضاء <span dir="ltr">(Date & Signature)</span>
                </div>
              </div>
              <div className="p-2 flex flex-col justify-between">
                <div className="font-semibold">
                  مدیر تولید <span dir="ltr">(Production Manager)</span>:
                </div>
                <div>
                  تاریخ/ امضاء <span dir="ltr">(Date & Signature)</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="text-left text-[10px] font-serif mt-1" dir="ltr">
          {page.formCode}
        </div>
      </div>
    </div>
  );
}
