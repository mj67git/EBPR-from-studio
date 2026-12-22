import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  ALL_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  effectivePermissions,
  hasPermission,
  lockOf,
  PERMISSION_GROUPS,
  roleMatrixChanges,
  roleMatrixProblems,
  roleMatrixWarnings,
  sanitizeRoleMatrix,
  withLocks,
  Permission,
  withNewPermissionDefaults,
} from './permissions';

const sorted = (list: readonly string[]) => [...list].sort();

describe('role matrix', () => {
  it('groups every permission into exactly one part of the software', () => {
    expect(sorted(PERMISSION_GROUPS.flatMap((g) => g.permissions))).toEqual(sorted(ALL_PERMISSIONS));
  });

  it('keeps the defaults as they are: they respect every lock and rule', () => {
    const locked = withLocks(DEFAULT_ROLE_PERMISSIONS);
    for (const role of ALL_ROLES) expect(sorted(locked[role])).toEqual(sorted(DEFAULT_ROLE_PERMISSIONS[role]));
    expect(roleMatrixProblems(locked)).toEqual([]);
  });

  it('locks audit access to three roles even with a legacy matrix', () => {
    for (const role of ALL_ROLES) {
      const allowed = ['ADMIN', 'QA_MANAGER', 'QUALITY_DEPUTY'].includes(role);
      expect(withLocks({ [role]: allowed ? [] : ['audit.view'] })[role].includes('audit.view')).toBe(allowed);
    }
    expect(lockOf('ADMIN', 'mbr.approve')).toMatchObject({ granted: true });
    expect(lockOf('QA_MANAGER', 'users.manage')).toBeNull();
    expect(lockOf('PRODUCTION', 'catalog.view')).toBeNull();
    expect(lockOf('WAREHOUSE', 'document.print')).toBeNull();
  });

  it('keeps the administrator whole and every other role as sent', () => {
    const m = sanitizeRoleMatrix({ ADMIN: [], QA_MANAGER: ['users.manage'], IPQC: ['document.print', 'audit.view'], PRODUCTION: [] });
    expect(m.ADMIN).toEqual(ALL_PERMISSIONS);
    expect(m.QA_MANAGER).toEqual(['audit.view', 'users.manage']);
    expect(m.IPQC).toEqual(['document.print']);
    expect(m.PRODUCTION).toEqual([]);
    expect(m.WAREHOUSE).toEqual([]);
  });

  it('warns about a role that cannot see the records', () => {
    expect(roleMatrixWarnings(withLocks(DEFAULT_ROLE_PERMISSIONS))).toEqual([]);
    expect(roleMatrixWarnings(withLocks({ ...DEFAULT_ROLE_PERMISSIONS, WAREHOUSE: [] })).map((w) => w.role)).toEqual(['WAREHOUSE']);
  });

  it('rejects a role that would both draft and approve batch records', () => {
    expect(() => sanitizeRoleMatrix({ ...DEFAULT_ROLE_PERMISSIONS, QA_OFFICER: [...DEFAULT_ROLE_PERMISSIONS.QA_OFFICER, 'mbr.approve'] })).toThrow(/تفکیک وظایف/);
    expect(roleMatrixProblems(withLocks({ ...DEFAULT_ROLE_PERMISSIONS, QA_MANAGER: ['mbr.approve', 'mbr.import'] })).map((p) => p.role)).toEqual(['QA_MANAGER']);
  });

  it('rejects unknown roles, unknown permissions and malformed input', () => {
    expect(() => sanitizeRoleMatrix({ CEO: [] })).toThrow(/نقش ناشناخته/);
    expect(() => sanitizeRoleMatrix({ QA_OFFICER: ['delete.everything'] })).toThrow(/دسترسی ناشناخته/);
    expect(() => sanitizeRoleMatrix({ QA_OFFICER: 'all' })).toThrow();
    expect(() => sanitizeRoleMatrix(null)).toThrow();
  });

  it('lists what each role gained and lost', () => {
    const after = withLocks({ ...DEFAULT_ROLE_PERMISSIONS, QA_OFFICER: DEFAULT_ROLE_PERMISSIONS.QA_OFFICER.filter((p) => p !== 'document.print'), IPQC: [...DEFAULT_ROLE_PERMISSIONS.IPQC, 'document.print'] });
    expect(roleMatrixChanges(withLocks(DEFAULT_ROLE_PERMISSIONS), after)).toEqual([
      { role: 'QA_OFFICER', granted: [], revoked: ['document.print'] },
      { role: 'IPQC', granted: ['document.print'], revoked: [] },
    ]);
  });

  it('gives a user the permissions of all of their roles, from the matrix in force', () => {
    const matrix = withLocks({ ...DEFAULT_ROLE_PERMISSIONS, PRODUCTION: ['batch.track'] });
    expect(effectivePermissions(['PRODUCTION', 'REGULATORY_EXPERT'], matrix)).toEqual(
      ALL_PERMISSIONS.filter((p) => p === 'batch.track' || DEFAULT_ROLE_PERMISSIONS.REGULATORY_EXPERT.includes(p))
    );
    expect(hasPermission(['PRODUCTION'], 'batch.track', matrix)).toBe(true);
    expect(hasPermission(['PRODUCTION'], 'batch.track')).toBe(false);
  });
});

describe('permissions added after a matrix was saved', () => {
  it('get their default roles, and the saved choices are kept', () => {
    // Saved before the complaint permissions existed: the administrator did not have them
    const saved = {
      ADMIN: ALL_PERMISSIONS.filter((p) => p !== 'complaint.manage' && p !== 'complaint.close'),
      QA_OFFICER: ['catalog.view', 'audit.view'] as Permission[],
    };
    const merged = withLocks(withNewPermissionDefaults(saved));
    expect(merged.QA_OFFICER).toEqual(['catalog.view', 'complaint.manage']);
    // A role missing from the saved matrix (added to the software since) starts with its defaults
    expect(merged.QA_MANAGER).toEqual(withLocks(DEFAULT_ROLE_PERMISSIONS).QA_MANAGER);
    // A permission taken out of the software is dropped from a matrix saved with it
    const withRemoved = { ADMIN: [...ALL_PERMISSIONS, 'capa.manage'], QA_OFFICER: ['catalog.view', 'capa.close'] } as never;
    expect(withLocks(withNewPermissionDefaults(withRemoved)).QA_OFFICER).toEqual(['catalog.view']);
    // Saved since: nothing is added
    expect(withLocks(withNewPermissionDefaults({ ADMIN: ALL_PERMISSIONS, QA_OFFICER: ['catalog.view'] })).QA_OFFICER).toEqual(['catalog.view']);
  });
});
