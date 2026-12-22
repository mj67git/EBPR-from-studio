import React, { useState } from 'react';
import { PenLine } from 'lucide-react';
import { normalizeProductName } from '../domain/productName';
import { MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { Dialog } from './ui/Dialog';
import { FieldHint, FieldLabel, FormContextStrip, FormFooter } from './ui/FormLayout';

/**
 * Administrator: corrects a product's Persian name on every version and batch (and on its pellet
 * packaging record). Numbers follow the product-name rule («8.5 %»). Signed in the next step.
 */
export function RenameProductDialog({
  product,
  packaging,
  versionCount,
  batchCount,
  onNext,
  onClose,
}: {
  product: MasterBatchRecord;
  /** Pellet packaging record whose name carries this product's name */
  packaging?: MasterBatchRecord;
  versionCount: number;
  batchCount: number;
  onNext: (nameFa: string, reason: string) => void;
  onClose: () => void;
}) {
  const [initialNameFa] = useState(() => normalizeProductName(product.nameFa, product.nameEn));
  const [nameFa, setNameFa] = useState(initialNameFa);
  const [reason, setReason] = useState('');
  const next = normalizeProductName(nameFa, product.nameEn);
  const packagingNext =
    packaging && packaging.nameFa.includes(product.nameFa)
      ? normalizeProductName(packaging.nameFa.replace(product.nameFa, next), packaging.nameEn)
      : packaging && normalizeProductName(packaging.nameFa, packaging.nameEn);
  const unchanged = !next || next === product.nameFa;
  const dirty = nameFa !== initialNameFa || !!reason.trim();

  const missing: string[] = [];
  if (unchanged) missing.push('تغییر نام فارسی');
  if (!reason.trim()) missing.push('دلیل اصلاح');

  return (
    <Dialog
      title={`اصلاح نام ${product.code}`}
      icon={PenLine}
      onClose={onClose}
      width="max-w-lg"
      dirty={dirty}
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!unchanged && reason.trim()) onNext(next, reason.trim());
        }}
        className="min-h-0 flex-1 flex flex-col text-sm"
      >
        <FormContextStrip
          items={[
            { label: 'نام فعلی', value: product.nameFa },
            {
              label: 'موارد تحت تأثیر',
              value: `${toPersianDigits(versionCount)} نسخه و ${toPersianDigits(batchCount)} بچ`,
            },
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
          <p className="text-slate-600 text-xs leading-6">
            نام فارسی در همهٔ نسخه‌ها، بچ‌های صادرشده و «بچ قبلی» بچ‌هایی که این محصول را نام برده‌اند اصلاح می‌شود. نسخه‌های چاپ‌شده دست نمی‌خورند.
          </p>

          <div className="space-y-1.5">
            <FieldLabel htmlFor="rename-product-name" required>
              نام اصلاح‌شده
            </FieldLabel>
            <input
              id="rename-product-name"
              required
              value={nameFa}
              onChange={(e) => setNameFa(e.target.value)}
              onBlur={() => setNameFa(next)}
              className="field"
            />
            <FieldHint>
              اعداد با رقم لاتین و فاصله پیش از ٪ ثبت می‌شوند؛ عدد وارونه با نام انگلیسی ({product.nameEn}) تطبیق داده می‌شود.
            </FieldHint>
          </div>

          {packaging && packagingNext && packagingNext !== packaging.nameFa && (
            <div className="px-3 py-2.5 rounded-lg bg-brand-50/70 border border-brand-200/80 text-slate-700 text-xs leading-6">
              بچ‌رکورد بسته‌بندی <span className="font-mono-num font-bold">{packaging.code}</span> هم اصلاح می‌شود: «{packaging.nameFa}» ←
              «{packagingNext}»
            </div>
          )}

          <div className="space-y-1.5">
            <FieldLabel htmlFor="rename-product-reason" required>
              دلیل اصلاح
            </FieldLabel>
            <textarea
              id="rename-product-reason"
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="field"
            />
          </div>
        </div>

        <FormFooter missing={missing} hint="در گام بعد با امضای الکترونیکی و در سابقهٔ ممیزی ثبت می‌شود.">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={unchanged || !reason.trim()} className="btn btn-sign">
            <PenLine className="w-4 h-4 btn-sign-icon" aria-hidden="true" />
            ادامه و امضا
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}
