import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Actor, appendAudit } from '../repositories/audit';
import { signedChange } from '../services/signatures';
import { Harness, startHarness, TEST_DATABASE_URL } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('A change confirmed by an electronic signature (PostgreSQL)', () => {
  let h: Harness;
  let actor: Actor;
  let password: string;

  beforeAll(async () => {
    h = await startHarness();
    const user = await h.createUser('signer', ['QA_MANAGER']);
    actor = { userId: user.id, username: 'signer', fullName: 'Signer' };
    password = user.password;
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  let n = 0;
  /** A signed change of its own record, with what the test needs to see afterwards */
  const run = (options: { password?: string; refuse?: boolean; signs?: number }) => {
    const entityId = `test-${++n}`;
    const steps: string[] = [];
    const promise = signedChange(h.db, actor, options.password ?? password, { meaning: `Test ${entityId}`, entityType: 'TEST', entityId }, {
      precheck: () => {
        steps.push('precheck');
        if (options.refuse) throw new Error('refused by the rules');
      },
      change: async (tx, sign) => {
        steps.push('change');
        await appendAudit(tx, actor, { action: 'TEST_CHANGED', entityType: 'TEST', entityId });
        for (let i = 0; i < (options.signs ?? 1); i++) await sign({ entityId });
        return entityId;
      },
    });
    return { entityId, steps, promise };
  };
  const actions = async (entityId: string) =>
    (await h.db.query<{ action: string }>('SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id', [entityId])).rows.map((r) => r.action);
  const signatures = async (entityId: string) => (await h.db.query('SELECT 1 FROM signatures WHERE entity_id = $1', [entityId])).rowCount;

  it('records the change, its audit entry and one signature', async () => {
    const t = run({});
    await expect(t.promise).resolves.toBe(t.entityId);
    expect(t.steps).toEqual(['precheck', 'change']);
    expect(await actions(t.entityId)).toEqual(['TEST_CHANGED', 'E_SIGNATURE']);
    expect(await signatures(t.entityId)).toBe(1);
  });

  it('records a wrong password as a failed signature, and changes nothing', async () => {
    const t = run({ password: 'wrong-password' });
    await expect(t.promise).rejects.toMatchObject({ status: 401 });
    expect(t.steps).toEqual(['precheck']);
    expect(await actions(t.entityId)).toEqual(['E_SIGNATURE_FAILED']);
    expect(await signatures(t.entityId)).toBe(0);
  });

  it('does not count an action its rules refuse as a failed signature', async () => {
    const t = run({ refuse: true, password: 'wrong-password' });
    await expect(t.promise).rejects.toThrow('refused by the rules');
    expect(await actions(t.entityId)).toEqual([]);
  });

  it('rolls back a change that does not sign, or signs twice', async () => {
    for (const signs of [0, 2]) {
      const t = run({ signs });
      await expect(t.promise).rejects.toThrow(signs ? 'signed twice' : 'without its signature');
      expect(await actions(t.entityId)).toEqual([]);
      expect(await signatures(t.entityId)).toBe(0);
    }
  });
});
