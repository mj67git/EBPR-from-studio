import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Issuance } from '../domain/issuance';

let inFlight: Promise<Issuance[]> | null = null;
/**
 * Every controlled copy (GET /reports/issuances). Screens that ask at the same moment share one
 * request: the list is several MB after a few years of batches.
 */
export function fetchIssuances(): Promise<Issuance[]> {
  inFlight ??= api<{ issuances: Issuance[] }>('GET', '/reports/issuances')
    .then((r) => r.issuances)
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/**
 * The controlled copies of every batch (GET /reports/issuances) for a report screen. Until they
 * arrive, or if they fail, `list` is null, so their figures are not shown as zero; `reload` asks again.
 */
export function useIssuances(): { list: Issuance[] | null; error: string | null; reload: () => void } {
  const [state, setState] = useState<{ list: Issuance[] | null; error: string | null }>({ list: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setState({ list: null, error: null });
    fetchIssuances()
      .then((list) => setState({ list, error: null }))
      .catch((e) => setState({ list: null, error: e instanceof Error ? e.message : 'خطا در دریافت' }));
  }, [attempt]);
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}
