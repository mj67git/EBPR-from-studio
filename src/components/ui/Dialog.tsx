import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, PenLine, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { ApiError } from '../../api/client';
import { ErrorNotice } from './ErrorNotice';
import { FieldLabel, FormFooter } from './FormLayout';

/** Asked before leaving or removing a Word import whose edits are not saved as a draft */
export const IMPORT_DISCARD_MESSAGE = 'ویرایش‌های فایل Word هنوز به‌صورت پیش‌نویس ذخیره نشده‌اند و از بین می‌روند. ادامه می‌دهید؟';

const DEFAULT_DISCARD_MESSAGE = 'تغییرات ذخیره‌نشدهٔ این فرم از بین می‌رود. بسته شود؟';

interface PendingConfirm {
  message: string;
  confirmLabel: string;
  resolve: (accepted: boolean) => void;
}

let pendingConfirm: PendingConfirm | null = null;
const confirmListeners = new Set<() => void>();
const notifyConfirm = () => confirmListeners.forEach((fn) => fn());

/** Opens an in-app confirmation modal when there are unsaved changes; resolves true when discarding is allowed */
export function requestDiscardConfirm(
  dirty: boolean,
  message = DEFAULT_DISCARD_MESSAGE,
  confirmLabel = 'بستن بدون ذخیره'
): Promise<boolean> {
  if (!dirty) return Promise.resolve(true);
  if (typeof window === 'undefined') return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    // If a confirmation is already visible, dismiss the previous promise safely as cancelled
    if (pendingConfirm) pendingConfirm.resolve(false);
    pendingConfirm = { message, confirmLabel, resolve };
    notifyConfirm();
  });
}

/** Convenience wrapper for button handlers that run an action only after confirming unsaved-change discard */
export function confirmDiscardThen(
  dirty: boolean,
  onConfirm: () => void,
  message = DEFAULT_DISCARD_MESSAGE,
  confirmLabel = 'بستن بدون ذخیره'
): void {
  if (!dirty) {
    onConfirm();
    return;
  }
  void requestDiscardConfirm(true, message, confirmLabel).then((accepted) => {
    if (accepted) onConfirm();
  });
}

/** Mounted once at the app root (alongside Toaster) to render non-blocking discard confirmations */
export function ConfirmHost() {
  const [current, setCurrent] = useState<PendingConfirm | null>(pendingConfirm);
  useEffect(() => {
    const sync = () => setCurrent(pendingConfirm);
    confirmListeners.add(sync);
    return () => {
      confirmListeners.delete(sync);
    };
  }, []);

  if (!current) return null;

  const finish = (accepted: boolean) => {
    if (pendingConfirm !== current) return;
    pendingConfirm = null;
    notifyConfirm();
    current.resolve(accepted);
  };

  return (
    <Dialog
      title="تأیید بستن فرم"
      onClose={() => finish(false)}
      width="max-w-sm"
      bodyClassName="min-h-0 flex flex-col"
    >
      <div className="p-5 text-sm text-slate-700 leading-relaxed">{current.message}</div>
      <FormFooter>
        <button type="button" autoFocus onClick={() => finish(false)} className="btn btn-secondary">
          ادامهٔ ویرایش
        </button>
        <button type="button" onClick={() => finish(true)} className="btn btn-danger">
          {current.confirmLabel}
        </button>
      </FormFooter>
    </Dialog>
  );
}

/**
 * Plays the closing of a dialog that has just been removed. Dialogs close by their parent dropping
 * them (after a save, a cancel, Escape …), so the closing is played on a copy of the last frame:
 * it fades and settles for a moment above the page and is then removed. The copy is inert and
 * hidden from assistive technology; users who ask for less motion get none.
 */
function useCloseAnimation(rootRef: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const node = rootRef.current;
    const openedAt = performance.now();
    return () => {
      // The development double mount closes a dialog the user never saw
      if (!node || performance.now() - openedAt < 150) return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const scrolled = [...node.querySelectorAll<HTMLElement>('*')].filter((el) => el.scrollTop > 0).map((el) => [el, el.scrollTop] as const);
      const ghost = node.cloneNode(true) as HTMLElement;
      ghost.removeAttribute('role');
      ghost.removeAttribute('aria-modal');
      ghost.removeAttribute('aria-labelledby');
      ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      ghost.setAttribute('aria-hidden', 'true');
      ghost.inert = true;
      ghost.style.pointerEvents = 'none';
      // First in the page: a dialog opened in its place (e.g. the signature step) stays on top
      document.body.prepend(ghost);
      // The copy starts at the top of every scrolled area: put them back where the user was
      const all = [...node.querySelectorAll<HTMLElement>('*')];
      const copies = [...ghost.querySelectorAll<HTMLElement>('*')];
      for (const [el, top] of scrolled) {
        const copy = copies[all.indexOf(el)];
        if (copy) copy.scrollTop = top;
      }
      const remove = () => ghost.remove();
      const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-in', fill: 'forwards' });
      (ghost.firstElementChild as HTMLElement | null)?.animate(
        [{ transform: 'scale(1) translateY(0)' }, { transform: 'scale(0.97) translateY(6px)' }],
        { duration: 140, easing: 'ease-in', fill: 'forwards' }
      );
      fade.onfinish = remove;
      window.setTimeout(remove, 400);
    };
  }, [rootRef]);
}

/** What Tab can stop on inside a dialog */
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** The dialog on top: the last open one in the page */
const isTopDialog = (node: HTMLElement | null) => {
  const open = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  return !!node && open[open.length - 1] === node;
};

/**
 * Keyboard focus of a modal: it moves into the dialog when it opens (a field that asked for it
 * with autoFocus keeps it; otherwise the panel itself, so a phone does not open its keyboard),
 * Tab and Shift+Tab go round inside the dialog on top, and on closing it returns to what had it
 * before (the button or row that opened the dialog), if that is still on the page.
 */
export function useFocusInside(rootRef: React.RefObject<HTMLDivElement | null>, panelRef: React.RefObject<HTMLDivElement | null>) {
  // Read while rendering, before a field of the dialog takes the focus with autoFocus
  const [opener] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => {
    const root = rootRef.current;
    if (root && !root.contains(document.activeElement)) panelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !isTopDialog(rootRef.current)) return;
      const stops = [...(panelRef.current?.querySelectorAll<HTMLElement>(TABBABLE) ?? [])].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!stops.length) return e.preventDefault();
      const first = stops[0];
      const last = stops[stops.length - 1];
      const active = document.activeElement;
      const inside = !!rootRef.current?.contains(active);
      if (e.shiftKey && (!inside || active === first || active === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // Only when nothing else took the focus meanwhile (another dialog opened in its place)
      const active = document.activeElement;
      if (opener?.isConnected && (!active || active === document.body || root?.contains(active))) opener.focus({ preventScroll: true });
    };
  }, [rootRef, panelRef, opener]);
}

/**
 * Modal shell: title bar with close button, body, Escape closes. The panel never grows past the
 * screen: the title stays on top and the body scrolls (date pickers open in a portal, so they are
 * not cut off). A form with unsaved changes (`dirty`) asks before Escape or the close button
 * throw them away. Opening and closing are animated (see `useCloseAnimation`). When a dialog
 * opens over another (a signature over a form), Escape closes only the one on top. The keyboard
 * focus stays inside (see `useFocusInside`).
 */
export function Dialog({
  title,
  icon: Icon,
  subtitle,
  onClose,
  children,
  width = 'max-w-md',
  bodyClassName = 'min-h-0 overflow-y-auto',
  dirty = false,
  closeOnBackdrop = false,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  /** A line under the title, e.g. what the dialog changes */
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  /** Width classes of the panel (and a fixed height, for a viewer) */
  width?: string;
  /** Classes of the body under the title; a viewer that fills the panel passes `flex-1 min-h-0` */
  bodyClassName?: string;
  dirty?: boolean;
  closeOnBackdrop?: boolean;
}) {
  const close = () => {
    if (!dirty) {
      onClose();
      return;
    }
    void requestDiscardConfirm(true).then((accepted) => {
      if (accepted) onClose();
    });
  };
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  useCloseAnimation(rootRef);
  useFocusInside(rootRef, panelRef);
  const closeRef = React.useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Only the dialog on top answers
      if (!isTopDialog(rootRef.current)) return;
      closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <motion.div
      ref={rootRef}
      className="no-print fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={closeOnBackdrop ? (e) => e.target === e.currentTarget && close() : undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.18 } }}
    >
      <motion.div
        ref={panelRef}
        tabIndex={-1}
        className={`outline-none bg-white rounded-xl ${width} w-full shadow-xl border border-slate-200 flex flex-col max-h-[calc(100dvh-2rem)]`}
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.26, ease: [0.16, 1, 0.3, 1] } }}
      >
        <div className="shrink-0 px-5 py-3.5 border-b border-slate-200/80 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="section-title flex items-center gap-2.5">
              {Icon && (
                <span className="grid place-items-center w-8 h-8 rounded-full bg-brand-50 shrink-0" aria-hidden="true">
                  <Icon className="w-4 h-4 text-brand-800" />
                </span>
              )}
              <span className="min-w-0">{title}</span>
            </h2>
            {subtitle && <p className="text-xs text-slate-600 mt-1 leading-relaxed">{subtitle}</p>}
          </div>
          <button type="button" onClick={close} className="btn btn-ghost btn-icon h-8 w-8 shrink-0" aria-label="بستن">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className={bodyClassName}>{children}</div>
      </motion.div>
    </motion.div>
  );
}

/** Asks for a required reason before an action (new version, return to draft, ...) */
export function ReasonDialog({
  title,
  icon,
  description,
  label,
  placeholder,
  confirmLabel,
  danger = false,
  multiline = false,
  signs = false,
  onConfirm,
  onClose,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  description?: string;
  label: string;
  placeholder?: string;
  confirmLabel: string;
  /** Destructive action: red confirm button */
  danger?: boolean;
  /** A reason of several sentences (a closing summary): a text area instead of one line */
  multiline?: boolean;
  /** The next step is an electronic signature: the confirm button carries the pen */
  signs?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'خطا در انجام عملیات.');
    } finally {
      setBusy(false);
    }
  };

  const missing = reason.trim() ? [] : [label];

  return (
    <Dialog
      title={title}
      icon={icon}
      onClose={onClose}
      bodyClassName="min-h-0 flex-1 flex flex-col"
      dirty={!!reason.trim() && !busy}
    >
      <form onSubmit={submit} className="min-h-0 flex-1 flex flex-col text-sm">
        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-3">
          {description && <p className="text-slate-600 leading-relaxed">{description}</p>}
          <label className="block space-y-1.5">
            <FieldLabel required>{label}</FieldLabel>
            {multiline ? (
              <textarea autoFocus rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} className="field" />
            ) : (
              <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} className="field" />
            )}
          </label>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <FormFooter missing={missing} hint={signs ? 'مرحلهٔ بعد: امضای الکترونیکی' : undefined}>
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button
            type="submit"
            disabled={!reason.trim() || busy}
            className={`btn ${danger ? 'btn-danger' : signs ? 'btn-sign' : 'btn-primary'}`}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : signs ? (
              <PenLine className={`w-4 h-4 ${danger ? '' : 'btn-sign-icon'}`} aria-hidden="true" />
            ) : null}
            {confirmLabel}
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}
