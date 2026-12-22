import { useLayoutEffect, useRef, useState } from 'react';
import { toPersianDigits } from '../../utils/pagination';
import { motionAllowed } from '../../utils/motion';

/** The figure each counter last showed in this visit, by name, so coming back does not count again */
const lastShown = new Map<string, number>();

const fromPersian = (text: string) => (/^[۰-۹]+$/.test(text) ? Number(text.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))) : null);

/**
 * A whole number in Persian digits that counts to its value: from zero the first time it is shown
 * in this visit, from the figure before when it changes (e.g. the API/Finish switch). Anything
 * else (a dash, a rate) is shown as it is. 600ms, quick at first and settling.
 */
export function CountUp({ name, text }: { name: string; text: string }) {
  const target = fromPersian(text);
  const [shown, setShown] = useState(() => (target === null || !motionAllowed() ? target : (lastShown.get(name) ?? 0)));
  const frame = useRef(0);
  /** The figure on screen, so a figure that changes again while counting carries on from there */
  const onScreen = useRef<number | null>(null);
  // Before paint, so a new figure never shows for a frame before counting to it
  useLayoutEffect(() => {
    if (target === null) return;
    const from = onScreen.current ?? lastShown.get(name) ?? 0;
    if (from === target || !motionAllowed()) {
      lastShown.set(name, target);
      onScreen.current = target;
      setShown(target);
      return;
    }
    onScreen.current = from;
    setShown(from);
    const start = performance.now();
    const tick = (now: number) => {
      // A frame's time can be a little before the start
      const k = Math.min(1, Math.max(0, (now - start) / 600));
      onScreen.current = Math.round(from + (target - from) * (1 - Math.pow(1 - k, 4)));
      setShown(onScreen.current);
      if (k < 1) frame.current = requestAnimationFrame(tick);
      else lastShown.set(name, target);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [name, target]);
  return <>{target === null ? text : toPersianDigits(shown ?? target)}</>;
}
