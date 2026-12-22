import { createHmac, randomBytes } from 'node:crypto';
import { Queryable } from '../db/pool';

const SETTING_KEY = 'qr_signing_key';
const SIGNATURE_LENGTH = 10;

/**
 * Key used to sign copy serials printed in page QR codes, so a forged or photocopied-and-edited
 * page can be told apart from an issued one. Taken from QR_SIGNING_SECRET, or generated once
 * and stored in the database.
 */
export async function loadQrSigningKey(db: Queryable): Promise<string> {
  if (process.env.QR_SIGNING_SECRET) return process.env.QR_SIGNING_SECRET;
  await db.query(`INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [
    SETTING_KEY,
    randomBytes(32).toString('hex'),
  ]);
  const { rows } = await db.query<{ value: string }>('SELECT value FROM app_settings WHERE key = $1', [SETTING_KEY]);
  return rows[0].value;
}

export function signSerial(key: string, serial: string): string {
  return createHmac('sha256', key).update(serial.toUpperCase()).digest('hex').slice(0, SIGNATURE_LENGTH).toUpperCase();
}
