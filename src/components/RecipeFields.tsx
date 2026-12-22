import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { DirectionInput } from './ui/DirectionInput';
import { parseResultPrompt } from '../utils/resultPrompt';
import { toPersianDigits } from '../utils/pagination';
import {
  defaultFormsFor,
  describeParameter,
  describeTolerance,
  FORM_DEFINITIONS,
  lacksFinalAdjustment,
  parseLocalizedNumber,
  resolveForms,
  withQuantity,
} from '../domain/recipe';
import { insertRowAt } from '../domain/editorRows';
import { BomItem, BomQuantity, FormId, MeasurementSubRow, ProcessParameter, ProductType, ScalingRule } from '../types/bpr';

const input = 'border border-slate-300 rounded px-2 py-1 text-xs focus:border-brand-600 outline-none bg-white';

/** Decimal places kept when scaling: what was typed, and enough for small amounts */
export function inferDecimals(text: string, value: number): number {
  const typed = /[./٫]([0-9۰-۹]+)$/.exec(text.trim())?.[1].length ?? 0;
  return Math.max(typed, value < 10 ? 2 : value < 100 ? 1 : 0);
}

const optionalNumber = (text: string): number | undefined => {
  const n = parseLocalizedNumber(text);
  return n === null ? undefined : n;
};

/**
 * Number input that keeps the typed text while it is not yet a valid number, and says what is
 * wrong under it. Persian or Arabic digits and «/» or «٫» as the decimal point are taken; on
 * leaving the field the number is written the one way (۱۲٫۵ → 12.5).
 */
export function NumberField({
  value,
  onChange,
  placeholder,
  className = '',
  ariaLabel,
}: {
  value: number | undefined | null;
  onChange: (value: number | undefined, text: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const shown = value === undefined || value === null ? '' : String(value);
  const [text, setText] = React.useState(shown);
  React.useEffect(() => {
    if (optionalNumber(text) !== (value ?? undefined)) setText(shown);
    // Only external changes resync the text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const timerRef = React.useRef<number | null>(null);
  const pendingRef = React.useRef<{ value: number | undefined; text: string } | null>(null);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const flush = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    if (pending) {
      pendingRef.current = null;
      onChangeRef.current(pending.value, pending.text);
    }
  };
  React.useEffect(() => flush, []);
  const invalid = text.trim() !== '' && optionalNumber(text) === undefined;
  const hintId = React.useId();
  return (
    <span className="inline-flex flex-col">
      <input
        type="text"
        inputMode="decimal"
        dir="ltr"
        value={text}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? hintId : undefined}
        onChange={(e) => {
          const nextText = e.target.value;
          setText(nextText);
          pendingRef.current = { value: optionalNumber(nextText), text: nextText };
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(flush, 120);
        }}
        onBlur={() => {
          flush();
          const n = optionalNumber(text);
          if (n !== undefined && String(n) !== text) setText(String(n));
        }}
        className={`${input} font-mono-num text-center ${invalid ? 'border-red-500 bg-red-50' : ''} ${className}`}
      />
      {invalid && (
        <span id={hintId} className="mt-0.5 ui-caption leading-4 text-red-700 whitespace-nowrap">
          فقط عدد؛ مثلاً 2 یا 2.5
        </span>
      )}
    </span>
  );
}

/** Text input with local state and 120ms debounce (flushed on blur/unmount) for instant parameter typing */
function BufferedParamInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  className: string;
}) {
  const [text, setText] = React.useState(value);
  const dirtyRef = React.useRef(false);
  const timerRef = React.useRef<number | null>(null);
  const latestRef = React.useRef({ text: value, onChange });
  latestRef.current.onChange = onChange;

  React.useEffect(() => {
    if (!dirtyRef.current && value !== text) {
      setText(value);
      latestRef.current.text = value;
    } else if (dirtyRef.current && value === latestRef.current.text) {
      dirtyRef.current = false;
    }
  }, [value, text]);

  const flush = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      latestRef.current.onChange(latestRef.current.text);
    }
  };
  React.useEffect(() => flush, []);

  return (
    <input
      dir="ltr"
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        const next = e.target.value;
        latestRef.current.text = next;
        dirtyRef.current = true;
        setText(next);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(flush, 120);
      }}
      onBlur={flush}
      className={className}
    />
  );
}

const SCALING_LABELS: Record<ScalingRule, string> = {
  PROPORTIONAL: 'متناسب با سایز بچ',
  FIXED: 'ثابت',
};

/** Standard amount, tolerance and scaling of one BOM row */
export function BomQuantityFields({ item, onChange }: { item: BomItem; onChange: (next: BomItem) => void }) {
  if (item.amountGroupHidden) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-600" title="مقدار این ردیف با ردیف بالا یک خانه است">
        ↑ مشترک با ردیف بالا
        <button
          type="button"
          onClick={() =>
            onChange(
              withQuantity(
                { ...item, amountGroupHidden: false, amountGroupSpan: 1 },
                { value: 0, scaling: 'PROPORTIONAL', decimals: 0 }
              )
            )
          }
          className="text-brand-800 underline"
        >
          مقدار جداگانه
        </button>
      </div>
    );
  }
  const q: BomQuantity = item.quantity ?? { value: 0, scaling: 'PROPORTIONAL', decimals: 0 };
  const set = (patch: Partial<BomQuantity>) => onChange(withQuantity(item, { ...q, ...patch }));
  const range = item.quantity ? describeTolerance(item.quantity) : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <NumberField
        value={item.quantity?.value}
        placeholder="مقدار"
        className="w-20 font-bold"
        onChange={(value, text) => value !== undefined && set({ value, decimals: inferDecimals(text, value) })}
      />
      <span className="text-slate-600">±</span>
      <NumberField
        value={q.tolerance?.value}
        placeholder="تلورانس"
        className="w-16"
        onChange={(value) =>
          set({ tolerance: value === undefined || value === 0 ? undefined : { kind: q.tolerance?.kind ?? 'PERCENT', value } })
        }
      />
      <select
        value={q.tolerance?.kind ?? 'PERCENT'}
        onChange={(e) =>
          q.tolerance && set({ tolerance: { ...q.tolerance, kind: e.target.value as 'PERCENT' | 'ABSOLUTE' } })
        }
        className={`${input} w-20`}
        aria-label="نوع تلورانس: درصد یا مقدار"
      >
        <option value="PERCENT">٪</option>
        <option value="ABSOLUTE">{item.unit || 'واحد'}</option>
      </select>
      <select
        value={q.scaling}
        onChange={(e) => set({ scaling: e.target.value as ScalingRule })}
        className={`${input} w-32`}
        title="رفتار مقدار هنگام صدور بچ با سایز متفاوت"
        aria-label="رفتار مقدار با سایز بچ"
      >
        {Object.entries(SCALING_LABELS).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      {range && <span className="text-xs text-slate-600 font-mono-num">بازه: {range}</span>}
    </div>
  );
}

/** Decimal places typed in a number, so 0.5 is not rounded away when printed */
const typedDecimals = (text: string) => /[./٫]([0-9۰-۹]+)$/.exec(text.trim())?.[1].length ?? 0;

/** Result Record prompt of a parameter row: the operator writes the value between label and unit */
export const promptForParameter = (p: ProcessParameter) => (p.label.trim() ? `${p.label.trim()}=       ${p.unit}`.trim() : '');

const newParameter = (label = '', unit = ''): ProcessParameter => ({
  label,
  unit,
  critical: false,
  scaling: 'FIXED',
  decimals: 0,
});

const newRowId = () => `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * The printed length of the blank between «=» and the unit. Left empty it takes the room the cell
 * leaves, which moves the blank and the unit to a second line under a long label; a shorter blank
 * keeps the row on one line.
 */
function BlankLength({ row, onChange }: { row: MeasurementSubRow; onChange: (next: MeasurementSubRow) => void }) {
  if (!parseResultPrompt(row.resultPrompt)) return null;
  return (
    <>
    <label className="inline-flex items-center gap-1 text-xs text-slate-600" title="فاصلهٔ چاپی بین «=» و واحد؛ خالی: به اندازهٔ جای باقی‌مانده در ستون. عدد کمتر، نام بلند و واحد را در یک خط نگه می‌دارد.">
      طول جای نوشتن
      <input
        type="number"
        inputMode="decimal"
        min={2}
        max={60}
        step={0.5}
        dir="ltr"
        value={row.resultLineMm ?? ''}
        placeholder="خودکار"
        onChange={(e) => {
          const v = e.target.valueAsNumber;
          const { resultLineMm: _drop, ...rest } = row;
          onChange(Number.isFinite(v) && v > 0 ? { ...rest, resultLineMm: v } : rest);
        }}
        disabled={row.noResultLine}
        className={`${input} w-16 font-mono-num`}
        aria-label="طول جای نوشتن مقدار، به میلی‌متر"
      />
      mm
    </label>
    {/* A row answered by ticking a box (Pass□ / Reject□) needs no blank for a written value */}
    <label className="inline-flex items-center gap-1 text-xs text-slate-600" title="در فرم چاپی جلوی این ردیف خط نوشتن گذاشته نمی‌شود؛ برای ردیف‌هایی که با علامت زدن چک‌باکس ثبت می‌شوند.">
      <input
        type="checkbox"
        checked={!!row.noResultLine}
        onChange={(e) => {
          const { noResultLine: _drop, ...rest } = row;
          onChange(e.target.checked ? { ...rest, noResultLine: true } : rest);
        }}
      />
      بدون خط نوشتن
    </label>
    </>
  );
}

/**
 * Measurement rows of a step. Each row pairs what the operator records (Results Record) with
 * its target (Final Adjustment), so both columns of the printed form always have the same rows.
 * A structured parameter derives the prompt from its name and unit; a free-text row needs both.
 */
export function MeasurementFields({
  measurements,
  onChange,
  onRemove,
}: {
  measurements: MeasurementSubRow[];
  onChange: (next: MeasurementSubRow[], ownStep?: boolean) => void;
  /** A row removed, as a step of its own with a way back; `what` names it in the message */
  onRemove?: (next: MeasurementSubRow[], what: string) => void;
}) {
  const blankMeasurement = (): MeasurementSubRow => ({
    id: newRowId(),
    resultPrompt: '',
    finalAdjustment: '',
    parameter: newParameter(),
  });
  const insertAt = (at: number) => onChange(insertRowAt(measurements, at, blankMeasurement()), true);
  const update = (idx: number, next: MeasurementSubRow) =>
    onChange(measurements.map((m, i) => (i === idx ? next : m)));
  const setParameter = (idx: number, p: ProcessParameter) =>
    update(idx, {
      ...measurements[idx],
      parameter: p,
      resultPrompt: promptForParameter(p),
      finalAdjustment: describeParameter(p),
    });
  const toParameter = (idx: number) => {
    const parsed = parseResultPrompt(measurements[idx].resultPrompt);
    setParameter(idx, newParameter(parsed?.label.replace(/=$/, '').trim() ?? '', parsed?.unit ?? ''));
  };

  return (
    <div className="space-y-2">
      {measurements.map((m, idx) => {
        const p = m.parameter;
        const setNumber = (field: 'min' | 'target' | 'max') => (value: number | undefined, text: string) =>
          setParameter(idx, { ...p!, [field]: value, decimals: Math.max(p!.decimals, typedDecimals(text)) });
        const missingTarget = lacksFinalAdjustment(m);
        return (
          <React.Fragment key={m.id}>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600">پارامتر {(idx + 1).toLocaleString('fa-IR')}</span>
              <select
                value={p ? 'PARAM' : 'TEXT'}
                onChange={(e) => (e.target.value === 'PARAM' ? toParameter(idx) : update(idx, { ...m, parameter: undefined }))}
                className={`${input} w-36`}
                aria-label="نوع پارامتر"
              >
                <option value="PARAM">پارامتر (نام، واحد، مقدار)</option>
                <option value="TEXT">متن آزاد</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const next = measurements.filter((_, i) => i !== idx);
                  const what = `پارامتر ${(m.parameter?.label || m.resultPrompt || '').trim() || toPersianDigits(idx + 1)}`;
                  if (onRemove) onRemove(next, what);
                  else onChange(next);
                }}
                disabled={measurements.length <= 1}
                className="p-1.5 min-w-7 min-h-7 inline-flex items-center justify-center text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-30 ms-auto cursor-pointer"
                title="حذف این پارامتر از هر دو ستون"
                aria-label={`حذف پارامتر ${toPersianDigits(idx + 1)}`}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-2 md:grid-cols-2">
              {/* Results Record column: what the operator writes on the paper */}
              <div className="space-y-1">
                <div className="text-xs text-slate-600">ثبت نتایج (اپراتور می‌نویسد)</div>
                {p ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <BufferedParamInput
                      value={p.label}
                      placeholder="نام، مثلاً m(A)"
                      onChange={(label) => setParameter(idx, { ...p, label })}
                      className={`${input} w-28 font-mono-num ${!p.label.trim() ? 'border-red-400' : ''}`}
                    />
                    <BufferedParamInput
                      value={p.unit}
                      placeholder="واحد"
                      onChange={(unit) => setParameter(idx, { ...p, unit })}
                      className={`${input} w-16 font-mono-num`}
                    />
                    <span className="font-mono-num text-xs text-slate-600" dir="ltr">
                      {p.label.trim() ? `${p.label.trim()}=${m.noResultLine ? '' : ' ____'} ${p.unit}` : ''}
                    </span>
                    <BlankLength row={m} onChange={(next) => update(idx, next)} />
                  </div>
                ) : (
                  <DirectionInput
                    dir="ltr"
                    value={m.resultPrompt}
                    placeholder="مثلاً m(A)= kg یا - (بدون ثبت)"
                    onChange={(next) => update(idx, { ...m, resultPrompt: next })}
                    className="w-full"
                    inputClassName="font-mono-num"
                    scripts
                    ariaLabel="متن ثبت نتایج"
                  />
                )}
                {!p && <BlankLength row={m} onChange={(next) => update(idx, next)} />}
              </div>

              {/* Final Adjustment column: the target printed on the same row */}
              <div className="space-y-1">
                <div className="text-xs text-slate-600">تنظیم نهایی (مقدار هدف)</div>
                {p ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <NumberField value={p.min} placeholder="حداقل" className="w-16" onChange={setNumber('min')} />
                    <NumberField value={p.target} placeholder="هدف" className="w-16" onChange={setNumber('target')} />
                    <NumberField value={p.max} placeholder="حداکثر" className="w-16" onChange={setNumber('max')} />
                    <label className="inline-flex items-center gap-1 font-bold text-red-800">
                      <input
                        type="checkbox"
                        checked={p.critical}
                        onChange={(e) => setParameter(idx, { ...p, critical: e.target.checked })}
                      />
                      CPP
                    </label>
                    <select
                      value={p.scaling}
                      onChange={(e) => setParameter(idx, { ...p, scaling: e.target.value as ScalingRule })}
                      className={`${input} w-32`}
                      title="رفتار مقدار هنگام صدور بچ با سایز متفاوت"
                    >
                      {Object.entries(SCALING_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <span className="font-mono-num text-xs text-slate-600" dir="ltr">
                      {p.target !== undefined || p.min !== undefined || p.max !== undefined ? m.finalAdjustment : ''}
                    </span>
                  </div>
                ) : (
                  <DirectionInput
                    dir="ltr"
                    value={m.finalAdjustment}
                    placeholder="مثلاً m= 300 kg یا -"
                    onChange={(next) => update(idx, { ...m, finalAdjustment: next })}
                    className="w-full"
                    inputClassName={`font-mono-num ${missingTarget ? 'border-red-500 bg-red-50' : ''}`}
                    scripts
                    ariaLabel="متن تنظیم نهایی"
                    title={missingTarget ? 'برای این ردیف «ثبت نتایج» تنظیم نهایی لازم است؛ اگر ندارد «-» بگذارید' : undefined}
                  />
                )}
              </div>
            </div>
          </div>
          {idx < measurements.length - 1 && (
            <div className="flex items-center gap-2">
              <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
              <button
                type="button"
                onClick={() => insertAt(idx + 1)}
                className="inline-flex items-center gap-1 rounded border border-dashed border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-600 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800 cursor-pointer"
                title={`افزودن پارامتر جدید بین پارامتر ${toPersianDigits(idx + 1)} و ${toPersianDigits(idx + 2)}`}
                aria-label={`افزودن پارامتر بین پارامتر ${toPersianDigits(idx + 1)} و ${toPersianDigits(idx + 2)}`}
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                افزودن پارامتر در این بین
              </button>
              <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
            </div>
          )}
          </React.Fragment>
        );
      })}
      <button
        type="button"
        onClick={() => insertAt(measurements.length)}
        className="btn btn-sm btn-secondary"
        title="یک پارامتر دیگر برای این عملیات (هم در «ثبت نتایج» و هم در «تنظیم نهایی»)، مثلاً برای هر ماده‌ای که شارژ یا میکس می‌شود"
      >
        <Plus className="w-4 h-4" aria-hidden="true" />
        افزودن پارامتر
        {measurements.length > 1 && (
          <span className="font-normal text-slate-600">({measurements.length.toLocaleString('fa-IR')} پارامتر)</span>
        )}
      </button>
    </div>
  );
}

/** Forms included in the batch record */
export function FormsFields({
  forms,
  productType,
  onChange,
}: {
  forms: FormId[] | undefined;
  productType: ProductType;
  onChange: (next: FormId[]) => void;
}) {
  const active = new Set(resolveForms({ forms }));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-slate-700">فرم‌های بچ‌رکورد:</span>
        <button
          type="button"
          onClick={() => onChange(defaultFormsFor(productType))}
          className="text-xs text-brand-900 underline"
        >
          پیش‌فرض نوع محصول
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1">
        {FORM_DEFINITIONS.map((f) => (
          <label key={f.id} className={`flex items-center gap-1.5 ${f.required ? 'text-slate-600' : ''}`}>
            <input
              type="checkbox"
              checked={active.has(f.id)}
              disabled={f.required}
              onChange={(e) => {
                const next = new Set(active);
                if (e.target.checked) next.add(f.id);
                else next.delete(f.id);
                onChange(FORM_DEFINITIONS.map((d) => d.id).filter((id) => next.has(id)));
              }}
            />
            {f.titleFa}
            {f.required && ' (الزامی)'}
          </label>
        ))}
      </div>
    </div>
  );
}
