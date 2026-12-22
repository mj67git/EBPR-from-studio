import type { ExtraForm, FormId, MasterBatchRecord, StepChartGrid, StepChartGridCell } from '../types/bpr';

/**
 * How an extra form (فرم ضمیمه) is laid out on pages: the header rows printed at the top of each
 * page (its title row and column titles, with their merged cells), and the blocks of rows after
 * them. A block is the smallest run of rows no merged cell crosses (a numbered row and the row
 * of start / end time under it), so a page break never cuts a merged cell; the sign-off row at
 * the end is kept with the block before it, a heading row with the block after it.
 */
export function extraFormLayout(grid: StepChartGrid, headerRows = 0): { header: number[]; blocks: number[][] } {
  const rows = grid.rows.length;
  /** The last row a run starting at `from` must reach so no merged cell crosses its end */
  const runEnd = (from: number, atLeast = from) => {
    let end = atLeast;
    for (let r = from; r <= end && r < rows; r++) {
      for (const cell of grid.rows[r]) end = Math.max(end, r + Math.max(1, cell.rowSpan) - 1);
    }
    return Math.min(end, rows - 1);
  };
  const headerEnd = headerRows > 0 ? runEnd(0, Math.min(headerRows, rows) - 1) : -1;
  const header = Array.from({ length: headerEnd + 1 }, (_, i) => i);
  const blocks: number[][] = [];
  for (let r = headerEnd + 1; r < rows; ) {
    const end = runEnd(r);
    blocks.push(Array.from({ length: end - r + 1 }, (_, i) => r + i));
    r = end + 1;
  }
  // A run of header cells stays with its rows: a heading («راکتور (کرود)») with the rows after
  // it, the sign-off row at the end with the rows before it
  const isHead = (block: number[]) => block.every((r) => grid.rows[r].every((c) => c.head));
  const kept: number[][] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (isHead(blocks[i]) && i + 1 < blocks.length) blocks[i + 1] = [...blocks[i], ...blocks[i + 1]];
    else if (isHead(blocks[i]) && kept.length) kept.push([...kept.pop()!, ...blocks[i]]);
    else kept.push(blocks[i]);
  }
  return { header, blocks: kept };
}

/** Extra forms printed after a standard form (or at the end), in their order */
export const extraFormsAfter = (forms: ExtraForm[] | undefined, after: FormId | 'END') => (forms ?? []).filter((f) => f.after === after);

/** The `data-edit-ref` of a block of an extra form's rows: the form, and the block for the page fit */
export const extraFormRef = (formId: string, block: number) => `extra:${formId}#${block}`;

/**
 * A new extra form to fill in: a title row, the column titles (No., operation, results, remarks,
 * right to left), five blank rows and a sign-off row, as the record's own forms are laid out
 */
export function blankExtraForm(id: string, after: ExtraForm['after'] = 'END'): ExtraForm {
  const head = (col: number, span: number, text: string): StepChartGridCell => ({ col, span, rowSpan: 1, text, head: true });
  const blank = (col: number): StepChartGridCell => ({ col, span: 1, rowSpan: 1, text: '' });
  return {
    id,
    titleFa: 'فرم ضمیمه',
    after,
    headerRows: 2,
    grid: {
      widths: [25, 20, 47, 8],
      rows: [
        [head(0, 4, 'فرم ضمیمه')],
        [head(0, 1, 'ملاحظات'), head(1, 1, 'ثبت نتایج'), head(2, 1, 'شرح عملیات'), head(3, 1, 'ردیف')],
        ...Array.from({ length: 5 }, (_, i) => [blank(0), blank(1), blank(2), { ...blank(3), text: String(i + 1) }]),
        [head(0, 2, 'تأیید کننده: تاریخ/ امضاء'), head(2, 2, 'تنظیم کننده: تاریخ/ امضاء')],
      ],
    },
  };
}

/**
 * Extra forms of the other products, to copy one into a draft: the latest version (not a draft) of
 * each product, loaded in full since the catalog lists versions without their forms
 */
export async function extraFormSources(
  mbrs: MasterBatchRecord[],
  loadMbr: (id: string) => Promise<MasterBatchRecord>,
  exceptProductId?: string
): Promise<Array<{ label: string; forms: ExtraForm[] }>> {
  const latest = new Map<string, MasterBatchRecord>();
  for (const m of mbrs) {
    if (m.productId === exceptProductId || m.status === 'DRAFT') continue;
    const seen = latest.get(m.productId);
    if (!seen || m.version > seen.version) latest.set(m.productId, m);
  }
  const loaded = await Promise.all([...latest.values()].slice(0, 80).map((m) => (m.summary ? loadMbr(m.id) : Promise.resolve(m)).catch(() => null)));
  return loaded
    .filter((m): m is MasterBatchRecord => !!m?.extraForms?.length)
    .map((m) => ({ label: `${m.nameFa} (${m.code} v${m.version})`, forms: m.extraForms! }));
}
