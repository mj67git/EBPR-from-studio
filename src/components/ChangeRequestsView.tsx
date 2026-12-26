import React, { useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Ban, CheckCircle2, ChevronLeft, ClipboardList, Clock, FilePlus2, FileText, FileUp, Plus, Search, X } from 'lucide-react';
import {
  CHANGE_REQUEST_DECISIONS,
  CHANGE_REQUEST_STATUS_FA,
  CHANGE_REQUEST_TYPES,
  ChangeRequest,
  ChangeRequestFields,
  changeRequestNextStep,
  ChangeRequestStatus,
} from '../domain/changeRequest';
import { daysSince } from '../domain/inbox';
import { MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { ChangeRequestDialog } from './ChangeRequestDialog';
import { ReasonDialog } from './ui/Dialog';
import { usePaged } from '../hooks/usePaged';
import { Pager } from './ui/Pager';
import { SortColumn, SortSelect, SortTh, useTableSort } from './ui/SortableTable';
import { PageHeader } from './ui/PageHeader';
import { StatusFilterBar } from './ui/StatusFilterBar';
import { SearchField } from './ui/SearchField';
import { matchesSearch, searchTerms } from '../utils/search';
import { EmptyState } from './ui/EmptyState';
import { routeHash } from '../domain/route';
import { ErrorNotice } from './ui/ErrorNotice';
import { ViewPanel } from './ui/MotionPanel';

const STATUS_CHIP: Record<ChangeRequestStatus, string> = {
  OPEN: 'chip-info',
  IN_PROGRESS: 'chip-warning',
  COMPLETED: 'chip-success',
  REJECTED: 'chip-danger',
  CANCELLED: 'chip-neutral',
};

const typeFa = (r: ChangeRequest) => CHANGE_REQUEST_TYPES.find((t) => t.id === r.requestType)?.titleFa.replace('درخواست ', '') ?? '';
const decisionFa = (r: ChangeRequest) => CHANGE_REQUEST_DECISIONS.find((d) => d.id === r.qaDecision)?.titleFa ?? '';

/** Register of change requests (form F.07.00): registration, follow-up and the versions opened on them */
export function ChangeRequestsView({
  requests,
  products,
  canRegister,
  canOpenVersions,
  onRegister,
  onUpdate,
  onCloseRequest,
  onOpenVersion,
  onCreateProduct,
  onImportWord,
  canImportWord,
  onOpenMbr,
  openId,
  onOpenChange,
  sortParam,
  onSortParam,
  statusParam,
  onStatusParam,
  overdueDays,
  canAudit = false,
}: {
  /** May read the audit trail: the form links to the request's history */
  canAudit?: boolean;
  /** Days an open request may wait before it is late (administrator's setting) */
  overdueDays: number;
  /** The request whose dialog is open (held by the app, so it is part of the address) */
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  requests: ChangeRequest[];
  /** Latest version of each product */
  products: MasterBatchRecord[];
  /** Register, edit, cancel and close requests (QA and regulatory) */
  canRegister: boolean;
  /** Open products / versions on approved requests (QA) */
  canOpenVersions: boolean;
  onRegister: (fields: ChangeRequestFields) => Promise<ChangeRequest>;
  onUpdate: (request: ChangeRequest, fields: ChangeRequestFields) => Promise<ChangeRequest>;
  onCloseRequest: (requestId: string, outcome: 'COMPLETED' | 'CANCELLED', note: string) => Promise<ChangeRequest>;
  onOpenVersion: (request: ChangeRequest) => Promise<unknown>;
  onCreateProduct: (request: ChangeRequest) => Promise<unknown>;
  onImportWord: () => void;
  /** Shows the Word import entry next to registration (QA) */
  canImportWord: boolean;
  onOpenMbr: (mbrId: string) => void;
  /** The column the list is sorted by, kept in the address (?sort=…) */
  sortParam?: string;
  onSortParam?: (value: string | null) => void;
  /** The status the list is filtered by, kept in the address (?status=…) */
  statusParam?: string;
  onStatusParam?: (value: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  type Filter = '' | ChangeRequestStatus | 'OVERDUE';
  const statusFilter: Filter = statusParam === 'OVERDUE' || (statusParam && statusParam in CHANGE_REQUEST_STATUS_FA) ? (statusParam as Filter) : '';
  const setStatusFilter = (v: Filter) => onStatusParam?.(v || null);
  /** Still being worked on, and open longer than the limit */
  const isOverdue = (r: ChangeRequest) => {
    const days = changeRequestNextStep(r) ? daysSince(r.registeredAtIso) : null;
    return days !== null && days > overdueDays;
  };
  const editingId = openId;
  const setEditingId = onOpenChange;
  const [registering, setRegistering] = useState(false);
  const [closing, setClosing] = useState<{ request: ChangeRequest; outcome: 'COMPLETED' | 'CANCELLED' } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const productOf = (r: ChangeRequest) => products.find((p) => p.productId === (r.productId ?? r.createdProductId));
  const editing = requests.find((r) => r.id === editingId);

  const counts = useMemo(() => {
    const c: Record<ChangeRequestStatus | 'OVERDUE', number> = { OPEN: 0, IN_PROGRESS: 0, COMPLETED: 0, REJECTED: 0, CANCELLED: 0, OVERDUE: 0 };
    for (const r of requests) {
      c[r.status] += 1;
      if (isOverdue(r)) c.OVERDUE += 1;
    }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests, overdueDays]);

  // Requests still being worked on first, the longest open on top; closed ones follow, newest first
  const visible = useMemo(() => {
    const terms = searchTerms(query);
    const done = (r: ChangeRequest) => (changeRequestNextStep(r) ? 0 : 1);
    return requests
      .filter((r) => {
        if (statusFilter === 'OVERDUE' ? !isOverdue(r) : statusFilter && r.status !== statusFilter) return false;
        if (terms.length === 0) return true;
        const product = productOf(r);
        return matchesSearch(terms, [r.requestNo, r.documentName, r.documentCode, r.requestingUnit, r.reason, product?.code, product?.nameFa]);
      })
      .sort((a, b) => done(a) - done(b) || (done(a) === 0 ? a.registeredAtIso.localeCompare(b.registeredAtIso) : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests, query, statusFilter, products, overdueDays]);
  // Sortable columns: what each column of the table sorts by
  const columns: SortColumn<ChangeRequest>[] = [
    { key: 'no', label: 'شماره', value: (r) => r.requestNo },
    { key: 'date', label: 'تاریخ فرم', value: (r) => r.formDate },
    { key: 'type', label: 'نوع', value: (r) => typeFa(r) },
    { key: 'document', label: 'مدرک / محصول', value: (r) => r.documentName },
    { key: 'unit', label: 'واحد', value: (r) => r.requestingUnit },
    { key: 'decision', label: 'تصمیم تضمین کیفیت', value: (r) => decisionFa(r) },
    { key: 'status', label: 'وضعیت / گام بعدی', value: (r) => CHANGE_REQUEST_STATUS_FA[r.status] },
    { key: 'age', label: 'مدت باز (روز)', value: (r) => (changeRequestNextStep(r) ? daysSince(r.registeredAtIso) : null) },
  ];
  const { sort, sorted, onSort, setSortParam } = useTableSort(visible, columns, sortParam, onSortParam ?? (() => undefined));
  const paged = usePaged(sorted, 25, `${query}|${statusFilter}|${sortParam ?? ''}`);

  const act = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
      setEditingId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const openRequest = (id: string) => {
    setActionError(null);
    setEditingId(id);
  };

  /** What a request shows, in the table on a wide screen and on a card on a phone */
  const cellsOf = (r: ChangeRequest, phone = false) => {
    const product = productOf(r);
    const step = changeRequestNextStep(r);
    const days = step ? daysSince(r.registeredAtIso) : null;
    const overdue = days !== null && days > overdueDays;
    return {
      document: (
        <>
          <span className="block font-semibold">{r.documentName}</span>
          {product && <span className="block text-xs text-slate-600 font-mono-num">{product.code}</span>}
        </>
      ),
      status: (
        <span className="inline-flex flex-col items-start gap-0.5">
          <span className={`chip ${STATUS_CHIP[r.status]}`}>
            {CHANGE_REQUEST_STATUS_FA[r.status]}
            {r.mbrVersion ? `، نسخه ${toPersianDigits(r.mbrVersion)}` : ''}
          </span>
          {step && <span className="text-xs text-slate-600">گام بعدی: {step.titleFa}</span>}
        </span>
      ),
      // Open past the alert limit is said in words, not by colour alone
      age:
        days === null ? (
          <span className="text-slate-600">—</span>
        ) : overdue ? (
          <span className="chip chip-warning whitespace-nowrap" aria-label={`${toPersianDigits(days)} روز باز؛ بیش از ${toPersianDigits(overdueDays)} روز`}>
            <Clock className="w-3 h-3" aria-hidden="true" />
            دیرکرد: {toPersianDigits(days)} روز
          </span>
        ) : (
          // On a phone card there is no column header to say what the number is
          <span className="font-mono-num">{phone ? `${toPersianDigits(days)} روز باز` : toPersianDigits(days)}</span>
        ),
    };
  };

  /** Next step of a request, shown in its dialog */
  const footerFor = (r: ChangeRequest) => {
    const items: React.ReactNode[] = [];
    const usable = canOpenVersions && r.status === 'OPEN' && r.qaDecision === 'APPROVED';
    if (usable && r.requestType === 'CHANGE') {
      items.push(
        <button key="version" type="button" className="btn btn-primary" onClick={() => void act(() => onOpenVersion(r))}>
          <FilePlus2 className="w-4 h-4" />
          باز کردن نسخه جدید
        </button>
      );
    }
    if (usable && r.requestType === 'CREATE') {
      items.push(
        <button key="product" type="button" className="btn btn-primary" onClick={() => void act(() => onCreateProduct(r))}>
          <FilePlus2 className="w-4 h-4" />
          تعریف محصول جدید
        </button>
      );
    }
    if (usable && (r.requestType === 'CREATE' || r.requestType === 'CHANGE')) {
      items.push(
        <button key="word" type="button" className="btn btn-secondary" onClick={onImportWord}>
          <FileUp className="w-4 h-4" />
          ورود از Word
        </button>
      );
    }
    if (canRegister && r.status === 'OPEN' && r.qaDecision === 'APPROVED' && (r.requestType === 'RENEW' || r.requestType === 'DELETE')) {
      items.push(
        <button key="done" type="button" className="btn btn-secondary" onClick={() => setClosing({ request: r, outcome: 'COMPLETED' })}>
          <CheckCircle2 className="w-4 h-4" />
          ثبت انجام درخواست
        </button>
      );
    }
    if (r.mbrId) {
      items.push(
        <button key="mbr" type="button" className="btn btn-secondary" onClick={() => onOpenMbr(r.mbrId!)}>
          <FileText className="w-4 h-4" />
          {r.status === 'IN_PROGRESS' && canOpenVersions ? 'باز کردن پیش‌نویس' : 'مشاهده نسخه'} {toPersianDigits(r.mbrVersion ?? '')}
        </button>
      );
    }
    if (canRegister && r.status === 'OPEN') {
      items.push(
        <button key="cancel" type="button" className="btn btn-ghost text-red-700" onClick={() => setClosing({ request: r, outcome: 'CANCELLED' })}>
          <Ban className="w-4 h-4" />
          لغو درخواست
        </button>
      );
    }
    return items.length > 0 ? items : undefined;
  };

  return (
    <div className="page">
      <PageHeader
        title="درخواست‌های ایجاد / تغییر بچ‌رکورد"
        icon={ClipboardList}
        description={
          <>
            ثبت فرم <span dir="ltr" className="font-mono-num whitespace-nowrap">TEM-QA-SOP-001/F.07.00</span>. نسخهٔ جدید هر بچ‌رکورد به استناد شمارهٔ یکی از این
            درخواست‌ها باز می‌شود.
          </>
        }
        actions={
          <>
            {canImportWord && (
              <button type="button" className="btn btn-secondary" onClick={onImportWord}>
                <FileUp className="w-4 h-4" />
                ورود از Word
              </button>
            )}
            {canRegister && (
              <button type="button" className="btn btn-primary" onClick={() => setRegistering(true)}>
                <Plus className="w-4 h-4" />
                ثبت درخواست جدید
              </button>
            )}
          </>
        }
      />

      <StatusFilterBar
        label="فیلتر وضعیت درخواست"
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          ...(Object.keys(CHANGE_REQUEST_STATUS_FA) as ChangeRequestStatus[]).map((st) => ({ key: st as ChangeRequestStatus | 'OVERDUE', label: CHANGE_REQUEST_STATUS_FA[st], count: counts[st] })),
          { key: 'OVERDUE' as const, label: `دیرکرد (بیش از ${toPersianDigits(overdueDays)} روز)`, count: counts.OVERDUE, tone: 'danger' as const },
        ]}
      />

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="جستجو: شماره درخواست، محصول، واحد یا دلیل"
        label="جستجو در درخواست‌ها"
      />

      {/* A failed action shows in its dialog; here only once the dialog is closed */}
      {actionError && !editing && <ErrorNotice onDismiss={() => setActionError(null)}>{actionError}</ErrorNotice>}

      <div className="card overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {visible.length === 0 ? (
            <ViewPanel
              key={`${statusFilter || 'ALL'}-${requests.length === 0 ? 'none' : 'no-match'}`}
              panelKey={`${statusFilter || 'ALL'}-${requests.length === 0 ? 'none' : 'no-match'}`}
            >
              {requests.length === 0 ? (
                <EmptyState
                  title="هنوز درخواستی ثبت نشده است"
                  hint={
                    canRegister
                      ? 'اطلاعات فرم کاغذی F.07.00 را با «ثبت درخواست جدید» در بالای صفحه وارد کنید.'
                      : 'درخواست‌های ثبت‌شده اینجا نمایش داده می‌شوند.'
                  }
                />
              ) : (
                <EmptyState
                  title="درخواستی با این مشخصات پیدا نشد"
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
              {/* Phones: one card per request, status and next step in view */}
              <SortSelect columns={columns} sort={sort} onChange={setSortParam} className="md:hidden px-3 pt-3" />
              <ul className="md:hidden divide-y divide-slate-100">
                {paged.items.map((r) => {
                  const x = cellsOf(r, true);
                  return (
                    <li key={r.id}>
                      <button type="button" onClick={() => openRequest(r.id)} className="w-full text-start p-3 space-y-1.5 hover:bg-slate-50 cursor-pointer">
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-mono-num font-bold" dir="ltr">
                            {r.requestNo}
                          </span>
                          {x.status}
                        </span>
                        <span className="block">{x.document}</span>
                        <span className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span>{typeFa(r)}</span>
                          <span>واحد {r.requestingUnit}</span>
                          <span>تصمیم: {decisionFa(r)}</span>
                          <span className="font-mono-num">فرم {toPersianDigits(r.formDate)}</span>
                          {x.age}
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
                    {paged.items.map((r) => {
                      const x = cellsOf(r);
                      return (
                        <tr
                          key={r.id}
                          onClick={() => openRequest(r.id)}
                          className="group hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="font-mono-num font-bold" dir="ltr">
                            {/* The row opens with the mouse; the keyboard and screen readers open through this link */}
                            <a href={routeHash({ view: 'CHANGE_REQUESTS', requestNo: r.requestNo })} onClick={(e) => e.preventDefault()} className="hover:underline">
                              {r.requestNo}
                            </a>
                          </td>
                          <td className="font-mono-num">{toPersianDigits(r.formDate)}</td>
                          <td>{typeFa(r)}</td>
                          <td>{x.document}</td>
                          <td>{r.requestingUnit}</td>
                          <td>{decisionFa(r)}</td>
                          <td>{x.status}</td>
                          <td>{x.age}</td>
                          <td className="text-slate-500 group-hover:text-brand-800">
                            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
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
        <ChangeRequestDialog
          products={products}
          onSave={async (fields) => {
            const saved = await onRegister(fields);
            setEditingId(saved.id);
            return saved;
          }}
          onClose={() => setRegistering(false)}
        />
      )}

      {editing && !closing && (
        <ChangeRequestDialog
          key={`${editing.id}-${editing.rowVersion}`}
          request={editing}
          products={products}
          readOnly={!canRegister}
          onSave={(fields) => onUpdate(editing, fields)}
          onClose={() => {
            setEditingId(null);
            setActionError(null);
          }}
          footer={footerFor(editing)}
          footerError={actionError}
          auditHref={canAudit ? routeHash({ view: 'AUDIT', params: { record: editing.requestNo } }) : undefined}
        />
      )}

      {closing && (
        <ReasonDialog
          title={`${closing.outcome === 'CANCELLED' ? 'لغو' : 'ثبت انجام'} درخواست ${closing.request.requestNo}`}
          icon={closing.outcome === 'CANCELLED' ? Ban : CheckCircle2}
          description={
            closing.outcome === 'CANCELLED'
              ? 'درخواست بدون ایجاد نسخه بسته می‌شود و در سوابق باقی می‌ماند.'
              : 'درخواست تمدید / حذف با ثبت اقدامات انجام‌شده بسته می‌شود.'
          }
          label={closing.outcome === 'CANCELLED' ? 'دلیل لغو' : 'اقدامات انجام شده'}
          confirmLabel={closing.outcome === 'CANCELLED' ? 'لغو درخواست' : 'بستن درخواست'}
          danger={closing.outcome === 'CANCELLED'}
          onConfirm={(note) => onCloseRequest(closing.request.id, closing.outcome, note)}
          onClose={() => setClosing(null)}
        />
      )}
    </div>
  );
}
