import { useEffect, useState } from 'react';

/** Below the md breakpoint, where registers and the audit trail show cards instead of tables */
const NARROW = '(max-width: 767px)';

/** Whether the screen is phone-wide; follows rotation and resizing */
export function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia?.(NARROW);
    if (!query) return;
    const onChange = () => setNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return narrow;
}
