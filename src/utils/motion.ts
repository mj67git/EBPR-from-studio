/** Smooth scrolling unless the user asked the system for reduced motion */
export const scrollBehavior = (): ScrollBehavior =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

/** Movement may play: a screen (not a report being printed) and no request for reduced motion */
export const motionAllowed = (): boolean =>
  typeof window !== 'undefined' &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches &&
  !document.documentElement.classList.contains('print-report');
