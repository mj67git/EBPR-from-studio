import type { TrackingEdit, TrackingField } from '../state/trackingEdits';

const names: Record<TrackingField, string> = {
  issueDateFa: 'تاریخ صدور شمسی', issueDateEn: 'تاریخ صدور میلادی', permissionDateFa: 'تاریخ مجوز',
  shamsiYear: 'سال شمسی', returnDateFa: 'تاریخ برگشت', archiveDateFa: 'تاریخ بایگانی',
  expiryDateFa: 'تاریخ انقضا', hasDeviation: 'وجود انحراف', deviationDescription: 'شرح انحراف',
  isReprocessed: 'ری‌پروسس', reprocessReason: 'دلیل ری‌پروسس',
};

const display = (value: unknown) =>
  typeof value === 'boolean' ? (value ? 'بله' : 'خیر') : String(value ?? '') || 'خالی';

export function TrackingSaveNotice({ edit }: { edit: TrackingEdit }) {
  return <section className="no-print mx-4 mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
    <p role="status">بچ {edit.base.batchNo} — {edit.error || (edit.conflicts.length
      ? 'اطلاعات این بچ هم‌زمان ویرایش شده است. برای هر فیلد مقدار مورد نظر را انتخاب کنید.'
      : 'در حال ذخیرهٔ اطلاعات پیگیری…')}</p>
    {edit.conflicts.map(key => <fieldset key={key} className="mt-2 flex flex-wrap gap-2">
      <legend>{names[key]}</legend>
      <button type="button" className="btn btn-ghost" onClick={() => edit.resolve(key, true)}>
        واردشده توسط شما: {display(edit.patch[key])}
      </button>
      <button type="button" className="btn btn-ghost" onClick={() => edit.resolve(key, false)}>
        ذخیره‌شده در سامانه: {display(edit.base[key])}
      </button>
    </fieldset>)}
    {edit.error && <button type="button" className="btn btn-ghost" onClick={() => edit.schedule()}>تلاش مجدد</button>}
  </section>;
}
