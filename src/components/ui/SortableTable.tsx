import React, { useMemo } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { nextSortParam, parseSort, sortRows, SortState } from '../../utils/tableSort';

/** One sortable column: its key in the address, its title and the value its cells sort by */
export interface SortColumn<T> {
  key: string;
  label: string;
  value: (row: T) => unknown;
}

/**
 * Sort of a table kept in the screen's address (`sort=key` / `sort=-key`): the rows in that order
 * (the given order when none) and what a click on a column title does.
 */
export function useTableSort<T>(
  rows: readonly T[],
  columns: readonly SortColumn<T>[],
  param: string | undefined,
  onParam: (value: string | null) => void
) {
  const sort = parseSort(param, columns.map((c) => c.key));
  const sorted = useMemo(() => {
    const column = sort && columns.find((c) => c.key === sort.key);
    return column ? sortRows(rows, column.value, sort.dir) : rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort?.key, sort?.dir]);
  return {
    sort,
    sorted,
    onSort: (key: string) => onParam(nextSortParam(sort, key)),
    setSortParam: onParam,
  };
}

/**
 * A column title that sorts its table: a click goes ascending, descending, then back to the
 * default order. The arrow shows the order in force; a faint mark shows the column can sort.
 */
export function SortTh({
  label,
  sortKey,
  sort,
  onSort,
  className = '',
}: {
  label: React.ReactNode;
  sortKey: string;
  sort: SortState | null;
  onSort: (key: string) => void;
  className?: string;
}) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ChevronsUpDown : sort!.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={className}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`touch-hit inline-flex items-center gap-1 rounded cursor-pointer whitespace-nowrap hover:text-slate-900 ${active ? 'text-brand-800' : ''}`}
        title="مرتب‌سازی بر اساس این ستون"
      >
        {label}
        <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? '' : 'opacity-40'}`} aria-hidden="true" />
      </button>
    </th>
  );
}

/** Phones, where the table is a list of cards: the same sort as a select above the list */
export function SortSelect<T>({
  columns,
  sort,
  onChange,
  className = '',
}: {
  columns: readonly SortColumn<T>[];
  sort: SortState | null;
  onChange: (param: string | null) => void;
  className?: string;
}) {
  const value = sort ? (sort.dir === 'desc' ? `-${sort.key}` : sort.key) : '';
  return (
    <label className={`flex items-center gap-2 text-xs text-slate-600 ${className}`}>
      <span className="whitespace-nowrap">مرتب‌سازی</span>
      <select value={value} onChange={(e) => onChange(e.target.value || null)} className="field h-9 text-sm w-auto min-w-0 flex-1">
        <option value="">ترتیب پیش‌فرض</option>
        {columns.flatMap((c) => [
          <option key={c.key} value={c.key}>
            {c.label} (صعودی)
          </option>,
          <option key={`-${c.key}`} value={`-${c.key}`}>
            {c.label} (نزولی)
          </option>,
        ])}
      </select>
    </label>
  );
}
