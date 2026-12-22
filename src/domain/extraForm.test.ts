import { describe, expect, it } from 'vitest';
import { extraFormLayout } from './extraForm';
import { washingChecklist } from './extraForm.fixture';
import { calculateBprPagination } from '../utils/pagination';
import { buildMbrPreviewDocument } from './mbr';
import { INITIAL_SEED } from '../data/seedProducts';

const cot = INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01' && m.status === 'EFFECTIVE')!;

describe('extra forms', () => {
  it('repeats the title and column titles, and keeps a numbered row with the row under it', () => {
    const { header, blocks } = extraFormLayout(washingChecklist().grid, 3);
    expect(header).toEqual([0, 1, 2]);
    // 12 steps of two rows; each reactor title kept with its first step, the sign-off row with the last
    expect(blocks).toHaveLength(12);
    expect(blocks[0]).toEqual([3, 4, 5]);
    expect(blocks[1]).toEqual([6, 7]);
    expect(blocks.at(-1)).toEqual([28, 29, 30]);
    expect(blocks.flat()).toEqual(Array.from({ length: 28 }, (_, i) => i + 3));
  });

  it('widens the header so a merged title cell is never cut', () => {
    // One header row asked for, but its cells run down two rows
    expect(extraFormLayout(washingChecklist().grid, 2).header).toEqual([0, 1, 2]);
    expect(extraFormLayout(washingChecklist().grid, 0).header).toEqual([]);
  });

  it('prints the form after its standard form, named in the contents, and moves later forms on', () => {
    const plain = calculateBprPagination(buildMbrPreviewDocument(cot));
    const doc = buildMbrPreviewDocument({ ...cot, extraForms: [washingChecklist()] });
    const r = calculateBprPagination(doc);
    const stepsEnd = r.pages.map((p) => p.pageType).lastIndexOf('MANUFACTURING_STEPS');
    expect(r.pages[stepsEnd + 1]).toMatchObject({ pageType: 'EXTRA_FORM', chunkSection: 'EXTRA:xf-wash', chunkItemCount: 12 });
    expect(r.pages[stepsEnd + 1].extraFormChunk?.rowIndexes.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(r.totalPages).toBe(plain.totalPages + 1);
    const entry = r.tocEntries.find((e) => e.titleFa === washingChecklist().titleFa)!;
    expect(entry.startPage).toBe(stepsEnd + 2);
    expect(r.tocEntries).toHaveLength(plain.tocEntries.length + 1);
  });

  it('runs a long form onto the next page by whole blocks, its header repeated', () => {
    const doc = buildMbrPreviewDocument({ ...cot, extraForms: [washingChecklist()] });
    const r = calculateBprPagination(doc, { chunkLimits: { 'EXTRA:xf-wash@0': 6 } });
    const pages = r.pages.filter((p) => p.pageType === 'EXTRA_FORM');
    expect(pages).toHaveLength(2);
    expect(pages[1].extraFormChunk).toMatchObject({ startBlock: 6 });
    expect(pages[1].extraFormChunk?.rowIndexes.slice(0, 3)).toEqual([0, 1, 2]);
    expect(pages[0].extraFormChunk!.rowIndexes.length + pages[1].extraFormChunk!.rowIndexes.length - 3).toBe(31);
  });

  it('puts a form after a form the record does not have, and one marked END, at the end', () => {
    const doc = buildMbrPreviewDocument({
      ...cot,
      forms: (cot.forms ?? undefined)?.filter((f) => f !== 'LABEL'),
      extraForms: [washingChecklist('a'), { ...washingChecklist('b', 1), after: 'END' }],
    });
    const types = calculateBprPagination(doc).pages.map((p) => p.pageType);
    expect(types.at(-1)).toBe('EXTRA_FORM');
  });
});
