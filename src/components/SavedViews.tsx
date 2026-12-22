import { Bookmark, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { savedViewKeys, type SavedView, type ViewScreen } from '../domain/savedViews';
import type { ReportParams, ReportParamsPatch } from '../domain/reportParams';
import { useVisibleUnits } from '../hooks/useVisibleUnits';
import { Dialog } from './ui/Dialog';

type Editor = { kind: 'create' } | { kind: 'rename' | 'delete'; view: SavedView };

export function SavedViews({ screen, params, search, onParams, onSearch, onRefresh }: {
  screen: ViewScreen; params: ReportParams; search: string;
  onParams: (patch: ReportParamsPatch) => void; onSearch: (search: string) => void; onRefresh: () => void;
}) {
  const path = '/saved-views/' + screen;
  const units = useVisibleUnits();
  const [views, setViews] = useState<SavedView[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError('');
    api<SavedView[]>('GET', path).then(items => { if (current) setViews(items); })
      .catch(err => { if (current) setLoadError(err.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [path, reload]);
  function edit(next: Editor) {
    setName(next.kind === 'create' ? '' : next.view.name);
    setError('');
    setEditor(next);
  }
  async function submit() {
    if (!editor || busy) return;
    if (editor.kind !== 'delete' && !name.trim()) {
      setError('نام نما را وارد کنید.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (editor.kind === 'delete') {
        await api('DELETE', path + '/' + editor.view.id);
        setViews(items => items.filter(item => item.id !== editor.view.id));
      } else {
        const saved = editor.kind === 'create'
          ? await api<SavedView>('POST', path, { name: name.trim(), search, params: Object.fromEntries(savedViewKeys[screen].filter(key => params[key]).map(key => [key, params[key]])) })
          : await api<SavedView>('PATCH', path + '/' + editor.view.id, { name: name.trim() });
        setViews(items => [...items.filter(item => item.id !== saved.id), saved].sort((a,b) => a.name.localeCompare(b.name, 'fa')));
      }
      setEditor(null);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? 'این نام قبلاً برای یک نما انتخاب شده است.' : err instanceof Error ? err.message : 'ذخیرهٔ تغییرات ممکن نشد.');
    } finally { setBusy(false); }
  }
  const visible = views.filter(view => !view.params.line || units.some(unit => unit.id === view.params.line));
  return <section className={`${visible.length === 0 && !loadError ? 'px-1 py-0.5' : 'card p-3'} space-y-2`} aria-label="نماهای شخصی">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
        <Bookmark className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
        نماهای من
        {visible.length === 0 && !loading && !loadError && <span className="font-normal text-slate-600">· فیلتر فعلی را برای دسترسی سریع ذخیره کنید</span>}
      </h2>
      <button type="button" className="btn btn-sm btn-secondary pointer-coarse:min-h-11" disabled={loading || !!loadError} onClick={() => edit({ kind: 'create' })}>ذخیرهٔ نمای فعلی</button>
    </div>
    {loadError && (
      <p role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-800">
        <span>{loadError}</span>
        <button type="button" className="btn btn-sm btn-ghost text-red-800 hover:bg-red-100 pointer-coarse:min-h-11" onClick={() => setReload(n => n + 1)}>تلاش مجدد</button>
      </p>
    )}
    {visible.length > 0 && <ul className="flex flex-wrap gap-2">{visible.map(view =>
      <li key={view.id} className="inline-flex min-w-0 max-w-full items-center rounded-lg border border-slate-200 bg-slate-50/70 ps-1 pe-0.5">
        <button type="button" className="btn btn-sm btn-ghost break-all text-slate-800 pointer-coarse:min-h-11" onClick={() => {
          onParams(Object.fromEntries(savedViewKeys[screen].map(key => [key, view.params[key] ?? null])));
          onSearch(view.search);
          onRefresh();
        }}>{view.name}</button>
        <button type="button" title={'تغییر نام ' + view.name} aria-label={'تغییر نام ' + view.name} className="btn btn-sm btn-ghost btn-icon h-7 w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-slate-600" onClick={() => edit({ kind: 'rename', view })}>
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button type="button" title={'حذف ' + view.name} aria-label={'حذف ' + view.name} className="btn btn-sm btn-ghost btn-icon h-7 w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-red-700 hover:bg-red-50" onClick={() => edit({ kind: 'delete', view })}>
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </li>)}</ul>}
    {editor && <Dialog title={editor.kind === 'create' ? 'ذخیرهٔ نمای فعلی' : editor.kind === 'rename' ? 'تغییر نام نما' : 'حذف نما'} onClose={() => { if (!busy) setEditor(null); }}>
      <form className="p-4 space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
        {editor.kind === 'delete' ? <p className="text-sm text-slate-700">نمای «{editor.view.name}» حذف شود؟</p> :
          <label className="block text-sm font-medium text-slate-700">
            نام نما
            <input autoFocus required maxLength={100} value={name} onChange={e => { setName(e.target.value); if (error) setError(''); }} aria-invalid={!!error} className="field w-full mt-1.5" />
          </label>}
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="flex items-center gap-2 pt-1">
          <button disabled={busy || (editor.kind !== 'delete' && !name.trim())} className={`btn ${editor.kind === 'delete' ? 'btn-danger' : 'btn-primary'} pointer-coarse:min-h-11`}>
            {editor.kind === 'delete' ? 'حذف نما' : 'ذخیره'}
          </button>
          <button type="button" disabled={busy} className="btn btn-ghost pointer-coarse:min-h-11" onClick={() => setEditor(null)}>انصراف</button>
        </div>
      </form>
    </Dialog>}
  </section>;
}
