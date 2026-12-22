import React, { useCallback, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { ErrorNotice } from './ErrorNotice';
import { toPersianDigits } from '../../utils/pagination';
import { scrollBehavior } from '../../utils/motion';
import type { FieldErrors } from '../../domain/fieldErrors';

/** The control itself, or the first control inside a group (radio buttons, a date picker) */
const focusable = (el: HTMLElement | null) =>
  el && (el.matches('input, select, textarea, button') ? el : el.querySelector<HTMLElement>('input, select, textarea, button'));

/**
 * Errors of a form shown next to their fields: each invalid control is marked (aria-invalid) and
 * names its message (aria-describedby), and the first one takes the focus so the user lands on
 * what to fix. While errors are shown, `refresh` with a fresh check drops the ones the user has
 * fixed (without adding new ones before the next submit).
 */
export function useFieldErrors<K extends string>(formId: string) {
  const [errors, setErrors] = useState<FieldErrors<K>>({});
  const idOf = (field: K) => `${formId}-${field}`;

  /** Shows the errors; returns true when there were any */
  const show = useCallback(
    (next: FieldErrors<K>) => {
      setErrors(next);
      const first = (Object.keys(next) as K[]).find((k) => next[k]);
      if (!first) return false;
      requestAnimationFrame(() => {
        const el = focusable(document.getElementById(`${formId}-${first}`));
        el?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
        el?.focus({ preventScroll: true });
      });
      return true;
    },
    [formId]
  );

  const refresh = useCallback(
    (current: FieldErrors<K>) =>
      setErrors((prev) => {
        const kept = (Object.keys(prev) as K[]).filter((k) => current[k]);
        if (kept.length === Object.keys(prev).length && kept.every((k) => prev[k] === current[k])) return prev;
        return Object.fromEntries(kept.map((k) => [k, current[k]])) as FieldErrors<K>;
      }),
    []
  );

  /** Attributes of the control (or group) of a field */
  const control = (field: K) => ({
    id: idOf(field),
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `${idOf(field)}-error` : undefined,
  });

  /** The message under a field, when it has one */
  const message = (field: K) =>
    errors[field] ? (
      <p id={`${idOf(field)}-error`} className="field-error">
        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
        {errors[field]}
      </p>
    ) : null;

  const count = Object.values(errors).filter(Boolean).length;

  /** Above the buttons: how many fields need fixing, announced to screen readers */
  const summary =
    count > 0 ? (
      <ErrorNotice className="mx-5 mt-3">
        {count === 1 ? 'یک مورد در فرم نیاز به اصلاح دارد؛ کنار همان فیلد مشخص شده است.' : `${toPersianDigits(count)} مورد در فرم نیاز به اصلاح دارد؛ کنار هر فیلد مشخص شده است.`}
      </ErrorNotice>
    ) : null;

  return { errors, show, refresh, control, message, summary, count };
}
