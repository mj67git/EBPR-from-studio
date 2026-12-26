import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, downloadFile } from '../api/client';
import type { IssuanceOverview } from '../api/types';
import type { Issuance } from '../domain/issuance';
import type { BprProduct } from '../types/bpr';
import { notifySuccess } from '../components/ui/Toast';

/**
 * Controlled copies of one batch and the actions on them. Shared by the page toolbar (whose
 * primary action depends on the copies) and the copy register panel.
 */
export function useBatchIssuance(batch: BprProduct | undefined, onBatchChanged: () => void) {
  const batchId = batch?.id;
  const [result, setResult] = useState<{ batchId: string; overview: IssuanceOverview } | null>(null);
  const overview = result && result.batchId === batchId ? result.overview : null;
  const currentId = useRef(batchId);
  currentId.current = batchId;
  const request = useRef(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!batchId || batchId !== currentId.current) return;
    const seq = ++request.current;
    setLoadError(null);
    try {
      const overview = await api<IssuanceOverview>('GET', `/batches/${batchId}/issuances`);
      if (seq === request.current && currentId.current === batchId) setResult({ batchId, overview });
    } catch (err) {
      if (seq === request.current && currentId.current === batchId) setLoadError(err instanceof ApiError ? err.message : 'خطا در بارگذاری نسخه‌ها.');
    }
  }, [batchId]);

  useEffect(() => {
    setResult(null);
    setError(null);
    void load();
  }, [load]);

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در انجام عملیات.');
      throw err;
    } finally {
      setBusy(null);
      await load();
    }
  };
  // Errors are shown in the panel; callers that do not need them can ignore the rejection
  const quiet = (p: Promise<unknown>) => p.catch(() => undefined);

  const copies = overview?.issuances ?? [];
  const original = copies.find((c) => c.kind === 'ORIGINAL' && c.status !== 'FAILED');
  const issued = copies.filter((c) => c.status === 'ISSUED');
  const openRequest = copies.find((c) => c.status === 'REQUESTED' || c.status === 'APPROVED');
  /** Approved reprint (or one whose print failed) that can be printed now */
  const printableReprint = copies.find(
    (c) => c.kind === 'REPRINT' && (c.status === 'APPROVED' || (c.status === 'FAILED' && !!c.approvedAt))
  );

  return {
    overview,
    loaded: overview !== null,
    error: error || loadError,
    busy,
    load,
    copies,
    original,
    issued,
    openRequest,
    printableReprint,
    inProduction: batch?.status === 'IN_PROGRESS',
    /** Pages of the full copy in production, for validating reprint page lists */
    fullTotal: issued.find((c) => c.pages === null)?.totalPages ?? 0,
    printOriginal: () =>
      quiet(
        run('original', async () => {
          await downloadFile(`/batches/${batchId}/issuances/original`);
          onBatchChanged();
        })
      ),
    printReprint: (copy: Issuance) => quiet(run('print', () => downloadFile(`/issuances/${copy.id}/print`))),
    requestReprint: (reason: string, pages: number[] | null) =>
      run('request', async () => {
        await api('POST', `/batches/${batchId}/issuances/reprint-requests`, { reason, pages });
        notifySuccess('درخواست چاپ مجدد ثبت شد و منتظر تأیید مدیر QA است.');
      }),
    rejectReprint: (copy: Issuance, reason: string) =>
      run('reject', async () => {
        await api('POST', `/issuances/${copy.id}/reject`, { reason });
        notifySuccess('درخواست چاپ مجدد رد شد.');
      }),
    approveReprint: async (copy: Issuance, password: string) => {
      await api('POST', `/issuances/${copy.id}/approve`, { password });
      notifySuccess('چاپ مجدد تأیید شد.');
      await load();
    },
    markPrintFailed: (copy: Issuance, reason: string) =>
      run('markFailed', async () => {
        await api('POST', `/issuances/${copy.id}/mark-failed`, { reason });
        notifySuccess('وضعیت نسخه به «چاپ ناموفق» تغییر کرد.');
      }),
  };
}

export type BatchIssuance = ReturnType<typeof useBatchIssuance>;
