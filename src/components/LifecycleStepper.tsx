import React from 'react';
import { Check } from 'lucide-react';
import type { Issuance } from '../domain/issuance';
import type { BprProduct, MbrStatus } from '../types/bpr';

export interface LifecycleStep {
  label: string;
  state: 'done' | 'current' | 'todo';
}

/**
 * Compact horizontal progress of a document through its lifecycle. On a phone, where the steps do
 * not fit in a row, it reads as one line ("step 3 of 5: in production") with a progress bar.
 */
export function LifecycleStepper({ steps, stretch = false }: { steps: LifecycleStep[]; stretch?: boolean }) {
  const at = steps.findIndex((s) => s.state === 'current');
  const done = at < 0 && steps.every((s) => s.state === 'done');
  const reached = done ? steps.length : Math.max(0, at) + 1;
  return (
    <>
      <div className="sm:hidden space-y-1.5" role="group" aria-label="وضعیت سند">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-brand-800">
            {done ? `همهٔ مراحل انجام شده: ${steps[steps.length - 1]?.label}` : `مرحلهٔ ${(reached).toLocaleString('fa-IR')} از ${steps.length.toLocaleString('fa-IR')}: ${steps[at]?.label ?? ''}`}
          </span>
          {!done && at + 1 < steps.length && <span className="text-slate-600">بعدی: {steps[at + 1].label}</span>}
        </div>
        <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-brand-600" style={{ width: `${((done ? steps.length : Math.max(0, at)) / Math.max(1, steps.length)) * 100}%` }} />
        </div>
      </div>
      <ol className={`hidden sm:flex items-center gap-1 overflow-x-auto ${stretch ? 'w-full' : ''}`} aria-label="وضعیت سند">
        {steps.map((step, i) => (
          <li
            key={step.label}
            className={`flex items-center gap-1 ${stretch && i > 0 ? 'flex-1 min-w-fit' : 'shrink-0'}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            {i > 0 && <span className={`${stretch ? 'flex-1 min-w-4' : 'w-5'} h-px ${step.state === 'todo' ? 'bg-slate-200' : 'bg-brand-600'}`} />}
            <span
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs whitespace-nowrap ${
                step.state === 'current'
                  ? 'font-semibold bg-white text-brand-800 ring-[1.5px] ring-inset ring-brand-600'
                  : step.state === 'done'
                    ? 'font-medium bg-brand-50 text-brand-800'
                    : 'font-medium text-slate-600'
              }`}
            >
              {step.state === 'done' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <span
                  className={`w-4 h-4 rounded-full text-xs flex items-center justify-center border ${
                    step.state === 'current' ? 'border-brand-600' : 'border-slate-300'
                  }`}
                >
                  {(i + 1).toLocaleString('fa-IR')}
                </span>
              )}
              {step.label}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

const stepsFrom = (labels: string[], current: number): LifecycleStep[] =>
  labels.map((label, i) => ({ label, state: i < current ? 'done' : i === current ? 'current' : 'todo' }));

/** Issued → controlled copy printed → in production → returned and reconciled → archived */
export function batchLifecycle(batch: BprProduct, issuances: Issuance[] | null): LifecycleStep[] {
  const labels = ['صدور بچ', 'چاپ نسخه کنترل‌شده', 'در تولید', 'برگشت و تطبیق', 'بایگانی'];
  if (batch.status === 'ARCHIVED') return stepsFrom(labels, labels.length);
  if (batch.status === 'COMPLETED_RETURNED') return stepsFrom(labels, 4);
  const printed = (issuances ?? []).some((i) => i.status === 'ISSUED' || i.status === 'RETURNED');
  return stepsFrom(labels, printed ? 2 : 1);
}

/** Draft → QA review → effective (superseded versions show the whole path done) */
export function mbrLifecycle(status: MbrStatus): LifecycleStep[] {
  const labels = ['پیش‌نویس', 'بازبینی QA', 'لازم‌الاجرا'];
  const current = { DRAFT: 0, IN_REVIEW: 1, EFFECTIVE: 2, SUPERSEDED: 3 }[status];
  return stepsFrom(labels, current);
}
