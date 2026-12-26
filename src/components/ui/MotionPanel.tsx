import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

/** Shared ease-out curve from docs/redesign/DESIGN.md (--ease-out-expo) */
export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

/**
 * Animated tab/state panel for use inside `<AnimatePresence mode="wait" initial={false}>`.
 * Enters with a soft fade + 8px vertical settle (240ms) and exits faster (120ms).
 * Under reduced motion, cross-fades opacity only.
 */
export function ViewPanel({
  panelKey,
  className,
  role,
  ariaLabel,
  id,
  ariaLabelledBy,
  children,
}: {
  panelKey: string;
  className?: string;
  role?: string;
  ariaLabel?: string;
  id?: string;
  ariaLabelledBy?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      key={panelKey}
      id={id}
      role={role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { duration: reduced ? 0.15 : 0.24, ease: EASE_OUT_EXPO } }}
      exit={
        reduced
          ? { opacity: 0, transition: { duration: 0.12, ease: 'easeOut' } }
          : { opacity: 0, y: -4, transition: { duration: 0.12, ease: 'easeIn' } }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Tab panel that stays mounted in the DOM (preserving unsaved form state when switching tabs),
 * re-playing a soft fade/settle whenever it becomes active.
 */
export function KeptTabPanel({
  active,
  className,
  role = 'tabpanel',
  ariaLabel,
  children,
}: {
  active: boolean;
  className?: string;
  role?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      role={role}
      aria-label={ariaLabel}
      hidden={!active}
      initial={false}
      animate={
        active
          ? reduced
            ? { opacity: 1 }
            : { opacity: 1, y: 0 }
          : reduced
            ? { opacity: 0 }
            : { opacity: 0, y: 6 }
      }
      transition={{ duration: reduced ? 0.14 : 0.22, ease: EASE_OUT_EXPO }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Smooth collapsible container using Framer Motion height + opacity animation.
 * Print callers can pass `printVisible` so collapsed content remains visible in print.
 */
export function CollapsePanel({
  open,
  id,
  className,
  printVisible = false,
  children,
}: {
  open: boolean;
  id?: string;
  className?: string;
  printVisible?: boolean;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  if (printVisible) {
    return (
      <motion.div
        id={id}
        initial={false}
        animate={open ? { height: 'auto', opacity: 1 } : { height: 0, opacity: 0 }}
        transition={{ duration: reduced ? 0.12 : 0.22, ease: EASE_OUT_EXPO }}
        aria-hidden={!open}
        className={`${open ? '' : 'pointer-events-none '}overflow-clip print:!h-auto print:!opacity-100 print:overflow-visible print:pointer-events-auto ${className ?? ''}`}
      >
        {children}
      </motion.div>
    );
  }
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          id={id}
          initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={reduced ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={{ duration: reduced ? 0.14 : 0.22, ease: EASE_OUT_EXPO }}
          style={{ overflow: 'clip' }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
