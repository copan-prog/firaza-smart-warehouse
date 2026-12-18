import { ChevronLeft, ChevronRight } from 'lucide-react';

const MAX_VISIBLE_PAGES = 3;

function getVisiblePages(currentPage, totalPages) {
  if (totalPages <= MAX_VISIBLE_PAGES) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const startPage = Math.max(1, Math.min(currentPage - 1, totalPages - MAX_VISIBLE_PAGES + 1));
  return Array.from({ length: MAX_VISIBLE_PAGES }, (_, index) => startPage + index);
}

export default function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize = 8,
  itemLabel = 'item',
  onPageChange,
}) {
  const safeTotalPages = Math.max(1, totalPages);
  const pages = getVisiblePages(currentPage, safeTotalPages);
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-[#E2E9E6] px-6 py-4 sm:flex-row">
      <p className="text-xs text-[#6C7B7B]">
        Menampilkan {startItem}–{endItem} dari {totalItems} {itemLabel}
      </p>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          className="inline-flex h-8 w-9 items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#182A2A] hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Halaman sebelumnya"
        >
          <ChevronLeft strokeWidth={2} className="h-4 w-4" />
        </button>

        {pages.map((page) => {
          const isActive = page === currentPage;
          return (
            <button
              key={page}
              type="button"
              onClick={() => onPageChange(page)}
              className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-semibold transition-colors ${isActive
                  ? 'border-[#157A62] bg-[#157A62] text-white'
                  : 'border-[#E2E9E6] bg-white text-[#6C7B7B] hover:bg-gray-50'
                }`}
            >
              {page}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= safeTotalPages}
          className="inline-flex h-8 w-9 items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#182A2A] hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Halaman berikutnya"
        >
          <ChevronRight strokeWidth={2} className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
