import React from 'react';
import { Blend, ClipboardList, FileText, FileUp, RotateCcw } from 'lucide-react';
import { MBR_STATUS_LABELS_FA } from '../domain/mbr';
import { BprProduct, MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { Dialog } from './ui/Dialog';
import { FormContextStrip, FormFooter } from './ui/FormLayout';

/**
 * Reprocess of a batch whose product has no effective reprocess method yet: the method is a
 * batch record of its own, so it is either imported from Word (when the plant already has one)
 * or defined on a new create request (form F.07.00), and approved by the QA manager first.
 * The same holds for the blending method of blended batches.
 */
export function ReprocessSetupDialog({
  kind = 'REPROCESS',
  parent,
  productName,
  pendingMethods,
  canImport,
  canRequest,
  onImport,
  onRequest,
  onOpenMethod,
  onClose,
}: {
  kind?: 'REPROCESS' | 'BLEND';
  parent: BprProduct;
  productName: string;
  /** Methods of the product that exist but are not effective yet (draft / in review) */
  pendingMethods: MasterBatchRecord[];
  canImport: boolean;
  canRequest: boolean;
  onImport: () => void;
  onRequest: () => void;
  onOpenMethod: (mbrId: string) => void;
  onClose: () => void;
}) {
  const label = kind === 'BLEND' ? 'مخلوطی' : 'ری‌پروسس';
  return (
    <Dialog
      title={kind === 'BLEND' ? `بچ مخلوطی محصول بچ ${parent.batchNo}` : `ری‌پروسس بچ ${parent.batchNo}`}
      icon={kind === 'BLEND' ? Blend : RotateCcw}
      onClose={onClose}
      width="max-w-lg"
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <div className="min-h-0 flex-1 flex flex-col text-sm">
        <FormContextStrip
          items={[
            { label: 'محصول', value: productName },
            { label: 'بچ مادر', value: parent.batchNo, mono: true, dir: 'ltr' },
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4 leading-6">
          <p className="text-slate-700">
            برای «{productName}» هنوز روش {label} لازم‌الاجرا (بچ‌رکورد {label} تأییدشده) وجود ندارد. بچ {label} فقط از
            روی یک روش تأییدشده صادر می‌شود.
          </p>

          {pendingMethods.length > 0 && (
            <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5 text-xs leading-6">
              <div className="font-bold">روش {label} در دست تأیید:</div>
              {pendingMethods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenMethod(m.id)}
                  className="flex items-center gap-1.5 underline cursor-pointer font-medium"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  {m.code} — {m.nameFa} (نسخه {toPersianDigits(m.version)}، {MBR_STATUS_LABELS_FA[m.status]})
                </button>
              ))}
              <div>پس از تأیید مدیر تضمین کیفیت، بچ {label} از همین‌جا صادر می‌شود.</div>
            </div>
          )}

          <div className="grid gap-2.5">
            {canImport && (
              <button
                type="button"
                onClick={onImport}
                className="rounded-xl border border-slate-200 bg-white p-3.5 text-right hover:border-brand-500 hover:bg-brand-50/30 transition-colors cursor-pointer flex gap-3"
              >
                <FileUp className="w-5 h-5 text-brand-800 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <span className="block font-bold text-slate-900">بچ‌رکورد {label} داریم — ورود از Word</span>
                  <span className="block text-xs text-slate-600 mt-0.5">
                    فایل Word {label} را به‌عنوان روش {label} این محصول وارد کنید.
                  </span>
                </span>
              </button>
            )}
            {canRequest && (
              <button
                type="button"
                onClick={onRequest}
                className="rounded-xl border border-slate-200 bg-white p-3.5 text-right hover:border-brand-500 hover:bg-brand-50/30 transition-colors cursor-pointer flex gap-3"
              >
                <ClipboardList className="w-5 h-5 text-brand-800 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <span className="block font-bold text-slate-900">بچ‌رکورد {label} نداریم — ثبت درخواست ایجاد</span>
                  <span className="block text-xs text-slate-600 mt-0.5">
                    فرم درخواست ایجاد را ثبت کنید؛ با تصویب آن، روش {label} از روی روش ساخت فعلی محصول ساخته می‌شود.
                  </span>
                </span>
              </button>
            )}
            {!canImport && !canRequest && (
              <p className="text-slate-600 text-xs">تعریف روش {label} توسط کارشناسان انجام می‌شود.</p>
            )}
          </div>
        </div>

        <FormFooter>
          <button type="button" onClick={onClose} className="btn btn-ghost">
            بستن
          </button>
        </FormFooter>
      </div>
    </Dialog>
  );
}
