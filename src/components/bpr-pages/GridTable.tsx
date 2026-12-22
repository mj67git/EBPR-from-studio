import React from 'react';
import type { StepChartGrid, StepChartGridCell } from '../../types/bpr';
import { toPersianDigits } from '../../utils/pagination';
import { richText } from '../../utils/richText';

const GRID_ALIGN = { right: '!text-right', center: '!text-center', left: '!text-left' } as const;

/**
 * A table as laid out in the Word form (StepChartGrid): merged cells, header cells in bold and the
 * column widths of Word, read right to left. Used for the tables inside the manufacturing steps
 * and for the extra forms (فرم ضمیمه).
 */
export function GridTable({
  grid,
  rows = grid.rows,
  className = 'gmp-table table-fixed text-[8.5px]',
  style,
  rowRef,
  rowClassName,
}: {
  grid: StepChartGrid;
  /** The rows to print (a page's share of a long table); all by default */
  rows?: StepChartGridCell[][];
  className?: string;
  style?: React.CSSProperties;
  /** `data-edit-ref` of a printed row (index in `rows`), if any */
  rowRef?: (r: number) => string | undefined;
  /** Height and alignment of a printed row; 6mm by default */
  rowClassName?: (row: StepChartGridCell[]) => string | undefined;
}) {
  return (
    <table className={className} style={style}>
      <colgroup>
        {[...grid.widths].reverse().map((w, i) => (
          <col key={i} style={{ width: `${w}%` }} />
        ))}
      </colgroup>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className={rowClassName?.(row) ?? 'h-[6mm]'} data-edit-ref={rowRef?.(r)}>
            {[...row]
              .sort((x, y) => y.col - x.col)
              .map((cell) => (
                <td
                  key={cell.col}
                  colSpan={cell.span}
                  rowSpan={cell.rowSpan}
                  // «Lit:», «°C» read left to right; Persian labels right to left
                  dir="auto"
                  className={`${
                    cell.head
                      ? cell.text.trim().endsWith(':')
                        ? 'font-bold text-right px-1'
                        : 'font-bold text-center px-0.5'
                      : /^\d{1,2}$/.test(cell.text)
                        ? 'text-center'
                        : 'text-right align-top px-1'
                  } ${cell.align ? GRID_ALIGN[cell.align] : ''}`}
                >
                  {/^\d{1,2}$/.test(cell.text) ? toPersianDigits(cell.text) : richText(cell.text)}
                </td>
              ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
