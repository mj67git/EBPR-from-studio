import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { CheckCircle2, ChevronLeft, Clock, MessageSquareWarning, Plus, Search, X } from 'lucide-react';
import {
  closeBlockers,
  Complaint,
  complaintAreasFa,
  complaintDays,
  complaintNextStep,
  complaintOutcomeFa,
  verdictOf,
  complaintCounts,
  ComplaintListFilter,
  complaintListOrder,
  complaintOverdue,
  inComplaintFilter,
  ComplaintFields,
  ComplaintStatus,
  COMPLAINT_STATUS_FA,
  isValidComplaint,
} from '../domain/complaint';
import { useReportExport } from '../hooks/useReportExport';
import { ComplaintFormPrint } from './ComplaintFormPrint';
import { shamsiDayNumber } from '../domain/reportStats';
import { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { routeHash } from '../domain/route';
import { formatShamsiDate, getTodayJalaliParts } from '../utils/shamsiDate';
import { ComplaintDialog, complaintFieldsOf } from './ComplaintDialog';
import { SignatureDialog } from './SignatureDialog';
import { ReasonDialog } from './ui/Dialog';
import { usePaged } from '../hooks/usePaged';
import { Pager } from './ui/Pager';
import { SortColumn, SortSelect, SortTh, useTableSort } from './ui/SortableTable';
import { PageHeader } from './ui/PageHeader';
import { DocCode } from './ui/DocCode';
import { ViewPanel } from './ui/MotionPanel';
import { StatusFilterBar } from './ui/StatusFilterBar';
import { SearchField } from './ui/SearchField';
import { matchesSearch, searchTerms } from '../utils/search';
import { EmptyState } from './ui/EmptyState';

const STATUS_CHIP: Record<ComplaintStatus, string> = {
  OPEN: 'chip-info',
  INVESTIGATING: 'chip-warning',
  CLOSED: 'chip-success',
};

type CloseStep = { complaint: Complaint; stage: 'note' } | { complaint: Complaint; stage: 'sign'; note: string };

/**
 * Register of customer complaints (GMP chapter 8), on the company's complaint form: registration
 * and the committee's review by QA, the reply to the customer, closing with the
 * e-signature of the QA manager or the quality deputy, and the printed form for the committee's
 * signatures.
 */
export function ComplaintsView({
  complaints,
  batches,
  onOpenBatch,
  overdueDays,
  canAudit = false,
  canManage,
  canClose,
  currentUserId,
  currentUserName,
  allowSelfClose,
  batchFilter,
  onClearBatchFilter,
  onRegister,
  onUpdate,
  onCloseComplaint,
  openId,
  onOpenChange,
  sortParam,
  onSortParam,
  statusParam,
  onStatusParam,
}: {
  /** The complaint whose dialog is open (held by the app, so it is part of the address) */
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  complaints: Complaint[];
  batches: BprProduct[];
  onOpenBatch?: (batchId: string) => void;
  /** Days an open complaint may wait before it is late (administrator's setting) */
  overdueDays: number;
  /** May read the audit trail: the form links to the complaint's history */
  canAudit?: boolean;
  /** Register and edit complaints (QA) */
  canManage: boolean;
  /** Close complaints with an e-signature (QA manager, quality deputy) */
  canClose: boolean;
  currentUserId?: string;
  /** Printed on the complaint form as who printed it */
  currentUserName?: string;
  /** The administrator may close a complaint they registered */
  allowSelfClose: boolean;
  /** Shows only the complaints of one batch (its number, kept in the address: ?batch=…) */
  batchFilter?: string;
  onClearBatchFilter: () => void;
  onRegister: (fields: ComplaintFields) => Promise<Complaint>;
  onUpdate: (complaint: Complaint, fields: ComplaintFields) => Promise<Complaint>;
  onCloseComplaint: (complaintId: string, note: string, password: string) => Promise<Complaint>;
  /** The column the list is sorted by, kept in the address (?sort=…) */
  sortParam?: string;
  onSortParam?: (value: string | null) => void;
  /** The status the list is filtered by, kept in the address (?status=…) */
  statusParam?: string;
  onStatusParam?: (value: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  type Filter = ComplaintListFilter;
  const statusFilter: Filter =
    statusParam === 'VALID' || statusParam === 'OVERDUE' || (statusParam && statusParam in COMPLAINT_STATUS_FA) ? (statusParam as Filter) : '';
  const setStatusFilter = (v: Filter) => onStatusParam?.(v || null);
  /** The complaint whose form is being printed */
  const [printing, setPrinting] = useState<{ complaint: Complaint; atIso: string } | null>(null);
  const formPrint = useReportExport('COMPLAINT_FORM');
  // The form is in the page once rendered: print it alone (index.css: print-complaint-form)
  useEffect(() => {
    if (!printing) return;
    const root = document.documentElement;
    const frame = requestAnimationFrame(() => {
      root.classList.add('print-complaint-form');
      window.addEventListener(
        'afterprint',
        () => {
          root.classList.remove('print-complaint-form');
          setPrinting(null);
        },
        { once: true }
      );
      window.print();
    });
    return () => cancelAnimationFrame(frame);
  }, [printing]);
  /** Every print of a complaint form is recorded in the audit trail before it is printed */
  const printForm = (c: Complaint) =>
    formPrint.run('PDF', c.complaintNo, () => setPrinting({ complaint: c, atIso: new Date().toISOString() }));
  const editingId = openId;
  const setEditingId = onOpenChange;
  const [registering, setRegistering] = useState(false);
  const [closeStep, setCloseStep] = useState<CloseStep | null>(null);

  const t = getTodayJalaliParts();
  const todayDay = shamsiDayNumber(formatShamsiDate(t.jy, t.jm, t.jd)) ?? 0;
  const editing = complaints.find((c) => c.id === editingId);
  const filterBatch = batchFilter ? batches.find((b) => b.batchNo.toUpperCase() === batchFilter.toUpperCase()) : undefined;
  const scoped = useMemo(
    () => (batchFilter ? complaints.filter((c) => c.batchNo.toUpperCase() === batchFilter.toUpperCase()) : complaints),
    [complaints, batchFilter]
  );

  const counts = useMemo(() => complaintCounts(scoped, todayDay, overdueDays), [scoped, todayDay, overdueDays]);

  // Open complaints first, the longest waiting on top; closed ones as registered
  const visible = useMemo(() => {
    const terms = searchTerms(query);
    return scoped.filter((c) => {
      if (!inComplaintFilter(c, statusFilter, todayDay, overdueDays)) return false;
      return matchesSearch(terms, [
        c.complaintNo, c.batchNo, c.productName, c.complainant, c.description, c.investigation, c.customerLetterNo, c.internalFormNo,
        c.replyLetterNo, ...(c.committee ?? []).map((m) => m.name),
      ]);
    }).sort(complaintListOrder);
  }, [scoped, query, statusFilter, todayDay, overdueDays]);
  // Sortable columns: what each column of the table sorts by
  const STATUS_ORDER: Record<Complaint['status'], number> = { OPEN: 1, INVESTIGATING: 2, CLOSED: 3 };
  const columns: SortColumn<Complaint>[] = [
    { key: 'no', label: 'شماره', value: (c) => c.complaintNo },
    { key: 'received', label: 'تاریخ دریافت', value: (c) => c.receivedDateFa },
    { key: 'batch', label: 'بچ / محصول', value: (c) => c.batchNo || c.productName },
    { key: 'customer', label: 'مشتری', value: (c) => c.complainant },
    { key: 'area', label: 'زمینه', value: (c) => complaintAreasFa(c) },
    { key: 'status', label: 'وضعیت / گام بعدی', value: (c) => STATUS_ORDER[c.status] },
    { key: 'days', label: 'مدت (روز)', value: (c) => complaintDays(c, todayDay) },
  ];
  const { sort, sorted, onSort, setSortParam } = useTableSort(visible, columns, sortParam, onSortParam ?? (() => undefined));
  const paged = usePaged(sorted, 25, `${query}|${statusFilter}|${batchFilter ?? ''}|${sortParam ?? ''}`);

  const footerFor = (c: Complaint) => {
    if (!canClose || c.status === 'CLOSED') return null;
    const missing = closeBlockers(c);
    const own = !allowSelfClose && !!currentUserId && c.registeredByUserId === currentUserId;
    // The list of what is missing is at the top of the form; here only how many
    const why = missing.length
      ? `${toPersianDigits(missing.length)} مورد پیش از بستن باقی است.`
      : own
        ? 'ثبت‌کنندهٔ شکایت نمی‌تواند آن را ببندد.'
        : undefined;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary" disabled={!!why} onClick={() => setCloseStep({ complaint: c, stage: 'note' })}>
          <CheckCircle2 className="w-4 h-4" />
          بستن شکایت
        </button>
        {why && <span className="text-slate-600" title={missing.length ? missing.join('، ') : undefined}>{why}</span>}
      </div>
    );
  };

  /** What a complaint shows, in the table on a wide screen and on a card on a phone */
  const cellsOf = (c: Complaint, phone = false) => {
    const days = complaintDays(c, todayDay);
    const step = complaintNextStep(c);
    const overdue = complaintOverdue(c, todayDay, overdueDays);
    return {
      product: (
        <>
          <span className="block font-mono-num font-semibold" dir="ltr">
            {c.batchNo || '—'}
          </span>
          <span className="block ui-caption text-slate-600">{c.productName}</span>
        </>
      ),
      // On one line: the status, the committee's verdict once given, and the next step (whole on hover)
      status: (() => {
        const stepFa = step ? (step.id === 'CLOSE' ? step.titleFa : `گام بعدی: ${step.titleFa}`) : '';
        const decided = verdictOf(c) !== 'PENDING';
        return (
          <span className={`flex items-center gap-1.5 min-w-0 ${phone ? 'flex-wrap' : 'max-w-[24rem]'}`}>
            <span className={`chip shrink-0 ${STATUS_CHIP[c.status]}`}>{COMPLAINT_STATUS_FA[c.status]}</span>
            {decided && <span className={`chip shrink-0 ${isValidComplaint(c) ? 'chip-warning' : 'chip-neutral'}`}>{complaintOutcomeFa(c)}</span>}
            {step && (
              <span className={`min-w-0 truncate ui-caption ${step.id === 'CLOSE' ? 'text-emerald-800 font-semibold' : 'text-slate-600'}`} title={stepFa}>
                {stepFa}
              </span>
            )}
          </span>
        );
      })(),
      // Open past the limit is said in words, not by colour alone
      days:
        days === null ? (
          <span className="text-slate-600">—</span>
        ) : overdue ? (
          <span
            className="inline-flex items-center gap-1 ui-caption font-semibold text-amber-800 whitespace-nowrap"
            aria-label={`${toPersianDigits(days)} روز باز؛ بیش از ${toPersianDigits(overdueDays)} روز`}
          >
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            {toPersianDigits(days)} روز
          </span>
        ) : (
          // On a phone card there is no column header to say what the number is
          <span className="font-mono-num">{phone ? `${toPersianDigits(days)} روز${c.status === 'CLOSED' ? ' تا بستن' : ' باز'}` : toPersianDigits(days)}</span>
        ),
    };
  };

  return (
    <div className="page">
      <PageHeader
        title="شکایات مشتری"
        icon={MessageSquareWarning}
        description={
          <>
            نامهٔ شکایت مشتری، جلسهٔ کمیتهٔ بررسی و فرم شکایت (<DocCode>TEM-QA-SOP-028/F.01</DocCode>) و نامهٔ پاسخ (GMP فصل ۸). شکایت حذف نمی‌شود و با امضای مدیر تضمین کیفیت یا معاونت کیفیت بسته می‌شود.
          </>
        }
        actions={
          canManage && (
            <button type="button" className="btn btn-primary" onClick={() => setRegistering(true)}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              ثبت شکایت جدید
            </button>
          )
        }
      />

      {batchFilter && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-brand-50 border border-brand-200 text-brand-900">
          <span>
            شکایات بچ <span className="font-mono-num font-bold" dir="ltr">{filterBatch?.batchNo ?? ''}</span>
          </span>
          <button type="button" className="btn btn-sm btn-ghost px-2 ms-auto" onClick={onClearBatchFilter}>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            همهٔ شکایات
          </button>
        </div>
      )}

      <StatusFilterBar
        label="فیلتر وضعیت شکایت"
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          { key: 'OPEN', label: COMPLAINT_STATUS_FA.OPEN, count: counts.OPEN },
          { key: 'INVESTIGATING', label: COMPLAINT_STATUS_FA.INVESTIGATING, count: counts.INVESTIGATING },
          { key: 'CLOSED', label: COMPLAINT_STATUS_FA.CLOSED, count: counts.CLOSED },
          { key: 'VALID', label: 'شکایت وارد', count: counts.VALID },
          { key: 'OVERDUE', label: `دیرکرد (بیش از ${toPersianDigits(overdueDays)} روز)`, count: counts.OVERDUE, tone: 'danger' },
        ]}
      />

      {formPrint.notice}

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="جستجو: شماره، بچ، محصول، مشتری، شمارهٔ نامه یا فرم"
        label="جستجو در شکایات"
      />

      <div className="card overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {visible.length === 0 ? (
            <ViewPanel
              key={`${statusFilter || 'ALL'}-${scoped.length === 0 ? 'none' : 'no-match'}`}
              panelKey={`${statusFilter || 'ALL'}-${scoped.length === 0 ? 'none' : 'no-match'}`}
            >
              {scoped.length === 0 ? (
                batchFilter ? (
                  <EmptyState title="برای این بچ شکایتی ثبت نشده است" hint="برای دیدن همهٔ شکایات، «همهٔ شکایات» را در نوار بالا بزنید." />
                ) : (
                  <EmptyState
                    title="هنوز شکایتی ثبت نشده است"
                    hint={
                      canManage
                        ? 'هر شکایت دریافتی از مشتری یا پخش را با «ثبت شکایت جدید» در بالای صفحه ثبت کنید.'
                        : 'شکایت‌های ثبت‌شده اینجا نمایش داده می‌شوند.'
                    }
                  />
                )
              ) : (
                <EmptyState
                  title="شکایتی با این مشخصات پیدا نشد"
                  hint="جستجو یا فیلتر وضعیت را تغییر دهید."
                  icon={Search}
                  compact
                  action={
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setQuery(''); setStatusFilter(''); }}>
                      <X className="w-4 h-4" aria-hidden="true" />
                      پاک کردن جستجو و فیلتر
                    </button>
                  }
                />
              )}
            </ViewPanel>
          ) : (
            <ViewPanel key={`${statusFilter || 'ALL'}-list`} panelKey={`${statusFilter || 'ALL'}-list`}>
              {/* Phones: one card per complaint, status and next step in view */}
              <SortSelect columns={columns} sort={sort} onChange={setSortParam} className="md:hidden px-3 pt-3" />
              <ul className="md:hidden divide-y divide-slate-100">
                {paged.items.map((c) => {
                  const x = cellsOf(c, true);
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => setEditingId(c.id)} className="w-full text-start p-3 space-y-1.5 hover:bg-slate-50 cursor-pointer">
                        <span className="flex items-start justify-between gap-2">
                          <span className="font-mono-num font-bold whitespace-nowrap shrink-0" dir="ltr">
                            {c.complaintNo}
                          </span>
                          {x.status}
                        </span>
                        <span className="block">{x.product}</span>
                        <span className="block text-sm">{c.complainant}</span>
                        <span className="block ui-caption text-slate-600">{complaintAreasFa(c)}</span>
                        <span className="flex flex-wrap items-center gap-2 ui-caption">
                          <span className="text-slate-600 font-mono-num">دریافت {toPersianDigits(c.receivedDateFa)}</span>
                          {x.days}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden md:block overflow-x-auto table-scroll">
                <table className="table-ui">
                  <thead>
                    <tr>
                      {columns.map((c) => (
                        <SortTh key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={onSort} />
                      ))}
                      <th className="w-8">
                        <span className="sr-only">باز کردن</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.items.map((c) => {
                      const x = cellsOf(c);
                      return (
                        <tr
                          key={c.id}
                          onClick={() => setEditingId(c.id)}
                          className="group hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="font-mono-num font-bold" dir="ltr">
                            {/* The row opens with the mouse; the keyboard and screen readers open through this link */}
                            <a href={routeHash({ view: 'COMPLAINTS', complaintNo: c.complaintNo })} onClick={(e) => e.preventDefault()} className="hover:underline">
                              {c.complaintNo}
                            </a>
                          </td>
                          <td className="font-mono-num">{toPersianDigits(c.receivedDateFa)}</td>
                          <td>{x.product}</td>
                          <td>
                            <div>{c.complainant}</div>
                            {c.customerLetterNo && <div className="ui-caption text-slate-600">نامهٔ {c.customerLetterNo}</div>}
                          </td>
                          <td className="max-w-56">{complaintAreasFa(c)}</td>
                          <td>{x.status}</td>
                          <td>{x.days}</td>
                          <td className="text-slate-500 group-hover:text-brand-800">
                            <ChevronLeft className="w-4 h-4" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </ViewPanel>
          )}
        </AnimatePresence>
        <Pager
          page={paged.page}
          pageCount={paged.pageCount}
          start={paged.start}
          shown={paged.items.length}
          total={paged.total}
          onPage={paged.setPage}
          className="px-3 py-2 border-t border-slate-100"
        />
      </div>

      {registering && (
        <ComplaintDialog
          batches={batches}
          initialBatchId={filterBatch?.id}
          onSave={async (fields) => {
            const saved = await onRegister(fields);
            setEditingId(saved.id);
            return saved;
          }}
          onClose={() => setRegistering(false)}
        />
      )}

      {editing && !closeStep && (
        <ComplaintDialog
          key={`${editing.id}-${editing.rowVersion}`}
          complaint={editing}
          batches={batches}
          readOnly={!canManage}
          onSave={(fields) => onUpdate(editing, fields)}
          onClose={() => setEditingId(null)}
          onPrint={() => void printForm(editing)}
          printNotice={formPrint.notice}
          footer={footerFor(editing)}
          onOpenBatch={onOpenBatch}
          auditHref={canAudit ? routeHash({ view: 'AUDIT', params: { record: editing.complaintNo } }) : undefined}
        />
      )}

      {closeStep?.stage === 'note' && (
        <ReasonDialog
          title={`بستن شکایت ${closeStep.complaint.complaintNo}`}
          icon={CheckCircle2}
          description={`نتیجه: ${complaintOutcomeFa(closeStep.complaint)}. پس از بستن، شکایت قابل ویرایش نیست و در سوابق می‌ماند. در گام بعد امضای الکترونیکی خواسته می‌شود.`}
          label="جمع‌بندی و نتیجهٔ نهایی"
          multiline
          confirmLabel="ادامه و امضا"
          signs
          onConfirm={async (note) => setCloseStep({ complaint: closeStep.complaint, stage: 'sign', note })}
          onClose={() => setCloseStep((s) => (s?.stage === 'note' ? null : s))}
        />
      )}

      {closeStep?.stage === 'sign' && (
        <SignatureDialog
          meaning={`بستن شکایت ${closeStep.complaint.complaintNo}`}
          onSign={(password) => onCloseComplaint(closeStep.complaint.id, closeStep.note, password)}
          onClose={() => setCloseStep(null)}
        />
      )}

      {printing && <ComplaintFormPrint complaint={printing.complaint} printedBy={currentUserName ?? ''} printedAtIso={printing.atIso} />}
    </div>
  );
}
