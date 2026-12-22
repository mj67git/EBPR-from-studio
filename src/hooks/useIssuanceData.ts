import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { ActiveIssuance } from '../domain/inbox';
import { firstPrints, type FirstPrints } from '../domain/issuance';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import { fetchIssuances } from './useIssuances';

/**
 * The controlled copies the workspace reads from the server:
 * - the open copies across all batches, for the inbox and the dashboard's «waiting for you»
 *   figure, read while `watchActive` (and again when the records change);
 * - when each batch's copy was first printed, so the tree, the search, the lines table, the monitor
 *   and the batch list tell an issued batch from one in production. Read again when the catalog
 *   is reloaded (`catalogLoads`: printing reloads it), not when a batch is merely opened; null
 *   until read, or if reading fails.
 */
export function useIssuanceData({
  watchActive,
  mbrs,
  batches,
  catalogLoads,
}: {
  watchActive: boolean;
  mbrs: MasterBatchRecord[];
  batches: BprProduct[];
  catalogLoads: number;
}) {
  const [activeIssuances, setActiveIssuances] = useState<ActiveIssuance[] | null>(null);
  /** Why the open copies could not be read: the inbox then says so instead of looking empty */
  const [issuancesError, setIssuancesError] = useState<string | null>(null);
  const loadActiveIssuances = useCallback(async () => {
    try {
      const res = await api<{ issuances: ActiveIssuance[] }>('GET', '/issuances/active');
      setActiveIssuances(res.issuances);
      setIssuancesError(null);
    } catch (e) {
      setIssuancesError(e instanceof Error ? e.message : 'خطا در دریافت نسخه‌های چاپی');
    }
  }, []);
  useEffect(() => {
    if (watchActive) void loadActiveIssuances();
  }, [watchActive, mbrs, batches, loadActiveIssuances]);

  const [prints, setPrints] = useState<FirstPrints | null>(null);
  useEffect(() => {
    let live = true;
    fetchIssuances()
      .then((list) => live && setPrints(firstPrints(list)))
      .catch(() => live && setPrints(null));
    return () => {
      live = false;
    };
  }, [catalogLoads]);

  return { activeIssuances, issuancesError, loadActiveIssuances, prints };
}
