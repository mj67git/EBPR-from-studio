import React, { useState } from 'react';
import { ArrowRightLeft, PenLine } from 'lucide-react';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { MasterBatchRecord, ProductionUnitId } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { Dialog } from './ui/Dialog';
import { FieldHint, FieldLabel, FormContextStrip, FormFooter } from './ui/FormLayout';
import { useVisibleUnits } from '../hooks/useVisibleUnits';

/**
 * Administrator: moves a product (every version and batch, and its reprocess / blending
 * methods) to another production line. A method only goes to its product's line. The move is
 * signed electronically in the next step.
 */
export function MoveLineDialog({
  product,
  baseLineId,
  versionCount,
  batchCount,
  methodCount,
  onNext,
  onClose,
}: {
  product: MasterBatchRecord;
  /** Line of the product a reprocess / blending method belongs to (the only allowed target) */
  baseLineId?: ProductionUnitId;
  versionCount: number;
  batchCount: number;
  methodCount: number;
  onNext: (unitId: ProductionUnitId, reason: string) => void;
  onClose: () => void;
}) {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const targets = visibleUnits.filter((u) => u.id !== product.unitId && (!baseLineId || u.id === baseLineId));
  const [unitId, setUnitId] = useState<ProductionUnitId | ''>(targets[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const from = PRODUCTION_UNITS.find((u) => u.id === product.unitId)?.nameFa ?? product.unitId;

  const missing: string[] = [];
  if (targets.length > 0) {
    if (!unitId) missing.push('خط مقصد');
    if (!reason.trim()) missing.push('دلیل انتقال');
  }

  return (
    <Dialog
      title={`انتقال ${product.code} به خط دیگر`}
      icon={ArrowRightLeft}
      onClose={onClose}
      width="max-w-lg"
      dirty={!!reason.trim()}
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (unitId && reason.trim()) onNext(unitId, reason.trim());
        }}
        className="min-h-0 flex-1 flex flex-col text-sm"
      >
        <FormContextStrip
          items={[
            { label: 'محصول', value: product.nameFa },
            { label: 'خط فعلی', value: from },
            {
              label: 'دامنهٔ انتقال',
              value: `${toPersianDigits(versionCount)} نسخه و ${toPersianDigits(batchCount)} بچ${
                methodCount > 0 ? ` و ${toPersianDigits(methodCount)} روش ری‌پروسس / مخلوطی` : ''
              }`,
            },
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
          <p className="text-slate-600 text-xs leading-6">
            وضعیت نسخه‌ها (لازم‌الاجرا و …) تغییر نمی‌کند و نسخه‌های چاپ‌شده دست نمی‌خورند. انتقال با امضای الکترونیکی و در سابقهٔ ممیزی ثبت می‌شود.
          </p>

          {targets.length === 0 ? (
            <div className="px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-6">
              روش ری‌پروسس / مخلوطی هم‌اکنون در خط محصول اصلی است و به خط دیگری منتقل نمی‌شود.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="move-line-target" required>
                  خط مقصد
                </FieldLabel>
                <select
                  id="move-line-target"
                  value={unitId}
                  disabled={!!baseLineId}
                  onChange={(e) => setUnitId(e.target.value as ProductionUnitId)}
                  className="field"
                >
                  {targets.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nameFa}
                    </option>
                  ))}
                </select>
                {baseLineId && <FieldHint>روش ری‌پروسس / مخلوطی فقط به خط محصول اصلی منتقل می‌شود.</FieldHint>}
              </div>

              <div className="space-y-1.5">
                <FieldLabel htmlFor="move-line-reason" required>
                  دلیل انتقال
                </FieldLabel>
                <textarea
                  id="move-line-reason"
                  required
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="field"
                />
              </div>
            </div>
          )}
        </div>

        <FormFooter
          missing={missing}
          hint={targets.length > 0 ? 'در گام بعد با امضای الکترونیکی ثبت می‌شود.' : undefined}
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!unitId || !reason.trim()} className="btn btn-sign">
            <PenLine className="w-4 h-4 btn-sign-icon" aria-hidden="true" />
            ادامه و امضا
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}
