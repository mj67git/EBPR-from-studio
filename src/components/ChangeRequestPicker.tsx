import React, { useState } from 'react';
import { ClipboardList, Loader2, Plus } from 'lucide-react';
import { ApiError } from '../api/client';
import { CHANGE_REQUEST_TYPES, ChangeRequest, ChangeRequestFields, usableRequests } from '../domain/changeRequest';
import { MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { ChangeRequestDialog } from './ChangeRequestDialog';
import { Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { FormFooter } from './ui/FormLayout';

/**
 * Chooses the approved change request a new product or version is opened on. When none is
 * registered yet, the form can be registered from here.
 */
export function ChangeRequestPicker({
  title,
  target,
  requests,
  products,
  confirmLabel,
  canRegister,
  onRegister,
  onConfirm,
  onClose,
  initialRequestId,
  children,
}: {
  title: string;
  target: { kind: 'NEW' } | { kind: 'VERSION'; productId: string };
  requests: ChangeRequest[];
  products: MasterBatchRecord[];
  confirmLabel: string;
  canRegister: boolean;
  onRegister: (fields: ChangeRequestFields) => Promise<ChangeRequest>;
  onConfirm: (request: ChangeRequest) => Promise<unknown>;
  onClose: () => void;
  /** Request selected at first, when it is usable */
  initialRequestId?: string;
  /** Extra choices shown under the request list */
  children?: React.ReactNode;
}) {
  const usable = usableRequests(requests, target);
  const [selectedId, setSelectedId] = useState(
    usable.find((r) => r.id === initialRequestId)?.id ?? usable[0]?.id ?? ''
  );
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = usable.find((r) => r.id === selectedId) ?? (usable.length === 1 ? usable[0] : undefined);
  const requestType = target.kind === 'NEW' ? 'CREATE' : 'CHANGE';
  const typeFa = CHANGE_REQUEST_TYPES.find((t) => t.id === requestType)!.titleFa;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(selected);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'خطا در انجام عملیات.');
    } finally {
      setBusy(false);
    }
  };

  if (registering) {
    return (
      <ChangeRequestDialog
        products={products}
        initial={{ requestType, productId: target.kind === 'VERSION' ? target.productId : undefined }}
        onSave={async (fields) => {
          const saved = await onRegister(fields);
          setSelectedId(saved.id);
          return saved;
        }}
        onClose={() => setRegistering(false)}
      />
    );
  }

  return (
    <Dialog
      title={title}
      icon={ClipboardList}
      onClose={onClose}
      width="max-w-lg"
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <form onSubmit={submit} className="min-h-0 flex-1 flex flex-col text-sm">
        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-3">
          <p className="text-slate-600 leading-relaxed">
            نسخه جدید فقط به استناد «{typeFa}» تصویب‌شده (فرم F.07.00) باز می‌شود. شماره درخواست روی نسخه و در سوابق ثبت
            می‌شود و با تأیید نسخه، درخواست «اجراشده» می‌شود.
          </p>
          {usable.length === 0 ? (
            <div className="px-3 py-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 leading-6">
              {target.kind === 'NEW'
                ? 'هیچ درخواست ایجاد تصویب‌شده‌ای که هنوز محصولی روی آن تعریف نشده باشد ثبت نشده است.'
                : 'برای این محصول درخواست تغییر تصویب‌شده و آزاد ثبت نشده است.'}{' '}
              ابتدا فرم درخواست را ثبت کنید.
            </div>
          ) : (
            <div className="space-y-2" role="radiogroup" aria-label="درخواست">
              {usable.map((r) => (
                <label
                  key={r.id}
                  className={`flex gap-2 items-start p-2.5 rounded-lg border cursor-pointer transition-colors ${
                    selected?.id === r.id ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input type="radio" name="cr-pick" checked={selected?.id === r.id} onChange={() => setSelectedId(r.id)} className="mt-0.5 shrink-0" />
                  <span className="space-y-0.5 min-w-0">
                    <span className="block font-bold">
                      <span dir="ltr" className="font-mono-num">{r.requestNo}</span> — {r.documentName}
                    </span>
                    <span className="block text-slate-600">
                      {toPersianDigits(r.formDate)}، {r.requestingUnit}، {r.reason}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {usable.length > 0 && children}
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <FormFooter
          missing={usable.length > 0 && !selected ? ['درخواست'] : undefined}
          leading={
            canRegister ? (
              <button type="button" onClick={() => setRegistering(true)} className="btn btn-secondary">
                <Plus className="w-4 h-4" aria-hidden="true" />
                ثبت فرم درخواست
              </button>
            ) : undefined
          }
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!selected || busy} className="btn btn-primary">
            {busy && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}
