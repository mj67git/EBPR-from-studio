import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { ChangeRequest } from '../domain/changeRequest';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import {
  CatalogSettings,
  reloadedStore,
  upsert,
  withDraftEdit,
  withLoadedMbr,
  withRequests,
} from './catalogStore';
import type { CatalogStore } from './useCatalog';

const cot = INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01')!;
const mbr = (id: string, over: Partial<MasterBatchRecord> = {}): MasterBatchRecord => ({ ...cot, id, rowVersion: 1, ...over });
const batch = (id: string, over: Partial<BprProduct> = {}): BprProduct => ({ ...INITIAL_SEED.batches[0], id, rowVersion: 1, ...over });
const request = (id: string, over: Partial<ChangeRequest> = {}) => ({ id, status: 'OPEN', ...over }) as ChangeRequest;
const settings = { initialLoadEnabled: false, stageAlertDays: 14 } as CatalogSettings;
const store = (over: Partial<CatalogStore> = {}): CatalogStore =>
  ({ mbrs: [], batches: [], changeRequests: [], complaints: [], ...settings, ...over }) as CatalogStore;

describe('client catalog', () => {
  it('replaces items by id and adds the new ones at the end, or at the start', () => {
    const list = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }];
    expect(upsert(list, [{ id: 'b', v: 2 }, { id: 'c', v: 1 }])).toEqual([{ id: 'a', v: 1 }, { id: 'b', v: 2 }, { id: 'c', v: 1 }]);
    expect(upsert(list, [{ id: 'c', v: 1 }], true).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });

  it('keeps the full content already loaded on reload while its row version is unchanged', () => {
    const before = store({ mbrs: [mbr('m1'), mbr('m2')], batches: [batch('b1'), batch('b2', { summary: true })] });
    const listed = {
      mbrs: [mbr('m1', { summary: true }), mbr('m2', { summary: true, rowVersion: 2 }), mbr('m3', { summary: true })],
      batches: [batch('b1', { summary: true }), batch('b2', { summary: true })],
      changeRequests: [request('r1')],
      complaints: [],
    };
    const after = reloadedStore(before, listed, { ...settings, stageAlertDays: 7 });
    expect(after.mbrs.map((m) => [m.id, !!m.summary])).toEqual([['m1', false], ['m2', true], ['m3', true]]);
    expect(after.batches.map((b) => [b.id, !!b.summary])).toEqual([['b1', false], ['b2', true]]);
    expect(after.changeRequests).toEqual([request('r1')]);
    expect(after.stageAlertDays).toBe(7);
    expect(reloadedStore(null, listed, settings).mbrs.every((m) => m.summary)).toBe(true);
    const pending = reloadedStore(before, listed, settings, (id) => id === 'm2');
    expect(pending.mbrs[1]).toBe(before.mbrs[1]);
  });

  it('takes a loaded MBR only in place of its summary, so local edits are not lost', () => {
    const full = mbr('m1', { nameFa: 'از سرور' });
    expect(withLoadedMbr(store({ mbrs: [mbr('m1', { summary: true })] }), full).mbrs[0]).toBe(full);
    const edited = mbr('m1', { nameFa: 'ویرایش محلی' });
    expect(withLoadedMbr(store({ mbrs: [edited] }), full).mbrs[0]).toBe(edited);
  });

  it('edits only a loaded draft, never a summary or an effective version', () => {
    const rename = (m: MasterBatchRecord) => ({ ...m, nameFa: 'نام تازه' });
    const s = store({ mbrs: [mbr('d', { status: 'DRAFT' }), mbr('s', { status: 'DRAFT', summary: true }), mbr('e', { status: 'EFFECTIVE' })] });
    expect(['d', 's', 'e'].map((id) => withDraftEdit(s, id, rename).mbrs.find((m) => m.id === id)!.nameFa)).toEqual(['نام تازه', cot.nameFa, cot.nameFa]);
  });

  it('lists requests the server returned newest first', () => {
    expect(withRequests(store({ changeRequests: [request('r1')] }), [request('r2')]).changeRequests.map((r) => r.id)).toEqual(['r2', 'r1']);
  });


});
