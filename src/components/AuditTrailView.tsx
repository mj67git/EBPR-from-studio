import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, FileSpreadsheet, Filter, Loader2, ScrollText, Search, ShieldCheck, ShieldAlert, X } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { AuditEntry } from '../api/types';
import type { FieldChange } from '../domain/diff';
import { Permission, PERMISSION_LABELS_FA, Role, ROLE_LABELS_FA } from '../domain/permissions';
import { actorFa, AUDIT_ACTION_FA, auditActionFa, isoFa } from '../domain/auditLabels';
import { auditFieldFa, auditValueFa } from '../domain/auditFields';
import { AuditRecordNames, auditRecordIds, auditTimeRange } from '../domain/auditSearch';
import { toEnglishDigits } from '../utils/shamsiDate';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { EmptyState, SkeletonRows } from './ui/EmptyState';
import { PageHeader } from './ui/PageHeader';
import { ErrorNotice } from './ui/ErrorNotice';
import { useReportExport } from '../hooks/useReportExport';
import { downloadXlsx } from '../utils/xlsx';
import { nextSortParam, parseSort } from '../utils/tableSort';
import { SortColumn, SortSelect, SortTh } from './ui/SortableTable';
import { auditWorkbook } from '../utils/auditXlsx';
import { toPersianDigits } from '../utils/pagination';
import { Pager } from './ui/Pager';
import { CollapsePanel } from './ui/MotionPanel';

/** One list of action names for the whole app (domain/auditLabels.ts) */
export const AUDIT_ACTION_LABELS_FA = AUDIT_ACTION_FA;

const ENTITY_LABELS_FA: Record<string, string> = {
  MBR: 'MBR',
  BATCH: 'بچ',
  CHANGE_REQUEST: 'درخواست تغییر',
  COMPLAINT: 'شکایت مشتری',
  CAPA: 'CAPA',
  USER: 'کاربر',
  SYSTEM: 'سامانه',
};

/** Entries of one page, as on the other lists; only that page is read from the server */
const PAGE_SIZE = 25;

/** Actions offered in the filter, by their Persian name */
const ACTION_OPTIONS = Object.entries(AUDIT_ACTION_LABELS_FA).sort(([, a], [, b]) => a.localeCompare(b, 'fa'));

function formatValue(v: unknown): string {
  if (v === undefined) return '—';
  if (typeof v === 'string') return v || '«خالی»';
  const text = JSON.stringify(v);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

/** Role matrix change: what each role gained and lost */
type RoleChange = { role: Role; granted: Permission[]; revoked: Permission[] };
const isRoleChanges = (changes: unknown): changes is RoleChange[] =>
  Array.isArray(changes) && changes.length > 0 && changes.every((c) => c && typeof c === 'object' && 'role' in c && 'granted' in c);

/** An entry with something to show beyond its row: changed values or other details */
const hasDetails = (details: unknown) =>
  !!details && typeof details === 'object' && Object.entries(details as Record<string, unknown>).some(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== ''));

/** Most entries one Excel file holds; a narrower filter gets the rest */
const EXPORT_LIMIT = 5000;

function EntryDetails({ details, entityType }: { details: unknown; entityType: string }) {
  const valueFa = (key: string, v: unknown) => auditValueFa(entityType, key.split('.').pop()!.replace(/\[.*$/, ''), v) ?? formatValue(v);
  if (!details || typeof details !== 'object') return null;
  const { changes, ...rest } = details as { changes?: FieldChange[] | RoleChange[] } & Record<string, unknown>;
  if (isRoleChanges(changes)) {
    return (
      <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
        <table className="table-ui text-xs">
          <thead>
            <tr>
              <th scope="col" className="text-start">نقش</th>
              <th scope="col" className="text-start">دسترسی داده‌شده</th>
              <th scope="col" className="text-start">دسترسی گرفته‌شده</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.role} className="align-top">
                <td className="font-semibold">{ROLE_LABELS_FA[c.role] ?? c.role}</td>
                <td className="text-emerald-800">{c.granted.map((p) => PERMISSION_LABELS_FA[p] ?? p).join('، ')}</td>
                <td className="text-red-800">{c.revoked.map((p) => PERMISSION_LABELS_FA[p] ?? p).join('، ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      {Object.keys(rest).length > 0 && (
        <dl className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-700 break-all">
          {Object.entries(rest).map(([k, v]) =>
            // A whole form recorded at registration: each of its filled fields by name
            v && typeof v === 'object' && !Array.isArray(v) ? (
              <div key={k} className="basis-full">
                <dt className="font-semibold text-slate-700">{auditFieldFa(entityType, k)}</dt>
                <dd>
                  <dl className="mt-0.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5">
                    {Object.entries(v as Record<string, unknown>)
                      .filter(([, x]) => x !== '' && x !== null && x !== undefined && !(Array.isArray(x) && x.length === 0))
                      .map(([sk, sv]) => (
                        <div key={sk}>
                          <dt className="inline text-slate-600" title={sk}>
                            {auditFieldFa(entityType, sk)}:{' '}
                          </dt>
                          <dd className="inline font-medium">{valueFa(sk, sv)}</dd>
                        </div>
                      ))}
                  </dl>
                </dd>
              </div>
            ) : (
              <div key={k}>
                <dt className="inline text-slate-600" title={k}>
                  {auditFieldFa(entityType, k)}:{' '}
                </dt>
                <dd className="inline font-medium">{valueFa(k, v)}</dd>
              </div>
            )
          )}
        </dl>
      )}
      {changes && changes.length > 0 && (
        <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
          <table className="table-ui text-xs">
            <thead>
              <tr>
                <th scope="col" className="text-start">فیلد</th>
                <th scope="col" className="text-start">مقدار قبلی</th>
                <th scope="col" className="text-start">مقدار جدید</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((c, i) => (
                <tr key={i} className="align-top">
                  {/* The field by its Persian name; the recorded path in the hint */}
                  <td className="break-all" title={c.path}>
                    {auditFieldFa(entityType, c.path)}
                    {c.kind ? ` (${c.kind === 'added' ? 'اضافه' : c.kind === 'removed' ? 'حذف' : 'جابه‌جایی'})` : ''}
                  </td>
                  <td className="text-red-800 break-all">{c.kind === 'reordered' ? '' : valueFa(c.path, c.before)}</td>
                  <td className="text-emerald-800 break-all">{c.kind === 'reordered' ? '' : valueFa(c.path, c.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Read-only, filterable view of the append-only audit trail with a chain integrity check. */
/** Names of the system records the trail refers to by key */
const SYSTEM_RECORD_FA: Record<string, string> = {
  catalog: 'کاتالوگ',
  reports: 'گزارش‌ها',
  form_codes: 'کد فرم‌ها',
  initial_load: 'ورود اولیه',
  stage_alert_days: 'مهلت مراحل',
  role_permissions: 'ماتریس دسترسی',
  quality_alert_days: 'مهلت‌های دفترهای کیفیت',
};

export type { AuditRecordNames };

/** How a record is named in the trail: its number when known, otherwise a short id */
function recordName(e: AuditEntry, names: Map<string, string>): string {
  const d = (e.details ?? {}) as Record<string, unknown>;
  const fromDetails = (key: string) => (typeof d[key] === 'string' && d[key] ? String(d[key]) : undefined);
  const known = names.get(`${e.entityType}:${e.entityId}`);
  if (known) return known;
  switch (e.entityType) {
    case 'BATCH':
      return fromDetails('batchNo') ?? e.entityId.slice(0, 8);
    case 'CHANGE_REQUEST':
      return fromDetails('requestNo') ?? e.entityId.slice(0, 8);
    case 'COMPLAINT':
      return fromDetails('complaintNo') ?? e.entityId.slice(0, 8);
    case 'CAPA':
      return fromDetails('capaNo') ?? e.entityId.slice(0, 8);
    case 'MBR':
      return fromDetails('code') ?? e.entityId.slice(0, 8);
    case 'USER':
      return e.entityId === e.userId ? e.username : (fromDetails('username') ?? e.entityId.slice(0, 8));
    case 'SYSTEM':
      return SYSTEM_RECORD_FA[e.entityId] ?? e.entityId;
    default:
      return e.entityId;
  }
}

export const AuditTrailView: React.FC<{
  records?: AuditRecordNames;
  /** Order of the trail kept in the address: newest first (none), `at` oldest first, `-at` newest first */
  sortParam?: string;
  onSortParam?: (value: string | null) => void;
  /**
   * The filters, kept in the address (?type=&record=&action=&user=&from=&to=), so a record's page
   * can link to its history and a filtered trail can be passed on
   */
  params?: Record<string, string>;
  onParams?: (patch: Record<string, string | null>) => void;
}> = ({ records, sortParam, onSortParam, params = {}, onParams }) => {
  const names = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const b of records?.batches ?? []) m.set(`BATCH:${b.id}`, b.batchNo);
    for (const x of records?.mbrs ?? []) m.set(`MBR:${x.id}`, `${x.code} v${x.version}`);
    for (const c of records?.changeRequests ?? []) m.set(`CHANGE_REQUEST:${c.id}`, c.requestNo);
    for (const c of records?.complaints ?? []) m.set(`COMPLAINT:${c.id}`, c.complaintNo);
    return m;
  }, [records]);
  // Only by time: the trail is read page by page from the server, and its order is the chain's
  const timeColumn: SortColumn<AuditEntry>[] = [{ key: 'at', label: 'زمان', value: (e) => e.at }];
  const sort = parseSort(sortParam, ['at']);
  const oldestFirst = sort?.dir === 'asc';
  const onSort = (key: string) => onSortParam?.(nextSortParam(sort, key));
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  /** Entries the search selects, and the page of them shown */
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entityType, setEntityType] = useState(params.type ?? '');
  const [record, setRecord] = useState(params.record ?? '');
  const [action, setAction] = useState(params.action ?? '');
  const [user, setUser] = useState(params.user ?? '');
  const [fromFa, setFromFa] = useState(params.from ?? '');
  const [toFa, setToFa] = useState(params.to ?? '');
  const filtered = !!(entityType || record.trim() || action || user.trim() || fromFa || toFa);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [integrity, setIntegrity] = useState<{ ok: boolean; checked: number; brokenAtId?: string } | null>(null);

  /** The query of the filters on the page (or of the overrides given) */
  const queryOf = useCallback(
    (limit: number, beforeId?: string, overrides?: Partial<Record<'entityType' | 'record' | 'action' | 'user' | 'fromFa' | 'toFa', string>>) => {
      const f = { entityType, record, action, user, fromFa, toFa, ...overrides };
      const params = new URLSearchParams({ limit: String(limit) });
      if (f.entityType) params.set('entityType', f.entityType);
      // Names typed the way people write them: Latin digits, Persian «ی ک»
      const typed = (v: string) => toEnglishDigits(v).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').trim();
      if (typed(f.record)) {
        params.set('record', typed(f.record));
        const ids = auditRecordIds(f.record, records ?? { batches: [], mbrs: [], changeRequests: [], complaints: [] });
        if (ids.length) params.set('recordIds', ids.join(','));
      }
      if (f.action) params.set('action', f.action);
      if (typed(f.user)) params.set('user', typed(f.user));
      const range = auditTimeRange(f.fromFa, f.toFa);
      if (range.from) params.set('from', range.from);
      if (range.to) params.set('to', range.to);
      if (beforeId) params.set('beforeId', beforeId);
      return params;
    },
    [entityType, record, action, user, fromFa, toFa, records]
  );

  /** One page of the entries the filters select; a new search (page 1) is written to the address */
  const load = useCallback(
    async (pageNo = 1, overrides?: Partial<Record<'entityType' | 'record' | 'action' | 'user' | 'fromFa' | 'toFa', string>>) => {
      setLoading(true);
      setError(null);
      const query = queryOf(PAGE_SIZE, undefined, overrides);
      query.set('offset', String((pageNo - 1) * PAGE_SIZE));
      query.set('count', '1');
      if (oldestFirst) query.set('order', 'asc');
      if (pageNo === 1) {
        const f = { entityType, record, action, user, fromFa, toFa, ...overrides };
        onParams?.({ type: f.entityType || null, record: f.record.trim() || null, action: f.action || null, user: f.user.trim() || null, from: f.fromFa || null, to: f.toFa || null });
      }
      try {
        const res = await api<{ entries: AuditEntry[]; total: number }>('GET', `/audit?${query}`);
        setEntries(res.entries);
        setTotal(res.total);
        setPage(pageNo);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'خطا در بارگذاری سابقه.');
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryOf, oldestFirst]
  );

  useEffect(() => {
    void load();
    // Lists reload when a list choice or the order changes; typed text applies on submit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, action, fromFa, toFa, oldestFirst]);

  const clear = () => {
    setEntityType('');
    setRecord('');
    setAction('');
    setUser('');
    setFromFa('');
    setToFa('');
    void load(1, { entityType: '', record: '', action: '', user: '', fromFa: '', toFa: '' });
  };

  const [verifying, setVerifying] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);
  const verify = async () => {
    setVerifying(true);
    try {
      setIntegrity(await api('GET', '/audit/verify'));
      setVerifiedAt(new Date().toISOString());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در بررسی صحت سابقه.');
    } finally {
      setVerifying(false);
    }
  };

  /** Shows the page of the whole trail holding the entry where the chain breaks, with its details open */
  const showEntry = async (id: string) => {
    setError(null);
    try {
      // Entries listed before it: newer ones newest first, older ones oldest first
      const ahead = await api<{ total: number }>('GET', `/audit?limit=1&count=1&${oldestFirst ? 'beforeId' : 'afterId'}=${encodeURIComponent(id)}`);
      setEntityType('');
      setRecord('');
      setAction('');
      setUser('');
      setFromFa('');
      setToFa('');
      await load(Math.floor(ahead.total / PAGE_SIZE) + 1, { entityType: '', record: '', action: '', user: '', fromFa: '', toFa: '' });
      setExpanded(id);
      requestAnimationFrame(() => document.getElementById(`audit-${id}`)?.scrollIntoView({ block: 'center' }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در بارگذاری سابقه.');
    }
  };

  // Excel of every entry the filters select (newest first, up to EXPORT_LIMIT), recorded in the trail itself
  const exporter = useReportExport('AUDIT');
  const filtersText = [
    entityType && `نوع: ${ENTITY_LABELS_FA[entityType] ?? entityType}`,
    record.trim() && `رکورد: ${record.trim()}`,
    user.trim() && `کاربر: ${user.trim()}`,
    action && `عملیات: ${AUDIT_ACTION_LABELS_FA[action] ?? action}`,
    fromFa && `از ${fromFa}`,
    toFa && `تا ${toFa}`,
  ]
    .filter(Boolean)
    .join('، ') || 'همهٔ رکوردها';
  const exportExcel = async () => {
    const all: AuditEntry[] = [];
    let before: string | undefined;
    for (;;) {
      const res = await api<{ entries: AuditEntry[] }>('GET', `/audit?${queryOf(500, before)}`);
      all.push(...res.entries);
      if (res.entries.length < 500 || all.length >= EXPORT_LIMIT) break;
      before = res.entries[res.entries.length - 1].id;
    }
    const truncated = all.length >= EXPORT_LIMIT;
    downloadXlsx(
      `audit-trail_${new Date().toISOString().slice(0, 10)}.xlsx`,
      auditWorkbook({
        entries: all.slice(0, EXPORT_LIMIT),
        filters: filtersText,
        preparedAt: isoFa(new Date().toISOString(), true),
        truncated,
        actionFa: (a) => AUDIT_ACTION_LABELS_FA[a] ?? auditActionFa(a),
        entityFa: (t) => ENTITY_LABELS_FA[t] ?? t,
        recordName: (e) => recordName(e, names),
        timeFa: (iso) => isoFa(iso, true),
      })
    );
  };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = [entityType, record.trim(), user.trim(), action, fromFa, toFa].filter(Boolean).length;

  return (
    <div className="page">
      <PageHeader
        title="سابقهٔ ممیزی (Audit Trail)"
        icon={ScrollText}
        description="ثبت غیرقابل‌ویرایش همهٔ ورودها، تغییرات، امضاها و چاپ‌ها با مقدار قبلی و جدید، کاربر و زمان."
        actions={
          <>
            {integrity && (
              <span className={`chip ${integrity.ok ? 'chip-success' : 'chip-danger'}`} role="status">
                {integrity.ok ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                {integrity.ok
                  ? `زنجیره سالم است (${integrity.checked.toLocaleString('fa-IR')} رکورد)`
                  : `دستکاری در رکورد ${integrity.brokenAtId} شناسایی شد`}
                {verifiedAt && <span className="font-normal">، بررسی {isoFa(verifiedAt, true)}</span>}
              </span>
            )}
            {integrity && !integrity.ok && integrity.brokenAtId && (
              <button type="button" onClick={() => void showEntry(integrity.brokenAtId!)} className="btn btn-secondary text-red-800">
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                نمایش رکورد
              </button>
            )}
            <button
              type="button"
              onClick={() => void exporter.run('XLSX', filtersText, exportExcel)}
              disabled={!!exporter.busy}
              className="btn btn-secondary"
              title="فایل اکسل همهٔ رکوردهایی که فیلترها انتخاب می‌کنند، با جزئیات تغییرات"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              خروجی اکسل
            </button>
            <button type="button" onClick={() => void verify()} disabled={verifying} aria-busy={verifying} className="btn btn-secondary">
              {verifying ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ShieldCheck className="w-4 h-4" aria-hidden="true" />}
              {verifying ? 'در حال بررسی…' : 'بررسی صحت زنجیرهٔ سابقه'}
            </button>
          </>
        }
      />

      {exporter.notice}

      {/* Phones: the filters fold behind one button, so the trail starts on the first screen */}
      <button
        type="button"
        onClick={() => setFiltersOpen((v) => !v)}
        aria-expanded={filtersOpen}
        aria-controls="audit-filters"
        className="md:hidden btn btn-secondary w-full justify-between"
      >
        <span className="inline-flex items-center gap-1.5">
          <Filter className="w-4 h-4" aria-hidden="true" />
          فیلترها{activeFilters ? ` (${toPersianDigits(activeFilters)})` : ''}
        </span>
        <ChevronDown className={`w-4 h-4 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <form
        id="audit-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setFiltersOpen(false);
          void load();
        }}
        className={`card grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[repeat(6,minmax(0,1fr))_auto] items-end gap-3 p-3 ${filtersOpen ? 'grid' : 'hidden md:grid'}`}
      >
        <label>
          <span className="label mb-1">نوع رکورد</span>
          <select
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            className="field w-full"
          >
            <option value="">همه</option>
            {Object.entries(ENTITY_LABELS_FA).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label mb-1">شمارهٔ رکورد</span>
          <input
            value={record}
            onChange={(e) => setRecord(e.target.value)}
            placeholder="شماره بچ، شکایت، درخواست یا کد MBR"
            className="field w-full"
          />
        </label>
        <label>
          <span className="label mb-1">کاربر</span>
          <input value={user} onChange={(e) => setUser(e.target.value)} placeholder="نام یا نام کاربری" className="field w-full" />
        </label>
        <label>
          <span className="label mb-1">عملیات</span>
          <select value={action} onChange={(e) => setAction(e.target.value)} className="field w-full">
            <option value="">همه</option>
            {ACTION_OPTIONS.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className="label mb-1">از تاریخ</span>
          <ShamsiDatePicker value={fromFa} onChange={(d) => setFromFa(d)} allowClear placeholder="از تاریخ" />
        </div>
        <div>
          <span className="label mb-1">تا تاریخ</span>
          <ShamsiDatePicker value={toFa} onChange={(d) => setToFa(d)} allowClear placeholder="تا تاریخ" />
        </div>
        {/* On a wide screen the search sits at the end of the filters' row */}
        <div className="sm:col-span-2 lg:col-span-3 xl:col-span-1 flex flex-wrap items-center gap-2">
          <button type="submit" className="btn btn-primary">
            <Search className="w-4 h-4" />
            جستجو
          </button>
          {filtered && (
            <button type="button" className="btn btn-ghost" onClick={clear}>
              پاک کردن فیلترها
            </button>
          )}
        </div>
      </form>

      {error && <ErrorNotice>{error}</ErrorNotice>}

      {total > 0 && (
        <p className="muted" role="status">
          {toPersianDigits(total)} رکورد{pageCount > 1 ? (oldestFirst ? '، قدیمی‌ترین‌ها اول' : '، جدیدترین‌ها اول') : ''}
        </p>
      )}

      <div className="card overflow-hidden">
        {/* Phones: one card per entry */}
        <SortSelect columns={timeColumn} sort={sort} onChange={(v) => onSortParam?.(v)} className="md:hidden px-3 pt-3" />
        <ul className="list-in md:hidden divide-y divide-slate-100">
          {entries.map((e) => {
            const detail = hasDetails(e.details);
            return (
              <li key={e.id} id={`audit-${e.id}`} className="p-3 space-y-1 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-bold">{AUDIT_ACTION_LABELS_FA[e.action] ?? auditActionFa(e.action)}</span>
                  <span className="font-mono-num text-xs text-slate-600 whitespace-nowrap">{isoFa(e.at, true)}</span>
                </div>
                <div className="ui-caption">
                  <span className="text-slate-600">{ENTITY_LABELS_FA[e.entityType] ?? e.entityType}: </span>
                  <span className="font-mono-num font-medium" dir="ltr">
                    {recordName(e, names)}
                  </span>
                </div>
                <div className="ui-caption text-slate-700">
                  {actorFa(e.fullName, e.username)} <span className="font-mono-num text-slate-600" dir="ltr">({e.username})</span>
                </div>
                {e.reason && <div className="ui-caption text-slate-700">دلیل: {e.reason}</div>}
                {detail && (
                  <button
                    type="button"
                    onClick={() => setExpanded(expanded === e.id ? null : e.id)}
                    aria-expanded={expanded === e.id}
                    aria-controls={`audit-details-m-${e.id}`}
                    className="btn btn-sm btn-ghost text-brand-800 px-0"
                  >
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded === e.id ? 'rotate-180' : ''}`} />
                    {expanded === e.id ? 'بستن جزئیات' : 'جزئیات تغییرات'}
                  </button>
                )}
                {detail && (
                  <CollapsePanel open={expanded === e.id} id={`audit-details-m-${e.id}`} className="overflow-x-auto">
                    <EntryDetails details={e.details} entityType={e.entityType} />
                  </CollapsePanel>
                )}
              </li>
            );
          })}
        </ul>
        <div className="hidden md:block overflow-x-auto table-scroll">
          <table className="table-ui">
            <thead>
              <tr>
                <SortTh label="زمان" sortKey="at" sort={sort} onSort={onSort} />
                <th scope="col">کاربر</th>
                <th scope="col">عملیات</th>
                <th scope="col">رکورد</th>
                <th scope="col">دلیل / معنا</th>
                <th scope="col" className="w-24">
                  <span className="sr-only">جزئیات</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const detail = hasDetails(e.details);
                return (
                  <React.Fragment key={e.id}>
                    <tr
                      id={`audit-${e.id}`}
                      // The row opens with the mouse too; its button is the keyboard and screen reader way
                      onClick={detail ? () => setExpanded(expanded === e.id ? null : e.id) : undefined}
                      className={`align-top ${detail ? 'hover:bg-slate-50 cursor-pointer' : ''} ${expanded === e.id ? 'bg-slate-50' : ''}`}
                    >
                      <td className="font-mono-num whitespace-nowrap">{isoFa(e.at, true)}</td>
                      <td>
                        <div className="font-medium">{actorFa(e.fullName, e.username)}</div>
                        <div className="text-xs text-slate-600 font-mono-num whitespace-nowrap" dir="ltr">
                          {e.username}
                          {e.ip ? ` · ${e.ip}` : ''}
                        </div>
                      </td>
                      <td className="font-semibold">{AUDIT_ACTION_LABELS_FA[e.action] ?? auditActionFa(e.action)}</td>
                      <td>
                        <span className="text-slate-600">{ENTITY_LABELS_FA[e.entityType] ?? e.entityType}: </span>
                        <span className="font-mono-num font-medium" dir="ltr" title={e.entityId}>
                          {recordName(e, names)}
                        </span>
                      </td>
                      <td>{e.reason}</td>
                      <td className="text-end">
                        {detail && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setExpanded(expanded === e.id ? null : e.id);
                            }}
                            aria-expanded={expanded === e.id}
                            aria-controls={`audit-details-${e.id}`}
                            className="btn btn-sm btn-ghost text-brand-800"
                          >
                            جزئیات
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded === e.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                          </button>
                        )}
                      </td>
                    </tr>
                    {detail && expanded === e.id && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={6} className="p-3" id={`audit-details-${e.id}`}>
                          <EntryDetails details={e.details} entityType={e.entityType} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {loading && <SkeletonRows columns={5} />}
        {!loading && entries.length === 0 && (
          <EmptyState
            title="رکوردی یافت نشد"
            hint="شماره، کاربر، عملیات یا بازهٔ تاریخ را تغییر دهید."
            icon={Search}
            compact
            action={
              // The filter box has its own «پاک کردن فیلترها»; only when a phone folds that box away
              // does the empty list offer it
              filtered &&
              !filtersOpen && (
                <button type="button" className="btn btn-secondary btn-sm md:hidden" onClick={clear}>
                  <X className="w-4 h-4" />
                  پاک کردن فیلترها
                </button>
              )
            }
          />
        )}
        <Pager
          page={page}
          pageCount={pageCount}
          start={(page - 1) * PAGE_SIZE}
          shown={entries.length}
          total={total}
          onPage={(n) => void load(n)}
          className="px-3 py-2 border-t border-slate-100"
        />
      </div>
    </div>
  );
};
