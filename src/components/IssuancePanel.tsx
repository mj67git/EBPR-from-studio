import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, FileText, Loader2, Printer, RotateCcw, ScanLine, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Issuance, ISSUANCE_STATUS_LABELS_FA, IssuanceStatus, parsePageList } from '../domain/issuance';
import type { BatchIssuance } from '../hooks/useBatchIssuance';
import { toPersianDigits } from '../utils/pagination';
import { Dialog, ReasonDialog } from './ui/Dialog';
import { SignatureDialog } from './SignatureDialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { isoFa } from '../domain/auditLabels';

/** Status chip variants of the design system (see index.css) */
const STATUS_CLASSES: Record<IssuanceStatus, string> = {
  REQUESTED: 'chip-info',
  APPROVED: 'chip-info',
  REJECTED: 'chip-neutral',
  PRINTING: 'chip-warning',
  FAILED: 'chip-danger',
  ISSUED: 'chip-info',
  VOIDED: 'chip-neutral line-through',
  RETURNED: 'chip-neutral',
};

const fmt = (iso: string | null) => isoFa(iso, true);

/**
 * Register of the controlled paper copies of one batch: originals and reprints with their
 * approvals, plus page reconciliations and archived scans. Printing the original and recording
 * the return are the page's primary actions; reprint requests open from its menu.
 */
export const IssuancePanel: React.FC<{
  issuance: BatchIssuance;
  /** Fit status of the preview: printing is refused when content does not fit */
  canRender: boolean;
  batchId: string;
  /** The batch is archived or destroyed: the register is kept for reference, so it starts closed */
  settled?: boolean;
  /** The batch is waiting to be archived: open automatically when open/printing copies block archiving */
  highlightOpen?: boolean;
  /** Opens the QR reconciliation dialog for open printed copies */
  onReconcile?: () => void;
}> = ({ issuance, canRender, batchId, settled = false, highlightOpen = false, onReconcile }) => {
  const { can } = useAuth();
  const [approving, setApproving] = useState<Issuance | null>(null);
  const [rejecting, setRejecting] = useState<Issuance | null>(null);
  const [failing, setFailing] = useState<Issuance | null>(null);
  // Open while something may still be done; closed for a settled batch unless a request or error waits
  const [toggled, setToggled] = useState<boolean | null>(null);
  const { overview, copies, busy, error } = issuance;

  if (!overview) {
    return error ? (
      <ErrorNotice>{error}</ErrorNotice>
    ) : null;
  }
  if (copies.length === 0 && overview.reconciliations.length === 0 && !error) return null;

  const pending = copies.filter((c) => c.status === 'REQUESTED' || c.status === 'APPROVED').length;
  const failed = copies.filter((c) => c.status === 'FAILED').length;
  const openCount = copies.filter((c) => c.status === 'ISSUED').length;
  const printingCount = copies.filter((c) => c.status === 'PRINTING').length;
  // Compact by default so the A4 preview stays in view; open automatically when action is needed
  const needsAttention = pending > 0 || failed > 0 || !!error || (highlightOpen && (openCount > 0 || printingCount > 0));
  const expanded = toggled ?? (!settled && needsAttention ? true : needsAttention);
  const setExpanded = (f: (v: boolean) => boolean) => setToggled(f(expanded));

  return (
    <div className="card text-xs">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex flex-wrap items-center gap-2 px-3.5 py-2.5 pointer-coarse:min-h-11 cursor-pointer"
        title="هر نسخه سریال و کد QR صفحه‌به‌صفحه دارد؛ چاپ مجدد فقط با تأیید مدیر QA"
      >
        <ShieldCheck className="w-4 h-4 text-brand-800 shrink-0" aria-hidden="true" />
        <span className="section-title">نسخه‌های چاپی کنترل‌شده</span>
        <span className="chip chip-neutral">{toPersianDigits(copies.length)}</span>
        {pending > 0 && <span className="chip chip-info">{toPersianDigits(pending)} درخواست باز</span>}
        {openCount > 0 && (
          <span className={`chip ${highlightOpen ? 'chip-warning' : 'chip-info'}`}>
            {toPersianDigits(openCount)} نسخه باز{highlightOpen ? ' (مانع بایگانی)' : ''}
          </span>
        )}
        {printingCount > 0 && <span className="chip chip-warning">{toPersianDigits(printingCount)} در حال چاپ</span>}
        {failed > 0 && <span className="chip chip-danger">{toPersianDigits(failed)} ناموفق</span>}
        <ChevronDown className={`w-4 h-4 text-slate-600 ms-auto transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {expanded && (
        <div className="px-3.5 pb-3 space-y-3 border-t border-slate-100">
          {error && <ErrorNotice className="mt-3">{error}</ErrorNotice>}

          {copies.length > 0 && (
            <div className="overflow-x-auto">
              <table className="table-ui text-xs">
                <thead>
                  <tr>
                    <th scope="col">سریال</th>
                    <th scope="col">نوع</th>
                    <th scope="col">وضعیت</th>
                    <th scope="col">درخواست / دلیل</th>
                    <th scope="col">تأیید</th>
                    <th scope="col">چاپ</th>
                    <th scope="col">
                      <span className="sr-only">اقدام</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {copies.map((c) => (
                    <tr key={c.id} className="align-top">
                      <td className="p-2 font-mono-num font-bold" dir="ltr">
                        {c.serial}
                      </td>
                      <td className="p-2">
                        {c.kind === 'ORIGINAL' ? 'نسخه اصلی' : 'چاپ مجدد'}
                        <div className="text-slate-600">
                          {c.pages ? `صفحات ${toPersianDigits(c.pages.join('، '))}` : 'کل سند'}
                          {c.totalPages ? `، ${toPersianDigits(c.totalPages)} صفحه` : ''}
                        </div>
                      </td>
                      <td className="p-2">
                        <span className={`chip ${STATUS_CLASSES[c.status]}`}>{ISSUANCE_STATUS_LABELS_FA[c.status]}</span>
                        {c.voidReason && <div className="text-slate-600 mt-0.5">{c.voidReason}</div>}
                        {c.rejectionReason && <div className="text-slate-600 mt-0.5">{c.rejectionReason}</div>}
                      </td>
                      <td className="p-2">
                        {c.requestedBy}
                        <div className="text-slate-600">{fmt(c.requestedAt)}</div>
                        {c.reason && <div className="text-slate-700">{c.reason}</div>}
                      </td>
                      <td className="p-2">
                        {c.approvedBy ?? '—'}
                        {c.approvedAt && <div className="text-slate-600">{fmt(c.approvedAt)}</div>}
                      </td>
                      <td className="p-2">
                        {c.printedBy ?? '—'}
                        {c.printedAt && <div className="text-slate-600">{fmt(c.printedAt)}</div>}
                      </td>
                      <td className="p-2">
                        <div className="flex flex-wrap gap-1 justify-end">
                          {c.status === 'REQUESTED' && can('issuance.approve') && !c.requestedByMe && (
                            <>
                              <button type="button" onClick={() => setApproving(c)} className="btn btn-sm btn-primary">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> تأیید
                              </button>
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() => setRejecting(c)}
                                className="btn btn-sm btn-secondary"
                              >
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> رد
                              </button>
                            </>
                          )}
                          {c.status === 'REQUESTED' && c.requestedByMe && can('issuance.approve') && (
                            <span className="text-xs text-slate-600">تأیید این درخواست با فرد مستقل است.</span>
                          )}
                          {(c.status === 'APPROVED' || (c.status === 'FAILED' && c.kind === 'REPRINT' && c.approvedAt)) &&
                            can('document.print') && (
                              <button
                                type="button"
                                disabled={!canRender || busy !== null}
                                onClick={() => void issuance.printReprint(c)}
                                className="btn btn-sm btn-secondary"
                              >
                                {busy === 'print' ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                ) : (
                                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                {c.status === 'FAILED' ? 'چاپ دوباره' : 'چاپ'}
                              </button>
                            )}
                          {c.status === 'ISSUED' && can('batch.track') && onReconcile && (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={onReconcile}
                              className="btn btn-sm btn-secondary whitespace-nowrap"
                            >
                              <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                              تطبیق با بارکد
                            </button>
                          )}
                          {c.status === 'PRINTING' && can('issuance.approve') && (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => setFailing(c)}
                              className="btn btn-sm btn-secondary whitespace-nowrap"
                              title="اگر فرآیند چاپ متوقف یا قطع شده است، وضعیت را به «چاپ ناموفق» تغییر دهید"
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              ثبت چاپ ناموفق
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(overview.reconciliations.length > 0 || overview.documents.length > 0) && (
            <div className="border-t border-slate-100 pt-3 space-y-1.5">
              <div className="font-semibold text-slate-700">تطبیق صفحات و فایل‌های بایگانی‌شده</div>
              {overview.reconciliations.map((r) => (
                <div key={r.id} className="flex flex-wrap gap-2">
                  <span className={`font-bold ${r.complete ? 'text-emerald-800' : 'text-amber-800'}`}>
                    {r.report.method === 'VISUAL'
                      ? 'تحویل چشمی ثبت شد؛ تطبیق نسخه‌ها جداگانه انجام می‌شود'
                      : r.report.method === 'QR' && r.report.outstandingCopies?.length
                      ? `${r.complete ? 'صفحات این نوبت کامل' : 'تطبیق این نوبت ناقص'}؛ ${toPersianDigits(r.report.outstandingCopies.length)} نسخه هنوز باز است`
                      : r.complete
                        ? 'تطبیق کامل'
                        : `تطبیق ناقص (صفحات ناموجود: ${toPersianDigits(r.missingPages.join('، '))})`}
                  </span>
                  <span>توسط {r.performedBy}</span>
                  <span className="text-slate-600">{fmt(r.performedAt)}</span>
                  {r.note && <span className="text-slate-700">— {r.note}</span>}
                </div>
              ))}
              {overview.documents.map((d) => (
                <a
                  key={d.id}
                  href={`/api/batches/${batchId}/documents/${d.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-brand-800 underline w-fit"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {d.fileName} ({toPersianDigits((d.sizeBytes / 1024 / 1024).toFixed(1))} MB) — {d.uploadedBy}،{' '}
                  {fmt(d.uploadedAt)}
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {approving && (
        <SignatureDialog
          meaning={`تأیید چاپ مجدد ${approving.serial}${
            approving.pages ? ` (صفحات ${approving.pages.join('، ')})` : ''
          } بچ ${approving.batchNo}`}
          onSign={(password) => issuance.approveReprint(approving, password)}
          onClose={() => setApproving(null)}
        />
      )}

      {rejecting && (
        <ReasonDialog
          title={`رد درخواست چاپ مجدد ${rejecting.serial}`}
          icon={XCircle}
          label="دلیل رد"
          confirmLabel="رد درخواست"
          onConfirm={(reason) => issuance.rejectReprint(rejecting, reason)}
          onClose={() => setRejecting(null)}
        />
      )}

      {failing && (
        <ReasonDialog
          title={`ثبت چاپ ناموفق برای ${failing.serial}`}
          icon={XCircle}
          label="دلیل متوقف شدن چاپ (مثلاً قطع شدن سرور یا عدم تکمیل PDF)"
          confirmLabel="ثبت چاپ ناموفق"
          onConfirm={(reason) => issuance.markPrintFailed(failing, reason)}
          onClose={() => setFailing(null)}
        />
      )}
    </div>
  );
};

/** Reprint request: reason and optional page list (empty = the whole document) */
export function ReprintRequestDialog({ issuance, onClose }: { issuance: BatchIssuance; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [pagesText, setPagesText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pages = pagesText.trim() ? parsePageList(pagesText, issuance.fullTotal) : null;
  const pagesInvalid = !!pagesText.trim() && !pages;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await issuance.requestReprint(reason.trim(), pages);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت درخواست.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="درخواست چاپ مجدد" icon={RotateCcw} onClose={onClose}>
      <form onSubmit={submit} className="p-5 space-y-3 text-sm">
        <p className="text-slate-600 leading-relaxed">
          چاپ مجدد پس از تأیید یک مدیر QA دیگر انجام می‌شود. چاپ مجدد کل سند، نسخه‌های قبلی را باطل می‌کند.
        </p>
        <label className="block space-y-1.5">
          <span className="font-semibold text-slate-700">دلیل</span>
          <input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="مثلاً آسیب‌دیدگی یا مفقود شدن"
            className="field"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="font-semibold text-slate-700">صفحات</span>
          <input
            value={pagesText}
            onChange={(e) => setPagesText(e.target.value)}
            placeholder={`خالی = کل سند (${toPersianDigits(issuance.fullTotal)} صفحه)، مثلاً ۲، ۵-۷`}
            className={`field ${pagesInvalid ? 'border-red-500' : ''}`}
          />
          {pagesInvalid && <span className="text-red-700">شماره صفحات نامعتبر است.</span>}
        </label>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!reason.trim() || pagesInvalid || busy} className="btn btn-primary">
            {busy && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            ثبت درخواست
          </button>
        </div>
      </form>
    </Dialog>
  );
}
