import React, { useCallback, useEffect, useState } from 'react';

/** Collapse motion for users who ask for it */
const scrollBehavior = (): ScrollBehavior =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

interface Section {
  el: HTMLFieldSetElement;
  label: string;
  invalid: boolean;
}

/** Short name of a section from its legend: the Persian part, without the English gloss */
const labelOf = (legend: HTMLLegendElement) => {
  const text = (legend.textContent ?? '').replace(/\s+/g, ' ').trim();
  const cut = text.search(/\s\((?=[A-Za-z])/);
  return cut > 0 ? text.slice(0, cut) : text;
};

/**
 * Bar of the sections of a long form, kept at the top of its scrolling body: shows where the
 * user is, jumps to a section, and marks a section with an invalid field. The sections are the
 * form's top-level `fieldset`s with a `legend`, read from the page, so a section that appears
 * later joins the bar by itself.
 */
export function FormSectionNav({
  scrollRef,
  target,
}: {
  scrollRef: React.RefObject<HTMLElement | null>;
  /**
   * A section to go to and mark for a moment: the fieldset matching `selector` (the record's next
   * step). Each new `at` goes there again; the first one when the form opens.
   */
  target?: { selector: string; at: number } | null;
}) {
  const [sections, setSections] = useState<Section[]>([]);
  const [active, setActive] = useState(0);
  const navRef = React.useRef<HTMLElement>(null);
  /** The section chosen on the bar, kept until the user scrolls by hand (the form may end before it reaches the top) */
  const chosen = React.useRef<number | null>(null);

  const read = useCallback(() => {
    const box = scrollRef.current;
    if (!box) return;
    const found = [...box.querySelectorAll<HTMLFieldSetElement>(':scope > fieldset')]
      .map((el) => {
        const legend = el.querySelector<HTMLLegendElement>(':scope > legend');
        return legend ? { el, label: labelOf(legend), invalid: !!el.querySelector('[aria-invalid="true"]') } : null;
      })
      .filter((s): s is Section => s !== null);
    setSections((prev) =>
      prev.length === found.length && prev.every((p, i) => p.el === found[i].el && p.label === found[i].label && p.invalid === found[i].invalid) ? prev : found
    );
  }, [scrollRef]);

  // Sections and their errors follow the form
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    read();
    const observer = new MutationObserver(read);
    observer.observe(box, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-invalid'] });
    return () => observer.disconnect();
  }, [scrollRef, read]);

  // The section in view: the last one whose top has passed under the bar
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || sections.length === 0) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (chosen.current !== null) {
        setActive(chosen.current);
        return;
      }
      const line = box.getBoundingClientRect().top + (navRef.current?.offsetHeight ?? 0) + 24;
      let current = 0;
      sections.forEach((s, i) => {
        if (s.el.getBoundingClientRect().top <= line) current = i;
      });
      // At the very bottom the last section is the one being read
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) current = sections.length - 1;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const byHand = () => {
      chosen.current = null;
    };
    const keys = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab'].includes(e.key)) byHand();
    };
    update();
    box.addEventListener('scroll', onScroll, { passive: true });
    box.addEventListener('wheel', byHand, { passive: true });
    box.addEventListener('touchmove', byHand, { passive: true });
    box.addEventListener('keydown', keys);
    return () => {
      box.removeEventListener('scroll', onScroll);
      box.removeEventListener('wheel', byHand);
      box.removeEventListener('touchmove', byHand);
      box.removeEventListener('keydown', keys);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [scrollRef, sections]);

  // The chip of the section in view stays visible in the bar (phones scroll it sideways). Only the
  // bar moves: scrollIntoView would also scroll the form, and stop a jump on its way there
  useEffect(() => {
    const list = navRef.current?.querySelector('ol');
    const chip = list?.querySelectorAll('button')[active];
    if (!list || !chip) return;
    const bar = list.getBoundingClientRect();
    const box = chip.getBoundingClientRect();
    if (box.left < bar.left) list.scrollLeft -= bar.left - box.left;
    else if (box.right > bar.right) list.scrollLeft += box.right - bar.right;
  }, [active]);

  const jump = (i: number) => {
    const box = scrollRef.current;
    if (!box) return;
    const top = sections[i].el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - (navRef.current?.offsetHeight ?? 0) - 8;
    chosen.current = i;
    box.scrollTo({ top: Math.max(0, top), behavior: scrollBehavior() });
    setActive(i);
  };

  // The section of the next step, once the sections are read: the form opens where the work is
  const reached = React.useRef<number | null>(null);
  useEffect(() => {
    if (!target || reached.current === target.at || sections.length < 3) return;
    const i = sections.findIndex((s) => s.el.matches(target.selector));
    if (i < 0) return;
    reached.current = target.at;
    jump(i);
    const el = sections[i].el;
    el.classList.add('ring-2', 'ring-brand-400', 'ring-offset-2');
    const timer = setTimeout(() => el.classList.remove('ring-2', 'ring-brand-400', 'ring-offset-2'), 2000);
    return () => clearTimeout(timer);
    // jump reads the sections it is given
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, sections]);

  if (sections.length < 3) return null;

  return (
    <nav
      ref={navRef}
      aria-label="بخش‌های فرم"
      className="sticky -top-5 z-10 -mx-5 -mt-5 mb-1 px-5 pt-3 pb-2 bg-white/90 backdrop-blur border-b border-slate-100"
    >
      <ol className="flex gap-1.5 overflow-x-auto [scrollbar-width:thin]">
        {sections.map((s, i) => (
          <li key={i} className="shrink-0">
            <button
              type="button"
              onClick={() => jump(i)}
              aria-current={i === active ? 'step' : undefined}
              className={`chip cursor-pointer transition-colors ${
                i === active ? 'bg-brand-800 text-white border-brand-800' : 'chip-neutral hover:bg-slate-200'
              }`}
            >
              {s.label}
              {s.invalid && (
                <span className={`w-1.5 h-1.5 rounded-full ${i === active ? 'bg-white' : 'bg-red-600'}`} aria-label="خطا در این بخش" role="img" />
              )}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
