import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from './Button';

interface PaginationProps {
  /** Zero-based. */
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}

export default function Pagination({ page, pageCount, pageSize, total, onPage }: PaginationProps) {
  const first = page * pageSize + 1;
  return (
    <nav aria-label="Table pages" className="pagination">
      <span aria-live="polite">
        {first}–{Math.min(total, first + pageSize - 1)} of {total}
      </span>
      <div>
        <Button
          size="sm"
          icon={ChevronLeft}
          aria-label="Previous page"
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
        />
        <Button
          size="sm"
          icon={ChevronRight}
          aria-label="Next page"
          disabled={page >= pageCount - 1}
          onClick={() => onPage(page + 1)}
        />
      </div>
    </nav>
  );
}
