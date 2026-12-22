import { ArrowDown, ArrowUp, ArrowUpDown, CircleAlert } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { pageOf, type SortDirection, type SortValue, sortRows } from '../../lib/table';
import Button from './Button';
import EmptyState from './EmptyState';
import Pagination from './Pagination';
import Skeleton from './Skeleton';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Makes the column sortable. */
  sortValue?: (row: T) => SortValue;
  align?: 'right';
}

interface DataTableProps<T> {
  /** Accessible name, e.g. "Campaigns". */
  label: string;
  columns: Column<T>[];
  /** Already searched and filtered by the page. */
  rows: T[];
  rowKey: (row: T) => string | number;
  rowLabel: (row: T) => string;
  /** Shown when there are no rows: an EmptyState. */
  empty: ReactNode;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  /** Turns on row selection. Only ever receives rows that are still in `rows`. */
  bulkActions?: (selected: T[], clear: () => void) => ReactNode;
  pageSize?: number;
}

export default function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  rowLabel,
  empty,
  loading = false,
  error,
  onRetry,
  bulkActions,
  pageSize = 25,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<{ key: string; direction: SortDirection }>();
  const [requestedPage, setPage] = useState(0);
  const scroller = useRef<HTMLElement>(null);
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<string | number>>(new Set());

  if (error) {
    return (
      <div className="panel" role="alert">
        <EmptyState
          icon={CircleAlert}
          title={`Couldn't load ${label.toLowerCase()}`}
          description={error}
          action={onRetry && <Button onClick={onRetry}>Try again</Button>}
        />
      </div>
    );
  }
  if (!loading && rows.length === 0) return <div className="panel">{empty}</div>;

  const sortValue = columns.find((c) => c.key === sort?.key)?.sortValue;
  const sorted = sort && sortValue ? sortRows(rows, sortValue, sort.direction) : rows;
  const { page, pageCount, rows: visible } = pageOf(sorted, requestedPage, pageSize);
  const selected = rows.filter((r) => selectedKeys.has(rowKey(r)));
  const visibleSelected = visible.filter((r) => selectedKeys.has(rowKey(r))).length;
  const allSelected = visible.length > 0 && visibleSelected === visible.length;

  const select = (targets: T[], on: boolean) => {
    const next = new Set(selectedKeys);
    for (const row of targets) {
      if (on) next.add(rowKey(row));
      else next.delete(rowKey(row));
    }
    setSelectedKeys(next);
  };
  const toggleSort = (key: string) => {
    setSort({ key, direction: sort?.key === key && sort.direction === 'ascending' ? 'descending' : 'ascending' });
    setPage(0);
  };

  return (
    <div className="panel table-panel" aria-busy={loading}>
      {bulkActions && !loading && selected.length > 0 && (
        <div className="bulk-bar">
          <span role="status">{selected.length} selected</span>
          {bulkActions(selected, () => setSelectedKeys(new Set()))}
          <Button size="sm" variant="ghost" onClick={() => setSelectedKeys(new Set())}>
            Clear selection
          </Button>
        </div>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need focus here to scroll sideways */}
      <section ref={scroller} className="table-scroll" aria-label={`${label} table`} tabIndex={0}>
        <table className="table">
          <caption className="sr-only">{loading ? `Loading ${label.toLowerCase()}` : label}</caption>
          <thead>
            <tr>
              {bulkActions && (
                <th scope="col" className="check">
                  <input
                    type="checkbox"
                    aria-label="Select all rows on this page"
                    disabled={loading}
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = visibleSelected > 0 && !allSelected;
                    }}
                    onChange={(e) => select(visible, e.target.checked)}
                  />
                </th>
              )}
              {columns.map((c) => {
                const direction = sort?.key === c.key ? sort.direction : undefined;
                const SortIcon = !direction ? ArrowUpDown : direction === 'ascending' ? ArrowUp : ArrowDown;
                return (
                  <th key={c.key} scope="col" className={c.align} aria-sort={direction}>
                    {c.sortValue ? (
                      <button type="button" className="sort" onClick={() => toggleSort(c.key)}>
                        {c.header}
                        <SortIcon size={12} aria-hidden />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading
              ? ['a', 'b', 'c', 'd', 'e'].map((r) => (
                  <tr key={r}>
                    {bulkActions && <td className="check" />}
                    {columns.map((c) => (
                      <td key={c.key}>
                        <Skeleton />
                      </td>
                    ))}
                  </tr>
                ))
              : visible.map((row) => {
                  const key = rowKey(row);
                  const isSelected = selectedKeys.has(key);
                  return (
                    <tr key={key} className={isSelected ? 'selected' : undefined}>
                      {bulkActions && (
                        <td className="check">
                          <input
                            type="checkbox"
                            aria-label={`Select ${rowLabel(row)}`}
                            checked={isSelected}
                            onChange={(e) => select([row], e.target.checked)}
                          />
                        </td>
                      )}
                      {columns.map((c) => (
                        <td key={c.key} className={c.align}>
                          {c.cell(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </section>
      {!loading && pageCount > 1 && (
        <Pagination
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          total={rows.length}
          onPage={(next) => {
            setPage(next);
            scroller.current?.scrollTo({ top: 0 });
          }}
        />
      )}
    </div>
  );
}
