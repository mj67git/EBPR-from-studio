import { flushSync } from 'react-dom';
type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void };
};

let running: { skipTransition: () => void } | null = null;

/** Cross-fade the page contents for navigation and division changes. */
export function changeScreen(update: () => void) {
  const doc = document as TransitionDocument;
  if (!doc.startViewTransition || doc.hidden || doc.documentElement.classList.contains('print-report')) {
    update();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  running?.skipTransition();
  doc.documentElement.dataset.screenTransition = '';
  const shown = doc.startViewTransition(() => {
    flushSync(update);
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  running = shown;
  // A transition cut short by the next one rejects «ready»; the screen has changed all the same
  shown.ready.catch(() => {});
  shown.finished.finally(() => {
    if (running === shown) {
      running = null;
      delete doc.documentElement.dataset.screenTransition;
    }
  });
}
