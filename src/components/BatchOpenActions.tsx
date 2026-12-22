import { complaintNextStep, type Complaint } from '../domain/complaint';
import { toPersianDigits } from '../utils/pagination';
import type { PrimaryAction } from '../workspace/documentActions';

export function BatchOpenActions({ actions, complaints, onComplaint, loading, loadError, onRetry }: {
  actions: PrimaryAction[];
  complaints: Complaint[];
  onComplaint: (id: string) => void;
  loading: boolean;
  loadError: boolean;
  onRetry: () => void;
}) {
  const openComplaints = complaints.filter(item => item.status !== 'CLOSED');
  const count = actions.length + openComplaints.length;
  return <section aria-label="اقدام‌های باز این بچ" className="card px-3 py-2.5">
    <details>
      <summary className="cursor-pointer font-semibold text-sm">
        اقدام‌های باز این بچ{!loading && !loadError && ` (${toPersianDigits(count)})`}
      </summary>
      {loading && !loadError && <p role="status" className="muted mt-2">در حال بررسی نسخه‌های کنترل‌شده…</p>}
      {loadError && <p className="mt-2 text-sm">فهرست نسخه‌های چاپی در دسترس نیست. <button type="button" className="btn btn-sm btn-secondary" onClick={onRetry}>تلاش مجدد</button></p>}
      {!loading && !loadError && count === 0 && <p className="muted mt-2">برای نقش شما اقدام بازی روی این بچ وجود ندارد.</p>}
      {count > 0 && <ul className="divide-y divide-slate-100 text-sm">
        {actions.map(action => <li key={action.label} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <button type="button" className="btn btn-sm btn-secondary" disabled={action.disabled} onClick={action.onClick}>
            <action.icon className="w-4 h-4" aria-hidden="true" />{action.label}
          </button>
          {action.hint && <span className="text-xs text-slate-600">{action.hint}</span>}
        </li>)}
        {openComplaints.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => onComplaint(item.id)}>
            مشاهدهٔ شکایت <bdi>{item.complaintNo}</bdi>
          </button>
          <span className="text-xs text-slate-600">{complaintNextStep(item)?.titleFa}</span>
        </li>)}
      </ul>}
    </details>
  </section>;
}
