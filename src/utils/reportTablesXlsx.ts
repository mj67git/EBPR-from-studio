/**
 * Excel file of a chart report: a sheet of the headline figures, then one sheet per chart with the
 * same table the chart's table view shows.
 */
import type { XlsxCell, XlsxWorkbook } from './xlsx';

export interface ReportTable {
  /** Sheet name (short) and the chart's title */
  name: string;
  title: string;
  headers: string[];
  rows: Array<Array<string | number | null>>;
}

export function reportTablesWorkbook({
  title,
  subtitle,
  figures,
  tables,
}: {
  title: string;
  subtitle: string;
  figures: Array<{ label: string; value: string; note?: string }>;
  tables: ReportTable[];
}): XlsxWorkbook {
  return {
    title,
    sheets: [
      {
        name: 'شاخص‌ها',
        title,
        subtitle,
        tables: [
          {
            columns: [
              { header: 'شاخص', width: 30, style: 'label' },
              { header: 'مقدار', width: 14 },
              { header: 'توضیح', width: 60, style: 'wrap' },
            ],
            rows: figures.map((f): XlsxCell[] => [f.label, f.value, f.note ?? '']),
          },
        ],
      },
      ...tables.map((t) => ({
        name: t.name,
        title: t.title,
        subtitle,
        tables: [
          {
            columns: t.headers.map((h, i) => (i === 0 ? { header: h, width: 28 } : { header: h, width: Math.max(12, h.length + 2), style: 'number' as const })),
            rows: t.rows.map((r) => r.map((c): XlsxCell => (c === null ? '—' : c))),
          },
        ],
      })),
    ],
  };
}
