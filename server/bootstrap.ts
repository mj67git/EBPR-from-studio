import { INITIAL_SEED } from '../src/data/seedProducts';
import { generateTemporaryPassword, hashPassword } from './auth/passwords';
import { Db, withTransaction } from './db/pool';
import { appendAudit, SYSTEM_ACTOR } from './repositories/audit';
import { insertBatch, insertMbr } from './repositories/catalog';
import { countUsers, insertUser } from './repositories/users';

/**
 * Creates the first administrator when the user table is empty. The password comes from
 * INITIAL_ADMIN_PASSWORD or is generated and printed once; it must be changed at first login.
 */
export async function ensureInitialAdmin(
  db: Db,
  initialPassword?: string,
  options?: { embeddedDemo?: boolean }
): Promise<void> {
  if ((await countUsers(db)) > 0) return;
  const embeddedDemo = Boolean(options?.embeddedDemo && !initialPassword);
  const password = initialPassword || (embeddedDemo ? 'Admin1234' : generateTemporaryPassword());
  await withTransaction(db, async (tx) => {
    const admin = await insertUser(tx, {
      username: 'admin',
      fullName: 'مدیر سامانه',
      jobTitle: 'مدیر سامانه',
      roles: ['ADMIN'],
      passwordHash: await hashPassword(password),
    });
    if (embeddedDemo) {
      await tx.query('UPDATE users SET must_change_password = false WHERE id = $1', [admin.id]);
    }
    await appendAudit(tx, SYSTEM_ACTOR, {
      action: 'USER_CREATED',
      entityType: 'USER',
      entityId: admin.id,
      reason: 'ایجاد خودکار اولین مدیر سامانه',
      details: { username: 'admin', roles: ['ADMIN'] },
    });
  });
  console.log('');
  if (embeddedDemo) {
    console.log('[setup] Embedded preview database ready. Sign in with:');
    console.log('[setup]   username: admin');
    console.log(`[setup]   password: ${password}`);
  } else {
    console.log('[setup] First administrator created. Log in and change the password immediately:');
    console.log('[setup]   username: admin');
    if (!initialPassword) console.log(`[setup]   temporary password: ${password}`);
  }
  console.log('');
}

/** Loads the demo catalog (one effective MBR per product plus historical batches) into an empty database. */
export async function seedDemoCatalog(db: Db): Promise<boolean> {
  const { rows } = await db.query<{ n: string }>('SELECT count(*) AS n FROM mbrs');
  if (Number(rows[0].n) > 0) return false;
  await withTransaction(db, async (tx) => {
    for (const mbr of INITIAL_SEED.mbrs) await insertMbr(tx, mbr, null);
    // Oldest first, so the newest seed batch gets the latest created_at
    const batches = [...INITIAL_SEED.batches].reverse();
    for (const [i, batch] of batches.entries()) {
      await insertBatch(tx, batch, null);
      await tx.query(`UPDATE batches SET created_at = now() - make_interval(secs => $2) WHERE id = $1`, [
        batch.id,
        batches.length - i,
      ]);
    }
    await appendAudit(tx, SYSTEM_ACTOR, {
      action: 'DEMO_CATALOG_SEEDED',
      entityType: 'SYSTEM',
      entityId: 'catalog',
      details: { mbrs: INITIAL_SEED.mbrs.length, batches: INITIAL_SEED.batches.length },
    });
  });
  return true;
}
