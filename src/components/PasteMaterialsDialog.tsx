import React, { useMemo, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { materialsFromRows, parseTabular } from '../domain/pasteRows';
import { rowId } from '../domain/editorRows';
import type { BomItem } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { Dialog } from './ui/Dialog';
import { FormFooter } from './ui/FormLayout';

/**
 * Materials copied from Excel, several rows at once: the columns code · name · unit · standard
 * amount, shown before they are added at the end of the list. A row that cannot be added says why
 * and is left out.
 */
export function PasteMaterialsDialog({ onAdd, onClose }: { onAdd: (items: BomItem[]) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const rows = useMemo(() => materialsFromRows(parseTabular(text), () => rowId('bom')), [text]);
  const ready = rows.filter((r) => !r.problem);
  return (
    <Dialog
      title="چسباندن مواد اولیه از Excel"
      icon={ClipboardPaste}
      onClose={onClose}
      width="max-w-3xl"
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready.length) return;
          onAdd(ready.map((r) => r.item));
          onClose();
        }}
        className="min-h-0 flex-1 flex flex-col text-sm leading-6"
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-3">
          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">
              ستون‌ها را در Excel به این ترتیب کپی کنید: کد کالا، نام ماده، واحد، مقدار استاندارد؛ سپس اینجا بچسبانید (Ctrl+V)
            </span>
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              dir="ltr"
              rows={5}
              className="field font-mono-num text-xs"
              placeholder={'1111810100\tآمونیاک\tکیلوگرم\t100'}
            />
          </label>
          {rows.length > 0 && (
            <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
              <table className="table-ui text-xs">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th scope="col" className="text-start">کد کالا</th>
                    <th scope="col" className="text-start">نام ماده</th>
                    <th scope="col" className="text-start">واحد</th>
                    <th scope="col" className="text-start">مقدار</th>
                    <th scope="col" className="text-start">
                      <span className="sr-only">وضعیت</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ item, problem }) => (
                    <tr key={item.id}>
                      <td className="font-mono-num">{item.materialCode}</td>
                      <td>{item.materialName}</td>
                      <td>{item.unit}</td>
                      <td className="font-mono-num">{item.standardAmount || '—'}</td>
                      <td>
                        {problem ? <span className="chip chip-danger">{problem}</span> : <span className="chip chip-success">افزوده می‌شود</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <FormFooter missing={!ready.length ? ['حداقل یک ردیف معتبر'] : undefined}>
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!ready.length} className="btn btn-primary">
            افزودن {toPersianDigits(ready.length)} ردیف به انتهای فهرست
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}
