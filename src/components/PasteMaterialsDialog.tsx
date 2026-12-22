import React, { useMemo, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { materialsFromRows, parseTabular } from '../domain/pasteRows';
import { rowId } from '../domain/editorRows';
import type { BomItem } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { Dialog } from './ui/Dialog';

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
    <Dialog title="چسباندن مواد اولیه از Excel" icon={ClipboardPaste} onClose={onClose} width="max-w-3xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready.length) return;
          onAdd(ready.map((r) => r.item));
          onClose();
        }}
        className="p-5 space-y-3 text-sm leading-6"
      >
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">
            ستون‌ها را در Excel به این ترتیب کپی کنید: کد کالا · نام ماده · واحد · مقدار استاندارد؛ سپس اینجا بچسبانید (Ctrl+V)
          </span>
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            dir="ltr"
            rows={5}
            className="field h-28 py-1 font-mono-num text-xs"
            placeholder={'1111810100\tآمونیاک\tکیلوگرم\t100'}
          />
        </label>
        {rows.length > 0 && (
          <div className="max-h-64 overflow-y-auto rounded border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="px-2 py-1.5 text-right">کد کالا</th>
                  <th className="px-2 py-1.5 text-right">نام ماده</th>
                  <th className="px-2 py-1.5 text-right">واحد</th>
                  <th className="px-2 py-1.5 text-right">مقدار</th>
                  <th className="px-2 py-1.5 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(({ item, problem }) => (
                  <tr key={item.id}>
                    <td className="px-2 py-1.5 font-mono-num">{item.materialCode}</td>
                    <td className="px-2 py-1.5">{item.materialName}</td>
                    <td className="px-2 py-1.5">{item.unit}</td>
                    <td className="px-2 py-1.5 font-mono-num">{item.standardAmount || '—'}</td>
                    <td className="px-2 py-1.5">
                      {problem ? <span className="chip chip-danger">{problem}</span> : <span className="chip chip-success">افزوده می‌شود</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!ready.length} className="btn btn-primary">
            افزودن {toPersianDigits(ready.length)} ردیف به انتهای فهرست
          </button>
        </div>
      </form>
    </Dialog>
  );
}
