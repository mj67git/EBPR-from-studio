import React, { useState } from 'react';
import { FileUp } from 'lucide-react';
import { api } from '../api/client';
import { isoFa } from '../domain/auditLabels';
import { SignatureDialog } from './SignatureDialog';
import { ReasonDialog } from './ui/Dialog';
import { notifySuccess } from './ui/Toast';

/**
 * Administrator switch for the initial load of existing batch records: while on, QA may import
 * Word records without a change request. It sets change control aside, so every change is
 * audited with its reason and signed; while on, the page says since when and by whom.
 */
export function InitialLoadSetting({
  initial,
  since,
  onChanged,
}: {
  initial: boolean;
  /** When it was turned on and by whom, while it is on */
  since: { atIso: string; by: string } | null;
  onChanged: () => void;
}) {
  const [enabled, setEnabled] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  /** The reason given, waiting for the signature */
  const [reason, setReason] = useState<string | null>(null);
  const meaning = `${enabled ? 'غیرفعال' : 'فعال'} کردن ورود اولیهٔ سوابق موجود`;

  return (
    <section className={`card p-4 flex flex-wrap items-center justify-between gap-3 ${enabled ? 'border-amber-300 bg-amber-50/50' : ''}`}>
      <div className="space-y-1 max-w-3xl">
        <h2 className="section-title flex items-center gap-2">
          <FileUp className="w-4 h-4 text-brand-800" />
          ورود اولیه سوابق موجود
          <span className={`chip ${enabled ? 'chip-warning' : 'chip-neutral'}`}>{enabled ? 'فعال' : 'غیرفعال'}</span>
        </h2>
        {enabled && since && (
          <p className="font-semibold text-amber-900">
            فعال از {isoFa(since.atIso, true)} توسط {since.by}
          </p>
        )}
        <p className="text-slate-600 leading-6">
          وقتی فعال است، کارشناس QA می‌تواند بچ‌رکوردهای موجود را بدون درخواست ایجاد / تغییر از Word وارد کند؛ دلیل «ورود اولیه»
          ثبت می‌شود و هر بچ‌رکورد مثل همیشه تا تأیید مدیر QA پیش‌نویس می‌ماند. پس از پایان ورود سوابق، آن را غیرفعال کنید. فعال و
          غیرفعال کردن آن با امضای الکترونیکی ثبت می‌شود.
        </p>
      </div>
      <button type="button" onClick={() => setConfirming(true)} className={`btn ${enabled ? 'btn-secondary' : 'btn-primary'}`}>
        {enabled ? 'غیرفعال کردن' : 'فعال کردن'}
      </button>
      {confirming && (
        <ReasonDialog
          title={`${enabled ? 'غیرفعال' : 'فعال'} کردن ورود اولیه سوابق موجود`}
          icon={FileUp}
          description="در گام بعد امضای الکترونیکی خواسته می‌شود."
          label="دلیل"
          placeholder={enabled ? 'مثلاً ورود سوابق تمام شد' : 'مثلاً ورود بچ‌رکوردهای موجود هنگام راه‌اندازی سامانه'}
          confirmLabel="ادامه و امضا"
          signs
          onConfirm={async (r) => setReason(r)}
          onClose={() => setConfirming(false)}
        />
      )}
      {reason !== null && (
        <SignatureDialog
          meaning={meaning}
          onSign={async (password) => {
            const r = await api<{ initialLoadEnabled: boolean }>('PUT', '/settings/initial-load', { enabled: !enabled, reason, password });
            setEnabled(r.initialLoadEnabled);
            onChanged();
            notifySuccess(r.initialLoadEnabled ? 'ورود اولیه فعال شد.' : 'ورود اولیه غیرفعال شد.');
          }}
          onClose={() => setReason(null)}
        />
      )}
    </section>
  );
}
