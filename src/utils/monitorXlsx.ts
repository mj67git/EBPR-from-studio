/**
 * Excel file of the monitoring page: how many batches are in each stage (and how many overdue),
 * and the batches shown, with their stage, days in it and retention dates.
 */
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { MONITOR_STAGE_FA, MonitorRow, MonitorStage } from '../domain/monitoring';
import type { XlsxCell, XlsxWorkbook } from './xlsx';

export function monitorWorkbook({ all, shown, scope, todayFa }: { all: MonitorRow[]; shown: MonitorRow[]; scope: string; todayFa: string }): XlsxWorkbook {
  const title = 'پایش و نگهداری بچ‌رکوردها';
  const subtitle = `${scope}، وضعیت ${todayFa}`;
  const stages = Object.keys(MONITOR_STAGE_FA) as MonitorStage[];
  return {
    title,
    sheets: [
      {
        name: 'خلاصه',
        title,
        subtitle,
        tables: [
          {
            columns: [
              { header: 'مرحله', width: 30, style: 'label' },
              { header: 'تعداد بچ', width: 12, style: 'number' },
              { header: 'بیش از حد هشدار', width: 16, style: 'number' },
            ],
            rows: stages.map((st): XlsxCell[] => {
              const inStage = all.filter((r) => r.stage === st);
              const late = inStage.filter((r) => r.overdue).length;
              return [MONITOR_STAGE_FA[st], inStage.length, late ? { v: late, s: 'warn' } : 0];
            }),
          },
        ],
      },
      {
        name: 'بچ‌ها',
        title,
        subtitle: `${subtitle}، ${shown.length} بچ`,
        tables: [
          {
            columns: [
              { header: 'شماره بچ', width: 16 },
              { header: 'محصول', width: 30, style: 'wrap' },
              { header: 'خط تولید', width: 14 },
              { header: 'مرحله', width: 22 },
              { header: 'روز در مرحله', width: 12, style: 'number' },
              { header: 'تاریخ صدور', width: 12 },
              { header: 'تاریخ برگشت', width: 12 },
              { header: 'تاریخ بایگانی', width: 12 },
              { header: 'تاریخ انقضا', width: 12 },
              { header: 'سررسید امحا', width: 12 },
            ],
            rows: shown.map(({ batch: b, stage, days, overdue, destructionDueFa }): XlsxCell[] => [
              b.batchNo,
              b.nameFa,
              PRODUCTION_UNITS.find((u) => u.id === b.unitId)?.nameFa ?? b.unitId,
              stage === 'DESTRUCTION_DUE' ? { v: MONITOR_STAGE_FA[stage], s: 'warn' } : MONITOR_STAGE_FA[stage],
              days === null ? null : overdue ? { v: days, s: 'warn' } : days,
              b.issueDateFa || '',
              b.returnDateFa || '',
              b.archiveDateFa || '',
              b.expiryDateFa || '',
              b.destruction ? `امحا: ${b.destruction.dateFa}` : (destructionDueFa ?? ''),
            ]),
          },
        ],
      },
    ],
  };
}
