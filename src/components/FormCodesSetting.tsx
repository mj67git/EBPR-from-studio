import React, { useMemo, useState } from 'react';
import { FileBadge, RotateCcw } from 'lucide-react';
import { api } from '../api/client';
import { DEFAULT_FORM_CODES, FORM_CODE_DEFINITIONS, FormCodeKey, isFormCode, SopReference, sopValidity } from '../domain/formCodes';
import { parseShamsiString, toEnglishDigits } from '../utils/shamsiDate';
import { toPersianDigits } from '../utils/pagination';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { ReasonDialog } from './ui/Dialog';
import { notifySuccess } from './ui/Toast';

type Settings = { formCodes: Record<FormCodeKey, string>; sopReference: SopReference };

/**
 * Administrator list of the codes printed on each form of a batch record (TEM-QA-SOP-022
 * annexes), and the SOP revision they follow with its end of validity. New batches keep the
 * codes they are issued with; every change is audited with its reason.
 */
export function FormCodesSetting({ initial, onChanged }: { initial: Settings; onChanged: () => void }) {
  const [saved, setSaved] = useState<Settings>(initial);
  const [draft, setDraft] = useState<Settings>(initial);
  const [confirming, setConfirming] = useState(false);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  // What the server would refuse, shown as it is typed: an empty code falls back to the default
  const badCodes = FORM_CODE_DEFINITIONS.filter((f) => (draft.formCodes[f.key] ?? '').trim() && !isFormCode(draft.formCodes[f.key]));
  const badSop = !isFormCode(draft.sopReference.code);
  const badDate = !parseShamsiString(toEnglishDigits(draft.sopReference.validUntilFa));
  const invalid = badCodes.length > 0 || badSop || badDate;
  const validity = sopValidity(saved.sopReference, Math.floor(Date.now() / 86_400_000));
  const setCode = (key: FormCodeKey, code: string) => setDraft({ ...draft, formCodes: { ...draft.formCodes, [key]: code } });

  return (
    <section className="card p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-3xl">
          <h2 className="section-title flex items-center gap-2">
            <FileBadge className="w-4 h-4 text-brand-800" />
            کد فرم‌های بچ‌رکورد
          </h2>
          <p className="text-slate-600 leading-6">
            کدی که پایین هر فرم چاپ می‌شود، طبق پیوست روش اجرایی. بچ‌های جدید با همین کدها صادر می‌شوند و کد هر بچ صادرشده ثابت
            می‌ماند؛ بچ‌های صادرشده پیش از این تنظیم و پیش‌نمایش MBR کدهای فعلی را نشان می‌دهند.
          </p>
        </div>
        <button type="button" disabled={!dirty || invalid} onClick={() => setConfirming(true)} className="btn btn-primary">
          ثبت تغییرات
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">روش اجرایی مرجع (کد و بازنگری)</span>
          <input
            id="sop-code"
            value={draft.sopReference.code}
            onChange={(e) => setDraft({ ...draft, sopReference: { ...draft.sopReference, code: e.target.value } })}
            className="field font-mono-num"
            dir="ltr"
            aria-invalid={badSop}
          />
        </label>
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">اعتبار تا</span>
          <ShamsiDatePicker
            value={draft.sopReference.validUntilFa}
            onChange={(fa) => setDraft({ ...draft, sopReference: { ...draft.sopReference, validUntilFa: fa } })}
            compact
          />
        </label>
        <span className={`chip ${validity.warn ? 'chip-warning' : 'chip-neutral'}`}>
          {validity.daysLeft === null
            ? 'تاریخ نامعتبر'
            : validity.daysLeft < 0
              ? 'اعتبار به پایان رسیده — بازنگری لازم است'
              : `${toPersianDigits(validity.daysLeft)} روز تا پایان اعتبار`}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="table-ui">
          <thead>
            <tr>
              <th className="p-2 text-right">فرم</th>
              <th className="p-2 text-right">کد چاپی</th>
              <th className="p-2">
                <span className="sr-only">بازگرداندن پیش‌فرض</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {FORM_CODE_DEFINITIONS.map((f) => {
              const value = draft.formCodes[f.key] ?? '';
              const changed = value !== DEFAULT_FORM_CODES[f.key];
              return (
                <tr key={f.key}>
                  <td className="p-2 text-slate-800">{f.titleFa}</td>
                  <td className="p-2">
                    <input
                      id={`form-code-${f.key}`}
                      value={value}
                      onChange={(e) => setCode(f.key, e.target.value)}
                      className={`field font-mono-num w-full sm:w-64 ${changed ? 'border-amber-400 bg-amber-50/50' : ''}`}
                      dir="ltr"
                      aria-label={`کد ${f.titleFa}`}
                      aria-invalid={badCodes.includes(f)}
                    />
                  </td>
                  <td className="p-2">
                    {changed && (
                      <button
                        type="button"
                        onClick={() => setCode(f.key, DEFAULT_FORM_CODES[f.key])}
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-brand-800 cursor-pointer"
                        title={`پیش‌فرض: ${DEFAULT_FORM_CODES[f.key]}`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        پیش‌فرض
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {invalid && (
        <p className="field-error" role="alert">
          {[
            badCodes.length > 0 && `کد ${badCodes.map((f) => `«${f.titleFa}»`).join('، ')} معتبر نیست`,
            badSop && 'کد روش اجرایی معتبر نیست',
            badDate && 'تاریخ اعتبار روش اجرایی معتبر نیست',
          ]
            .filter(Boolean)
            .join('؛ ')}
          . کد فقط حروف لاتین، عدد و نشانه‌های . / _ - دارد.
        </p>
      )}

      {confirming && (
        <ReasonDialog
          title="ثبت کد فرم‌های بچ‌رکورد"
          icon={FileBadge}
          label="دلیل"
          placeholder="مثلاً بازنگری فرم طبق نسخهٔ جدید روش اجرایی"
          confirmLabel="ثبت"
          onConfirm={async (reason) => {
            const r = await api<Settings>('PUT', '/settings/form-codes', { ...draft, reason });
            setSaved(r);
            setDraft(r);
            onChanged();
            notifySuccess('کد فرم‌ها ذخیره شد.');
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </section>
  );
}
