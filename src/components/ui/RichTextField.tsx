import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { AlertTriangle, Check, Plus } from 'lucide-react';
import type { StepParamToken } from '../../domain/stepEditorHelpers';
import { richText } from '../../utils/richText';
import { useTextTarget } from './TextTools';

/**
 * Text of a batch record (operation description, section title, table note): grows with its
 * content and takes the editor's text toolbar (subscript `_{…}`, superscript `^{…}`, `ltr{…}` /
 * `rtl{…}` for a number range or a word that shows in the wrong order, symbols), the markup the
 * printed pages render. Shows how the text will print when it holds such markup.
 */
export function RichTextField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  dir,
  autoFocus,
  className = '',
  insertableTokens,
  brokenTokens,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  autoFocus?: boolean;
  className?: string;
  /** Structured step parameters offered as one-click `{label}` insertion buttons */
  insertableTokens?: StepParamToken[];
  /** `{label}` references found in `value` that do not match any defined step parameter */
  brokenTokens?: string[];
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Grows with the text; measured again when the field is shown or its width changes
  const grow = () => {
    const el = ref.current;
    if (!el || el.offsetWidth === 0) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  };
  useLayoutEffect(grow, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = el.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth !== width) {
        width = el.offsetWidth;
        grow();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const offer = useTextTarget(ref, value, onChange, ariaLabel);

  const insertToken = (label: string) => {
    const el = ref.current;
    const token = `{${label}}`;
    if (!el) {
      onChange(value ? `${value} ${token}` : token);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${token}${value.slice(end)}`;
    onChange(next);
    const caret = start + token.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-start gap-1">
        <textarea
          ref={ref}
          rows={1}
          dir={dir}
          autoFocus={autoFocus}
          value={value}
          placeholder={placeholder}
          aria-label={ariaLabel}
          onChange={(e) => onChange(e.target.value)}
          onFocus={offer}
          className="flex-1 min-w-0 resize-none overflow-hidden border border-slate-300 rounded px-2 py-1 text-xs leading-5 focus:border-brand-600 outline-none bg-white"
        />
      </div>
      {insertableTokens && insertableTokens.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[11px]" role="group" aria-label="درج سریع ارجاع پارامتر در شرح عملیات">
          <span className="text-slate-500 whitespace-nowrap">درج پارامتر:</span>
          {insertableTokens.map((tok) => (
            <button
              key={tok.label}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertToken(tok.label)}
              title={
                tok.used
                  ? `«{${tok.label}}» در شرح عملیات استفاده شده (${tok.valueHint || 'بدون مقدار'}) — برای درج مجدد کلیک کنید`
                  : `درج {${tok.label}} در محل مکان‌نما (${tok.valueHint || 'بدون مقدار'})`
              }
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono-num transition-colors cursor-pointer whitespace-nowrap ${
                tok.used
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100/70'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-900'
              }`}
              dir="ltr"
            >
              {tok.used ? <Check className="w-3 h-3 text-emerald-700 shrink-0" /> : <Plus className="w-3 h-3 text-slate-500 shrink-0" />}
              <span>{`{${tok.label}}`}</span>
            </button>
          ))}
        </div>
      )}
      {brokenTokens && brokenTokens.length > 0 && (
        <div className="flex items-start gap-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] leading-5 text-amber-950" role="alert">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
          <span>
            ارجاع تعریف‌نشده در پارامترهای این مرحله:{' '}
            <span className="font-mono-num font-bold" dir="ltr">
              {brokenTokens.map((b) => `{${b}}`).join(', ')}
            </span>
          </span>
        </div>
      )}
      {/(_|\^|ltr|rtl)\{/.test(value) && (
        <div className="text-xs text-slate-600 leading-6">
          <span className="font-bold">متن چاپی: </span>
          {richText(value)}
        </div>
      )}
    </div>
  );
}

