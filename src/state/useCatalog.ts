import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QualityAlertDays } from '../domain/qualityAlerts';
import type { FormCodeKey, SopReference } from '../domain/formCodes';
import { TrackingEdit } from './trackingEdits';
import { api, ApiError, openFile } from '../api/client';
import { BatchHeaderPatch, BatchTrackingPatch } from '../domain/batch';
import { ChangeRequest, ChangeRequestFields } from '../domain/changeRequest';
import { Complaint, ComplaintFields } from '../domain/complaint';
import { BatchIssueHeader, BatchRangeIssue, BprProduct, MasterBatchRecord, ProductionUnitId, QaReviewDecision } from '../types/bpr';
import type { ReturnCheckInput } from '../domain/batchReturn';
import { notifySuccess } from '../components/ui/Toast';
import { createDraftAutosave } from './autosave';
import {
  CatalogData,
  CatalogSettings,
  reloadedStore,
  withBatches,
  withComplaints,
  withDraftEdit,
  withLoadedMbr,
  withMbrs,
  withoutBatch,
  withoutMbr,
  withRequests,
} from './catalogStore';
import { toPersianDigits } from '../utils/pagination';
import { parseRouteHash } from '../domain/route';

export interface CatalogStore {
  mbrs: MasterBatchRecord[];
  batches: BprProduct[];
  /** Change requests (form F.07.00), newest first */
  changeRequests: ChangeRequest[];
  /** Customer complaints, newest first */
  complaints: Complaint[];
  /** Corrective and preventive actions, newest first */
  /** Administrator allows importing existing records without a change request */
  initialLoadEnabled: boolean;
  /** Days a batch may stay in one stage before the regulatory monitoring flags it */
  stageAlertDays: number;
  /** Days an open complaint or change request may wait before it is flagged */
  qualityAlertDays: QualityAlertDays;
  /** Current form codes (the administrator's list) and the SOP revision they follow */
  formCodes: Record<FormCodeKey, string>;
  sopReference: SopReference;
}

/** A draft opened on a change request, with the request as it is now */
interface OpenedDraft {
  mbr: MasterBatchRecord;
  changeRequest: ChangeRequest;
}

/** `conflict`: the draft was changed elsewhere; the edits here are kept until the user chooses */
export type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

const AUTOSAVE_DELAY_MS = 700;

/** Draft fields sent on autosave (mirrors DRAFT_EDITABLE_FIELDS on the server) */
const DRAFT_FIELDS = [
  'forms',
  'yieldReference',
  'nameFa',
  'nameEn',
  'productType',
  'isMainProduct',
  'unitId',
  'sectionName',
  'defaultBatchSize',
  'defaultBatchSizeNumeric',
  'batchSizeUnit',
  'bomItems',
  'manufacturingSteps',
  'packagingMaterials',
  'ipqcTests',
  'reconciliationRows',
  'finalPackContainers',
  'extraForms',
  'stepColumnWidths',
] as const;

/**
 * Server-backed catalog of MBRs and batches. Every change goes through the API (which
 * validates, audits and signs); drafts and tracking fields are updated optimistically and
 * saved after a short pause in typing.
 */
export function useCatalog() {
  const initialListOnly = useRef(typeof window !== 'undefined' && parseRouteHash(window.location.hash)?.view === 'BATCH_LIST');
  const fullyLoadedRef = useRef(!initialListOnly.current);
  const [allBatchesLoaded, setAllBatchesLoaded] = useState(!initialListOnly.current);
  const fullLoadPending = useRef<Promise<void> | null>(null);
  const [store, setStore] = useState<CatalogStore | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [draftSaveState, setDraftSaveState] = useState<SaveState>('idle');

  const storeRef = useRef<CatalogStore | null>(null);
  storeRef.current = store;
  // Row versions confirmed by the server, ahead of the next render's store
  const savedDrafts = useRef(new Map<string, MasterBatchRecord>());
  const dirtyDrafts = useRef(new Map<string, object>());
  const conflictedDrafts = useRef(new Set<string>());

  /** Full catalog reads so far: what is read alongside the catalog follows it */
  const [loads, setLoads] = useState(0);
  const reloadPending = useRef<Promise<void> | null>(null);
  const reloadQueued = useRef(false);
  const reload = useCallback(async () => {
    if (reloadPending.current) {
      // Queue one trailing refresh so a caller after a mutation still observes fresh server state
      reloadQueued.current = true;
      return reloadPending.current;
    }
    const runReload = async (): Promise<void> => {
      try {
        do {
          reloadQueued.current = false;
          const [data, settings] = await Promise.all([
            api<CatalogData>('GET', fullyLoadedRef.current ? '/catalog' : '/catalog?batches=none'),
            api<CatalogSettings>('GET', '/settings'),
          ]);
          // The catalog lists MBR and batch summaries; keep the full content already loaded when it is unchanged
          setStore((prev) => reloadedStore(prev, data, settings, (id) => dirtyDrafts.current.has(id)));
          setLoadError(null);
          setLoads((n) => n + 1);
        } while (reloadQueued.current);
      } catch (err) {
        setLoadError(err instanceof ApiError ? err.message : 'خطا در بارگذاری اطلاعات.');
      } finally {
        reloadPending.current = null;
      }
    };
    const pending = runReload();
    reloadPending.current = pending;
    return pending;
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const ensureAllBatches = useCallback((): Promise<void> => {
    if (fullyLoadedRef.current) return Promise.resolve();
    if (fullLoadPending.current) return fullLoadPending.current;
    const pending = api<CatalogData>('GET', '/catalog').then((data) => {
      setStore((prev) => prev ? reloadedStore(prev, data, prev, (id) => dirtyDrafts.current.has(id)) : prev);
      fullyLoadedRef.current = true;
      setAllBatchesLoaded(true);
      setLoads((n) => n + 1);
    }).catch((err) => {
      setLoadError(err instanceof ApiError ? err.message : 'خطا در بارگذاری اطلاعات.');
      throw err;
    }).finally(() => { fullLoadPending.current = null; });
    fullLoadPending.current = pending;
    return pending;
  }, []);

  /** Applies a change to the store once it is loaded */
  const change = (next: (store: CatalogStore) => CatalogStore) => setStore((prev) => (prev ? next(prev) : prev));
  const mergeMbrs = (mbrs: MasterBatchRecord[]) => change((s) => withMbrs(s, mbrs));
  const mergeRequests = (requests: Array<ChangeRequest | null | undefined>) => {
    const items = requests.filter((r): r is ChangeRequest => !!r);
    if (items.length) change((s) => withRequests(s, items));
  };
  const mergeComplaints = (complaints: Complaint[]) => change((s) => withComplaints(s, complaints));
  const mergeBatches = (batches: BprProduct[], prepend = false) => change((s) => withBatches(s, batches, prepend));
  const cacheBatchSummaries = (items: BprProduct[]) => change((s) => withBatches(s, items.map((item) => {
    const loaded = s.batches.find((batch) => batch.id === item.id);
    return loaded && !loaded.summary && loaded.rowVersion === item.rowVersion ? loaded : item;
  })));

  // Full content of an MBR version the catalog lists as a summary, fetched once when it is opened
  const mbrLoads = useRef(new Map<string, Promise<MasterBatchRecord>>());
  const loadMbr = useCallback((mbrId: string): Promise<MasterBatchRecord> => {
    const local = storeRef.current?.mbrs.find((m) => m.id === mbrId);
    if (local && !local.summary) return Promise.resolve(local);
    const pending = mbrLoads.current.get(mbrId);
    if (pending) return pending;
    const load = api<{ mbr: MasterBatchRecord }>('GET', `/mbrs/${mbrId}`)
      .then(({ mbr }) => {
        // A version edited meanwhile keeps its local edits
        change((s) => withLoadedMbr(s, mbr));
        return mbr;
      })
      .catch((err) => {
        setActionError(err instanceof ApiError ? err.message : 'خطا در بارگذاری MBR.');
        throw err;
      })
      .finally(() => mbrLoads.current.delete(mbrId));
    mbrLoads.current.set(mbrId, load);
    return load;
  }, []);

  // Full content of a batch the catalog lists as a summary, fetched once when it is opened
  const batchLoads = useRef(new Map<string, Promise<BprProduct>>());
  const loadBatch = useCallback((batchId: string): Promise<BprProduct> => {
    const pending = batchLoads.current.get(batchId);
    if (pending) return pending;
    const load = api<{ batch: BprProduct }>('GET', `/batches/${batchId}`)
      .then(({ batch }) => {
        mergeBatches([batch]);
        return batch;
      })
      .catch((err) => {
        setActionError(err instanceof ApiError ? err.message : 'خطا در بارگذاری بچ.');
        throw err;
      })
      .finally(() => batchLoads.current.delete(batchId));
    batchLoads.current.set(batchId, load);
    return load;
  }, []);

  /**
   * Runs an API action and re-throws errors. `inDialog` actions show their error inside the
   * dialog that started them; others use the page-level error banner. `done` words the
   * confirmation shown when the action succeeds.
   */
  const run = useCallback(async <T,>(action: () => Promise<T>, inDialog = false, done?: (result: T) => string): Promise<T> => {
    try {
      const result = await action();
      setActionError(null);
      if (done) notifySuccess(done(result));
      return result;
    } catch (err) {
      const message = err instanceof ApiError ? err.message : String(err);
      if (!inDialog) setActionError(message);
      if (err instanceof ApiError && err.code === 'CONFLICT') void reload();
      throw err;
    }
  }, [reload]);

  // --- Draft autosave ---------------------------------------------------------
  const draftAutosave = useRef<ReturnType<typeof createDraftAutosave> | null>(null);
  draftAutosave.current ??= createDraftAutosave({
    delayMs: AUTOSAVE_DELAY_MS,
    canSave: (mbrId) => {
      const local = storeRef.current?.mbrs.find((m) => m.id === mbrId);
      return !!local && !local.summary && local.status === 'DRAFT' && !conflictedDrafts.current.has(mbrId);
    },
    save: async (mbrId) => {
      const local = storeRef.current!.mbrs.find((m) => m.id === mbrId)!;
      const edit = dirtyDrafts.current.get(mbrId);
      lastDraftId.current = mbrId;
      setDraftSaveState('saving');
      const changes = Object.fromEntries(
        DRAFT_FIELDS.map((f) => [f, f === 'stepColumnWidths' ? (local[f] ?? null) : local[f]])
      );
      try {
        const { mbr } = await api<{ mbr: MasterBatchRecord }>('PUT', `/mbrs/${mbrId}`, {
          rowVersion: Math.max(savedDrafts.current.get(mbrId)?.rowVersion ?? 0, local.rowVersion ?? 0),
          changes,
        });
        savedDrafts.current.set(mbrId, mbr);
        if (dirtyDrafts.current.get(mbrId) === edit) {
          dirtyDrafts.current.delete(mbrId);
          change((s) => dirtyDrafts.current.has(mbrId) ? s : withMbrs(s, [mbr]));
          setDraftSaveState('saved');
        }
      } catch (err) {
        // Changed elsewhere meanwhile: the edits here stay on screen until the user chooses
        // (resolveDraftConflict); reloading would replace them with the other version unasked
        if (err instanceof ApiError && err.code === 'CONFLICT') {
          conflictedDrafts.current.add(mbrId);
          setDraftSaveState('conflict');
          return;
        }
        setDraftSaveState('error');
        setActionError(err instanceof ApiError ? err.message : 'خطا در ذخیره پیش‌نویس.');
      }
    },
  });
  const lastDraftId = useRef<string | null>(null);

  /** Sends the draft's last save again (after a failed one) */
  const retryDraftSave = useCallback(() => {
    const id = lastDraftId.current;
    if (!id) return;
    draftAutosave.current!.schedule(id);
    void draftAutosave.current!.saveNow();
  }, []);

  /**
   * After a conflict: `mine` saves the draft as it is here over the version saved elsewhere;
   * `theirs` sets the edits here aside and shows that version.
   */
  const resolveDraftConflict = useCallback(async (choice: 'mine' | 'theirs') => {
    const id = lastDraftId.current;
    if (!id) return;
    try {
      const { mbr } = await api<{ mbr: MasterBatchRecord }>('GET', `/mbrs/${id}`);
      savedDrafts.current.set(id, mbr);
      conflictedDrafts.current.delete(id);
      if (choice === 'mine' && mbr.status === 'DRAFT') {
        retryDraftSave();
        return;
      }
      await draftAutosave.current!.drop(id);
      dirtyDrafts.current.delete(id);
      change((s) => withMbrs(s, [mbr]));
      setDraftSaveState('idle');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'خطا در بارگذاری پیش‌نویس.');
    }
  }, [retryDraftSave]);

  // Closing the window while a save is waiting, failed or in conflict would lose the edits
  useEffect(() => {
    if (draftSaveState !== 'saving' && draftSaveState !== 'error' && draftSaveState !== 'conflict') return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draftSaveState]);

  const editDraft = useCallback((mbrId: string, updater: (prev: MasterBatchRecord) => MasterBatchRecord) => {
    dirtyDrafts.current.set(mbrId, {});
    change((s) => withDraftEdit(s, mbrId, updater));
    lastDraftId.current = mbrId;
    // In a conflict every save is refused until the user chooses: the notice stays
    setDraftSaveState((s) => (s === 'conflict' ? s : 'saving'));
    draftAutosave.current!.schedule(mbrId);
  }, []);

  /** Only the full, acknowledged revision shown when the signature dialog opened can be signed. */
  const reviewedVersion = (reviewed: MasterBatchRecord): number => {
    const latest = storeRef.current?.mbrs.find((m) => m.id === reviewed.id);
    const acknowledged = savedDrafts.current.get(reviewed.id);
    if (reviewed.summary || reviewed.rowVersion === undefined || latest !== reviewed ||
        dirtyDrafts.current.has(reviewed.id) ||
        (acknowledged?.rowVersion === reviewed.rowVersion && acknowledged !== reviewed)) {
      throw new ApiError('ابتدا پیش‌نویس را ذخیره کنید یا نسخهٔ فعلی را دوباره بازبینی کنید.', 409);
    }
    return reviewed.rowVersion;
  };

  // --- Tracking autosave (dashboard) ---------------------------------------------
  const pendingTracking = useRef(new Map<string, TrackingEdit>());
  const [trackingRevision, setTrackingRevision] = useState(0);
  const [trackingSaveVersion, setTrackingSaveVersion] = useState(0);
  const trackingChanged = () => setTrackingRevision(n => n + 1);
  useEffect(() => {
    const edits = pendingTracking.current;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (edits.size) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      for (const edit of edits.values()) edit.dispose();
      edits.clear();
    };
  }, []);

  const updateBatchTracking = useCallback((batchId: string, patch: BatchTrackingPatch) => {
    const current = storeRef.current?.batches.find(b => b.id === batchId);
    if (!current) return;
    const path = `/batches/${batchId}`;
    const edits = pendingTracking.current;
    const edit = edits.get(batchId) ?? new TrackingEdit(
      current,
      async (patch, rowVersion) => (await api<{ batch: BprProduct }>('PATCH', path + '/tracking', { patch, rowVersion })).batch,
      async () => (await api<{ batch: BprProduct }>('GET', path)).batch,
      trackingChanged,
      batch => {
        edits.delete(batchId);
        mergeBatches([batch]);
        trackingChanged();
        setTrackingSaveVersion((n) => n + 1);
        notifySuccess(`اطلاعات پیگیری بچ ${batch.batchNo} ذخیره شد.`);
      },
      AUTOSAVE_DELAY_MS,
    );
    try {
      edit.edit(patch);
      edits.set(batchId, edit);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }, []);
  const visibleStore = useMemo(() => store && pendingTracking.current.size
    ? { ...store, batches: store.batches.map(batch => {
        const edit = pendingTracking.current.get(batch.id);
        if (!edit) return batch;
        const preview = edit.preview;
        if (preview.summary && !batch.summary) return { ...batch, ...preview, summary: batch.summary };
        return preview;
      }) }
    : store, [store, trackingRevision]);

  return {
    store: visibleStore,
    trackingEdits: [...pendingTracking.current.values()],
    /** Loads the full content of a batch listed as a summary */
    loadBatch,
    cacheBatchSummaries,
    trackingSaveVersion,
    allBatchesLoaded,
    initialListOnly: initialListOnly.current,
    ensureAllBatches,
    loadMbr,
    loadError,
    actionError,
    clearActionError: () => setActionError(null),
    draftSaveState,
    retryDraftSave,
    resolveDraftConflict,
    reload,
    /** Full catalog reads so far */
    loads,
    editDraft,
    isDraftPending: (id: string) => dirtyDrafts.current.has(id),
    updateBatchTracking,

    /** Saves a batch record imported from Word as a draft MBR (new product or new version) */
    importProduct: (payload: unknown) =>
      run(async () => {
        const { mbr, changeRequest } = await api<OpenedDraft>('POST', '/products/import', payload);
        mergeMbrs([mbr]);
        mergeRequests([changeRequest]);
        return mbr;
      }, true, (m) => `پیش‌نویس ${m.code} از فایل Word ساخته شد.`),

    createProduct: (input: {
      templateMbrId: string;
      code: string;
      nameFa: string;
      nameEn: string;
      unitId: ProductionUnitId;
      changeRequestId: string;
      /** Defines a reprocess method of this product */
      reprocessOfProductId?: string;
      /** Defines a blending method of this product */
      blendOfProductId?: string;
    }) =>
      run(async () => {
        const { mbr, changeRequest } = await api<OpenedDraft>('POST', '/products', input);
        mergeMbrs([mbr]);
        mergeRequests([changeRequest]);
        return mbr;
      }, true, (m) => `محصول ${m.code} به‌صورت پیش‌نویس ساخته شد.`),

    createDraftVersion: (productId: string, changeRequestId: string) =>
      run(async () => {
        const { mbr, changeRequest } = await api<OpenedDraft>('POST', `/products/${productId}/versions`, {
          changeRequestId,
        });
        mergeMbrs([mbr]);
        mergeRequests([changeRequest]);
        return mbr;
      }, true, (m) => `نسخهٔ ${toPersianDigits(m.version)} از ${m.code} به‌صورت پیش‌نویس باز شد.`),

    registerChangeRequest: (fields: ChangeRequestFields) =>
      run(async () => {
        const { changeRequest } = await api<{ changeRequest: ChangeRequest }>('POST', '/change-requests', { fields });
        mergeRequests([changeRequest]);
        return changeRequest;
      }, true, (r) => `درخواست ${r.requestNo} ثبت شد.`),

    updateChangeRequest: (request: ChangeRequest, fields: ChangeRequestFields) =>
      run(async () => {
        const { changeRequest } = await api<{ changeRequest: ChangeRequest }>('PUT', `/change-requests/${request.id}`, {
          rowVersion: request.rowVersion,
          fields,
        });
        mergeRequests([changeRequest]);
        return changeRequest;
      }, true, (r) => `تغییرات درخواست ${r.requestNo} ذخیره شد.`),

    closeChangeRequest: (requestId: string, outcome: 'COMPLETED' | 'CANCELLED', note: string) =>
      run(async () => {
        const { changeRequest } = await api<{ changeRequest: ChangeRequest }>('POST', `/change-requests/${requestId}/close`, {
          outcome,
          note,
        });
        mergeRequests([changeRequest]);
        return changeRequest;
      }, true, (r) => (r.status === 'CANCELLED' ? `درخواست ${r.requestNo} لغو شد.` : `درخواست ${r.requestNo} تکمیل و بسته شد.`)),

    registerComplaint: (fields: ComplaintFields) =>
      run(async () => {
        const { complaint } = await api<{ complaint: Complaint }>('POST', '/complaints', { fields });
        mergeComplaints([complaint]);
        return complaint;
      }, true, (c) => `شکایت ${c.complaintNo} ثبت شد.`),

    updateComplaint: (complaint: Complaint, fields: ComplaintFields) =>
      run(async () => {
        const { complaint: saved } = await api<{ complaint: Complaint }>('PUT', `/complaints/${complaint.id}`, {
          rowVersion: complaint.rowVersion,
          fields,
        });
        mergeComplaints([saved]);
        return saved;
      }, true, (c) => `تغییرات شکایت ${c.complaintNo} ذخیره شد.`),

    /** Closes a complaint with the closer's e-signature */
    closeComplaint: (complaintId: string, note: string, password: string) =>
      run(async () => {
        const { complaint } = await api<{ complaint: Complaint }>('POST', `/complaints/${complaintId}/close`, { note, password });
        mergeComplaints([complaint]);
        return complaint;
      }, true, (c) => `شکایت ${c.complaintNo} بسته شد.`),

    submitMbr: (reviewed: MasterBatchRecord, password: string) =>
      run(async () => {
        const rowVersion = reviewedVersion(reviewed);
        const { mbr } = await api<{ mbr: MasterBatchRecord }>('POST', `/mbrs/${reviewed.id}/submit`, { password, rowVersion });
        savedDrafts.current.delete(reviewed.id);
        mergeMbrs([mbr]);
        return mbr;
      }, true, (m) => `${m.code} نسخهٔ ${toPersianDigits(m.version)} برای تأیید QA ارسال شد.`),

    returnMbrToDraft: (mbrId: string, note: string) =>
      run(async () => {
        const { mbr } = await api<{ mbr: MasterBatchRecord }>('POST', `/mbrs/${mbrId}/return`, { note });
        mergeMbrs([mbr]);
        return mbr;
      }, false, (m) => `${m.code} نسخهٔ ${toPersianDigits(m.version)} به پیش‌نویس برگشت.`),

    /** Deletes a draft version (reason required); pending autosaves of it are dropped */
    discardDraft: (mbrId: string, reason: string) =>
      run(async () => {
        await draftAutosave.current!.drop(mbrId);
        const { changeRequest } = await api<{ changeRequest: ChangeRequest | null }>('DELETE', `/mbrs/${mbrId}`, { reason });
        mergeRequests([changeRequest]);
        change((s) => withoutMbr(s, mbrId));
        dirtyDrafts.current.delete(mbrId);
        conflictedDrafts.current.delete(mbrId);
        savedDrafts.current.delete(mbrId);
        setDraftSaveState('idle');
      }, true, () => 'پیش‌نویس حذف شد.'),

    approveMbr: (reviewed: MasterBatchRecord, password: string) =>
      run(async () => {
        const rowVersion = reviewedVersion(reviewed);
        const { mbrs, changeRequest } = await api<{ mbrs: MasterBatchRecord[]; changeRequest: ChangeRequest | null }>(
          'POST',
          `/mbrs/${reviewed.id}/approve`,
          { password, rowVersion }
        );
        mergeMbrs(mbrs);
        mergeRequests([changeRequest]);
        return mbrs;
      }, true, () => 'MBR تأیید شد و لازم‌الاجراست.'),

    issueBatch: (mbrId: string, header: BatchIssueHeader) =>
      run(async () => {
        const { batch } = await api<{ batch: BprProduct }>('POST', `/mbrs/${mbrId}/batches`, { header });
        mergeBatches([batch], true);
        return batch;
      }, true, (b) => `بچ ${b.batchNo} صادر شد.`),

    issueBatchRange: (mbrId: string, header: BatchIssueHeader, range: BatchRangeIssue) =>
      run(async () => {
        const { batches } = await api<{ batches: BprProduct[] }>('POST', `/mbrs/${mbrId}/batches/range`, { header, ...range });
        mergeBatches([...batches].reverse(), true);
        return batches;
      }, true),

    /** Pellet production: issues the lots of a lot group together; returns them in lot order */
    issueLots: (mbrId: string, header: BatchIssueHeader, lotCount: number) =>
      run(async () => {
        const { batches } = await api<{ batches: BprProduct[] }>('POST', `/mbrs/${mbrId}/lots`, { header, lotCount });
        mergeBatches([...batches].reverse(), true);
        return batches;
      }, true, (bs) => `${toPersianDigits(bs.length)} لات صادر شد.`),

    updateBatchHeader: (batch: BprProduct, patch: BatchHeaderPatch, reason: string) =>
      run(async () => {
        const { batch: saved } = await api<{ batch: BprProduct }>('PATCH', `/batches/${batch.id}/header`, {
          rowVersion: batch.rowVersion,
          patch,
          reason,
        });
        mergeBatches([saved]);
        return saved;
      }, true, (b) => `سربرگ بچ ${b.batchNo} ذخیره شد.`),

    /** Requests a reprocess batch of a parent batch; it waits for the QA manager's approval */
    requestReprocess: (
      parentBatchId: string,
      input: { methodMbrId: string; reason: string; header: Omit<BatchIssueHeader, 'batchNo'> }
    ) =>
      run(async () => {
        const res = await api<{ batch: BprProduct; parent: BprProduct }>('POST', `/batches/${parentBatchId}/reprocess`, input);
        mergeBatches([res.batch], true);
        mergeBatches([res.parent]);
        return res.batch;
      }, true, (b) => `بچ ری‌پروسس ${b.batchNo} ثبت شد و منتظر تأیید مدیر QA است.`),

    /** Administrator: moves a product (versions, batches, its methods) to another line, signed */
    moveProductToLine: (productId: string, input: { unitId: ProductionUnitId; reason: string; password: string }) =>
      run(async () => {
        const res = await api<{ mbrs: MasterBatchRecord[]; batches: BprProduct[] }>('POST', `/products/${productId}/move`, input);
        mergeMbrs(res.mbrs);
        mergeBatches(res.batches);
        return res;
      }, true, () => 'محصول به خط تولید جدید منتقل شد.'),

    /** Hand-over of the paper record, checked by eye: date, deviation and final yield (signed) */
    recordReturn: (batchId: string, input: ReturnCheckInput & { password: string }) =>
      run(async () => {
        const { batch } = await api<{ batch: BprProduct }>('POST', `/batches/${batchId}/return`, input);
        mergeBatches([batch]);
        return batch;
      }, true, (b) => `برگشت بچ ${b.batchNo} ثبت شد.`),

    /** Administrator: corrects a product's Persian name on every version and batch, signed */
    renameProduct: (productId: string, input: { nameFa: string; reason: string; password: string }) =>
      run(async () => {
        const res = await api<{ mbrs: MasterBatchRecord[]; batches: BprProduct[] }>('POST', `/products/${productId}/rename`, input);
        mergeMbrs(res.mbrs);
        mergeBatches(res.batches);
        return res;
      }, true, () => 'نام محصول اصلاح شد.'),

    /** Issues a blended batch of the parent batch's product; printable right away */
    createBlend: (
      parentBatchId: string,
      input: { methodMbrId: string; header: BatchIssueHeader; sourceBatchNos: string[] }
    ) =>
      run(async () => {
        const { batch } = await api<{ batch: BprProduct }>('POST', `/batches/${parentBatchId}/blend`, input);
        mergeBatches([batch], true);
        return batch;
      }, true, (b) => `بچ مخلوطی ${b.batchNo} صادر شد.`),

    /** Reprocess started from the method; the parent is a batch number (in the software or issued before it) */
    requestReprocessByNo: (input: {
      methodMbrId: string;
      parentBatchNo: string;
      reason: string;
      header: Omit<BatchIssueHeader, 'batchNo'>;
    }) =>
      run(async () => {
        const res = await api<{ batch: BprProduct; parent: BprProduct | null }>('POST', '/reprocess', input);
        mergeBatches([res.batch], true);
        if (res.parent) mergeBatches([res.parent]);
        return res.batch;
      }, true, (b) => `بچ ری‌پروسس ${b.batchNo} ثبت شد و منتظر تأیید مدیر QA است.`),

    /** Blended batch issued from the blending method itself */
    createBlendFromMethod: (methodMbrId: string, input: { header: BatchIssueHeader; sourceBatchNos: string[] }) =>
      run(async () => {
        const { batch } = await api<{ batch: BprProduct }>('POST', `/mbrs/${methodMbrId}/blend`, input);
        mergeBatches([batch], true);
        return batch;
      }, true, (b) => `بچ مخلوطی ${b.batchNo} صادر شد.`),

    approveReprocess: (batchId: string, password: string) =>
      run(async () => {
        const { batch } = await api<{ batch: BprProduct }>('POST', `/batches/${batchId}/reprocess/approve`, { password });
        mergeBatches([batch]);
        return batch;
      }, true, (b) => `ری‌پروسس ${b.batchNo} تأیید شد.`),

    /** Destruction of an archived record after its retention (e-signed) */
    recordDestruction: (batchId: string, input: { dateFa: string; reference: string; note: string; password: string }) =>
      run(async () => {
        const { batch } = await api<{ batch: BprProduct }>('POST', `/batches/${batchId}/destruction`, input);
        mergeBatches([batch]);
        return batch;
      }, true, (b) => `امحای بچ‌رکورد ${b.batchNo} ثبت شد.`),

    /** QA decision on a deviation or an out-of-range yield (e-signed) */
    reviewDeviation: (batchId: string, input: { decision: QaReviewDecision; note: string; password: string }) =>
      run(async () => {
        const { batch } = await api<{ batch: BprProduct }>('POST', `/batches/${batchId}/qa-review`, input);
        mergeBatches([batch]);
        return batch;
      }, true, (b) => `تصمیم QA برای بچ ${b.batchNo} ثبت شد.`),

    /** Rejects a pending reprocess batch, which is removed */
    rejectReprocess: (batchId: string, reason: string) =>
      run(async () => {
        const { parent } = await api<{ id: string; parent: BprProduct | null }>('POST', `/batches/${batchId}/reprocess/reject`, { reason });
        change((s) => withoutBatch(s, batchId));
        if (parent) mergeBatches([parent]);
        return parent;
      }, true, () => 'درخواست ری‌پروسس رد شد.'),

    /** The server's PDF of an MBR specimen, shown in `win` (a tab the click opened), else downloaded */
    openSpecimenPdf: (mbrId: string, win: Window | null) => run(() => openFile(`/mbrs/${mbrId}/pdf`, win)),
  };
}

export type Catalog = ReturnType<typeof useCatalog>;
