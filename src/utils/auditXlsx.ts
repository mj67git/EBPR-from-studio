/**
 * Excel file of the audit trail as filtered on its page: one row per entry, with what changed
 * written out (field: before → after), for an auditor who reads it away from the system.
 */
import type { AuditEntry } from '../api/types';
import type { XlsxCell, XlsxWorkbook } from './xlsx';
import { actorFa } from '../domain/auditLabels';

const value = (v: unknown) => (v === undefined || v === null ? '—' : typeof v === 'string' ? v || '«خالی»' : JSON.stringify(v));

/** What an entry's details say, as one line of text */
export function auditDetailsText(details: unknown): string {
  if (!details || typeof details !== 'object') return '';
  const { changes, ...rest } = details as { changes?: unknown } & Record<string, unknown>;
  const parts: string[] = [];
  if (Array.isArray(changes)) {
    for (const c of changes as Array<Record<string, unknown>>) {
      if ('role' in c) parts.push(`${c.role}: +${(c.granted as string[]).join('، ')} −${(c.revoked as string[]).join('، ')}`);
      else parts.push(c.kind === 'reordered' ? `${c.path}: جابه‌جایی` : `${c.path}: ${value(c.before)} ← ${value(c.after)}`);
    }
  }
  for (const [k, v] of Object.entries(rest)) parts.push(`${k}: ${value(v)}`);
  return parts.join(' | ');
}

export function auditWorkbook({
  entries,
  filters,
  preparedAt,
  truncated,
  actionFa,
  entityFa,
  recordName,
  timeFa,
}: {
  entries: AuditEntry[];
  /** The filters the entries were selected by, as text */
  filters: string;
  preparedAt: string;
  /** More entries matched than the file holds */
  truncated: boolean;
  actionFa: (action: string) => string;
  entityFa: (entityType: string) => string;
  recordName: (entry: AuditEntry) => string;
  timeFa: (iso: string) => string;
}): XlsxWorkbook {
  const title = 'سابقهٔ ممیزی (Audit Trail)';
  return {
    title,
    sheets: [
      {
        name: 'سابقهٔ ممیزی',
        title,
        subtitle: `${filters}، ${entries.length} رکورد${truncated ? ' (تنها جدیدترین‌ها؛ برای بقیه فیلتر را محدودتر کنید)' : ''}، تهیه‌شده در ${preparedAt}`,
        tables: [
          {
            columns: [
              { header: 'شناسه', width: 9 },
              { header: 'زمان', width: 18 },
              { header: 'کاربر', width: 20 },
              { header: 'نام کاربری', width: 14 },
              { header: 'عملیات', width: 26 },
              { header: 'نوع رکورد', width: 14 },
              { header: 'رکورد', width: 18 },
              { header: 'دلیل / معنا', width: 30, style: 'wrap' },
              { header: 'جزئیات', width: 70, style: 'wrap' },
            ],
            rows: entries.map(
              (e): XlsxCell[] => [e.id, timeFa(e.at), actorFa(e.fullName, e.username), e.username, actionFa(e.action), entityFa(e.entityType), recordName(e), e.reason ?? '', auditDetailsText(e.details)]
            ),
          },
        ],
      },
    ],
  };
}
