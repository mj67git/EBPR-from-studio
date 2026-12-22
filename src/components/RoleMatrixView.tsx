import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, FileSpreadsheet, Lock, Pencil, PenLine, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import {
  ALL_ROLES,
  lockOf,
  Permission,
  PERMISSION_GROUPS,
  PERMISSION_LABELS_FA,
  Role,
  ROLE_LABELS_FA,
  RoleMatrix,
  roleMatrixChanges,
  roleMatrixProblems,
  roleMatrixWarnings,
  withLocks,
} from '../domain/permissions';
import { toPersianDigits } from '../utils/pagination';
import { downloadXlsx } from '../utils/xlsx';
import { SignatureDialog } from './SignatureDialog';
import { Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { notifySuccess } from './ui/Toast';

/** Column headings: the role names, short enough for a column */
const ROLE_SHORT_FA: Record<Role, string> = {
  ADMIN: 'مدیر سامانه',
  QUALITY_DEPUTY: 'معاونت کیفیت',
  QA_MANAGER: 'مدیر QA',
  QA_OFFICER: 'کارشناس QA',
  REGULATORY_API_HEAD: 'رئیس رگولاتوری API',
  REGULATORY_FP_HEAD: 'رئیس رگولاتوری Finish',
  REGULATORY_EXPERT: 'کارشناس رگولاتوری',
  PRODUCTION: 'تولید',
  IPQC: 'IPQC',
  WAREHOUSE: 'انبار',
  FINISH_TECHNICAL_MANAGER: 'مسئول فنی Finish',
  FINISH_QA_OFFICER: 'کارشناس QA شربت',
  FINISH_PRODUCTION: 'تولید شربت',
};

const SIGN_MEANING = 'تغییر ماتریس دسترسی';

/**
 * Who may do what: roles in columns, the permissions grouped by part of the software in rows.
 * The administrator edits it; only the administrator's own column is locked, a role may not both
 * draft and approve batch records, and every change is saved with a reason and an e-signature.
 */
export function RoleMatrixView({
  matrix,
  defaults,
  canEdit,
  activeUsersByRole,
  onSaved,
}: {
  matrix: RoleMatrix;
  defaults: RoleMatrix;
  /** Only the administrator changes the matrix; others who manage users only see it */
  canEdit: boolean;
  /** Active accounts holding each role */
  activeUsersByRole: Partial<Record<Role, number>>;
  onSaved: (matrix: RoleMatrix) => Promise<void>;
}) {
  const [draft, setDraft] = useState<RoleMatrix | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reason, setReason] = useState('');
  const [signing, setSigning] = useState(false);

  const shown = draft ?? matrix;
  const changes = useMemo(() => (draft ? roleMatrixChanges(matrix, draft) : []), [matrix, draft]);
  const problems = useMemo(() => (draft ? roleMatrixProblems(draft) : []), [draft]);
  const warnings = useMemo(() => roleMatrixWarnings(draft ?? matrix), [draft, matrix]);
  const problemRoles = new Set(problems.map((p) => p.role));
  const changeCount = changes.reduce((n, c) => n + c.granted.length + c.revoked.length, 0);
  const isDefault = ALL_ROLES.every((r) => shown[r].length === defaults[r].length && shown[r].every((p) => defaults[r].includes(p)));

  const toggle = (role: Role, permission: Permission) =>
    setDraft((d) => {
      const base = d ?? matrix;
      const has = base[role].includes(permission);
      return withLocks({ ...base, [role]: has ? base[role].filter((p) => p !== permission) : [...base[role], permission] });
    });

  const cancel = () => {
    setDraft(null);
    setReason('');
  };

  const exportXlsx = () => {
    const today = new Date().toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' });
    downloadXlsx('TEMAD_BPR_Access_Matrix.xlsx', {
      title: 'ماتریس دسترسی نقش‌ها',
      sheets: [
        {
          name: 'ماتریس دسترسی',
          title: 'ماتریس دسترسی نقش‌ها به بخش‌های نرم‌افزار — TEMAD BPR',
          subtitle: `تهیه‌شده در ${today}${isDefault ? '، مطابق پیش‌فرض نرم‌افزار' : ''}`,
          tables: [
            {
              columns: [
                { header: 'بخش', width: 18 },
                { header: 'دسترسی', width: 40, style: 'wrap' },
                ...ALL_ROLES.map((r) => ({ header: ROLE_SHORT_FA[r], width: 12 })),
              ],
              rows: PERMISSION_GROUPS.flatMap((g) =>
                g.permissions.map((p) => [
                  g.titleFa,
                  PERMISSION_LABELS_FA[p],
                  ...ALL_ROLES.map((r) => (matrix[r].includes(p) ? { v: 'دارد', s: 'ok' as const } : { v: '—', s: 'muted' as const })),
                ])
              ),
            },
          ],
        },
      ],
    });
  };

  return (
    <section className="space-y-3" aria-label="ماتریس دسترسی">
      <div className="card p-3 flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-600 flex-1 min-w-64 leading-relaxed">
          هر کاربر دسترسی‌های همهٔ نقش‌هایش را دارد. ستون مدیر سامانه <Lock className="inline w-3.5 h-3.5 -mt-0.5" aria-label="قفل" /> ثابت است و همهٔ دسترسی‌ها را دارد.
          {isDefault ? ' ماتریس فعلی همان پیش‌فرض نرم‌افزار است.' : ' ماتریس فعلی با پیش‌فرض نرم‌افزار فرق دارد.'}
        </p>
        {draft ? (
          <>
            <span className={`chip ${changeCount ? 'chip-warning' : 'chip-neutral'}`} role="status">
              {changeCount ? `${toPersianDigits(changeCount)} تغییر` : 'بدون تغییر'}
            </span>
            <button type="button" className="btn btn-ghost" onClick={() => setDraft(withLocks(defaults))}>
              <RotateCcw className="w-4 h-4" />
              پیش‌فرض نرم‌افزار
            </button>
            <button type="button" className="btn btn-ghost" onClick={cancel}>
              انصراف
            </button>
            <button type="button" className="btn btn-primary" disabled={changeCount === 0 || problems.length > 0} onClick={() => setReviewing(true)}>
              <Save className="w-4 h-4" />
              ذخیره با امضا
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-secondary" onClick={exportXlsx}>
              <FileSpreadsheet className="w-4 h-4" />
              خروجی اکسل
            </button>
            {canEdit && (
              <button type="button" className="btn btn-primary" onClick={() => setDraft(matrix)}>
                <Pencil className="w-4 h-4" />
                ویرایش ماتریس
              </button>
            )}
          </>
        )}
      </div>

      {problems.length > 0 && (
        <ErrorNotice>
          <ul className="space-y-0.5">
            {problems.map((p) => (
              <li key={p.role}>{p.messageFa}</li>
            ))}
          </ul>
        </ErrorNotice>
      )}

      {warnings.length > 0 && (
        <div role="status" className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-amber-300 bg-amber-50 text-sm text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <ul className="space-y-0.5 font-semibold">
            {warnings.map((w) => (
              <li key={w.role}>{w.messageFa}</li>
            ))}
          </ul>
        </div>
      )}

      {/* contain: paint keeps the sticky header cells inside this box: without it, once the table
          scrolls sideways on a phone they widened the whole page */}
      <div className="card overflow-auto max-h-[calc(100dvh-14rem)] [contain:paint]">
        <table className="w-full text-sm border-separate border-spacing-0">
          <caption className="sr-only">ماتریس دسترسی: نقش‌ها در ستون‌ها و دسترسی‌ها در ردیف‌ها</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky top-0 right-0 z-30 bg-slate-50 border-b border-l border-slate-200 px-3 py-2 text-right text-xs font-bold text-slate-700 min-w-44">
                دسترسی
              </th>
              {ALL_ROLES.map((role) => (
                <th
                  key={role}
                  scope="col"
                  className={`sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-1.5 py-2 text-center align-bottom min-w-16 ${problemRoles.has(role) ? 'text-red-700' : 'text-slate-800'}`}
                  title={ROLE_LABELS_FA[role]}
                >
                  <span className="block text-xs font-bold leading-snug">{ROLE_SHORT_FA[role]}</span>
                  <span className="block text-xs font-normal text-slate-600 mt-0.5">{toPersianDigits(activeUsersByRole[role] ?? 0)} کاربر</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSION_GROUPS.map((group) => (
              <React.Fragment key={group.titleFa}>
                <tr>
                  <th colSpan={ALL_ROLES.length + 1} scope="colgroup" className="sticky right-0 bg-brand-50/70 border-b border-slate-200 px-3 py-1.5 text-right text-xs font-extrabold text-brand-900">
                    {group.titleFa}
                  </th>
                </tr>
                {group.permissions.map((permission) => (
                  <tr key={permission} className="hover:bg-slate-50/80">
                    <th scope="row" className="sticky right-0 z-10 bg-white border-b border-l border-slate-100 px-3 py-2 text-right font-semibold text-slate-800 leading-snug">
                      {PERMISSION_LABELS_FA[permission]}
                    </th>
                    {ALL_ROLES.map((role) => {
                      const lock = lockOf(role, permission);
                      const has = shown[role].includes(permission);
                      const was = matrix[role].includes(permission);
                      const changed = !!draft && has !== was;
                      const label = `${ROLE_LABELS_FA[role]} — ${PERMISSION_LABELS_FA[permission]}`;
                      return (
                        <td
                          key={role}
                          className={`border-b border-slate-100 text-center ${changed ? 'bg-amber-50 outline outline-1 -outline-offset-1 outline-amber-400' : ''}`}
                          title={lock ? lock.reasonFa : undefined}
                        >
                          {draft && !lock ? (
                            <label className="inline-flex items-center justify-center min-w-11 min-h-11 cursor-pointer">
                              <input type="checkbox" checked={has} onChange={() => toggle(role, permission)} aria-label={label} className="w-4 h-4 accent-brand-800 cursor-pointer" />
                              {changed && <span className="sr-only">{has ? '(افزوده)' : '(حذف‌شده)'}</span>}
                            </label>
                          ) : (
                            <span className="inline-flex items-center justify-center gap-0.5 min-h-9" aria-label={`${label}: ${has ? 'دارد' : 'ندارد'}${lock ? ' (قفل)' : ''}`}>
                              {has ? <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" /> : <span className="text-slate-500" aria-hidden="true">—</span>}
                              {lock && <Lock className="w-3 h-3 text-slate-500" aria-hidden="true" />}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {reviewing && draft && (
        <Dialog title="بازبینی تغییرات ماتریس دسترسی" icon={ShieldCheck} onClose={() => setReviewing(false)} width="max-w-lg">
          <form
            className="flex flex-col max-h-[calc(100dvh-7rem)] text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason.trim()) return;
              setReviewing(false);
              setSigning(true);
            }}
          >
            <div className="p-5 space-y-3 overflow-y-auto">
            <ul className="space-y-2">
              {changes.map((c) => (
                <li key={c.role} className="rounded-lg border border-slate-200 p-2.5">
                  <div className="font-bold text-slate-900">{ROLE_LABELS_FA[c.role]}</div>
                  {c.granted.length > 0 && (
                    <div className="text-emerald-800 mt-1">+ {c.granted.map((p) => PERMISSION_LABELS_FA[p]).join('، ')}</div>
                  )}
                  {c.revoked.length > 0 && <div className="text-red-800 mt-1">− {c.revoked.map((p) => PERMISSION_LABELS_FA[p]).join('، ')}</div>}
                </li>
              ))}
            </ul>
            <p className="text-slate-600">تغییر بلافاصله برای همهٔ کاربرانِ این نقش‌ها اعمال می‌شود.</p>
            <label className="block">
              <span className="label mb-1">دلیل تغییر (الزامی)</span>
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="field h-auto py-2" placeholder="مثلاً طبق تصمیم جلسهٔ بازنگری دسترسی‌ها" autoFocus />
            </label>
            </div>
            <div className="shrink-0 flex justify-end gap-2 px-5 py-3 border-t border-slate-100">
              <button type="button" className="btn btn-ghost" onClick={() => setReviewing(false)}>
                بازگشت
              </button>
              <button type="submit" className="btn btn-primary" disabled={!reason.trim()}>
                <PenLine className="w-4 h-4" aria-hidden="true" />
                ادامه و امضا
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {signing && draft && (
        <SignatureDialog
          meaning={SIGN_MEANING}
          onClose={() => setSigning(false)}
          onSign={async (password) => {
            const res = await api<{ matrix: RoleMatrix }>('PUT', '/settings/role-permissions', { matrix: draft, reason: reason.trim(), password });
            await onSaved(res.matrix);
            notifySuccess('ماتریس دسترسی ذخیره شد و برای همهٔ کاربران اعمال شد.');
            cancel();
          }}
        />
      )}
    </section>
  );
}
