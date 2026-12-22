import React, { useState } from 'react';
import { api } from '../api/client';
import { ErrorNotice } from '../components/ui/ErrorNotice';

export type ReportName = 'MANAGEMENT' | 'BATCHES' | 'MONITOR' | 'CHANGES' | 'AUDIT' | 'COMPLAINT_FORM';

/**
 * Takes a file from a report page (Excel or print / PDF) after recording it in the audit trail:
 * who took which report, in which format, with which filters. If it cannot be recorded, no file is
 * taken and the error stays on the page.
 */
export function useReportExport(report: ReportName) {
  const [busy, setBusy] = useState<'XLSX' | 'PDF' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (format: 'XLSX' | 'PDF', scope: string, take: () => void | Promise<void>) => {
    setBusy(format);
    setError(null);
    try {
      await api('POST', '/reports/export', { report, format, scope });
      await take();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خروجی ثبت نشد.');
    } finally {
      setBusy(null);
    }
  };
  const notice = error ? (
    <ErrorNotice className="no-print" onDismiss={() => setError(null)}>
      خروجی تهیه نشد: {error}
    </ErrorNotice>
  ) : null;
  return { run, busy, notice };
}
