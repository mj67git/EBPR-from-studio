import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Copy, FilePlus2, FileText, Files, Loader2, Trash2 } from 'lucide-react';
import type { BprProduct, ExtraForm } from '../types/bpr';
import { FORM_DEFINITIONS, resolveForms } from '../domain/recipe';
import { blankExtraForm } from '../domain/extraForm';
import { rowId } from '../domain/editorRows';
import { StepTableEditor } from './StepTableEditor';
import { Dialog } from './ui/Dialog';
import { toPersianDigits } from '../utils/pagination';
import type { DocxTable } from '../import/docxReader';

type Update = (updater: (prev: BprProduct) => BprProduct) => void;

/** Another record's extra forms, offered to copy from */
export interface ExtraFormSource {
  label: string;
  forms: ExtraForm[];
}

const withNewIds = (form: ExtraForm): ExtraForm => ({ ...structuredClone(form), id: rowId('xf') });

/**
 * The extra forms (فرم ضمیمه) of a draft: forms outside the standard ones (e.g. «چک لیست شستشوی
 * راکتورها»), each a table as laid out in Word printed after a chosen form. One form open at a
 * time: its name, place, form code, header rows and table; new forms are blank, taken from a
 * Word file's table, or copied from another record.
 */
export function ExtraFormsEditor({
  product,
  onChange,
  onStep,
  onDelete,
  focusFormId,
  loadSources,
}: {
  product: BprProduct;
  /** Typing: merged into one undo step */
  onChange: Update;
  /** A change of its own (add, move, copy) */
  onStep: Update;
  onDelete: (what: string, updater: (prev: BprProduct) => BprProduct) => void;
  /** The form to open, e.g. its page was clicked */
  focusFormId?: string;
  /** Other records' extra forms, to copy one */
  loadSources?: () => Promise<ExtraFormSource[]>;
}) {
  const forms = product.extraForms ?? [];
  const [openId, setOpenId] = useState<string | null>(focusFormId ?? forms[0]?.id ?? null);
  useEffect(() => {
    if (focusFormId) setOpenId(focusFormId);
  }, [focusFormId]);
  const [wordTables, setWordTables] = useState<Array<{ table: DocxTable; title: string; rows: number }> | null>(null);
  const [wordError, setWordError] = useState<string | null>(null);
  const [sources, setSources] = useState<ExtraFormSource[] | 'loading' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const places: Array<{ id: ExtraForm['after']; label: string }> = [
    ...resolveForms(product).map((id) => ({ id, label: `بعد از ${FORM_DEFINITIONS.find((f) => f.id === id)?.titleFa ?? id}` })),
    { id: 'END', label: 'آخر بچ‌رکورد' },
  ];
  const update = (id: string, patch: Partial<ExtraForm>) =>
    onChange((prev) => ({ ...prev, extraForms: (prev.extraForms ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  const add = (form: ExtraForm) => {
    onStep((prev) => ({ ...prev, extraForms: [...(prev.extraForms ?? []), form] }));
    setOpenId(form.id);
  };
  const move = (from: number, to: number) =>
    onStep((prev) => {
      const list = [...(prev.extraForms ?? [])];
      const [f] = list.splice(from, 1);
      list.splice(to, 0, f);
      return { ...prev, extraForms: list };
    });

  const readWord = async (file: File) => {
    setWordError(null);
    try {
      const [{ readDocx }, { extraFormCandidates }] = await Promise.all([import('../import/docxReader'), import('../import/bprWordImport')]);
      const found = extraFormCandidates(readDocx(new Uint8Array(await file.arrayBuffer())));
      if (found.length === 0) setWordError('در این فایل جدولی پیدا نشد.');
      setWordTables(found);
    } catch {
      setWordError('فایل خوانده نشد؛ فایل Word (docx) را انتخاب کنید.');
      setWordTables([]);
    }
  };
  const openSources = async () => {
    if (!loadSources) return;
    setSources('loading');
    try {
      setSources(await loadSources());
    } catch {
      setSources([]);
    }
  };

  return (
    <div className="space-y-3">
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-6 text-amber-900">
        فرم ضمیمه جدولی است که در قالب‌های استاندارد بچ‌رکورد نیست (مثل چک‌لیست شستشوی راکتورها). همان‌طور که در Word است چاپ می‌شود و دستی پر
        می‌شود.
      </p>

      {forms.length === 0 && <p className="text-sm text-slate-600">این بچ‌رکورد فرم ضمیمه ندارد.</p>}

      {forms.map((form, i) => {
        const open = openId === form.id;
        const place = places.find((p) => p.id === form.after)?.label ?? 'آخر بچ‌رکورد';
        return (
          <section key={form.id} data-row-id={form.id} className="rounded-lg border border-slate-200 bg-white">
            <div className={`flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-50 rounded-t-lg ${open ? 'border-b border-slate-200' : 'rounded-b-lg'}`}>
              <button
                type="button"
                onClick={() => setOpenId(open ? null : form.id)}
                aria-expanded={open}
                className="flex-1 min-w-0 flex items-center gap-2 text-start font-bold ui-caption cursor-pointer"
              >
                <ChevronDown className={`w-4 h-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? '' : 'rotate-90'}`} aria-hidden="true" />
                <span className="truncate">{form.titleFa || 'فرم ضمیمه بی‌نام'}</span>
              </button>
              <span className="chip chip-info">{place}</span>
              <span className="flex items-center gap-0.5">
                <button type="button" className="btn btn-ghost btn-icon h-7 w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`بردن «${form.titleFa}» به بالا`} title="بالا">
                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button type="button" className="btn btn-ghost btn-icon h-7 w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11" disabled={i === forms.length - 1} onClick={() => move(i, i + 1)} aria-label={`بردن «${form.titleFa}» به پایین`} title="پایین">
                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button type="button" className="btn btn-ghost btn-icon h-7 w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={() => add({ ...withNewIds(form), titleFa: `${form.titleFa} (کپی)` })} aria-label={`تکثیر «${form.titleFa}»`} title="تکثیر">
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon h-7 w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 hover:text-red-700"
                  onClick={() => onDelete(`فرم ضمیمهٔ «${form.titleFa}»`, (prev) => ({ ...prev, extraForms: (prev.extraForms ?? []).filter((f) => f.id !== form.id) }))}
                  aria-label={`حذف «${form.titleFa}»`}
                  title="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            </div>
            {open && (
              <div className="p-3 space-y-3 text-xs">
                <label className="grid gap-1 font-semibold text-slate-700">
                  عنوان فرم (در فهرست مطالب)
                  <input className="field h-9 font-normal" value={form.titleFa} onChange={(e) => update(form.id, { titleFa: e.target.value })} />
                </label>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="grid gap-1 font-semibold text-slate-700 sm:col-span-1">
                    جایگاه در بچ‌رکورد
                    <select className="field h-9 font-normal" value={form.after} onChange={(e) => update(form.id, { after: e.target.value as ExtraForm['after'] })}>
                      {places.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 font-semibold text-slate-700">
                    کد فرم (اختیاری)
                    <input className="field h-9 font-normal" dir="ltr" value={form.formCode ?? ''} placeholder="TEM-QA-SOP-…" onChange={(e) => update(form.id, { formCode: e.target.value || undefined })} />
                  </label>
                  <label className="grid gap-1 font-semibold text-slate-700">
                    ردیف‌های سر جدول
                    <input
                      type="number"
                      min={0}
                      max={10}
                      className="field h-9 font-normal"
                      value={form.headerRows ?? 0}
                      onChange={(e) => update(form.id, { headerRows: Math.max(0, Math.min(10, Number(e.target.value) || 0)) || undefined })}
                      aria-describedby={`${form.id}-header-hint`}
                    />
                  </label>
                </div>
                <p id={`${form.id}-header-hint`} className="text-slate-600">
                  ردیف‌های سر جدول (عنوان و سرستون‌ها) در هر صفحهٔ فرمِ بلند دوباره چاپ می‌شوند.
                </p>
                <StepTableEditor
                  plain
                  chart={{ title: form.titleFa, notesBefore: [], columns: [], rows: Math.max(1, form.grid.rows.length - 1), notesAfter: [], grid: form.grid }}
                  onChange={(chart) => chart.grid && update(form.id, { grid: chart.grid })}
                />
              </div>
            )}
          </section>
        );
      })}

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm btn-primary" onClick={() => add(blankExtraForm(rowId('xf')))}>
          <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
          فرم ضمیمهٔ تازه
        </button>
        <button type="button" className="btn btn-sm btn-secondary" onClick={() => fileRef.current?.click()}>
          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
          ورود یک جدول از فایل Word
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".docx"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void readWord(file);
          }}
        />
        {loadSources && (
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void openSources()}>
            <Files className="w-3.5 h-3.5" aria-hidden="true" />
            کپی از MBR دیگر
          </button>
        )}
      </div>

      {wordTables && (
        <Dialog title="کدام جدول فایل فرم ضمیمه شود؟" icon={FileText} onClose={() => setWordTables(null)} width="max-w-lg">
          <div className="p-4 space-y-2 text-sm">
            {wordError && <p className="text-red-700">{wordError}</p>}
            <ul className="divide-y divide-slate-100 max-h-[60vh] overflow-y-auto">
              {wordTables.map((t, i) => (
                <li key={i} className="flex items-center gap-2 py-2">
                  <span className="flex-1 min-w-0">
                    <span className="block truncate font-semibold">{t.title || 'جدول بی‌عنوان'}</span>
                    <span className="text-xs text-slate-600">
                      جدول {toPersianDigits(i + 1)}، {toPersianDigits(t.rows)} ردیف
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={async () => {
                      const { extraFormOfTable } = await import('../import/bprWordImport');
                      add({ ...extraFormOfTable(t.table, t.title, 'END'), id: rowId('xf') });
                      setWordTables(null);
                    }}
                  >
                    افزودن
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Dialog>
      )}

      {sources && (
        <Dialog title="کپی فرم ضمیمه از MBR دیگر" icon={Files} onClose={() => setSources(null)} width="max-w-lg">
          <div className="p-4 text-sm">
            {sources === 'loading' ? (
              <p className="flex items-center gap-2 text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> در حال دریافت…
              </p>
            ) : sources.length === 0 ? (
              <p className="text-slate-600">هیچ MBR دیگری فرم ضمیمه ندارد.</p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[60vh] overflow-y-auto">
                {sources.flatMap((s) =>
                  s.forms.map((f) => (
                    <li key={`${s.label}-${f.id}`} className="flex items-center gap-2 py-2">
                      <span className="flex-1 min-w-0">
                        <span className="block truncate font-semibold">{f.titleFa}</span>
                        <span className="text-xs text-slate-600">{s.label}</span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => {
                          add(withNewIds(f));
                          setSources(null);
                        }}
                      >
                        کپی
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
