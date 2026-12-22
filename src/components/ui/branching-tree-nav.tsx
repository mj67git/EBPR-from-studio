import type { ReactNode } from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { ChevronLeft } from 'lucide-react';

export function BranchChevron({ open }: { open: boolean }) {
  return <ChevronLeft aria-hidden="true" className={`size-3.5 transition-transform duration-[180ms] motion-reduce:transition-none ${open ? '-rotate-90' : ''}`} />;
}

function BranchPanel({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return (
    <motion.div
      inert={!present}
      aria-hidden={present ? undefined : true}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      style={{ overflow: 'clip', display: 'flow-root' }}
    >
      {children}
    </motion.div>
  );
}

export function BranchDisclosure({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  if (reduced) return open ? <>{children}</> : null;
  return <AnimatePresence initial={false}>{open && <BranchPanel>{children}</BranchPanel>}</AnimatePresence>;
}

export function TreeSelection({ shared }: { shared: boolean }) {
  const reduced = useReducedMotion();
  const className = "pointer-events-none absolute inset-0 -z-10 rounded-[inherit] bg-brand-800";
  if (reduced || !shared) return <span aria-hidden="true" className={className} />;
  return <motion.span aria-hidden="true" layoutId="selected-row" className={className} transition={{ duration: 0.18, ease: 'easeOut' }} />;
}
