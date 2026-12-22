import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import { QualityAlertDays } from '../domain/qualityAlerts';
import { toPersianDigits } from '../utils/pagination';
import { toEnglishDigits } from '../utils/shamsiDate';
import { ReasonDialog } from './ui/Dialog';
import { notifySuccess } from './ui/Toast';

const FIELDS: Array<{ key: keyof QualityAlertDays; label: string; hint: string }> = [
  { key: 'complaint', label: 'شکایت مشتری باز', hint: 'از تاریخ دریافت شکایت' },
  { key: 'changeRequest', label: 'درخواست ایجاد / تغییر باز', hint: 'از تاریخ ثبت درخواست' },
];

/**
 * Administrator setting: days an open complaint or change request may wait before the quality registers, the inbox and the dashboard flag it as late.
 */
export function QualityAlertSetting({ initial, onChanged }: { initial: QualityAlertDays; onChanged: () => void }) {
  const [days, setDays] = useState<QualityAlertDays>(initial);
  const [draft, setDraft] = useState<Record<keyof QualityAlertDays, string>>({
    complaint: String(initial.complaint),
    changeRequest: String(initial.changeRequest),
  });
  const [confirming, setConfirming] = useState(false);

  const value: QualityAlertDays = { complaint: Number(draft.complaint), changeRequest: Number(draft.changeRequest) };
  const valid = FIELDS.every((f) => Number.isInteger(value[f.key]) && value[f.key] >= 1 && value[f.key] <= 365);
  const changed = FIELDS.some((f) => value[f.key] !== days[f.key]);
  return (
    <section className="card p-4 space-y-3">
      <div className="space-y-1 max-w-3xl">
        <h2 className="section-title flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand-800" />
          مهلت‌های دفترهای کیفیت
        </h2>
        <p className="text-slate-600 leading-6">
          موردی که بیش از این مدت باز بماند، در فهرست دفتر، کارتابل و داشبورد مدیریتی با «دیرکرد» نشان داده می‌شود.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && changed) setConfirming(true);
        }}
      >
        {FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="block font-semibold text-slate-700 mb-1">{f.label}</span>
            <span className="flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={toPersianDigits(draft[f.key])}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: toEnglishDigits(e.target.value).replace(/\D/g, '').slice(0, 3) }))}
                className="field w-20 font-mono-num text-center"
                aria-describedby={`quality-alert-${f.key}-hint`}
              />
              <span className="text-slate-600">روز</span>
            </span>
            <span id={`quality-alert-${f.key}-hint`} className="block text-xs text-slate-600 mt-1">
              {f.hint}
            </span>
          </label>
        ))}
        <button type="submit" disabled={!valid || !changed} className="btn btn-secondary">
          ثبت
        </button>
      </form>
      {confirming && (
        <ReasonDialog
          title="تغییر مهلت‌های دفترهای کیفیت"
          icon={ShieldCheck}
          label="دلیل"
          placeholder="مثلاً طبق تصمیم جلسهٔ بازنگری مدیریت"
          confirmLabel="ثبت"
          onConfirm={async (reason) => {
            const r = await api<{ qualityAlertDays: QualityAlertDays }>('PUT', '/settings/quality-alert-days', { days: value, reason });
            setDays(r.qualityAlertDays);
            onChanged();
            notifySuccess('مهلت‌های دفترهای کیفیت ذخیره شد.');
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </section>
  );
}
