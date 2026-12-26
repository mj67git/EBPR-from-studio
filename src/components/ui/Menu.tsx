import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export interface MenuEntry {
  label: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  onSelect: () => void;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Shown as a tooltip, e.g. why the entry is disabled */
  hint?: string;
}

export interface MenuGroup {
  title?: string;
  entries: MenuEntry[];
}

/** Dropdown menu opened by a trigger button; closes on outside click, Escape or selection */
export function Menu({
  trigger,
  triggerClassName,
  triggerLabel,
  groups,
  align = 'left',
  placement = 'below',
  width = 'w-60',
  header,
  wrapperClassName = '',
  floating = false,
}: {
  trigger: React.ReactNode;
  triggerClassName: string;
  /** Accessible name of the trigger; left out when the trigger's own words name it */
  triggerLabel?: string;
  groups: MenuGroup[] | (() => MenuGroup[]);
  /** Edge of the trigger the panel lines up with */
  align?: 'left' | 'right';
  /** Opens under the trigger, or above it (a bar at the bottom of the screen) */
  placement?: 'below' | 'above';
  width?: string;
  /** Content above the entries, e.g. the signed-in user on narrow screens */
  header?: React.ReactNode;
  /** Classes of the element holding the trigger and the panel (e.g. full height in a bar) */
  wrapperClassName?: string;
  /**
   * The panel floats over the page, so a list that scrolls in its own box does not cut it off;
   * it opens above the trigger when there is no room below, and closes when the page scrolls
   */
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<'first' | 'last' | null>(null);
  // A floating panel sits by its trigger: under it, or above it when there is no room below
  const place = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    if (r.bottom < 0 || r.top > window.innerHeight) return setOpen(false);
    const roomBelow = window.innerHeight - r.bottom;
    setAt(roomBelow > 360 || roomBelow > r.top ? { top: r.bottom + 4, left: r.left } : { bottom: window.innerHeight - r.top + 4, left: r.left });
  };
  const openMenu = (focusTarget: 'first' | 'last' | null = null) => {
    if (floating) place();
    pendingFocus.current = focusTarget;
    setOpen(true);
  };
  const closeMenu = (restoreFocus = false) => {
    pendingFocus.current = null;
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };
  const toggle = () => {
    if (open) closeMenu(false);
    else openMenu(null);
  };
  const getItems = () =>
    Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

  // Move focus into the menu when opened via keyboard
  useEffect(() => {
    if (!open || !pendingFocus.current) return;
    const target = pendingFocus.current;
    pendingFocus.current = null;
    const frame = requestAnimationFrame(() => {
      const items = getItems();
      if (!items.length) return;
      (target === 'last' ? items[items.length - 1] : items[0]).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // It follows its trigger when the page or a list scrolls, and closes once the trigger is out of view
  useEffect(() => {
    if (!open || !floating) return;
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, floating]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const onTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open) getItems()[0]?.focus({ preventScroll: true });
      else openMenu('first');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open) {
        const items = getItems();
        items[items.length - 1]?.focus({ preventScroll: true });
      } else openMenu('last');
    }
  };

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = getItems();
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[idx < 0 ? 0 : (idx + 1) % items.length].focus({ preventScroll: true });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length].focus({ preventScroll: true });
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0].focus({ preventScroll: true });
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1].focus({ preventScroll: true });
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  const resolvedGroups = typeof groups === 'function' ? (open ? groups() : null) : groups;
  const visible = resolvedGroups ? resolvedGroups.filter((g) => g.entries.length > 0) : [];
  if (resolvedGroups && visible.length === 0) return null;

  return (
    <div ref={ref} className={`relative ${wrapperClassName}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        onKeyDown={onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        title={triggerLabel}
        className={triggerClassName}
      >
        {trigger}
      </button>

      <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          role="menu"
          onKeyDown={onMenuKeyDown}
          className={`bg-white border border-slate-200 ${
            /* align is an explicit physical edge prop ('left' | 'right') matched by transformOrigin */
            floating ? 'fixed max-h-[70vh] overflow-y-auto' : `absolute ${align === 'left' ? 'left-0' : 'right-0'} ${placement === 'above' ? 'bottom-full mb-2' : 'top-full mt-1'}`
          } ${width} rounded-xl shadow-xl py-1.5 z-40`}
          style={{
            transformOrigin: `${placement === 'above' ? 'bottom' : 'top'} ${align}`,
            ...(floating && at ? at : {}),
          }}
          initial={{ opacity: 0, scale: 0.95, y: placement === 'above' ? 4 : -4 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] } }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }}
        >
          {header}
          {visible.map((group, gi) => (
            <div key={gi} className={gi > 0 ? 'border-t border-slate-100 mt-1.5 pt-1.5' : ''}>
              {group.title && <div className="px-3 pt-1 pb-1 text-xs font-semibold text-slate-600">{group.title}</div>}
              {group.entries.map(({ label, icon: Icon, onSelect, active, danger, disabled, hint }) => (
                <button
                  key={label}
                  type="button"
                  role="menuitem"
                  disabled={disabled}
                  title={hint}
                  onClick={() => {
                    closeMenu(true);
                    onSelect();
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm text-start cursor-pointer transition-colors disabled:cursor-not-allowed ${
                    disabled && hint
                      ? 'text-slate-500'
                      : disabled
                        ? 'opacity-40'
                        : danger
                          ? 'text-red-700 hover:bg-red-50'
                          : active
                            ? 'text-brand-800 bg-brand-50/80 font-semibold'
                            : 'text-slate-700 hover:bg-slate-900/[0.04]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {/* A disabled item says why, in words (a tooltip shows neither on phones nor reliably on a disabled button) */}
                  {disabled && hint ? (
                    <span className="min-w-0">
                      <span className="block">{label}</span>
                      <span className="block text-xs leading-5 text-slate-600">{hint}</span>
                    </span>
                  ) : (
                    label
                  )}
                </button>
              ))}
            </div>
          ))}
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
