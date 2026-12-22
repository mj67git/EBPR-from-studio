import { GmpHeader } from '../GmpHeader';
import { GridTable } from './GridTable';
import { extraFormRef } from '../../domain/extraForm';
import type { StepChartGridCell } from '../../types/bpr';
import type { PageKit } from './pageKit';

/** A sign-off row («تنظیم کننده: … تاریخ/ امضاء») gets room to sign */
const signOffRow = (row: StepChartGridCell[]) =>
  row.some((c) => /امضا/.test(c.text)) ? 'h-[16mm] [&>td]:!align-top [&>td]:!text-right [&>td]:!pt-1.5 [&>td]:!px-2' : undefined;

/**
 * An extra form (فرم ضمیمه): its table as in the Word form across the page, filled by hand. A long
 * form runs onto more pages, its header rows (title, column titles) repeated on each.
 */
export function ExtraFormPage({ kit }: { kit: PageKit }) {
  const { product, page, domIdPrefix, pageOverlay } = kit;
  const chunk = page.extraFormChunk;
  if (!chunk) return null;
  const { form, rowIndexes, blockStarts } = chunk;
  // Each block of rows shares one edit reference (the editor opens the form; the fit counts blocks)
  const refs: Array<string | undefined> = [];
  let block: number | undefined;
  rowIndexes.forEach((_, i) => {
    if (blockStarts[i] !== undefined) block = blockStarts[i];
    refs.push(block === undefined ? undefined : extraFormRef(form.id, block));
  });
  return (
    <div id={`${domIdPrefix}${page.pageNumber}`} className="a4-page" data-page-number={page.pageNumber}>
      {pageOverlay}
      <div className="flex-1 flex flex-col">
        <GmpHeader product={product} page={page} />
        <GridTable
          grid={form.grid}
          rows={rowIndexes.map((r) => form.grid.rows[r])}
          className="gmp-table table-fixed text-[10px] leading-snug"
          rowRef={(i) => refs[i]}
          rowClassName={(row) => signOffRow(row) ?? 'h-[6.5mm]'}
        />
      </div>
    </div>
  );
}
