import React, { useLayoutEffect, useRef, useState } from 'react';
import { SectionTrail } from './SectionTrail';

/**
 * Heading of a screen: title (with an optional icon), a description, and the screen's actions on
 * the opposite side, under the trail of the screen's section (`SectionTrail`). Every screen opens
 * with it so titles and actions always sit in the same place. On phones a long description shows one line and «بیشتر», so the screen's own content
 * starts on the first screen.
 */
export function PageHeader({
  title,
  icon: Icon,
  description,
  actions,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const textRef = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);

  // Whether the folded description hides anything (phones only fold it)
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || open) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, description]);

  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-3xl">
        <SectionTrail />
        <h1 className="page-title flex items-center gap-2.5">
          {Icon && (
            // The page's mark: its icon in a soft navy circle
            <span className="grid place-items-center w-9 h-9 rounded-full bg-brand-50 shrink-0" aria-hidden="true">
              <Icon className="w-5 h-5 text-brand-800" />
            </span>
          )}
          {title}
        </h1>
        {description && (
          <>
            <p ref={textRef} className={`muted mt-1 leading-relaxed text-pretty ${open ? '' : 'max-sm:line-clamp-1'}`}>
              {description}
            </p>
            {(clipped || open) && (
              <button
                type="button"
                className="touch-hit sm:hidden mt-0.5 text-xs font-semibold text-brand-700 hover:text-brand-800 cursor-pointer"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
              >
                {open ? 'کمتر' : 'بیشتر'}
              </button>
            )}
          </>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 lg:gap-y-1">{actions}</div>}
    </div>
  );
}
