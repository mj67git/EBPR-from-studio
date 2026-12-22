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
    setBusy(true);
    setError('');
    try {
      if (editor.kind === 'delete') {
        await api('DELETE', path + '/' + editor.view.id);
        setViews(items => items.filter(item => item.id !== editor.view.id));
      } else {
        const saved = editor.kind === 'create'
          ? await api<SavedView>('POST', path, { name, search, params: Object.fromEntries(savedViewKeys[screen].filter(key => params[key]).map(key => [key, params[key]])) })
          : await api<SavedView>('PATCH', path + '/' + editor.view.id, { name });
        setViews(items => [...items.filter(item => item.id !== saved.id), saved].sort((a,b) => a.name.localeCompare(b.name, 'fa')));
      }
      setEditor(null);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? 'این نام قبلاً برای یک نما انتخاب شده است.' : err instanceof Error ? err.message : 'ذخیرهٔ تغییرات ممکن نشد.');
    } finally { setBusy(false); }
  }
  const visible = views.filter(view => !view.params.line || units.some(unit => unit.id === view.params.line));
  return <section className="card p-3 space-y-2" aria-label="نماهای شخصی">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">نماهای من</h2>
      <button type="button" className="btn btn-sm btn-secondary" disabled={loading || !!loadError} onClick={() => edit({ kind: 'create' })}>ذخیرهٔ نمای فعلی</button>
    </div>
    {loadError && <p role="alert">{loadError} <button type="button" className="btn btn-sm btn-ghost" onClick={() => setReload(n => n + 1)}>تلاش مجدد</button></p>}
    {visible.length > 0 && <ul className="flex flex-wrap gap-2">{visible.map(view =>
      <li key={view.id} className="flex min-w-0 max-w-full flex-wrap items-center rounded-lg border px-1">
        <button type="button" className="btn btn-sm btn-ghost break-all" onClick={() => {
          onParams(Object.fromEntries(savedViewKeys[screen].map(key => [key, view.params[key] ?? null])));
          onSearch(view.search);
          onRefresh();
        }}>{view.name}</button>
        <button type="button" aria-label={'تغییر نام ' + view.name} className="btn btn-sm btn-ghost" onClick={() => edit({ kind: 'rename', view })}>تغییر نام</button>
        <button type="button" aria-label={'حذف ' + view.name} className="btn btn-sm btn-ghost" onClick={() => edit({ kind: 'delete', view })}>حذف</button>
      </li>)}</ul>}
    {editor && <Dialog title={editor.kind === 'create' ? 'ذخیرهٔ نمای فعلی' : editor.kind === 'rename' ? 'تغییر نام نما' : 'حذف نما'} onClose={() => { if (!busy) setEditor(null); }}>
      <form className="p-4 space-y-3" onSubmit={e => { e.preventDefault(); void submit(); }}>
        {editor.kind === 'delete' ? <p>نمای «{editor.view.name}» حذف شود؟</p> :
          <label className="block">نام نما<input autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} className="field w-full mt-1" /></label>}
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2"><button disabled={busy || (editor.kind !== 'delete' && !name.trim())} className="btn btn-primary">{editor.kind === 'delete' ? 'حذف نما' : 'ذخیره'}</button>
          <button type="button" disabled={busy} className="btn btn-ghost" onClick={() => setEditor(null)}>انصراف</button></div>
      </form>
    </Dialog>}
  </section>;
}
