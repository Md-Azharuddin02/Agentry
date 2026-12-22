export type SortValue = string | number | null;
export type SortDirection = 'ascending' | 'descending';

/** Returns a sorted copy. Missing values stay last in both directions. */
export function sortRows<T>(rows: T[], value: (row: T) => SortValue, direction: SortDirection): T[] {
  const sign = direction === 'ascending' ? 1 : -1;
  return rows.toSorted((rowA, rowB) => {
    const a = value(rowA);
    const b = value(rowB);
    if (a === null || b === null) return Number(a === null) - Number(b === null);
    if (typeof a === 'number' && typeof b === 'number') return sign * (a - b);
    return sign * String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  });
}

/** Page count is at least 1, and the page is pulled back in range when filtering shrinks the list. */
export function pageOf<T>(rows: T[], page: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  return { pageCount, page: current, rows: rows.slice(current * pageSize, (current + 1) * pageSize) };
}
