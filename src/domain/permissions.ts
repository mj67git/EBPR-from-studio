/**
 * Roles and permissions shared by the server (enforcement) and the client (hiding actions the
 * user may not perform). The server is the authority: the client check is only for display.
 */
export type Role =
  | 'ADMIN'
  | 'QA_MANAGER'
  | 'QA_OFFICER'
  | 'PRODUCTION'
  | 'IPQC'
  | 'WAREHOUSE'
  | 'QUALITY_DEPUTY'
  | 'REGULATORY_API_HEAD'
  | 'REGULATORY_FP_HEAD'
  | 'REGULATORY_EXPERT'
  | 'FINISH_PRODUCTION'
  | 'FINISH_QA_OFFICER'
  | 'FINISH_TECHNICAL_MANAGER';

export const ALL_ROLES: Role[] = [
  'ADMIN',
  'QUALITY_DEPUTY',
  'QA_MANAGER',
  'QA_OFFICER',
  'REGULATORY_API_HEAD',
  'REGULATORY_FP_HEAD',
  'REGULATORY_EXPERT',
  'PRODUCTION',
  'IPQC',
  'WAREHOUSE',
  'FINISH_TECHNICAL_MANAGER',
  'FINISH_QA_OFFICER',
  'FINISH_PRODUCTION',
];

export const ROLE_LABELS_FA: Record<Role, string> = {
  ADMIN: 'مدیر سامانه',
  QA_MANAGER: 'مدیر تضمین کیفیت',
  QA_OFFICER: 'کارشناس تضمین کیفیت',
  PRODUCTION: 'تولید',
  IPQC: 'IPQC',
  WAREHOUSE: 'انبار',
  QUALITY_DEPUTY: 'معاونت کیفیت',
  REGULATORY_API_HEAD: 'رئیس رگولاتوری API',
  REGULATORY_FP_HEAD: 'رئیس رگولاتوری Finish',
  REGULATORY_EXPERT: 'کارشناس رگولاتوری',
  FINISH_PRODUCTION: 'تولید شربت',
  FINISH_QA_OFFICER: 'کارشناس QA شربت',
  FINISH_TECHNICAL_MANAGER: 'مسئول فنی Finish',
};

export type Permission =
  | 'catalog.view'
  | 'dashboard.view'
  | 'mbr.edit'
  | 'changeRequest.manage'
  | 'mbr.import'
  | 'mbr.approve'
  | 'batch.issue'
  | 'batch.edit'
  | 'batch.track'
  | 'document.print'
  | 'issuance.approve'
  | 'deviation.review'
  | 'complaint.manage'
  | 'complaint.close'
  | 'audit.view'
  | 'users.manage'
  | 'division.api'
  | 'division.finished'
  | 'inbox.view'
  | 'batchList.view'
  | 'complaints.view'
  | 'changeRequests.view'
  | 'reports.view';

export const ALL_PERMISSIONS: Permission[] = [
  'catalog.view',
  'dashboard.view',
  'mbr.edit',
  'changeRequest.manage',
  'mbr.import',
  'mbr.approve',
  'batch.issue',
  'batch.edit',
  'batch.track',
  'document.print',
  'issuance.approve',
  'deviation.review',
  'complaint.manage',
  'complaint.close',
  'audit.view',
  'users.manage',
  'division.api',
  'division.finished',
  'inbox.view',
  'batchList.view',
  'complaints.view',
  'changeRequests.view',
  'reports.view',
];

/**
 * Hierarchy of a batch record: experts and heads prepare drafts (Word import, editing,
 * submitting) → the QA manager or the quality deputy approves and makes them effective →
 * quality assurance issues batches from effective records. Approvers do not prepare drafts.
 * The system administrator has every permission.
 */
const DRAFTING: Permission[] = ['mbr.edit', 'mbr.import'];
/** The modules every role of the API side opened before they were in the matrix */
const MODULES: Permission[] = ['inbox.view', 'batchList.view', 'complaints.view', 'changeRequests.view', 'reports.view'];

/** What each role may do; the administrator can change it (role matrix), these are the defaults */
export type RoleMatrix = Record<Role, Permission[]>;

export const DEFAULT_ROLE_PERMISSIONS: RoleMatrix = {
  ADMIN: ALL_PERMISSIONS,
  QA_MANAGER: [
    'catalog.view',
    'dashboard.view',
    'changeRequest.manage',
    'mbr.approve',
    'batch.issue',
    'batch.edit',
    'batch.track',
    'document.print',
    'issuance.approve',
    'deviation.review',
    'complaint.manage',
    'complaint.close',
    'audit.view',
    'division.api', ...MODULES,
  ],
  // Deviations and out-of-range yields are reviewed by the QA manager or the quality deputy (TEM-QA-SOP-022);
  // they also close customer complaints (GMP chapter 8)
  QUALITY_DEPUTY: [
    'catalog.view',
    'dashboard.view',
    'audit.view',
    'mbr.approve',
    'batch.issue',
    'document.print',
    'deviation.review',
    'complaint.manage',
    'complaint.close',
    'division.api', ...MODULES,
  ],
  QA_OFFICER: [
    'catalog.view',
    'dashboard.view',
    ...DRAFTING,
    'changeRequest.manage',
    'batch.issue',
    'batch.edit',
    'batch.track',
    'document.print',
    'complaint.manage',
    'division.api', ...MODULES,
  ],
  // Regulatory experts and heads draft and register change requests (form F.07.00); the heads
  // also issue batches (and reprocess batches) and print their controlled copies. The paper
  // record is handed back to the regulatory unit, which records its return (TEM-QA-SOP-022)
  REGULATORY_API_HEAD: ['catalog.view', 'dashboard.view', 'changeRequest.manage', ...DRAFTING, 'batch.issue', 'document.print', 'batch.track', 'division.api', ...MODULES],
  REGULATORY_FP_HEAD: ['catalog.view', 'dashboard.view', 'changeRequest.manage', ...DRAFTING, 'batch.issue', 'document.print', 'batch.track', 'division.finished', ...MODULES],
  REGULATORY_EXPERT: ['catalog.view', 'changeRequest.manage', ...DRAFTING, 'batch.track', 'division.api', ...MODULES],
  // Production, IPQC and the warehouse view the records they work with
  PRODUCTION: ['catalog.view', 'division.api', ...MODULES],
  IPQC: ['catalog.view', 'division.api', ...MODULES],
  WAREHOUSE: ['catalog.view', 'division.api', ...MODULES],
  // Finished products (syrup): the same duties on the lines of their own division
  FINISH_PRODUCTION: ['catalog.view', 'batch.track', 'division.finished'],
  FINISH_QA_OFFICER: ['catalog.view', ...DRAFTING, 'batch.issue', 'batch.edit', 'batch.track', 'document.print', 'division.finished'],
  FINISH_TECHNICAL_MANAGER: [
    'catalog.view',
    'mbr.approve',
    'batch.issue',
    'batch.edit',
    'batch.track',
    'document.print',
    'issuance.approve',
    'deviation.review',
    'division.finished',
  ],
};

/**
 * The administrator is not bound by segregation of duties: they may approve what they submitted
 * or requested themselves (MBR versions, reprocess batches, reprints).
 */
export const bypassesSegregation = (roles: readonly Role[] | undefined) => !!roles?.includes('ADMIN');

/** Permissions a user has through all of their roles, in the order of ALL_PERMISSIONS */
export function effectivePermissions(roles: readonly Role[], matrix: RoleMatrix = DEFAULT_ROLE_PERMISSIONS): Permission[] {
  return ALL_PERMISSIONS.filter((p) => roles.some((role) => matrix[role]?.includes(p)));
}

export function hasPermission(roles: readonly Role[], permission: Permission, matrix: RoleMatrix = DEFAULT_ROLE_PERMISSIONS): boolean {
  return roles.some((role) => matrix[role]?.includes(permission));
}

// --- Role matrix ----------------------------------------------------------------------------

/** Rows of the role matrix: the permissions grouped by the part of the software they open */
export const PERMISSION_GROUPS: Array<{ titleFa: string; permissions: Permission[] }> = [
  { titleFa: 'بچ‌رکورد و MBR', permissions: ['catalog.view', 'mbr.edit', 'mbr.import', 'mbr.approve'] },
  { titleFa: 'درخواست تغییر', permissions: ['changeRequest.manage'] },
  { titleFa: 'صدور و چاپ', permissions: ['batch.issue', 'batch.edit', 'document.print', 'issuance.approve'] },
  { titleFa: 'پیگیری بچ', permissions: ['batch.track', 'deviation.review'] },
  { titleFa: 'شکایات مشتری', permissions: ['complaint.manage', 'complaint.close'] },
  { titleFa: 'داشبورد مدیریتی', permissions: ['dashboard.view'] },
  { titleFa: 'سابقهٔ ممیزی', permissions: ['audit.view'] },
  { titleFa: 'مدیریت سامانه', permissions: ['users.manage'] },
  { titleFa: 'صفحه‌ها (هر صفحه‌ای که نقش ندارد از برنامهٔ کاربر حذف می‌شود)', permissions: ['inbox.view', 'batchList.view', 'complaints.view', 'changeRequests.view', 'reports.view'] },
  { titleFa: 'بخش‌ها (خطوط تولید قابل مشاهده)', permissions: ['division.api', 'division.finished'] },
];

/** Role assignments fixed by the application's access policy. */
export function lockOf(role: Role, permission: Permission): { granted: boolean; reasonFa: string } | null {
  if (role === 'ADMIN') return { granted: true, reasonFa: 'مدیر سامانه همهٔ دسترسی‌ها را دارد.' };
  if (permission === 'audit.view') return {
    granted: role === 'QA_MANAGER' || role === 'QUALITY_DEPUTY',
    reasonFa: 'مشاهدهٔ سابقهٔ ممیزی فقط برای مدیر سامانه، مدیر تضمین کیفیت و معاونت کیفیت مجاز است.',
  };
  return null;
}

/** Choices the administrator may make but should know the effect of (not enforced) */
export function roleMatrixWarnings(matrix: RoleMatrix): RoleMatrixProblem[] {
  return ALL_ROLES.filter((role) => !matrix[role].includes('catalog.view')).map((role) => ({
    role,
    messageFa: `${ROLE_LABELS_FA[role]} بچ‌رکوردها را نمی‌بیند؛ بیشتر صفحه‌های نرم‌افزار برای کاربران این نقش خالی می‌ماند.`,
  }));
}

/** A rule broken by a role's permissions (segregation of duties), for the role it concerns */
export interface RoleMatrixProblem {
  role: Role;
  messageFa: string;
}

/** Problems of a matrix the locks cannot fix: a role that both drafts and approves batch records */
export function roleMatrixProblems(matrix: RoleMatrix): RoleMatrixProblem[] {
  // Who manages a register sees it
  const unseen = ALL_ROLES.flatMap((role) =>
    (
      [
        ['complaint.manage', 'complaints.view', 'ثبت شکایت بدون دیدن شکایات ممکن نیست'],
        ['complaint.close', 'complaints.view', 'بستن شکایت بدون دیدن شکایات ممکن نیست'],
        ['changeRequest.manage', 'changeRequests.view', 'ثبت درخواست تغییر بدون دیدن درخواست‌ها ممکن نیست'],
      ] as const
    )
      .filter(([manage, view]) => matrix[role].includes(manage) && !matrix[role].includes(view))
      .map(([, , why]) => ({ role, messageFa: `${ROLE_LABELS_FA[role]}: ${why}.` }))
  );
  return [...unseen, ...ALL_ROLES.filter(
    (role) => !bypassesSegregation([role]) && matrix[role].includes('mbr.approve') && matrix[role].some((p) => p === 'mbr.edit' || p === 'mbr.import')
  ).map((role) => ({
    role,
    messageFa: `${ROLE_LABELS_FA[role]}: تدوین یا ورود MBR و تأیید نهایی آن نباید با یک نقش باشد (تفکیک وظایف).`,
  }))];
}

/** A matrix with its locked cells set, every role present and permissions in a fixed order */
export function withLocks(matrix: Partial<Record<Role, readonly Permission[]>>): RoleMatrix {
  return Object.fromEntries(
    ALL_ROLES.map((role) => [
      role,
      ALL_PERMISSIONS.filter((p) => {
        const lock = lockOf(role, p);
        return lock ? lock.granted : (matrix[role] ?? []).includes(p);
      }),
    ])
  ) as RoleMatrix;
}

/**
 * A saved matrix with the permissions added to the software after it was saved: those get their
 * default roles. A permission the administrator role did not have when the matrix was saved did
 * not exist yet (the administrator always has every permission).
 */
export function withNewPermissionDefaults(saved: Partial<Record<Role, readonly Permission[]>>): Partial<Record<Role, Permission[]>> {
  const known = saved.ADMIN;
  if (!known) return saved as Partial<Record<Role, Permission[]>>;
  const added = ALL_PERMISSIONS.filter((p) => !known.includes(p));
  return Object.fromEntries(
    ALL_ROLES.map((role) => [
      role,
      // A role added to the software after the matrix was saved starts with its defaults
      saved[role] ? [...saved[role], ...added.filter((p) => DEFAULT_ROLE_PERMISSIONS[role].includes(p))] : DEFAULT_ROLE_PERMISSIONS[role],
    ])
  ) as Partial<Record<Role, Permission[]>>;
}

/** Reads a matrix sent by a client; throws with the first problem when it cannot be saved */
export function sanitizeRoleMatrix(input: unknown): RoleMatrix {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('ماتریس دسترسی نامعتبر است.');
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!ALL_ROLES.includes(key as Role)) throw new Error(`نقش ناشناخته: ${key}`);
    const list = raw[key];
    if (!Array.isArray(list)) throw new Error(`دسترسی‌های ${ROLE_LABELS_FA[key as Role]} نامعتبر است.`);
    for (const p of list) if (!ALL_PERMISSIONS.includes(p as Permission)) throw new Error(`دسترسی ناشناخته: ${String(p)}`);
  }
  const matrix = withLocks(raw as Record<Role, Permission[]>);
  const problem = roleMatrixProblems(matrix)[0];
  if (problem) throw new Error(problem.messageFa);
  return matrix;
}

/** What changed for each role between two matrices; roles without a change are left out */
export function roleMatrixChanges(before: RoleMatrix, after: RoleMatrix): Array<{ role: Role; granted: Permission[]; revoked: Permission[] }> {
  return ALL_ROLES.map((role) => ({
    role,
    granted: ALL_PERMISSIONS.filter((p) => after[role].includes(p) && !before[role].includes(p)),
    revoked: ALL_PERMISSIONS.filter((p) => before[role].includes(p) && !after[role].includes(p)),
  })).filter((c) => c.granted.length > 0 || c.revoked.length > 0);
}

export const PERMISSION_LABELS_FA: Record<Permission, string> = {
  'catalog.view': 'مشاهده MBR و بچ‌ها',
  'dashboard.view': 'مشاهدهٔ داشبورد مدیریتی (صفحهٔ اصلی)',
  'mbr.edit': 'تدوین و ویرایش پیش‌نویس MBR',
  'changeRequest.manage': 'ثبت و پیگیری درخواست‌های ایجاد / تغییر بچ‌رکورد',
  'mbr.import': 'ورود بچ‌رکورد از Word (ساخت پیش‌نویس)',
  'mbr.approve': 'تأیید نهایی MBR',
  'batch.issue': 'صدور بچ',
  'batch.edit': 'ویرایش مشخصات بچ صادرشده',
  'batch.track': 'ثبت برگشت، بایگانی، انحراف و ری‌پروسس',
  'document.print': 'چاپ و دریافت PDF',
  'issuance.approve': 'تأیید چاپ مجدد',
  'deviation.review': 'بررسی انحراف و راندمان خارج از محدوده',
  'complaint.manage': 'ثبت و پیگیری شکایات مشتری',
  'complaint.close': 'بستن شکایت مشتری (با امضای الکترونیکی)',
  'audit.view': 'مشاهده سابقه ممیزی',
  'users.manage': 'مدیریت کاربران',
  'division.api': 'بخش API: خطوط تولید API و بچ‌رکوردها، شکایات و گزارش‌های آن',
  'division.finished': 'بخش شربت (Finish): خط شربت و بچ‌رکوردها، شکایات و گزارش‌های آن',
  'inbox.view': 'کارتابل',
  'batchList.view': 'فهرست بچ‌ها',
  'complaints.view': 'مشاهدهٔ شکایات مشتری',
  'changeRequests.view': 'مشاهدهٔ درخواست‌های تغییر',
  'reports.view': 'گزارش‌ها (پایش و نگهداری، تغییرات بچ‌رکوردها)',
};

/** The divisions whose production lines a user sees, from their permissions */
export function divisionsOf(permissions: readonly Permission[]): Array<'API' | 'FINISHED'> {
  return [...(permissions.includes('division.api') ? (['API'] as const) : []), ...(permissions.includes('division.finished') ? (['FINISHED'] as const) : [])];
}
