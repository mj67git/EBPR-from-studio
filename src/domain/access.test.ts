import { describe, expect, it } from 'vitest';
import { accessOf } from './access';
import { navEntries } from '../components/AppHeader';
import { DEFAULT_ROLE_PERMISSIONS, hasPermission, Role, roleMatrixProblems, withLocks } from './permissions';

const of = (roles: Role[], matrix = DEFAULT_ROLE_PERMISSIONS) => accessOf((p) => hasPermission(roles, p, matrix));

describe('screens an account works with', () => {
  it('gives QA management the dashboard as home and its admin screens by permission', () => {
    const a = of(['QA_MANAGER']);
    expect(a.home).toBe('DASHBOARD');
    for (const v of ['DASHBOARD', 'UNITS_PORTAL', 'COMPLAINTS', 'CHANGE_REQUESTS', 'BATCH_LIST', 'STATISTICS_DASHBOARD', 'AUDIT', 'LINE_WORKSPACE'] as const)
      expect(a.mayOpen(v)).toBe(true);
    expect(a.mayOpen('USERS')).toBe(false);
    expect(of(['ADMIN']).mayOpen('USERS')).toBe(true);
  });

  it('gives production its inbox as home and the registers, without the dashboard', () => {
    const a = of(['PRODUCTION']);
    expect(a.home).toBe('UNITS_PORTAL');
    expect(a.mayOpen('DASHBOARD')).toBe(false);
    expect(a.mayOpen('COMPLAINTS')).toBe(true);
  });
});

describe('screens from the role matrix', () => {
  it('gives the syrup roles their batch records only: no dashboard, inbox, lists, registers or reports', () => {
    for (const role of ['FINISH_PRODUCTION', 'FINISH_QA_OFFICER', 'FINISH_TECHNICAL_MANAGER'] as const) {
      const a = of([role]);
      expect(a.home).toBe('LINE_WORKSPACE');
      expect(a.mayOpen('LINE_WORKSPACE')).toBe(true);
      for (const v of ['DASHBOARD', 'UNITS_PORTAL', 'BATCH_LIST', 'COMPLAINTS', 'CHANGE_REQUESTS', 'STATISTICS_DASHBOARD', 'AUDIT', 'USERS'] as const)
        expect(a.mayOpen(v)).toBe(false);
    }
  });

  it('opens a module the administrator gives a role, and starts on the inbox without the dashboard', () => {
    const matrix = withLocks({ ...DEFAULT_ROLE_PERMISSIONS, FINISH_PRODUCTION: ['catalog.view', 'division.finished', 'inbox.view', 'complaints.view'] });
    const a = of(['FINISH_PRODUCTION'], matrix);
    expect(a.home).toBe('UNITS_PORTAL');
    expect(a.mayOpen('COMPLAINTS')).toBe(true);
    expect(a.mayOpen('CHANGE_REQUESTS')).toBe(false);
  });

  it('builds the menu from the screens: a group of one screen is that screen, an empty group is left out', () => {
    const labels = (roles: Role[]) =>
      navEntries(of(roles).mayOpen).map((e) => (e.kind === 'item' ? e.item.label : `${e.label}: ${e.items.map((i) => i.label).join('، ')}`));
    expect(labels(['FINISH_QA_OFFICER'])).toEqual(['بچ‌رکوردها']);
    expect(labels(['QA_MANAGER'])).toEqual([
      'داشبورد',
      'کارتابل',
      'بچ‌رکوردها: میز کار بچ و MBR، فهرست بچ‌ها',
      'کیفیت: شکایات مشتری، درخواست‌های تغییر',
      'گزارش‌ها: پایش و نگهداری، تغییرات بچ‌رکوردها، سابقهٔ ممیزی',
    ]);
  });

  it('refuses a matrix where a role manages a register it cannot see', () => {
    const problems = roleMatrixProblems(withLocks({ ...DEFAULT_ROLE_PERMISSIONS, QA_OFFICER: DEFAULT_ROLE_PERMISSIONS.QA_OFFICER.filter((p) => p !== 'complaints.view') }));
    expect(problems.map((p) => p.role)).toEqual(['QA_OFFICER']);
    expect(roleMatrixProblems(withLocks(DEFAULT_ROLE_PERMISSIONS))).toEqual([]);
  });
});
