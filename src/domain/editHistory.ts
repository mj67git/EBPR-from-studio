/**
 * Undo and redo for an editor whose whole document is one value: each change keeps the value it
 * replaced. Changes in quick succession (typing in a field) are one step; a change made as a
 * step of its own (deleting a row, merging cells) always starts a new one.
 */
export interface EditHistory<T> {
  past: T[];
  future: T[];
  /** When the last change was kept, to join quick changes into one step */
  lastAt: number;
}

export const HISTORY_LIMIT = 100;
/** Changes closer together than this join the step before them */
export const JOIN_MS = 1000;

export const emptyHistory = <T,>(): EditHistory<T> => ({ past: [], future: [], lastAt: -Infinity });

/** The history after the document changed from `before`; a new change clears what could be redone */
export function recordChange<T>(h: EditHistory<T>, before: T, at: number, ownStep = false): EditHistory<T> {
  const joins = !ownStep && h.past.length > 0 && at - h.lastAt < JOIN_MS;
  return {
    past: joins ? h.past : [...h.past, before].slice(-HISTORY_LIMIT),
    future: [],
    lastAt: ownStep ? -Infinity : at,
  };
}

/** One step back from `current`: the value to show, and the history after it; null when nothing is left */
export function undoStep<T>(h: EditHistory<T>, current: T): { value: T; history: EditHistory<T> } | null {
  if (h.past.length === 0) return null;
  return { value: h.past[h.past.length - 1], history: { past: h.past.slice(0, -1), future: [current, ...h.future], lastAt: -Infinity } };
}

/** One step forward again from `current` */
export function redoStep<T>(h: EditHistory<T>, current: T): { value: T; history: EditHistory<T> } | null {
  if (h.future.length === 0) return null;
  return { value: h.future[0], history: { past: [...h.past, current], future: h.future.slice(1), lastAt: -Infinity } };
}
