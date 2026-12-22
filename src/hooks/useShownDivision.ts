import { useMemo, useState } from 'react';
import { divisionsOf, type Permission } from '../domain/permissions';
import type { Division } from '../types/bpr';

const KEY = 'ebpr.division';

/**
 * The division (API or finished products) a user of both chose to see, from the header's switch;
 * kept in this browser. `shown` is null for a user of one division: everything they may see is
 * shown. Only what is shown changes: permissions and the server stay as they are.
 */
export function useShownDivision(permissions: readonly Permission[] | undefined) {
  const divisions = useMemo(() => (permissions ? divisionsOf(permissions) : []), [permissions]);
  const [chosen, setChosen] = useState<Division>(() => {
    try {
      return localStorage.getItem(KEY) === 'FINISHED' ? 'FINISHED' : 'API';
    } catch {
      return 'API';
    }
  });
  const choose = (division: Division) => {
    setChosen(division);
    try {
      localStorage.setItem(KEY, division);
    } catch {
      // Not kept: the choice holds for this visit
    }
  };
  return { divisions, shown: divisions.length > 1 ? chosen : null, choose };
}

export type ShownDivision = ReturnType<typeof useShownDivision>;
