import type { ChangeRequest } from '../domain/changeRequest';
import type { Complaint } from '../domain/complaint';
import { updateDraftMbr } from '../domain/mbr';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import type { CatalogStore } from './useCatalog';

/**
 * How the client catalog changes, as pure functions of the store: useCatalog calls them inside
 * setStore after the server answers. Each takes the store as it is and returns the next one.
 */

/** Replaces the items with the same id and adds the new ones, at the end or (prepend) at the start */
export function upsert<T extends { id: string }>(list: T[], items: T[], prepend = false): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const updated = list.map((i) => byId.get(i.id) ?? i);
  const added = items.filter((i) => !list.some((x) => x.id === i.id));
  return prepend ? [...added, ...updated] : [...updated, ...added];
}

export type CatalogData = Omit<CatalogStore, 'initialLoadEnabled' | 'stageAlertDays' | 'qualityAlertDays' | 'formCodes' | 'sopReference'>;
export type CatalogSettings = Pick<CatalogStore, 'initialLoadEnabled' | 'stageAlertDays' | 'qualityAlertDays' | 'formCodes' | 'sopReference'>;

/**
 * The store after a reload. The catalog lists MBR and batch summaries; the full content already
 * loaded is kept when its row version is unchanged. Unsaved edits await reconciliation.
 */
export function reloadedStore(
  prev: CatalogStore | null,
  data: CatalogData,
  settings: CatalogSettings,
  hasPendingDraft: (id: string) => boolean = () => false
): CatalogStore {
  const keepLoaded = <T extends { id: string; rowVersion?: number; summary?: true }>(before: T[] | undefined, listed: T[], keepPending: (id: string) => boolean = () => false) => {
    const loaded = new Map((before ?? []).filter((x) => !x.summary).map((x) => [x.id, x]));
    return listed.map((x) => {
      const full = loaded.get(x.id);
      return full && (full.rowVersion === x.rowVersion || keepPending(x.id)) ? full : x;
    });
  };
  return { ...data, mbrs: keepLoaded(prev?.mbrs, data.mbrs, hasPendingDraft), batches: keepLoaded(prev?.batches, data.batches), ...settings };
}

export const withMbrs = (store: CatalogStore, mbrs: MasterBatchRecord[]): CatalogStore => ({ ...store, mbrs: upsert(store.mbrs, mbrs) });
export const withBatches = (store: CatalogStore, batches: BprProduct[], prepend = false): CatalogStore => ({
  ...store,
  batches: upsert(store.batches, batches, prepend),
});
/** Requests the server returned (null when an action had none), newest first */
export const withRequests = (store: CatalogStore, requests: ChangeRequest[]): CatalogStore => ({
  ...store,
  changeRequests: upsert(store.changeRequests, requests, true),
});
export const withComplaints = (store: CatalogStore, complaints: Complaint[]): CatalogStore => ({
  ...store,
  complaints: upsert(store.complaints, complaints, true),
});

/** The full content of an MBR fetched on opening; a version edited meanwhile keeps its local edits */
export const withLoadedMbr = (store: CatalogStore, mbr: MasterBatchRecord): CatalogStore => ({
  ...store,
  mbrs: store.mbrs.map((m) => (m.id === mbr.id && m.summary ? mbr : m)),
});

/** An edit of a draft. A summary is never edited: its recipe is not loaded, and saving it would empty the draft */
export const withDraftEdit = (store: CatalogStore, mbrId: string, updater: (prev: MasterBatchRecord) => MasterBatchRecord): CatalogStore => ({
  ...store,
  mbrs: store.mbrs.map((m) => (m.id === mbrId && m.status === 'DRAFT' && !m.summary ? updateDraftMbr(m, updater) : m)),
});

export const withoutMbr = (store: CatalogStore, mbrId: string): CatalogStore => ({ ...store, mbrs: store.mbrs.filter((m) => m.id !== mbrId) });
export const withoutBatch = (store: CatalogStore, batchId: string): CatalogStore => ({
  ...store,
  batches: store.batches.filter((b) => b.id !== batchId),
});
