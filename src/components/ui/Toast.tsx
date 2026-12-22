import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

/**
 * Short confirmations of a finished action ("شکایت CMP-1405-004 ثبت شد"): shown at the bottom of
 * the screen for a few seconds and announced to screen readers. Errors are not toasts; they stay
 * where they happened until fixed.
 */
interface Toast {
  id: number;
  message: string;
  /** A button beside the message, e.g. «واگرد» after a row was deleted */
  action?: { label: string; run: () => void };
}

const listeners = new Set<(toasts: Toast[]) => void>();
let toasts: Toast[] = [];
let nextId = 1;
const SHOW_MS = 4500;

const publish = () => listeners.forEach((l) => l(toasts));
const dismiss = (id: number) => {
  toasts = toasts.filter((t) => t.id !== id);
  publish();
};

/** Confirms that an action succeeded; `action` offers a way back (it closes the message) */
export function notifySuccess(message: string, action?: Toast['action']) {
  const id = nextId++;
  // At most three at once; the oldest goes first
  toasts = [...toasts.slice(-2), { id, message, action }];
  publish();
  window.setTimeout(() => dismiss(id), SHOW_MS);
}

/** Where confirmations appear; rendered once by the app */
export function Toaster() {
  const [shown, setShown] = useState<Toast[]>(toasts);
  useEffect(() => {
    listeners.add(setShown);
    return () => void listeners.delete(setShown);
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed inset-x-0 bottom-20 md:bottom-6 z-[60] flex flex-col items-center gap-2 px-4 pointer-events-none"
    >
      <AnimatePresence initial={false}>
      {shown.map((t) => (
        <motion.div
          key={t.id}
          layout
          initial={{ opacity: 0, y: 16, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.26, ease: [0.16, 1, 0.3, 1] } }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
          className="pointer-events-auto flex items-center gap-2 max-w-md w-full sm:w-auto rounded-xl bg-slate-900/90 backdrop-blur-md text-white text-sm font-semibold pr-3.5 pl-1.5 py-1.5 shadow-xl ring-1 ring-white/10"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span className="flex-1 min-w-0 py-1">{t.message}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                dismiss(t.id);
                t.action!.run();
              }}
              className="shrink-0 rounded-lg px-2.5 h-8 text-sky-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="بستن پیام"
          >
            <X className="w-4 h-4" />
          </button>
        </motion.div>
      ))}
      </AnimatePresence>
    </div>
  );
}
