import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Copy, Grid3x3, KeyRound, Lock, Save, Search, UserCog, UserPlus, Users } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { PublicUser } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ALL_ROLES, effectivePermissions, PERMISSION_LABELS_FA, Role, ROLE_LABELS_FA, RoleMatrix } from '../domain/permissions';
import { RoleMatrixView } from './RoleMatrixView';
import { Tabs } from './ui/Tabs';
import { ViewPanel } from './ui/MotionPanel';
import { SortColumn, SortTh, useTableSort } from './ui/SortableTable';
import { UsersPageHeader } from './UsersPageHeader';
import { EmptyState, SkeletonRows } from './ui/EmptyState';
import { SearchField } from './ui/SearchField';
import { matchesSearch, searchTerms } from '../utils/search';
import { toPersianDigits } from '../utils/pagination';
import { ErrorNotice } from './ui/ErrorNotice';
import { notifySuccess } from './ui/Toast';
import { confirmDiscardThen, Dialog, ReasonDialog } from './ui/Dialog';
import { FormFooter } from './ui/FormLayout';
import { SignatureDialog } from './SignatureDialog';
import { isoFa } from '../domain/auditLabels';
import { adminGuard, selfLockout } from '../domain/accounts';

interface EditState {
  user: PublicUser | null;
  username: string;
  fullName: string;
  jobTitle: string;
  roles: Role[];
  isActive: boolean;
  reason: string;
}

type UserState = 'ACTIVE' | 'MUST_CHANGE' | 'LOCKED' | 'INACTIVE';

const USER_STATES: Array<{ id: UserState; titleFa: string }> = [
  { id: 'ACTIVE', titleFa: 'فعال' },
  { id: 'MUST_CHANGE', titleFa: 'در انتظار تغییر رمز' },
  { id: 'LOCKED', titleFa: 'قفل موقت' },
  { id: 'INACTIVE', titleFa: 'غیرفعال' },
];

/** The one state shown in the status column, in the same order of precedence */
const stateOf = (u: PublicUser): UserState =>
  !u.isActive ? 'INACTIVE' : u.lockedUntil ? 'LOCKED' : u.mustChangePassword ? 'MUST_CHANGE' : 'ACTIVE';

const emptyEdit: EditState = {
  user: null,
  username: '',
  fullName: '',
  jobTitle: '',
  roles: [],
  isActive: true,
  reason: '',
};

/** User administration for the ADMIN role: create, change roles, deactivate, reset password. */
/** The rule the server applies to a username (server/routes/users.ts) */
const USERNAME = /^[a-zA-Z0-9._-]{3,40}$/;

/** A save waiting for its e-signature: what it changes, and who it is about */
type PendingSign = { meaning: string; send: (password: string) => Promise<void> };

export const UsersAdminView: React.FC<{
  /** The column the list is sorted by, kept in the address (?sort=…) */
  sortParam?: string;
  onSortParam?: (value: string | null) => void;
  /** The role and state the list is filtered by, kept in the address (?role=…&state=…) */
  roleParam?: string;
  stateParam?: string;
  onFilterParams?: (patch: { role?: string | null; state?: string | null }) => void;
}> = ({ sortParam, onSortParam, roleParam, stateParam, onFilterParams }) => {
  const { user: me, refreshUser } = useAuth();
  // Someone else may be given user management; the administrator role stays with administrators
  const isAdmin = !!me?.roles.includes('ADMIN');
  const [tab, setTab] = useState<'USERS' | 'MATRIX'>('USERS');
  const [roleMatrix, setRoleMatrix] = useState<{ matrix: RoleMatrix; defaults: RoleMatrix } | null>(null);
  const [users, setUsers] = useState<PublicUser[] | null>(null);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issuedPassword, setIssuedPassword] = useState<{ username: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [signing, setSigning] = useState<PendingSign | null>(null);
  const [resetting, setResetting] = useState<PublicUser | null>(null);
  /** What the form opened with: closing it with other values asks first */
  const [editStart, setEditStart] = useState('');
  const [query, setQuery] = useState('');
  const roleFilter: '' | Role = ALL_ROLES.includes(roleParam as Role) ? (roleParam as Role) : '';
  const setRoleFilter = (v: '' | Role) => onFilterParams?.({ role: v || null });
  const stateFilter: '' | UserState = USER_STATES.some((s) => s.id === stateParam) ? (stateParam as UserState) : '';
  const setStateFilter = (v: '' | UserState) => onFilterParams?.({ state: v || null });
  const openEdit = (next: EditState) => {
    setEdit(next);
    setEditStart(JSON.stringify(next));
  };
  const editDirty = !!edit && JSON.stringify(edit) !== editStart;
  const usernameProblem = edit && !edit.user && edit.username && !USERNAME.test(edit.username.trim())
    ? 'نام کاربری باید ۳ تا ۴۰ کاراکتر از حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.'
    : null;
  const filtered = !!(query.trim() || roleFilter || stateFilter);
  const shown = useMemo(() => {
    const terms = searchTerms(query);
    return (users ?? []).filter(
      (u) =>
        (!roleFilter || u.roles.includes(roleFilter)) &&
        (!stateFilter || stateOf(u) === stateFilter) &&
        matchesSearch(terms, [u.fullName, u.username, u.jobTitle])
    );
  }, [users, query, roleFilter, stateFilter]);
  // Sortable columns: what each column of the table sorts by
  const columns: SortColumn<PublicUser>[] = [
    { key: 'name', label: 'نام', value: (u) => u.fullName },
    { key: 'username', label: 'نام کاربری', value: (u) => u.username },
    { key: 'title', label: 'سمت', value: (u) => u.jobTitle },
    { key: 'roles', label: 'نقش‌ها', value: (u) => u.roles.map((r) => ROLE_LABELS_FA[r]).join('، ') },
    { key: 'state', label: 'وضعیت', value: (u) => USER_STATES.findIndex((x) => x.id === stateOf(u)) },
    { key: 'lastLogin', label: 'آخرین ورود', value: (u) => u.lastLoginIso ?? '' },
  ];
  const { sort, sorted, onSort } = useTableSort(shown, columns, sortParam, onSortParam ?? (() => undefined));

  const load = async () => {
    try {
      setUsers((await api<{ users: PublicUser[] }>('GET', '/users')).users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در بارگذاری کاربران.');
    }
  };

  useEffect(() => {
    void load();
    api<{ matrix: RoleMatrix; defaults: RoleMatrix }>('GET', '/settings/role-permissions')
      .then(setRoleMatrix)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'خطا در بارگذاری ماتریس دسترسی.'));
  }, []);

  /** Active accounts per role, shown above each column of the matrix */
  const activeUsersByRole = useMemo(() => {
    const counts: Partial<Record<Role, number>> = {};
    for (const u of users ?? []) if (u.isActive) for (const r of u.roles) counts[r] = (counts[r] ?? 0) + 1;
    return counts;
  }, [users]);

  /**
   * Saves the form. A new account, or a change of roles or activation, is access given or taken:
   * it is sent with an e-signature (the signature dialog asks for the password). A change of name
   * or title needs only its reason.
   */
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    setError(null);
    const target = edit.user;
    if (!target) {
      setSigning({
        meaning: `ایجاد حساب ${edit.username.trim()}`,
        send: async (password) => {
          const res = await api<{ user: PublicUser; temporaryPassword: string }>('POST', '/users', {
            username: edit.username.trim(),
            fullName: edit.fullName,
            jobTitle: edit.jobTitle,
            roles: edit.roles,
            reason: edit.reason,
            password,
          });
          setIssuedPassword({ username: res.user.username, password: res.temporaryPassword });
          setEdit(null);
          await load();
        },
      });
      return;
    }
    const body = { fullName: edit.fullName, jobTitle: edit.jobTitle, roles: edit.roles, isActive: edit.isActive, reason: edit.reason };
    const sameRoles = edit.roles.length === target.roles.length && edit.roles.every((r) => target.roles.includes(r));
    const done = async () => {
      notifySuccess(`تغییرات کاربر ${target.fullName} ذخیره شد.`);
      setEdit(null);
      await load();
    };
    if (!sameRoles || edit.isActive !== target.isActive) {
      setSigning({
        meaning: `تغییر دسترسی حساب ${target.username}`,
        send: async (password) => {
          await api('PATCH', `/users/${target.id}`, { ...body, password });
          await done();
        },
      });
      return;
    }
    setBusy(true);
    try {
      await api('PATCH', `/users/${target.id}`, body);
      await done();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در ذخیره.');
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (u: PublicUser, reason: string) => {
    const res = await api<{ temporaryPassword: string }>('POST', `/users/${u.id}/reset-password`, { reason });
    setIssuedPassword({ username: u.username, password: res.temporaryPassword });
    await load();
  };

  const roleChips = (u: PublicUser) =>
    u.roles.map((r) => (
      <span key={r} className="chip chip-neutral">
        {ROLE_LABELS_FA[r]}
      </span>
    ));
  const stateCell = (u: PublicUser) =>
    !u.isActive ? (
      'غیرفعال'
    ) : u.lockedUntil ? (
      <span className="inline-flex items-center gap-1 text-red-700 font-bold">
        <Lock className="w-3.5 h-3.5" /> قفل موقت
      </span>
    ) : u.mustChangePassword ? (
      'در انتظار تغییر رمز'
    ) : (
      'فعال'
    );
  const lastLoginFa = (u: PublicUser) => (u.lastLoginIso ? isoFa(u.lastLoginIso, true) : 'هنوز وارد نشده');
  /** Edit and reset; on an administrator's account, someone who is not one sees why they are off */
  const actionsOf = (u: PublicUser) => {
    const why = adminGuard(me?.roles ?? [], u, []) ?? undefined;
    return (
      <div className="flex gap-1 md:justify-end">
        <button
          type="button"
          disabled={!!why}
          title={why}
          onClick={() =>
            openEdit({ user: u, username: u.username, fullName: u.fullName, jobTitle: u.jobTitle, roles: u.roles, isActive: u.isActive, reason: '' })
          }
          className="btn btn-sm btn-secondary"
        >
          <UserCog className="w-3.5 h-3.5" />
          ویرایش
        </button>
        <button type="button" disabled={!!why} title={why} onClick={() => setResetting(u)} className="btn btn-sm btn-ghost">
          <KeyRound className="w-3.5 h-3.5" />
          بازنشانی رمز
        </button>
      </div>
    );
  };

  return (
    <div className="page">
      <UsersPageHeader
        actions={
          <button
            type="button"
            onClick={() => {
              setTab('USERS');
              openEdit({ ...emptyEdit });
            }}
            className="btn btn-primary"
          >
            <UserPlus className="w-4 h-4" />
            کاربر جدید
          </button>
        }
      />

      <Tabs
        label="بخش‌های مدیریت کاربران"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'USERS', label: 'کاربران', icon: Users },
          { id: 'MATRIX', label: 'ماتریس دسترسی', icon: Grid3x3 },
        ]}
      />

      {error && (
        <ErrorNotice onDismiss={() => setError(null)}>{error}</ErrorNotice>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {tab === 'MATRIX' ? (
          <ViewPanel key="MATRIX" panelKey="MATRIX">
            <AnimatePresence mode="wait" initial={false}>
              {roleMatrix ? (
                <ViewPanel key="matrix-loaded" panelKey="matrix-loaded">
                  <RoleMatrixView
                    matrix={roleMatrix.matrix}
                    defaults={roleMatrix.defaults}
                    canEdit={isAdmin}
                    activeUsersByRole={activeUsersByRole}
                    onSaved={async (matrix) => {
                      setRoleMatrix({ ...roleMatrix, matrix });
                      await refreshUser();
                    }}
                  />
                </ViewPanel>
              ) : (
                <ViewPanel key="matrix-loading" panelKey="matrix-loading" className="card">
                  <SkeletonRows rows={8} columns={6} />
                </ViewPanel>
              )}
            </AnimatePresence>
          </ViewPanel>
        ) : (
          <ViewPanel key="USERS" panelKey="USERS" className="space-y-4">
            {issuedPassword && (
              <div className="px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-1">
                <div className="font-bold">
                  رمز عبور موقت برای <span className="font-mono-num" dir="ltr">{issuedPassword.username}</span> (فقط یک‌بار نمایش داده می‌شود):
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-num text-base font-bold select-all" dir="ltr">
                    {issuedPassword.password}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => void navigator.clipboard?.writeText(issuedPassword.password).then(() => notifySuccess('رمز موقت کپی شد.'))}
                  >
                    <Copy className="w-4 h-4" />
                    کپی
                  </button>
                </div>
                <div className="text-emerald-800">کاربر باید در اولین ورود رمز عبور را تغییر دهد.</div>
                <button type="button" onClick={() => setIssuedPassword(null)} className="font-bold underline cursor-pointer">
                  بستن
                </button>
              </div>
            )}

            <div className="card flex flex-wrap items-center gap-2 p-3">
              <SearchField value={query} onChange={setQuery} placeholder="جستجو: نام، نام کاربری یا سمت" className="flex-1 min-w-56" />
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as '' | Role)} className="field w-auto" aria-label="فیلتر نقش">
                <option value="">همهٔ نقش‌ها</option>
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS_FA[r]}
                  </option>
                ))}
              </select>
              <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value as '' | UserState)} className="field w-auto" aria-label="فیلتر وضعیت">
                <option value="">همهٔ وضعیت‌ها</option>
                {USER_STATES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.titleFa}
                  </option>
                ))}
              </select>
              {users && (
                <span className="muted whitespace-nowrap" role="status">
                  {shown.length < users.length ? `${toPersianDigits(shown.length)} از ${toPersianDigits(users.length)} کاربر` : `${toPersianDigits(users.length)} کاربر`}
                </span>
              )}
              {filtered && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setQuery('');
                    setRoleFilter('');
                    setStateFilter('');
                  }}
                >
                  پاک کردن فیلترها
                </button>
              )}
            </div>

            <div className="card overflow-hidden">
              {users === null ? (
                <SkeletonRows columns={6} />
              ) : (
                <>
                  {/* Phones: one card per account, its actions in view */}
                  <ul className="md:hidden divide-y divide-slate-100">
                    {sorted.map((u) => (
                      <li key={u.id} className={`p-3 space-y-1.5 ${u.isActive ? '' : 'text-slate-600'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold">{u.fullName}</div>
                            <div className="text-xs text-slate-600">
                              <span className="font-mono-num" dir="ltr">{u.username}</span>
                              {u.jobTitle && `، ${u.jobTitle}`}
                            </div>
                          </div>
                          {stateCell(u)}
                        </div>
                        <div className="flex flex-wrap gap-1">{roleChips(u)}</div>
                        <div className="text-xs text-slate-600">آخرین ورود: {lastLoginFa(u)}</div>
                        {actionsOf(u)}
                      </li>
                    ))}
                  </ul>
                  <div className="hidden md:block overflow-x-auto table-scroll">
                    <table className="table-ui">
                      <thead>
                        <tr>
                          {columns.map((c) => (
                            <SortTh key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={onSort} />
                          ))}
                          <th scope="col">
                            <span className="sr-only">اقدام</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sorted.map((u) => (
                          <tr key={u.id} className={u.isActive ? '' : 'text-slate-600'}>
                            <td className="font-bold">{u.fullName}</td>
                            <td className="font-mono-num" dir="ltr">
                              {u.username}
                            </td>
                            <td>{u.jobTitle}</td>
                            <td>
                              <div className="flex flex-wrap gap-1">{roleChips(u)}</div>
                            </td>
                            <td>{stateCell(u)}</td>
                            <td className="whitespace-nowrap text-xs">{lastLoginFa(u)}</td>
                            <td>{actionsOf(u)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {users !== null && shown.length === 0 && (
                <EmptyState
                  title="کاربری با این مشخصات پیدا نشد"
                  hint="جستجو یا فیلتر نقش و وضعیت را تغییر دهید."
                  icon={Search}
                  compact
                />
              )}
            </div>
          </ViewPanel>
        )}
      </AnimatePresence>

      {edit && !signing && (
        <Dialog
          title={edit.user ? `ویرایش ${edit.user.fullName}` : 'کاربر جدید'}
          icon={edit.user ? UserCog : UserPlus}
          width="max-w-lg"
          onClose={() => setEdit(null)}
          dirty={editDirty && !busy}
          bodyClassName="min-h-0 flex-1 flex flex-col"
        >
          {/* Same layout as the other forms: the body scrolls, the buttons stay in view */}
          <form onSubmit={save} className="min-h-0 flex-1 flex flex-col text-sm">
            <div className="min-h-0 flex-1 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-y-auto">
              {error && (
                <ErrorNotice className="sm:col-span-2" onDismiss={() => setError(null)}>
                  {error}
                </ErrorNotice>
              )}
              <label className="block">
                <span className="label">نام کاربری (انگلیسی)</span>
                <input
                  dir="ltr"
                  disabled={!!edit.user}
                  value={edit.username}
                  onChange={(e) => setEdit({ ...edit, username: e.target.value })}
                  className="field font-mono-num"
                  aria-invalid={!!usernameProblem}
                  aria-describedby={usernameProblem ? 'username-problem' : undefined}
                />
                {usernameProblem && (
                  <span id="username-problem" className="field-error">
                    {usernameProblem}
                  </span>
                )}
              </label>
              <label className="block">
                <span className="label">نام و نام خانوادگی</span>
                <input value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} className="field" />
              </label>
              <label className="block sm:col-span-2">
                <span className="label">سمت سازمانی</span>
                <input value={edit.jobTitle} onChange={(e) => setEdit({ ...edit, jobTitle: e.target.value })} className="field" />
              </label>
              <fieldset className="sm:col-span-2">
                <legend className="label">نقش‌ها</legend>
                <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-x-3 gap-y-1.5">
                  {ALL_ROLES.map((role) => {
                    // Not given by a non-administrator; not taken from one's own account
                    const locked =
                      adminGuard(me?.roles ?? [], null, [role]) ??
                      (edit.user && edit.roles.includes(role)
                        ? selfLockout(me?.id, edit.user, { roles: edit.roles.filter((r) => r !== role), isActive: edit.isActive })
                        : null);
                    return (
                    <label
                      key={role}
                      className="flex items-center gap-2 min-h-8"
                      title={locked ?? undefined}
                    >
                      <input
                        type="checkbox"
                        disabled={!!locked}
                        checked={edit.roles.includes(role)}
                        onChange={(e) =>
                          setEdit({
                            ...edit,
                            roles: e.target.checked ? [...edit.roles, role] : edit.roles.filter((r) => r !== role),
                          })
                        }
                      />
                      {ROLE_LABELS_FA[role]}
                    </label>
                    );
                  })}
                </div>
                {roleMatrix && edit.roles.length > 0 && (
                  <div className="mt-2 rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs leading-relaxed">
                    <span className="font-bold text-slate-700">دسترسی‌های حاصل از این نقش‌ها: </span>
                    <span className="text-slate-700">{effectivePermissions(edit.roles, roleMatrix.matrix).map((p) => PERMISSION_LABELS_FA[p]).join('، ')}</span>
                  </div>
                )}
              </fieldset>
              {edit.user && (
                  <label className="flex items-center gap-2 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={edit.isActive}
                      disabled={!!selfLockout(me?.id, edit.user, { roles: edit.roles, isActive: false })}
                      onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })}
                    />
                    حساب فعال است
                  </label>
              )}
              <label className="block sm:col-span-2">
                <span className="label">{edit.user ? 'دلیل تغییر (الزامی)' : 'دلیل ایجاد حساب (الزامی)'}</span>
                <input value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} className="field" />
              </label>
              <p className="sm:col-span-2 text-xs text-slate-600">
                {edit.user
                  ? 'تغییر نقش‌ها یا فعال / غیرفعال کردن حساب با امضای الکترونیکی ثبت می‌شود.'
                  : 'ایجاد حساب با امضای الکترونیکی ثبت می‌شود.'}
              </p>
            </div>
            <FormFooter>
              <button type="button" onClick={() => confirmDiscardThen(editDirty, () => setEdit(null))} className="btn btn-secondary">
                انصراف
              </button>
              <button
                type="submit"
                disabled={busy || !edit.fullName.trim() || edit.roles.length === 0 || !edit.reason.trim() || (!edit.user && !USERNAME.test(edit.username.trim()))}
                className="btn btn-primary"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                ذخیره
              </button>
            </FormFooter>
          </form>
        </Dialog>
      )}

      {signing && (
        <SignatureDialog meaning={signing.meaning} onSign={signing.send} onClose={() => setSigning(null)} />
      )}

      {resetting && (
        <ReasonDialog
          title={`بازنشانی رمز ${resetting.fullName}`}
          icon={KeyRound}
          description="یک رمز موقت ساخته می‌شود و نشست‌های فعال این کاربر بسته می‌شود. کاربر در اولین ورود باید رمز را عوض کند."
          label="دلیل بازنشانی"
          placeholder="مثلاً فراموشی رمز به درخواست کاربر"
          confirmLabel="بازنشانی رمز"
          onConfirm={(reason) => resetPassword(resetting, reason)}
          onClose={() => setResetting(null)}
        />
      )}
    </div>
  );
};
