import { useEffect, useMemo, useRef, useState } from 'react';

export interface PageSlice<T> {
  items: T[];
  /** One-based page shown, clamped to the pages that exist */
  page: number;
  pageCount: number;
  /** Zero-based index of the first item shown */
  start: number;
  total: number;
}

/** The items of one page of a list */
export function pageSlice<T>(all: readonly T[], page: number, pageSize: number): PageSlice<T> {
  const pageCount = Math.max(1, Math.ceil(all.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  const start = (current - 1) * pageSize;
  return { items: all.slice(start, start + pageSize), page: current, pageCount, start, total: all.length };
}

/**
 * Pages a list on the client. `resetKey` (search text, filter) returns to the first page when it
 * changes, so a narrower list never opens on an empty page.
 */
export function usePaged<T>(all: readonly T[], pageSize: number, resetKey?: unknown, initialPage = 1) {
  const [page, setPage] = useState(initialPage);
  const previousKey = useRef(resetKey);
  useEffect(() => {
    if (previousKey.current !== resetKey) setPage(1);
    previousKey.current = resetKey;
  }, [resetKey]);
  const slice = useMemo(() => pageSlice(all, page, pageSize), [all, page, pageSize]);
  return { ...slice, setPage };
}
