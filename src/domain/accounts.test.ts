import { describe, expect, it } from 'vitest';
import { ADMIN_ACCOUNT_BY_ADMIN, ADMIN_ROLE_BY_ADMIN, adminGuard, NO_SELF_LOCKOUT, selfLockout } from './accounts';

const admin = { id: 'a', roles: ['ADMIN'] };
const manager = { id: 'm', roles: ['QA_MANAGER'] };

describe('who may change which account', () => {
  it('lets an administrator change any account and give any role', () => {
    expect(adminGuard(admin.roles, admin, ['ADMIN'])).toBeNull();
    expect(adminGuard(admin.roles, null, ['ADMIN'])).toBeNull();
  });

  it('keeps administrators’ accounts and the administrator role away from other user managers', () => {
    expect(adminGuard(manager.roles, admin, [])).toBe(ADMIN_ACCOUNT_BY_ADMIN);
    expect(adminGuard(manager.roles, null, ['QA_OFFICER', 'ADMIN'])).toBe(ADMIN_ROLE_BY_ADMIN);
    expect(adminGuard(manager.roles, manager, ['ADMIN'])).toBe(ADMIN_ROLE_BY_ADMIN);
    expect(adminGuard(manager.roles, { roles: ['PRODUCTION'] }, ['QA_OFFICER'])).toBeNull();
  });

  it('stops anyone deactivating their own account or dropping their own administrator role', () => {
    expect(selfLockout('a', admin, { roles: ['ADMIN'], isActive: false })).toBe(NO_SELF_LOCKOUT);
    expect(selfLockout('a', admin, { roles: ['QA_MANAGER'], isActive: true })).toBe(NO_SELF_LOCKOUT);
    expect(selfLockout('a', admin, { roles: ['ADMIN', 'QA_MANAGER'], isActive: true })).toBeNull();
    // Someone else's account
    expect(selfLockout('a', manager, { roles: [], isActive: false })).toBeNull();
  });
});
