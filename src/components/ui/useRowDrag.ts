import React, { useRef, useState } from 'react';
import { dropIndex } from '../../domain/editorRows';

/**
 * Moving the rows of an editor list by dragging their handle: the row follows the pointer and a
 * line shows where it will go. Alt with ↑ / ↓ moves the row the caret is in, from the keyboard.
 */
export function useRowDrag(count: number, onMove: (from: number, to: number) => void) {
  const [drag, setShown] = useState<{ from: number; before: number } | null>(null);
  // The drag as it is now: a drop can come before the last position has been drawn
  const current = useRef<{ from: number; before: number } | null>(null);
  const setDrag = (next: { from: number; before: number } | null) => {
    current.current = next;
    setShown(next);
  };
  return {
    dragging: drag !== null,
    /** The handle a row is dragged by */
    handle: (i: number) => ({
      draggable: true,
      onDragStart: (e: React.DragEvent<HTMLElement>) => {
        setDrag({ from: i, before: i });
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(i));
        // The whole row is shown under the pointer, not just the handle
        const row = e.currentTarget.closest<HTMLElement>('[data-row-id]');
        if (row) e.dataTransfer.setDragImage(row, row.offsetWidth - 20, 16);
      },
      onDragEnd: () => setDrag(null),
    }),
    /** The row: where a dragged row may be dropped, and Alt + ↑ / ↓ */
    row: (i: number) => ({
      onDragOver: (e: React.DragEvent<HTMLElement>) => {
        const now = current.current;
        if (!now) return;
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        const before = e.clientY < box.top + box.height / 2 ? i : i + 1;
        if (before !== now.before) setDrag({ ...now, before });
      },
      onDrop: (e: React.DragEvent<HTMLElement>) => {
        const now = current.current;
        if (!now) return;
        e.preventDefault();
        onMove(now.from, dropIndex(now.from, now.before));
        setDrag(null);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        const to = e.key === 'ArrowUp' ? i - 1 : i + 1;
        if (to < 0 || to >= count) return;
        e.preventDefault();
        // The field being written keeps the caret when its row moves
        const focused = document.activeElement as HTMLElement | null;
        onMove(i, to);
        requestAnimationFrame(() => focused?.focus());
      },
    }),
    /** Whether the drop line shows above row `i` (`i` = count: below the last row) */
    lineBefore: (i: number) => !!drag && drag.before === i && i !== drag.from && i !== drag.from + 1,
  };
}
