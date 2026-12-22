import React, { useState } from 'react';
import { BellRing } from 'lucide-react';
import { api } from '../api/client';
import { toPersianDigits } from '../utils/pagination';
import { toEnglishDigits } from '../utils/shamsiDate';
import { ReasonDialog } from './ui/Dialog';
import { notifySuccess } from './ui/Toast';

/**
 * Administrator setting: days a batch may stay in one stage (in production, waiting for the QA
 * review, for archiving …) before the regulatory monitoring flags it (TEM-QA-SOP-022 note 9).
 */
export function StageAlertSetting({ initial, onChanged }: { initial: number; onChanged: () => void }) {
  const [days, setDays] = useState(initial);
  const [draft, setDraft] = useState(String(initial));
  const [confirming, setConfirming] = useState(false);

  const value = Number(draft);
  const valid = Number.isInteger(value) && value >= 1 && value <= 365;
  return (
    <section className="card p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1 max-w-3xl">
        <h2 className="section-title flex items-center gap-2">
          <BellRing className="w-4 h-4 text-brand-800" />
          مهلت هر مرحله در پایش بچ‌ها
          <span className="chip chip-neutral">{toPersianDigits(days)} روز</span>
        </h2>
        <p className="text-slate-600 leading-6">
          بچی که بیش از این مدت در یک مرحله بماند (در تولید، منتظر بررسی QA، منتظر صدور ری‌پروسس یا منتظر بایگانی) در «پایش و نگهداری»
          گزارش‌ها و کارتابل با هشدار نمایش داده می‌شود.
        </p>
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && value !== days) setConfirming(true);
        }}
      >
        <input
          id="stage-alert-days"
          type="text"
          inputMode="numeric"
          value={toPersianDigits(draft)}
          onChange={(e) => setDraft(toEnglishDigits(e.target.value).replace(/\D/g, '').slice(0, 3))}
          className="field w-20 font-mono-num text-center"
          aria-label="مهلت هر مرحله (روز)"
        />
        <span className="text-slate-600">روز</span>
        <button type="submit" disabled={!valid || value === days} className="btn btn-secondary">
          ثبت
        </button>
      </form>
      {confirming && (
        <ReasonDialog
          title={`تغییر مهلت هر مرحله به ${toPersianDigits(value)} روز`}
          icon={BellRing}
          label="دلیل"
          placeholder="مثلاً طبق تصمیم جلسهٔ بازنگری مدیریت"
          confirmLabel="ثبت"
          onConfirm={async (reason) => {
            const r = await api<{ stageAlertDays: number }>('PUT', '/settings/stage-alert-days', { days: value, reason });
            setDays(r.stageAlertDays);
            onChanged();
            notifySuccess('مهلت مراحل ذخیره شد.');
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </section>
  );
}
