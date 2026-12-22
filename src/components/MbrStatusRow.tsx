import React, { useEffect, useState } from 'react';
import { AlertTriangle, CloudCheck, Loader2, PenLine, ScrollText } from 'lucide-react';
import { LifecycleStepper, mbrLifecycle } from './LifecycleStepper';
import { api } from '../api/client';
import type { SignatureInfo } from '../api/types';
import { MBR_STATUS_LABELS_FA } from '../domain/mbr';
import type { SaveState } from '../state/useCatalog';
import { MasterBatchRecord, MbrStatus } from '../types/bpr';
import { isoFa } from '../domain/auditLabels';

/** Status chip variants of the design system (see index.css) */
export const MBR_STATUS_BADGE_CLASSES: Record<MbrStatus, string> = {
  DRAFT: 'chip-warning',
  IN_REVIEW: 'chip-info',
  EFFECTIVE: 'chip-success',
  SUPERSEDED: 'chip-neutral',
};

const HISTORY_ACTION_LABELS: Record<MasterBatchRecord['history'][number]['action'], string> = {
  CREATED: 'ایجاد نسخه',
  SUBMITTED: 'ارسال برای تأیید',
  RETURNED_TO_DRAFT: 'برگشت به پیش‌نویس',
  APPROVED: 'تأیید و لازم‌الاجرا',
  SUPERSEDED: 'منسوخ شد',
};

const SAVE_STATE_LABEL: Record<SaveState, string> = {
  idle: '',
  saving: 'در حال ذخیره…',
  saved: 'ذخیره شد',
  error: 'ذخیره نشد',
  conflict: 'جای دیگری تغییر کرده؛ ذخیره نشد',
};

/** The draft's save state, in words and an icon; a failed save can be sent again */
export function DraftSaveStatus({ state, onRetry }: { state: SaveState; onRetry?: () => void }) {
  if (state === 'idle') return null;
  const failed = state === 'error' || state === 'conflict';
  return (
    <span role="status" className={`inline-flex items-center gap-1 text-xs font-semibold ${failed ? 'text-red-700' : 'text-slate-600'}`}>
      {state === 'saving' ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      ) : failed ? (
        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
      ) : (
        <CloudCheck className="w-3.5 h-3.5" aria-hidden="true" />
      )}
      {SAVE_STATE_LABEL[state]}
      {state === 'error' && onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-sm btn-ghost text-red-800 underline underline-offset-2">
          تلاش دوباره
        </button>
      )}
    </span>
  );
}

/**
 * The draft was saved elsewhere (another user or window) while it was edited here: the edits here
 * are still on screen and the user chooses which version is kept
 */
export function DraftConflictNotice({ onResolve }: { onResolve: (choice: 'mine' | 'theirs') => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const choose = async (choice: 'mine' | 'theirs') => {
    setBusy(true);
    try {
      await onResolve(choice);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 space-y-2">
      <p className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          این پیش‌نویس هم‌زمان جای دیگری (کاربر یا پنجرهٔ دیگر) تغییر کرده است. تغییرات شما روی همین صفحه مانده ولی
          <b> ذخیره نشده</b> است.
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => choose('mine')} className="btn btn-sm btn-primary">
          ذخیرهٔ نسخهٔ من روی آن
        </button>
        <button type="button" disabled={busy} onClick={() => choose('theirs')} className="btn btn-sm btn-secondary">
          کنار گذاشتن تغییرات من و دیدن نسخهٔ ذخیره‌شده
        </button>
      </div>
    </div>
  );
}

/**
 * Status row of one Master Batch Record version: lifecycle, change reason, approval and the
 * draft's save state; the history and e-signatures open below it. Workflow actions live in the
 * page toolbar.
 */
export const MbrStatusRow: React.FC<{
  mbr: MasterBatchRecord;
  draftSaveState: SaveState;
  onRetrySave?: () => void;
  onResolveConflict?: (choice: 'mine' | 'theirs') => void | Promise<void>;
  showHistory: boolean;
  /** The version's audit trail: every recorded event, with the fields each draft save changed */
  auditHref?: string;
}> = ({ mbr, draftSaveState, onRetrySave, onResolveConflict, showHistory, auditHref }) => {
  const [sigState, setSigState] = useState<{ list: SignatureInfo[] | null; error: boolean }>({ list: null, error: false });

  useEffect(() => {
    setSigState({ list: null, error: false });
    if (!showHistory) return;
    let cancelled = false;
    api<{ signatures: SignatureInfo[] }>('GET', `/signatures?entityType=MBR&entityId=${encodeURIComponent(mbr.id)}`)
      .then((res) => !cancelled && setSigState({ list: res.signatures, error: false }))
      .catch(() => !cancelled && setSigState({ list: null, error: true }));
    return () => {
      cancelled = true;
    };
  }, [showHistory, mbr.id, mbr.status]);

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <LifecycleStepper steps={mbrLifecycle(mbr.status)} />
        {mbr.status === 'SUPERSEDED' && <span className="chip chip-neutral">منسوخ — فقط جهت سابقه</span>}
        <span className="text-slate-600 min-w-0">
          دلیل تغییر: {mbr.changeReason}
        </span>
        {mbr.approvedBy && mbr.status !== 'DRAFT' && mbr.status !== 'IN_REVIEW' && (
          <span className="text-slate-600">
            تأیید: {mbr.approvedBy}
            {mbr.approvedAtIso && `، ${isoFa(mbr.approvedAtIso)}`}
          </span>
        )}
        {auditHref && (
          <a href={auditHref} className="chip chip-neutral hover:bg-slate-200" title="همهٔ رویدادهای ثبت‌شده برای این نسخه، با فیلدهایی که هر ذخیرهٔ پیش‌نویس تغییر داده است">
            <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />
            سابقهٔ ممیزی این نسخه
          </a>
        )}
        {mbr.status === 'DRAFT' && <DraftSaveStatus state={draftSaveState} onRetry={onRetrySave} />}
      </div>
      {mbr.status === 'DRAFT' && draftSaveState === 'conflict' && onResolveConflict && <DraftConflictNotice onResolve={onResolveConflict} />}

      {showHistory && (
        <div className="card px-3.5 py-3 grid gap-3 md:grid-cols-2">
          <ol className="space-y-1 text-slate-700">
            {mbr.history.map((h, idx) => (
              <li key={idx} className="flex flex-wrap gap-2">
                <span className="font-mono-num text-slate-600" dir="ltr">
                  {isoFa(h.atIso, true)}
                </span>
                <span className="font-bold">{HISTORY_ACTION_LABELS[h.action]}</span>
                <span>توسط {h.by}</span>
                {h.note && <span className="text-slate-600">— {h.note}</span>}
              </li>
            ))}
          </ol>
          <div className="space-y-1">
            <div className="font-bold text-slate-700 flex items-center gap-1">
              <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
              امضاهای الکترونیکی
            </div>
            {sigState.error && (
              <div role="alert" className="text-red-700 font-semibold">
                دریافت امضاهای الکترونیکی ناموفق بود.
              </div>
            )}
            {!sigState.error && sigState.list === null && <div className="text-slate-600" role="status">در حال بارگذاری…</div>}
            {!sigState.error && sigState.list?.length === 0 && <div className="text-slate-600">امضایی ثبت نشده است.</div>}
            {!sigState.error && sigState.list?.map((s) => (
              <div key={s.id} className="flex flex-wrap gap-2">
                <span className="font-mono-num text-slate-600" dir="ltr">
                  {isoFa(s.signedAt, true)}
                </span>
                <span className="font-bold">{s.fullName}</span>
                <span className="text-slate-600">{s.meaning}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
