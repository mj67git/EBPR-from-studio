import React from 'react';
import { ArrowDown, ArrowUp, Plus, Split, Trash2 } from 'lucide-react';
import type {
  BprProduct,
  PrimaryWeighingItemConfig,
  SignatureBoxConfig,
  StageReconciliationRowConfig,
  TableFormMetaOverride,
} from '../../types/bpr';
import {
  cloneSignatures,
  DEFAULT_TABLE_FORM_META,
  FIXED_PAGE_LABELS_FA,
} from '../../domain/fixedPages';
import { FormCodeKey, formCodeOf } from '../../domain/formCodes';
import { rowId } from '../../domain/editorRows';
import { toPersianDigits } from '../../utils/pagination';
import { RichTextField } from '../ui/RichTextField';

export type FixedPageUpdate = (updater: (prev: BprProduct) => BprProduct) => void;

export function SectionCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
      <div className="space-y-0.5 border-b border-slate-100 pb-1.5">
        <h3 className="font-bold text-slate-800">{title}</h3>
        {hint && <p className="text-slate-600 leading-5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function TextRow({
  label,
  value,
  onChange,
  dir,
  multiline = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  dir?: 'ltr' | 'rtl' | 'auto';
  multiline?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="grid gap-1">
      <span className="font-semibold text-slate-700">{label}</span>
      {multiline ? (
        <textarea
          rows={3}
          dir={dir}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="field py-1.5 leading-5 resize-y"
        />
      ) : (
        <input
          type="text"
          dir={dir}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="field h-9"
        />
      )}
    </label>
  );
}

export function StringListEditor({
  title,
  items,
  addLabel,
  onChange,
  dir,
  multiline = false,
}: {
  title: string;
  items: string[];
  addLabel: string;
  onChange: (next: string[], ownStep: boolean) => void;
  dir?: 'ltr' | 'rtl' | 'auto';
  multiline?: boolean;
}) {
  const move = (from: number, to: number) => {
    const next = [...items];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">
          {title} ({toPersianDigits(items.length)})
        </span>
        <button
          type="button"
          onClick={() => onChange([...items, ''], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          {addLabel}
        </button>
      </div>
      <div className="space-y-1.5">
        {items.map((item, idx) => (
          <div key={idx} className="flex items-start gap-1.5">
            <span className="w-5 pt-2 text-center font-mono-num text-slate-500">{toPersianDigits(idx + 1)}</span>
            {multiline ? (
              <textarea
                rows={2}
                dir={dir}
                value={item}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = e.target.value;
                  onChange(next, false);
                }}
                className="field flex-1 py-1 leading-5 resize-y"
              />
            ) : (
              <input
                type="text"
                dir={dir}
                value={item}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = e.target.value;
                  onChange(next, false);
                }}
                className="field flex-1 h-8"
              />
            )}
            <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => move(idx, idx - 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                title="انتقال به بالا"
                aria-label="انتقال به بالا"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === items.length - 1}
                onClick={() => move(idx, idx + 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                title="انتقال به پایین"
                aria-label="انتقال به پایین"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChange(items.filter((_, i) => i !== idx), true)}
                className="btn btn-ghost btn-icon h-7 w-7 hover:text-red-700"
                title="حذف"
                aria-label="حذف"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PrimaryWeighingItemsEditor({
  items,
  onChange,
}: {
  items: PrimaryWeighingItemConfig[];
  onChange: (next: PrimaryWeighingItemConfig[], ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...items];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">بندهای چک‌لیست ({toPersianDigits(items.length)})</span>
        <button
          type="button"
          onClick={() => onChange([...items, { text: '', hasProductionCheck: true }], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن بند
        </button>
      </div>
      <div className="space-y-2">
        {items.map((item, idx) => (
          <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num font-bold text-slate-600">بند {toPersianDigits(idx + 1)}</span>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.hasProductionCheck}
                    onChange={(e) => {
                      const next = items.map((it, i) =>
                        i === idx ? { ...it, hasProductionCheck: e.target.checked } : it
                      );
                      onChange(next, true);
                    }}
                  />
                  ستون تولید (بلی/خیر)
                </label>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => move(idx, idx - 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="بالا"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => move(idx, idx + 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="پایین"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(items.filter((_, i) => i !== idx), true)}
                  className="btn btn-ghost btn-icon h-6 w-6 hover:text-red-700"
                  aria-label="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <RichTextField
              value={item.text}
              onChange={(text) => {
                const next = items.map((it, i) => (i === idx ? { ...it, text } : it));
                onChange(next, false);
              }}
              ariaLabel={`متن بند ${toPersianDigits(idx + 1)}`}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SecondaryWeighingItemsEditor({
  items,
  onChange,
}: {
  items: Array<string | string[]>;
  onChange: (next: Array<string | string[]>, ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...items];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">بندهای توزین ثانویه ({toPersianDigits(items.length)})</span>
        <button
          type="button"
          onClick={() => onChange([...items, ''], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن بند
        </button>
      </div>
      <div className="space-y-2">
        {items.map((item, idx) => {
          const isPair = Array.isArray(item);
          const parts = isPair ? item : [item];
          return (
            <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-num font-bold text-slate-600">ردیف {toPersianDigits(idx + 1)}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...items];
                      next[idx] = isPair ? parts[0] ?? '' : [parts[0] ?? '', ''];
                      onChange(next, true);
                    }}
                    className="btn btn-ghost btn-sm h-6 px-1.5"
                    title={isPair ? 'تبدیل به یک پرسش' : 'تقسیم به دو زیرپرسش با بلی/خیر جداگانه'}
                  >
                    <Split className="w-3 h-3" />
                    {isPair ? 'یک‌بخشی' : 'دوبخشی'}
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => move(idx, idx - 1)}
                    className="btn btn-ghost btn-icon h-6 w-6"
                    aria-label="بالا"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => move(idx, idx + 1)}
                    className="btn btn-ghost btn-icon h-6 w-6"
                    aria-label="پایین"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(items.filter((_, i) => i !== idx), true)}
                    className="btn btn-ghost btn-icon h-6 w-6 hover:text-red-700"
                    aria-label="حذف"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {parts.map((text, pIdx) => (
                <textarea
                  key={pIdx}
                  rows={2}
                  value={text}
                  placeholder={isPair ? `زیرپرسش ${toPersianDigits(pIdx + 1)}` : 'متن بند چک‌لیست'}
                  onChange={(e) => {
                    const next = [...items];
                    if (isPair) {
                      const updated = [...parts];
                      updated[pIdx] = e.target.value;
                      next[idx] = updated;
                    } else {
                      next[idx] = e.target.value;
                    }
                    onChange(next, false);
                  }}
                  className="field w-full py-1 leading-5 resize-y bg-white"
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StageRowsEditor({
  rows,
  onChange,
}: {
  rows: StageReconciliationRowConfig[];
  onChange: (next: StageReconciliationRowConfig[], ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...rows];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">ردیف‌های پارامتر ({toPersianDigits(rows.length)})</span>
        <button
          type="button"
          onClick={() => onChange([...rows, { label: '' }], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن ردیف
        </button>
      </div>
      <div className="space-y-1.5">
        {rows.map((row, idx) => (
          <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={row.label}
                placeholder="نام پارامتر"
                onChange={(e) => {
                  const next = rows.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r));
                  onChange(next, false);
                }}
                className="field flex-1 h-8 bg-white"
              />
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => move(idx, idx - 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="بالا"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === rows.length - 1}
                onClick={() => move(idx, idx + 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="پایین"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, i) => i !== idx), true)}
                className="btn btn-ghost btn-icon h-7 w-7 hover:text-red-700"
                aria-label="حذف"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={row.sub ?? ''}
              placeholder="زیرنویس / فرمول (اختیاری)"
              onChange={(e) => {
                const sub = e.target.value || undefined;
                const next = rows.map((r, i) => (i === idx ? (sub ? { ...r, sub } : { label: r.label }) : r));
                onChange(next, false);
              }}
              className="field w-full h-7 bg-white"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SignatureListEditor({
  title,
  signatures,
  onChange,
}: {
  title: string;
  signatures: SignatureBoxConfig[];
  onChange: (next: SignatureBoxConfig[], ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...signatures];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-1.5 pt-2 border-t border-slate-100">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">
          {title} ({toPersianDigits(signatures.length)})
        </span>
        <button
          type="button"
          onClick={() =>
            onChange(
              [...signatures, { label: '', subLabel: 'تاریخ و امضاء (Date & Signature):' }],
              true
            )
          }
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن باکس امضا
        </button>
      </div>
      <div className="space-y-1.5">
        {signatures.map((sig, idx) => (
          <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono-num font-bold text-slate-600">امضای {toPersianDigits(idx + 1)}</span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => move(idx, idx - 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="بالا"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === signatures.length - 1}
                  onClick={() => move(idx, idx + 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="پایین"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(signatures.filter((_, i) => i !== idx), true)}
                  className="btn btn-ghost btn-icon h-6 w-6 hover:text-red-700"
                  aria-label="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <input
              type="text"
              value={sig.label}
              placeholder="عنوان سمت / امضاکننده"
              onChange={(e) => {
                const next = signatures.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s));
                onChange(next, false);
              }}
              className="field w-full h-8 bg-white"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                dir="ltr"
                value={sig.labelEn ?? ''}
                placeholder="English title (optional)"
                onChange={(e) => {
                  const labelEn = e.target.value || undefined;
                  const next = signatures.map((s, i) => {
                    if (i !== idx) return s;
                    const copy = { ...s };
                    if (labelEn) copy.labelEn = labelEn;
                    else delete copy.labelEn;
                    return copy;
                  });
                  onChange(next, false);
                }}
                className="field h-7 bg-white"
              />
              <input
                type="text"
                value={sig.subLabel ?? ''}
                placeholder="زیرنویس (تاریخ و امضاء)"
                onChange={(e) => {
                  const subLabel = e.target.value || undefined;
                  const next = signatures.map((s, i) => {
                    if (i !== idx) return s;
                    const copy = { ...s };
                    if (subLabel) copy.subLabel = subLabel;
                    else delete copy.subLabel;
                    return copy;
                  });
                  onChange(next, false);
                }}
                className="field h-7 bg-white"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function IpqcRowsEditor({
  product,
  onChange,
  onStep,
}: {
  product: BprProduct;
  onChange: FixedPageUpdate;
  onStep: FixedPageUpdate;
}) {
  const rows = product.ipqcTests;
  const move = (from: number, to: number) =>
    onStep((prev) => {
      const next = [...prev.ipqcTests];
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return { ...prev, ipqcTests: next };
    });

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">تعداد ردیف‌ها: {toPersianDigits(rows.length)}</span>
        <button
          type="button"
          onClick={() =>
            onStep((prev) => ({
              ...prev,
              ipqcTests: [
                ...prev.ipqcTests,
                {
                  id: rowId('ipqc'),
                  operationStage: '',
                  testType: '',
                  requestNo: '',
                  results: '',
                  analyzer: '',
                  signature: '',
                },
              ],
            }))
          }
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن ردیف آزمایش
        </button>
      </div>
      <div className="space-y-1.5">
        {rows.map((row, idx) => (
          <div key={row.id} className="grid grid-cols-[1.5rem_1fr_1fr_auto] items-center gap-1.5">
            <span className="text-center font-mono-num text-slate-500">{toPersianDigits(idx + 1)}</span>
            <input
              type="text"
              value={row.operationStage}
              placeholder="مرحله عملیات"
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  ipqcTests: prev.ipqcTests.map((r) =>
                    r.id === row.id ? { ...r, operationStage: e.target.value } : r
                  ),
                }))
              }
              className="field h-8"
              aria-label={`مرحله عملیات ردیف ${toPersianDigits(idx + 1)}`}
            />
            <input
              type="text"
              value={row.testType}
              placeholder="نوع آزمایش"
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  ipqcTests: prev.ipqcTests.map((r) => (r.id === row.id ? { ...r, testType: e.target.value } : r)),
                }))
              }
              className="field h-8"
              aria-label={`نوع آزمایش ردیف ${toPersianDigits(idx + 1)}`}
            />
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => move(idx, idx - 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="بالا"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === rows.length - 1}
                onClick={() => move(idx, idx + 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="پایین"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={rows.length <= 1}
                onClick={() =>
                  onStep((prev) => ({
                    ...prev,
                    ipqcTests: prev.ipqcTests.filter((r) => r.id !== row.id),
                  }))
                }
                className="btn btn-ghost btn-icon h-7 w-7 hover:text-red-700"
                aria-label="حذف"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const META_FORM_CODE_KEY: Record<
  'bomMeta' | 'reconciliationMeta' | 'weighingPackagingMeta' | 'mixedLotsMeta',
  FormCodeKey
> = {
  bomMeta: 'BOM',
  reconciliationMeta: 'RECONCILIATION',
  weighingPackagingMeta: 'WEIGHING_PACKAGING',
  mixedLotsMeta: 'MIXED_LOTS',
};

export function TableFormMetaSection({
  metaKey,
  product,
  override,
  onPatch,
}: {
  metaKey: 'bomMeta' | 'reconciliationMeta' | 'weighingPackagingMeta' | 'mixedLotsMeta';
  product: BprProduct;
  override: TableFormMetaOverride | undefined;
  onPatch: (next: Partial<TableFormMetaOverride>, ownStep?: boolean) => void;
}) {
  const def = DEFAULT_TABLE_FORM_META[metaKey];
  const codeKey = META_FORM_CODE_KEY[metaKey];
  return (
    <SectionCard title={FIXED_PAGE_LABELS_FA[metaKey]}>
      <label className="grid gap-1">
        <span className="font-semibold text-slate-700">کد فرم (اختیاری)</span>
        <input
          type="text"
          dir="ltr"
          value={override?.formCode ?? ''}
          placeholder={formCodeOf(product, codeKey)}
          onChange={(e) => onPatch({ formCode: e.target.value || undefined })}
          className="field h-9 font-mono-num text-left"
        />
      </label>
      <TextRow
        label="عنوان فارسی فرم"
        value={override?.titleFa ?? def.titleFa}
        onChange={(titleFa) => onPatch({ titleFa })}
      />
      <TextRow
        label="عنوان انگلیسی فرم"
        dir="ltr"
        value={override?.titleEn ?? def.titleEn}
        onChange={(titleEn) => onPatch({ titleEn })}
      />
      {metaKey === 'reconciliationMeta' && (
        <>
          <TextRow
            label="فرمول ۱ (بازده)"
            value={override?.formula1 ?? def.formula1 ?? ''}
            onChange={(formula1) => onPatch({ formula1 })}
          />
          <TextRow
            label="فرمول ۲ (تطبیق بچ)"
            value={override?.formula2 ?? def.formula2 ?? ''}
            onChange={(formula2) => onPatch({ formula2 })}
          />
        </>
      )}
      {metaKey === 'weighingPackagingMeta' && (
        <TextRow
          label="برچسب توضیحات پایین جدول"
          value={override?.remarksLabel ?? def.remarksLabel ?? ''}
          onChange={(remarksLabel) => onPatch({ remarksLabel })}
        />
      )}
      <SignatureListEditor
        title="امضاهای پایین صفحه"
        signatures={override?.signatures ?? cloneSignatures(def.signatures)}
        onChange={(signatures, own) => onPatch({ signatures }, own)}
      />
    </SectionCard>
  );
}
