import type { BprProduct } from '../types/bpr';
import { parseShamsiString, toEnglishDigits } from '../utils/shamsiDate';
import { shamsiDayNumber } from './reportStats';

export const durationStages = [
  { title: 'صدور تا برگشت از تولید', start: 'issueDateFa', end: 'returnDateFa' },
  { title: 'برگشت از تولید تا بایگانی', start: 'returnDateFa', end: 'archiveDateFa' },
] as const;

type Stage = typeof durationStages[number];
type Outcome = 'measured' | 'open' | 'unstarted' | 'missing' | 'invalid';
export const outcomeLabels: Record<Outcome, string> = {
  measured: 'تکمیل‌شده', open: 'در جریان', unstarted: 'شروع نشده', missing: 'تاریخ ناقص', invalid: 'تاریخ نامعتبر',
};

function recordedDay(date: string) {
  const parts = parseShamsiString(date);
  const match = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(toEnglishDigits(date.trim()));
  // The picker clamps out-of-range days. A historical metric requires the recorded day itself.
  return parts && match && parts.jd === Number(match[3]) ? shamsiDayNumber(date) : null;
}

export function stageDurationReport(batches: readonly BprProduct[], stage: Stage) {
  const counts: Record<Outcome, number> = { measured: 0, open: 0, unstarted: 0, missing: 0, invalid: 0 };
  const durations: number[] = [];
  const rows = batches.map(batch => {
    const start = batch[stage.start]?.trim() || '';
    const end = batch[stage.end]?.trim() || '';
    const from = recordedDay(start);
    const to = recordedDay(end);
    const returned = batch.status !== 'IN_PROGRESS' || !!batch.archiveDateFa || !!batch.destruction;
    const finished = stage.end === 'returnDateFa' ? returned : batch.status === 'ARCHIVED' || !!batch.destruction;
    let outcome: Outcome;
    let days: number | null = null;
    if ((start && from === null) || (end && to === null) || (from !== null && to !== null && to < from)) outcome = 'invalid';
    else if (from !== null && to !== null) {
      days = to - from;
      durations.push(days);
      outcome = 'measured';
    } else if (!start && !end && stage.start === 'returnDateFa' && !returned) outcome = 'unstarted';
    else if (from !== null && !end && !finished) outcome = 'open';
    else outcome = 'missing';
    counts[outcome]++;
    return { batch, start, end, days, outcome };
  });
  durations.sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const median = durations.length ? (durations[mid] + durations[Math.floor((durations.length - 1) / 2)]) / 2 : null;
  return { rows, counts, median };
}
