import { useEffect, useState } from 'react';

/** From the xl breakpoint on, where the draft editor sits beside the printed page */
const WIDE = '(min-width: 1280px)';

/** Whether the screen is wide enough for two columns of work; follows resizing */
export function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches);
  useEffect(() => {
    const query = window.matchMedia?.(WIDE);
    if (!query) return;
    const onChange = () => setWide(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return wide;
}
