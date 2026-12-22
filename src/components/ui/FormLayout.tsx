import React from 'react';
import { AlertCircle } from 'lucide-react';

export interface ContextMetaItem {
  label?: string;
  value: React.ReactNode;
  mono?: boolean;
  dir?: 'ltr' | 'rtl';
}

/**
 * Calm, unboxed metadata strip pinned directly under a dialog header (e.g. product name,
 * batch size, MBR yield reference, SOP code). Uses subtle typographic separators instead of
 * pill boxes or nested cards.
 */
export function FormContextStrip({
  items,
  children,
  className = '',
}: {
  items?: (ContextMetaItem | null | undefined | false)[];
  children?: React.ReactNode;
  className?: string;
}) {
  const valid = (items ?? []).filter((item): item is ContextMetaItem => !!item);
  if (!valid.length && !children) return null;
  return (
    <div
      className={`shrink-0 bg-slate-50/80 border-b border-slate-200/80 px-5 py-2.5 text-xs text-slate-600 leading-5 ${className}`}
    >
      {valid.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {valid.map((item, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && (
                <span className="h-3 w-px bg-slate-300/90 shrink-0" aria-hidden="true" />
              )}
              <span className="inline-flex items-baseline gap-1 min-w-0">
                {item.label && <span className="text-slate-500 shrink-0">{item.label}:</span>}
                <span
                  dir={item.dir}
                  className={`font-semibold text-slate-800 ${item.mono ? 'font-mono-num' : ''}`}
                >
                  {item.value}
                </span>
              </span>
            </React.Fragment>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

/**
 * Structured form section separated by a crisp 1px hairline divider rather than nested boxes.
 */
export function FormSection({
  title,
  description,
  first = false,
  disabled,
  className = '',
  children,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** First section in a dialog omits the top hairline divider */
  first?: boolean;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset
      disabled={disabled}
      className={`min-w-0 space-y-3 ${first ? '' : 'border-t border-slate-100 pt-4'} ${className}`}
    >
      {title && (
        <legend className="w-full mb-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="text-xs font-bold text-slate-900">{title}</span>
            {description && <span className="text-xs font-normal text-slate-500">{description}</span>}
          </div>
        </legend>
      )}
      {children}
    </fieldset>
  );
}

/**
 * Single-line field label with an accessible required asterisk (`*`) or quiet `(اختیاری)` tag.
 * Keeping labels single-line ensures side-by-side grid fields always align cleanly.
 */
export function FieldLabel({
  children,
  required = false,
  optional = false,
  htmlFor,
  className = '',
}: {
  children: React.ReactNode;
  required?: boolean;
  optional?: boolean;
  htmlFor?: string;
  className?: string;
}) {
  const Tag = htmlFor ? 'label' : 'span';
  return (
    <Tag
      {...(htmlFor ? { htmlFor } : {})}
      className={`flex items-center gap-1 text-xs font-semibold text-slate-700 leading-5 ${className}`}
    >
      <span>{children}</span>
      {required && (
        <span className="text-red-600 font-bold leading-none" aria-hidden="true">
          *
        </span>
      )}
      {optional && <span className="text-xs font-normal text-slate-500">(اختیاری)</span>}
    </Tag>
  );
}

/** Quiet helper line placed neatly underneath an input so it never shifts grid alignment above. */
export function FieldHint({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <p className={`text-xs text-slate-500 leading-5 ${className}`}>{children}</p>;
}

/**
 * Sticky dialog footer: always pinned below the scrollable body. When `missing` is non-empty,
 * displays a concise live reminder of what still needs to be completed next to the submit button.
 */
export function FormFooter({
  missing,
  hint,
  leading,
  children,
  className = '',
}: {
  /** Missing required item labels shown when the primary submit button is disabled */
  missing?: string[];
  /** Quiet note shown when the form is ready (e.g. e-signature reminder) */
  hint?: React.ReactNode;
  /** Optional secondary actions pinned to the start side (e.g. workflow buttons in Complaint/CR) */
  leading?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const hasMissing = !!missing && missing.length > 0;
  return (
    <div
      className={`shrink-0 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3 flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2 text-xs leading-5">
        {leading}
        {hasMissing ? (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 text-amber-800 font-medium"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" aria-hidden="true" />
            <span>مانده: {missing.join('، ')}</span>
          </span>
        ) : hint ? (
          <span className="text-slate-600">{hint}</span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">{children}</div>
    </div>
  );
}

export type SegmentedTone = 'brand' | 'success' | 'warning' | 'danger';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  tone?: SegmentedTone;
}

const ACTIVE_TONE: Record<SegmentedTone, string> = {
  brand: 'bg-white text-brand-900 shadow-xs ring-1 ring-slate-200/90 font-semibold',
  success: 'bg-white text-emerald-800 shadow-xs ring-1 ring-emerald-300 font-semibold',
  warning: 'bg-white text-amber-900 shadow-xs ring-1 ring-amber-300 font-semibold',
  danger: 'bg-white text-red-800 shadow-xs ring-1 ring-red-300 font-semibold',
};

/**
 * Accessible segmented radio control (`h-9` height matching `.field`) for choosing between
 * 2–4 mutually exclusive options inside forms (e.g. yield status, issue mode).
 */
export function SegmentedControl<T extends string>({
  name,
  ariaLabel,
  options,
  value,
  onChange,
  disabled = false,
  className = '',
}: {
  name: string;
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T | null;
  onChange: (next: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-flex w-full items-stretch gap-1 rounded-lg bg-slate-100 p-1 min-h-9 border border-slate-200/70 ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        const tone = opt.tone ?? 'brand';
        return (
          <label
            key={opt.value}
            className={`flex-1 inline-flex items-center justify-center rounded-md px-2.5 py-1 text-xs leading-5 text-center transition-[color,background-color,box-shadow] select-none whitespace-nowrap ${
              disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            } ${active ? ACTIVE_TONE[tone] : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'}`}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={active}
              disabled={disabled}
              onChange={() => onChange(opt.value)}
            />
            {opt.label}
          </label>
        );
      })}
    </div>
  );
}
