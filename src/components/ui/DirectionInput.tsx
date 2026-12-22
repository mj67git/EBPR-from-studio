import React, { useRef } from 'react';
import { wholeMarkup } from '../../utils/richText';
import { useTextTarget } from './TextTools';

const MARK = { ltr: '\u2066', rtl: '\u2067' } as const;
const POP = '\u2069';

/**
 * Sets the direction of the selection, or of all the text when nothing is selected, with the
 * Unicode isolates (LRI / RLI … PDI): invisible, and honoured by the field itself as by the printed
 * page, so «۶۰°C» or «۴۰kg» in Persian text shows its number first in the field as in print.
 * Choosing the same part again with the same direction takes it off; the other direction
 * replaces it. A selection that cuts a brace group (a subscript, a parameter reference) takes
 * all of it. Returns the new text and the part to keep selected (inside the marks).
 */
export function wrapDirection(value: string, start: number, end: number, dir: 'ltr' | 'rtl'): { text: string; from: number; to: number } {
  let [from, to] = start === end ? [0, value.length] : wholeMarkup(value, start, end);
  // A selection taking the marks themselves is read as the part inside them
  if (value[from] in REVERSE && value[to - 1] === POP) {
    from += 1;
    to -= 1;
  }
  const open = value[from - 1];
  if (open in REVERSE && value[to] === POP) {
    const inner = value.slice(from, to);
    const outside = `${value.slice(0, from - 1)}${inner}${value.slice(to + 1)}`;
    // Already this direction: taken off; the other one: replaced
    if (REVERSE[open] === dir) return { text: outside, from: from - 1, to: to - 1 };
    return { text: `${value.slice(0, from - 1)}${MARK[dir]}${inner}${value.slice(to)}`, from, to };
  }
  return { text: `${value.slice(0, from)}${MARK[dir]}${value.slice(from, to)}${POP}${value.slice(to)}`, from: from + 1, to: to + 1 };
}

const REVERSE: Record<string, 'ltr' | 'rtl'> = { [MARK.ltr]: 'ltr', [MARK.rtl]: 'rtl' };

/**
 * A one-line text field of a batch record (a material name, a unit, a measurement text) that takes
 * the editor's text toolbar: the direction of the selected text, or of all of it when nothing is
 * selected, symbols, and sub- and superscript where the printed page renders them (`scripts`).
 * `className` sizes the whole field; the input fills it; a `dir` lays it out in that direction.
 */
export function DirectionInput({
  value,
  onChange,
  className = '',
  inputClassName = '',
  ariaLabel,
  dir,
  scripts = false,
  ...rest
}: {
  value: string;
  onChange: (next: string) => void;
  className?: string;
  inputClassName?: string;
  ariaLabel: string;
  /** The printed page renders sub- and superscript in this field */
  scripts?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'className' | 'aria-label'>) {
  const ref = useRef<HTMLInputElement>(null);
  const offer = useTextTarget(ref, value, onChange, ariaLabel, scripts ? 'rich' : 'dir');
  return (
    <span dir={dir} className={`relative inline-flex items-center ${className}`}>
      <input
        dir={dir}
        ref={ref}
        type="text"
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        onFocus={offer}
        className={`w-full min-w-0 border border-slate-300 rounded-lg px-2 py-1 text-xs outline-none transition-colors focus:border-brand-600 focus:ring-1 focus:ring-brand-600 ${inputClassName}`}
        {...rest}
      />
    </span>
  );
}
