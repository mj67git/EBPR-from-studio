/** Synthetic accounts and catalogue for the dedicated CI PostgreSQL service only. */
import { createPool } from '../server/db/pool';
import { migrate } from '../server/db/migrate';
import { seedDemoCatalog } from '../server/bootstrap';
import { hashPassword } from '../server/auth/passwords';
import { ALL_ROLES } from '../src/domain/permissions';

const url = process.env.DATABASE_URL;
const password = process.env.QA_CI_PASSWORD;
if (!url || !password || !process.env.TEST_DATABASE_URL || !/^ebpr_ci_/.test(new URL(url).pathname.slice(1))) {
  throw new Error('QA UI setup requires the dedicated temporary CI database and synthetic credentials.');
}
const db = createPool(url);
try {
  await migrate(db);
  await seedDemoCatalog(db);
  const hash = await hashPassword(password);
  for (const role of ALL_ROLES) {
    const username = `ci_${role.toLowerCase()}`;
    await db.query(`INSERT INTO users (username, full_name, roles, password_hash, must_change_password)
      VALUES ($1, $2, $3, $4, false)`, [username, `CI ${role}`, [role], hash]);
  }
  console.log(`Created ${ALL_ROLES.length} synthetic role accounts in the isolated CI database.`);
} finally {
  await db.end();
}
