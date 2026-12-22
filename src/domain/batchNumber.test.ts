import { describe, expect, it } from 'vitest';
import { suggestBatchNo } from './batchNumber';

const b = (batchNo: string, shamsiYear: string, extra: Record<string, unknown> = {}) => ({ batchNo, shamsiYear, ...extra });

describe('suggested batch number: letters, year digit, month, 0 and a yearly sequence from 100', () => {
  it('starts the year at 100, in the month of the issue date', () => {
    expect(suggestBatchNo({ letters: 'COT', jy: 1405, jm: 9, productBatches: [], taken: new Set() })).toBe('COT5090100');
  });

  it('goes on from the highest number of the year, whatever the month', () => {
    const batches = [b('COT5030106', '1405'), b('COT5080131', '1405'), b('COT4120399', '1404')];
    expect(suggestBatchNo({ letters: 'COT', jy: 1405, jm: 9, productBatches: batches, taken: new Set() })).toBe('COT5090132');
  });

  it('starts again at 100 in a new year', () => {
    const batches = [b('COT5120399', '1405')];
    expect(suggestBatchNo({ letters: 'COT', jy: 1406, jm: 1, productBatches: batches, taken: new Set() })).toBe('COT6010100');
  });

  it('leaves out blended (9xx) and reprocess batches, and skips a number already taken', () => {
    const batches = [b('COT5070904', '1405'), b('COT5070120', '1405'), b('COT5070120.1', '1405', { isReprocessBatch: true })];
    expect(suggestBatchNo({ letters: 'COT', jy: 1405, jm: 7, productBatches: batches, taken: new Set(['COT5070121']) })).toBe('COT5070122');
  });

  it('numbers pellet lot groups without the 0: the lot (1–4) is appended to the group', () => {
    const lots = [1, 2, 3, 4].map((l) => b(`OPP508134${l}`, '1405', { lotGroupNo: 'OPP508134' }));
    expect(suggestBatchNo({ letters: 'OPP', jy: 1405, jm: 9, productBatches: lots, taken: new Set(lots.map((x) => x.batchNo)), lotGroup: true })).toBe('OPP509135');
    expect(suggestBatchNo({ letters: 'OPP', jy: 1406, jm: 1, productBatches: lots, taken: new Set(), lotGroup: true })).toBe('OPP601100');
  });

  it('numbers blended batches from 900 in their own sequence, which the other batches do not count', () => {
    const batches = [b('COT5070120', '1405'), b('COT5070904', '1405'), b('COT4120911', '1404')];
    expect(suggestBatchNo({ letters: 'COT', jy: 1405, jm: 9, productBatches: batches, taken: new Set(), blend: true })).toBe('COT5090905');
    expect(suggestBatchNo({ letters: 'COT', jy: 1406, jm: 1, productBatches: batches, taken: new Set(), blend: true })).toBe('COT6010900');
    expect(suggestBatchNo({ letters: 'COT', jy: 1405, jm: 9, productBatches: batches, taken: new Set() })).toBe('COT5090121');
  });

  it('suggests nothing without the product letters', () => {
    expect(suggestBatchNo({ letters: '', jy: 1405, jm: 9, productBatches: [], taken: new Set() })).toBe('');
  });
});
