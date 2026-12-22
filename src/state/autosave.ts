/**
 * Saving after a short pause in typing, without React: useCatalog uses one for the open draft and
 * one for the batch tracking fields. The timers are the global ones, so tests can fake them.
 */

/**
 * The draft being edited: saved `delayMs` after the last edit, one save at a time. An edit made
 * while a save is on its way is saved right after it.
 */
export function createDraftAutosave(options: {
  delayMs: number;
  /** False when the draft cannot be saved now (not loaded); it stays pending */
  canSave: (id: string) => boolean;
  /** Saves the draft; reports its own errors and does not throw */
  save: (id: string) => Promise<void>;
}) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const pendingIds = new Set<string>();
  let inFlight: Promise<void> | null = null;

  const flush = async (): Promise<void> => {
    if (inFlight) return;
    const id = [...pendingIds].find(options.canSave);
    if (id === undefined) return;
    pendingIds.delete(id);
    inFlight = options.save(id);
    try {
      await inFlight;
    } finally {
      inFlight = null;
      if (pendingIds.size) void flush();
    }
  };
  /** Waits until no save is on its way (including one started right after another) */
  const settled = async () => {
    while (inFlight) await inFlight.catch(() => undefined);
  };

  return {
    /** An edit of draft `id`: its save waits for a pause */
    schedule(id: string) {
      pendingIds.add(id);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), options.delayMs);
    },
    /** Saves the pending edits now and waits for every save (before submitting for review) */
    async saveNow() {
      if (timer) clearTimeout(timer);
      await flush();
      await settled();
    },
    /** Draft `id` is being deleted: its pending edits are dropped; waits for a save on its way */
    async drop(id: string) {
      pendingIds.delete(id);
      if (pendingIds.size === 0 && timer) clearTimeout(timer);
      await settled();
    },
  };
}

/**
 * Changes per key (a batch), merged while typing and saved `delayMs` after the last change of
 * that key; each key has its own timer.
 */
export function createKeyedAutosave<P extends object>(options: { delayMs: number; save: (key: string, changes: P) => Promise<void> }) {
  const pending = new Map<string, P>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    schedule(key: string, changes: P) {
      pending.set(key, { ...pending.get(key), ...changes });
      const prev = timers.get(key);
      if (prev) clearTimeout(prev);
      timers.set(
        key,
        setTimeout(async () => {
          const changesOfKey = pending.get(key);
          pending.delete(key);
          if (!changesOfKey) return;
          await options.save(key, changesOfKey);
        }, options.delayMs)
      );
    },
  };
}
