import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileUp, Loader2, PenLine, ScanLine, XCircle } from 'lucide-react';
import { api, ApiError, authHeaders } from '../api/client';
import type { BatchDocumentMeta } from '../api/types';
import { Issuance, ISSUANCE_STATUS_LABELS_FA, ReconciliationReport, SCAN_STATUS_LABELS_FA } from '../domain/issuance';
import { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { SignatureDialog } from './SignatureDialog';
import { Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { FieldHint, FieldLabel, FormContextStrip, FormFooter } from './ui/FormLayout';
import { notifySuccess } from './ui/Toast';

interface ReconciliationDialogProps {
  batch: BprProduct;
  /** Open printed copies (ISSUED / PRINTING) that must be closed before archiving */
  openCopies?: Issuance[];
  onDone: () => void;
  onClose: () => void;
}

/**
 * Page reconciliation of the returned paper record: each page's QR code is read with a
 * barcode scanner (types the code and Enter) or from a scanned PDF of the whole record.
 * The server verifies every code; the result is e-signed and the scan archived.
 */
export const ReconciliationDialog: React.FC<ReconciliationDialogProps> = ({ batch, openCopies = [], onDone, onClose }) => {
  const [codes, setCodes] = useState<string[]>([]);
  const [scannerInput, setScannerInput] = useState('');
  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [decodeProgress, setDecodeProgress] = useState<string | null>(null);
  const [unreadable, setUnreadable] = useState<number[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const scannerRef = useRef<HTMLInputElement>(null);
  // Set once the scan is uploaded, so a retry (e.g. wrong password) does not upload it twice
  const uploadedDocumentId = useRef<string | null>(null);

  // The server holds the signing key, so every change of the code list is checked there
  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api<{ report: ReconciliationReport }>('POST', `/batches/${batch.id}/reconciliation/check`, {
          codes,
        });
        if (!cancelled) setReport(res.report);
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'خطا در بررسی صفحات.');
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [codes, batch.id]);

  const addCodes = (text: string) => {
    const lines = text
      .split(/[\r\n]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length) setCodes((prev) => [...prev, ...lines]);
  };

  const readScan = async (file: File) => {
    setScanFile(file);
    uploadedDocumentId.current = null;
    setError(null);
    setDecodeProgress('در حال بارگذاری فایل…');
    try {
      const { decodeScannedPdf } = await import('../utils/scanDecode');
      const result = await decodeScannedPdf(file, (page, total) =>
        setDecodeProgress(`خواندن صفحهٔ ${toPersianDigits(page)} از ${toPersianDigits(total)}…`)
      );
      setUnreadable(result.unreadablePages);
      setCodes((prev) => [...prev, ...result.codes]);
    } catch {
      setError('فایل PDF قابل خواندن نیست.');
    } finally {
      setDecodeProgress(null);
    }
  };

  const submit = async (password: string) => {
    let documentId = uploadedDocumentId.current;
    if (scanFile && !documentId) {
      const res = await fetch(`/api/batches/${batch.id}/documents`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/pdf',
          'X-Requested-With': 'bpr',
          'X-File-Name': encodeURIComponent(scanFile.name),
          ...authHeaders(),
        },
        body: scanFile,
      });
      const data = (await res.json().catch(() => null)) as { document?: BatchDocumentMeta; error?: string } | null;
      if (!res.ok || !data?.document) throw new ApiError(data?.error || 'بارگذاری فایل اسکن ناموفق بود.', res.status);
      documentId = data.document.id;
      uploadedDocumentId.current = documentId;
    }
    const result = await api<{ record?: { report?: ReconciliationReport } }>('POST', `/batches/${batch.id}/reconciliation`, {
      codes,
      note,
      documentId,
      password,
    });
    const remaining = result.record?.report?.outstandingCopies?.length ?? 0;
    const hasPrinting = openCopies.some((copy) => copy.status === 'PRINTING');
    if (remaining === 0 && !hasPrinting) {
      notifySuccess(`تمام نسخه‌های چاپی باز بچ ${batch.batchNo} تطبیق شدند؛ اکنون می‌توانید بایگانی را ثبت کنید.`);
    } else {
      notifySuccess(
        remaining > 0
          ? `صفحات دریافت‌شدهٔ بچ ${batch.batchNo} ثبت شدند؛ ${toPersianDigits(remaining)} نسخه هنوز باز است.`
          : `صفحات دریافت‌شدهٔ بچ ${batch.batchNo} ثبت شدند. نسخه‌های ناقص تا دریافت همهٔ صفحات باز می‌مانند.`
      );
    }
    onDone();
    onClose();
  };

  const pageStatus = (p: number) => report?.foundPages.includes(p);
  const problems = report?.results.filter((r) => r.status !== 'OK') ?? [];
  const needsNote = !!report && !report.complete;

  const missing: string[] = [];
  if (!report || report.totalPages === 0) missing.push('نسخهٔ چاپی قابل تطبیق');
  else if (needsNote && !note.trim()) missing.push('توضیحات تطبیق ناقص');

  const disabled = !report || report.totalPages === 0 || checking || (needsNote && !note.trim());
  const dirty = codes.length > 0 || note.trim() !== '' || !!scanFile;

  return (
    <>
      <Dialog
        title={`تطبیق صفحات برگشتی بچ ${batch.batchNo}`}
        icon={ScanLine}
        subtitle="کد QR هر صفحه را با بارکدخوان بخوانید یا فایل اسکن کامل بچ‌رکورد را بارگذاری کنید."
        onClose={onClose}
        width="max-w-4xl"
        bodyClassName="min-h-0 flex-1 flex flex-col text-sm"
        dirty={dirty && !signing}
      >
        <FormContextStrip
          items={[
            batch.nameFa ? { label: 'محصول', value: batch.nameFa } : null,
            report ? { label: 'تعداد صفحات', value: `${toPersianDigits(report.totalPages)} صفحه`, mono: true } : null,
            { label: 'کدهای خوانده‌شده', value: toPersianDigits(codes.length), mono: true },
            report
              ? {
                  label: 'وضعیت',
                  value: report.complete
                    ? 'کامل'
                    : `${toPersianDigits(report.missingPages.length)} صفحه ناموجود`,
                }
              : null,
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {openCopies.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs space-y-1.5">
              <div className="font-bold text-slate-800">
                نسخه‌های باز نیازمند تطبیق ({toPersianDigits(openCopies.length)})
              </div>
              <div className="flex flex-wrap gap-2">
                {openCopies.map((copy) => (
                  <span
                    key={copy.id}
                    className={`chip ${copy.status === 'PRINTING' ? 'chip-warning' : 'chip-info'}`}
                  >
                    <span className="font-mono-num font-bold" dir="ltr">
                      {copy.serial}
                    </span>
                    <span>
                      — {copy.pages ? `صفحات ${toPersianDigits(copy.pages.join('، '))}` : 'کل سند'}
                      {copy.status === 'PRINTING' ? ` (${ISSUANCE_STATUS_LABELS_FA.PRINTING})` : ''}
                    </span>
                  </span>
                ))}
              </div>
              {openCopies.some((copy) => copy.status === 'PRINTING') && (
                <div className="text-amber-900 leading-5">
                  نسخهٔ «در حال چاپ» با اسکن QR بسته نمی‌شود؛ اگر چاپ متوقف شده است، از جدول نسخه‌های چاپی کنترل‌شده گزینهٔ «ثبت چاپ ناموفق» را بزنید.
                </div>
              )}
            </div>
          )}

          <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3.5">
            <label className="block space-y-1.5">
              <FieldLabel>بارکدخوان (هر کد + Enter)</FieldLabel>
              <input
                ref={scannerRef}
                autoFocus
                dir="ltr"
                value={scannerInput}
                onChange={(e) => setScannerInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCodes(scannerInput);
                    setScannerInput('');
                  }
                }}
                onPaste={(e) => {
                  const text = e.clipboardData.getData('text');
                  if (/[\r\n]/.test(text)) {
                    e.preventDefault();
                    addCodes(text);
                  }
                }}
                placeholder="BPR1:..."
                className="field font-mono-num"
              />
            </label>

            <label className="flex items-center justify-center gap-2 border-2 border-dashed border-slate-300 hover:border-brand-500 hover:bg-brand-50/30 transition-colors rounded-xl p-4 cursor-pointer text-slate-700">
              <FileUp className="w-5 h-5 shrink-0 text-brand-700" aria-hidden="true" />
              <span className="font-semibold text-sm truncate">
                {scanFile ? scanFile.name : 'خواندن QR از فایل اسکن PDF (و بایگانی فایل)'}
              </span>
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void readScan(f);
                  e.target.value = '';
                }}
              />
            </label>
            {decodeProgress && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-brand-700" aria-hidden="true" /> {decodeProgress}
              </div>
            )}
            {unreadable.length > 0 && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-5">
                در صفحات {toPersianDigits(unreadable.join('، '))} فایل اسکن، کد QR خوانده نشد؛ آن صفحات را با بارکدخوان
                بخوانید یا اسکن را با کیفیت بهتر تکرار کنید.
              </div>
            )}

            {codes.length > 0 && (
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>
                  کدهای خوانده‌شده: <strong className="font-mono-num text-slate-800">{toPersianDigits(codes.length)}</strong>
                </span>
                <button type="button" onClick={() => setCodes([])} className="text-red-700 hover:text-red-800 underline cursor-pointer">
                  پاک کردن کدها
                </button>
              </div>
            )}

            <label className="block space-y-1.5">
              <FieldLabel required={needsNote} optional={!needsNote}>
                توضیحات تطبیق
              </FieldLabel>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="مثلاً شمارهٔ فرم انحراف یا علت نبود صفحات…"
                className="field"
              />
              <FieldHint>برای ثبت تطبیق ناقص وارد کردن توضیح الزامی است.</FieldHint>
            </label>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">
                وضعیت صفحات بچ‌رکورد ({toPersianDigits(report?.totalPages ?? 0)} صفحه)
              </span>
              {checking && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-slate-500" aria-hidden="true" />}
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {Array.from({ length: report?.totalPages ?? 0 }, (_, i) => i + 1).map((p) => (
                <div
                  key={p}
                  className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-xs font-semibold font-mono-num ${
                    pageStatus(p)
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  {pageStatus(p) ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                  {toPersianDigits(p)}
                </div>
              ))}
            </div>
            {problems.length > 0 && (
              <div className="space-y-1 rounded-lg border border-red-200 bg-red-50/60 px-3 py-2 text-xs">
                <div className="font-bold text-red-800">موارد نیازمند بررسی:</div>
                {problems.map((r, i) => (
                  <div key={i} className="flex flex-wrap gap-2 text-red-900">
                    <span className="font-semibold">{SCAN_STATUS_LABELS_FA[r.status]}</span>
                    <span className="font-mono-num text-slate-600 break-all" dir="ltr">
                      {r.serial ? `${r.serial} p.${r.page}` : r.code}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {report && (
              <div
                className={`px-3 py-2 rounded-lg text-xs font-semibold leading-5 ${
                  report.complete
                    ? 'bg-emerald-50 border border-emerald-300 text-emerald-900'
                    : 'bg-amber-50 border border-amber-300 text-amber-900'
                }`}
              >
                {report.complete
                  ? 'همهٔ صفحات از نسخه‌های معتبر دریافت شد.'
                  : `صفحات ناموجود: ${toPersianDigits(report.missingPages.join('، ')) || '—'}`}
              </div>
            )}
          </div>
          </div>
        </div>

        {error && <ErrorNotice className="mx-5 mb-3">{error}</ErrorNotice>}

        <FormFooter
          missing={checking ? [] : missing}
          hint={checking ? 'در حال بررسی کدهای صفحات…' : 'ثبت با امضای الکترونیکی انجام می‌شود.'}
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setSigning(true)}
            className="btn btn-sign"
          >
            <PenLine className="w-4 h-4 btn-sign-icon" aria-hidden="true" />
            ثبت و امضا
          </button>
        </FormFooter>
      </Dialog>

      {/* Beside the dialog, not inside it: its panel is animated, and a fixed layer inside a
          transformed box would be placed against the box instead of the screen */}
      {signing && (
        <SignatureDialog
          meaning={`تأیید تطبیق صفحات برگشتی بچ ${batch.batchNo}`}
          onSign={submit}
          onClose={() => setSigning(false)}
        />
      )}
    </>
  );
};
