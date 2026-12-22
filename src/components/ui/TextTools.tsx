import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Subscript, Superscript } from 'lucide-react';
import { toPersianDigits } from '../../utils/pagination';
import { wholeMarkup } from '../../utils/richText';
import { wrapDirection } from './DirectionInput';

/**
 * One text toolbar for a whole editor, as in a word processor: subscript, superscript, the
 * direction of a run of text and common symbols, applied to the field the caret is in. A field
 * offers itself with `useTextTarget`; any other field the caret enters (an amount, a date) turns
 * the toolbar off and says why.
 */

/** What a field takes: `rich` sub- and superscript, direction and symbols; `dir` direction and symbols */
export type TextKind = 'rich' | 'dir';

type Edit = (value: string, start: number, end: number) => { text: string; from: number; to: number };

interface Target {
  label: string;
  kind?: TextKind;
  apply?: (edit: Edit) => void;
}

const TextToolsContext = createContext<((target: Target) => void) | null>(null);

/** Symbols written in batch records, inserted at the caret */
const SYMBOLS: Array<[string, string]> = [
  ['°', 'درجه'],
  ['°C', 'درجهٔ سانتی‌گراد'],
  ['±', 'مثبت و منفی'],
  ['µ', 'میکرو'],
  ['≤', 'کوچک‌تر یا مساوی'],
  ['≥', 'بزرگ‌تر یا مساوی'],
  ['×', 'ضرب'],
  ['→', 'پیکان'],
  ['‰', 'در هزار'],
  ['½', 'یک‌دوم'],
  ['□', 'چک‌باکس'],
];

const wrap =
  (mark: '_' | '^'): Edit =>
  (value, start0, end0) => {
    const [start, end] = start0 === end0 ? [start0, end0] : wholeMarkup(value, start0, end0);
    return {
      text: `${value.slice(0, start)}${mark}{${value.slice(start, end)}}${value.slice(end)}`,
      from: start + mark.length + 1,
      to: end + mark.length + 1,
    };
  };

const insert =
  (symbol: string): Edit =>
  (value, start, end) => ({ text: `${value.slice(0, start)}${symbol}${value.slice(end)}`, from: start + symbol.length, to: start + symbol.length });

/**
 * A field that takes the toolbar's tools. Returns the focus handler to put on the input; the
 * edit replaces the field's value and keeps the edited text selected.
 */
export function useTextTarget<T extends HTMLInputElement | HTMLTextAreaElement>(
  ref: React.RefObject<T | null>,
  value: string,
  onChange: (next: string) => void,
  label: string,
  kind: TextKind = 'rich'
) {
  const offer = useContext(TextToolsContext);
  // The latest value and setter, read when a tool is used after more typing
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  return useCallback(() => {
    offer?.({
      label,
      kind,
      apply: (edit) => {
        const el = ref.current;
        if (!el) return;
        const r = edit(latest.current.value, el.selectionStart ?? 0, el.selectionEnd ?? 0);
        latest.current.onChange(r.text);
        requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(r.from, r.to);
        });
      },
    });
  }, [offer, ref, label, kind]);
}

interface TargetStore {
  get: () => Target | null;
  set: (next: Target | null) => void;
  subscribe: (fn: () => void) => () => void;
}

function createTargetStore(): TargetStore {
  let current: Target | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (next) => {
      if (current === next) return;
      current = next;
      listeners.forEach((fn) => fn());
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

const TextToolbar = React.memo(function TextToolbar({
  store,
  wrapRef,
  toolbarClassName,
  compactUntilTextFocus,
}: {
  store: TargetStore;
  wrapRef: React.RefObject<HTMLDivElement | null>;
  toolbarClassName: string;
  compactUntilTextFocus: boolean;
}) {
  const target = React.useSyncExternalStore(store.subscribe, store.get, store.get);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // The toolbar's height, as --text-tools-h, so a table header can stick just under a sticky toolbar
  useEffect(() => {
    const bar = toolbarRef.current;
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => wrapRef.current?.style.setProperty('--text-tools-h', `${bar.offsetHeight}px`));
    ro.observe(bar);
    return () => ro.disconnect();
  }, [wrapRef]);

  const kind = target?.kind;
  const name = toPersianDigits(target?.label ?? '');
  const off = !target ? 'ابتدا در یک خانهٔ متن کلیک کنید' : !kind ? `«${name}» متن قالب‌دار نمی‌گیرد` : undefined;
  const scriptsOff = off ?? (kind === 'rich' ? undefined : `«${name}» زیرنویس و بالانویس نمی‌گیرد`);
  const use = (edit: Edit) => target?.apply?.(edit);
  const button = (props: { title: string; off?: string; onClick: () => void; children: React.ReactNode; ariaLabel?: string; ltr?: boolean; key?: string }) => (
    <button
      key={props.key}
      type="button"
      // The field keeps the caret and its selection
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.off ? undefined : props.onClick}
      aria-disabled={props.off ? true : undefined}
      aria-label={props.ariaLabel}
      title={props.off ?? props.title}
      dir={props.ltr ? 'ltr' : undefined}
      className={`inline-flex items-center justify-center gap-1 h-7 min-w-7 px-1.5 rounded-md text-xs ${
        props.off ? 'text-slate-500 opacity-70 cursor-not-allowed' : 'text-slate-800 hover:bg-slate-100'
      }`}
    >
      {props.children}
    </button>
  );

  return (
    <div
      ref={toolbarRef}
      data-text-toolbar
      role="toolbar"
      aria-label="ابزار متن"
      className={`flex flex-wrap items-center gap-x-1 gap-y-1 rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-sm ${toolbarClassName} ${compactUntilTextFocus && !kind ? 'max-xl:hidden' : ''}`}
    >
      <span className="ui-caption text-slate-600">متن</span>
      {button({ title: 'زیرنویس: متن انتخاب‌شده پایین‌تر و کوچک‌تر چاپ شود (مثلاً H₂O)', off: scriptsOff, onClick: () => use(wrap('_')), children: <><Subscript className="w-3.5 h-3.5" aria-hidden="true" />زیرنویس</> })}
      {button({ title: 'بالانویس: متن انتخاب‌شده بالاتر و کوچک‌تر چاپ شود (مثلاً m³)', off: scriptsOff, onClick: () => use(wrap('^')), children: <><Superscript className="w-3.5 h-3.5" aria-hidden="true" />بالانویس</> })}
      <span className="w-px self-stretch bg-slate-200 mx-1" />
      <span className="ui-caption text-slate-600">جهت</span>
      {button({
        title: 'چپ‌به‌راست: متن انتخاب‌شده (یا همهٔ متن) از چپ به راست نشان داده و چاپ شود، مثلاً ۶۰°C یا ۴۰kg با عدد در چپ؛ دوباره زدن برمی‌گرداند',
        off,
        onClick: () => use((v, s, e) => wrapDirection(v, s, e, 'ltr')),
        children: <><span className="font-mono-num font-bold ui-caption">LTR</span>چپ‌به‌راست</>,
      })}
      {button({
        title: 'راست‌به‌چپ: متن انتخاب‌شده (یا همهٔ متن) از راست به چپ نشان داده و چاپ شود؛ دوباره زدن برمی‌گرداند',
        off,
        onClick: () => use((v, s, e) => wrapDirection(v, s, e, 'rtl')),
        children: <><span className="font-mono-num font-bold ui-caption">RTL</span>راست‌به‌چپ</>,
      })}
      <span className="w-px self-stretch bg-slate-200 mx-1" />
      <span className="ui-caption text-slate-600">نماد</span>
      {SYMBOLS.map(([symbol, name]) =>
        button({ key: symbol, title: `درج ${symbol} (${name}) در جای مکان‌نما`, ariaLabel: `درج ${symbol} (${name})`, off, ltr: true, onClick: () => use(insert(symbol)), children: symbol === '□' ? <span className="bpr-box" aria-hidden="true" /> : <span className="text-sm leading-none">{symbol}</span> })
      )}
      <span className="ms-auto ui-caption text-slate-600 truncate max-w-64" aria-live="polite">
        {target?.kind ? (
          <>
            ویرایش در: <b className="text-brand-900">{toPersianDigits(target.label)}</b>
          </>
        ) : (
          off
        )}
      </span>
    </div>
  );
});

/**
 * Holds the editor's fields and the toolbar. `toolbarClassName` places the toolbar (sticky
 * under the page header); the fields go in `children`. Focus target updates stay isolated inside
 * `TextToolbar` so clicking between fields never re-renders the editor body.
 */
export function TextToolsProvider({
  children,
  toolbarClassName = '',
  compactUntilTextFocus = false,
}: {
  children: React.ReactNode;
  toolbarClassName?: string;
  compactUntilTextFocus?: boolean;
}) {
  const storeRef = useRef<TargetStore | null>(null);
  if (!storeRef.current) storeRef.current = createTargetStore();
  const store = storeRef.current;
  const wrapRef = useRef<HTMLDivElement>(null);
  const offered = useRef(false);
  const offer = useCallback((t: Target) => {
    offered.current = true;
    store.set(t);
  }, [store]);
  // A field that does not offer itself (an amount, a date, a choice) turns the toolbar off; the
  // field's own handler runs first, so a field that did offer itself keeps it on
  const onFocusCapture = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    if (el.closest('[data-text-toolbar]') || !el.matches('input, textarea, select')) return;
    offered.current = false;
    queueMicrotask(() => {
      if (offered.current) return;
      const name = el.getAttribute('aria-label') || (el as HTMLInputElement).placeholder || 'این خانه';
      store.set({ label: name });
    });
  }, [store]);
  const onBlur = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
    if (compactUntilTextFocus && !e.currentTarget.contains(e.relatedTarget)) store.set(null);
  }, [compactUntilTextFocus, store]);

  return (
    <TextToolsContext.Provider value={offer}>
      <div ref={wrapRef} onFocusCapture={onFocusCapture} onBlur={onBlur}>
        <TextToolbar
          store={store}
          wrapRef={wrapRef}
          toolbarClassName={toolbarClassName}
          compactUntilTextFocus={compactUntilTextFocus}
        />
        {children}
      </div>
    </TextToolsContext.Provider>
  );
}
