import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraftAutosave, createKeyedAutosave } from './autosave';

/** A save that finishes only when the test says so */
function controlledSaves() {
  const calls: string[] = [];
  const finish: Array<() => void> = [];
  const save = (id: string) =>
    new Promise<void>((resolve) => {
      calls.push(id);
      finish.push(resolve);
    });
  return { calls, save, finishNext: async () => { finish.shift()!(); await vi.advanceTimersByTimeAsync(0); } };
}

describe('draft autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves once, after a pause in typing', async () => {
    const s = controlledSaves();
    const autosave = createDraftAutosave({ delayMs: 700, canSave: () => true, save: s.save });
    autosave.schedule('d1');
    await vi.advanceTimersByTimeAsync(500);
    autosave.schedule('d1');
    await vi.advanceTimersByTimeAsync(500);
    expect(s.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(s.calls).toEqual(['d1']);
  });

  it('never runs two saves at once: an edit during a save is saved right after it', async () => {
    const s = controlledSaves();
    const autosave = createDraftAutosave({ delayMs: 700, canSave: () => true, save: s.save });
    autosave.schedule('d1');
    await vi.advanceTimersByTimeAsync(700);
    autosave.schedule('d1');
    await vi.advanceTimersByTimeAsync(700);
    expect(s.calls).toEqual(['d1']);
    await s.finishNext();
    expect(s.calls).toEqual(['d1', 'd1']);
  });

  it('saves both drafts when the user changes records during the pause', async () => {
    const save = vi.fn(async (_id: string) => {});
    const autosave = createDraftAutosave({ delayMs: 700, canSave: () => true, save });
    autosave.schedule('first');
    autosave.schedule('second');
    await vi.advanceTimersByTimeAsync(700);
    expect(save.mock.calls).toEqual([['first'], ['second']]);
  });

  it('keeps an edit pending while the draft cannot be saved (only its summary is loaded)', async () => {
    const s = controlledSaves();
    let loaded = false;
    const autosave = createDraftAutosave({ delayMs: 700, canSave: () => loaded, save: s.save });
    autosave.schedule('d1');
    await vi.advanceTimersByTimeAsync(700);
    expect(s.calls).toEqual([]);
    loaded = true;
    void autosave.saveNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.calls).toEqual(['d1']);
  });

  it('saves now, without waiting for the pause, and waits for the save that follows one on its way', async () => {
    const s = controlledSaves();
    const autosave = createDraftAutosave({ delayMs: 700, canSave: () => true, save: s.save });
    autosave.schedule('d1');
    await vi.advanceTimersByTimeAsync(700);
    autosave.schedule('d1');
    let done = false;
    void autosave.saveNow().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(s.calls).toEqual(['d1']);
    await s.finishNext();
    expect(s.calls).toEqual(['d1', 'd1']);
    expect(done).toBe(false);
    await s.finishNext();
    expect(done).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.calls).toHaveLength(2);
  });

  it('drops the pending edits of a draft being deleted, and waits for a save on its way', async () => {
    const s = controlledSaves();
    const autosave = createDraftAutosave({ delayMs: 700, canSave: () => true, save: s.save });
    autosave.schedule('d1');
    await vi.advanceTimersByTimeAsync(700);
    autosave.schedule('d1');
    let dropped = false;
    void autosave.drop('d1').then(() => (dropped = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(dropped).toBe(false);
    await s.finishNext();
    expect(dropped).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.calls).toEqual(['d1']);
  });

  it('dropping another draft keeps the pending edits of this one', async () => {
    const s = controlledSaves();
    const autosave = createDraftAutosave({ delayMs: 700, canSave: () => true, save: s.save });
    autosave.schedule('d1');
    await autosave.drop('d2');
    await vi.advanceTimersByTimeAsync(700);
    expect(s.calls).toEqual(['d1']);
  });
});

describe('tracking autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('merges the changes of a batch while typing and saves each batch on its own pause', async () => {
    const saved: Array<[string, object]> = [];
    const autosave = createKeyedAutosave<Record<string, string>>({
      delayMs: 700,
      save: async (key, changes) => {
        saved.push([key, changes]);
      },
    });
    autosave.schedule('b1', { a: '1' });
    await vi.advanceTimersByTimeAsync(400);
    autosave.schedule('b2', { x: '9' });
    await vi.advanceTimersByTimeAsync(200);
    autosave.schedule('b1', { b: '2', a: '3' });
    await vi.advanceTimersByTimeAsync(400);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(saved).toEqual([['b2', { x: '9' }]]);
    await vi.advanceTimersByTimeAsync(200);
    expect(saved).toEqual([
      ['b2', { x: '9' }],
      ['b1', { a: '3', b: '2' }],
    ]);
  });
});
