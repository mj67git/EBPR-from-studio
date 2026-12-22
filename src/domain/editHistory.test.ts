import { describe, expect, it } from 'vitest';
import { emptyHistory, HISTORY_LIMIT, JOIN_MS, recordChange, redoStep, undoStep } from './editHistory';

describe('undo and redo of the draft editor', () => {
  it('joins quick changes into one step, and keeps a step of its own apart', () => {
    let h = emptyHistory<string>();
    // Typing «abc»: one step back to the empty text
    h = recordChange(h, '', 0);
    h = recordChange(h, 'a', 200);
    h = recordChange(h, 'ab', 400);
    expect(h.past).toEqual(['']);
    // A pause, then more typing: a second step
    h = recordChange(h, 'abc', 400 + JOIN_MS + 1);
    expect(h.past).toEqual(['', 'abc']);
    // A row deleted right after: a step of its own, and the change after it is one too
    h = recordChange(h, 'abcd', 400 + JOIN_MS + 50, true);
    h = recordChange(h, 'abd', 400 + JOIN_MS + 60);
    expect(h.past).toEqual(['', 'abc', 'abcd', 'abd']);
  });

  it('goes back and forward, and a new change drops what could be redone', () => {
    let h = recordChange(recordChange(emptyHistory<number>(), 1, 0, true), 2, 10, true);
    const back = undoStep(h, 3)!;
    expect(back.value).toBe(2);
    const back2 = undoStep(back.history, back.value)!;
    expect(back2.value).toBe(1);
    expect(undoStep(back2.history, back2.value)).toBeNull();
    const again = redoStep(back2.history, back2.value)!;
    expect(again.value).toBe(2);
    h = recordChange(again.history, 2, 20);
    expect(redoStep(h, 9)).toBeNull();
  });

  it('keeps a bounded number of steps', () => {
    let h = emptyHistory<number>();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) h = recordChange(h, i, i, true);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]).toBe(20);
  });
});
