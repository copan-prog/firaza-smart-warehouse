import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import ConfirmDeleteModal from '../../components/ui/ConfirmDeleteModal';
import ConfirmSuccessModal from '../../components/ui/ConfirmSuccessModal';
import EmptyState from '../../components/ui/EmptyState';
import FilterDropdown from '../../components/ui/FilterDropdown';
import Pagination from '../../components/ui/Pagination';
import SidebarToggleButton from '../../components/ui/SidebarToggleButton';
import TableSkeleton from '../../components/ui/TableSkeleton';
import { useToast } from '../../hooks/useToast';
import { ITEM_CATEGORIES, getItems } from '../../services/itemService';
import {
  createOpname,
  deleteOpname,
  getOpnames,
  getOpnamesForExport,
  updateOpname,
} from '../../services/stockService';
import {
  buildDownloadDateSlug,
  exportExcelReport,
} from '../../utils/excelExport';
import {
  formatDateLong,
  formatMovementDateTimeParts,
  formatNumber,
  getJakartaMonthYear,
} from '../../utils/formatters';
import StockOpnameModal from './StockOpnameModal';

const ITEMS_PER_PAGE = 10;
const ALL_CATEGORIES = 'ALL';
const ALL_MONTHS = 'ALL';
const MIN_FILTER_YEAR = 2020;
const EXPORT_REPORT_TITLE = 'Stock Opname - Firaza';
const EXPORT_SHEET_NAME = 'Stock Opname';
const EXPORT_EXCEL_HEADERS = [
  'No',
  'Tanggal',
  'SKU',
  'Nama Barang',
  'Stok Sistem',
  'Stok Fisik',
  'Selisih',
  'Catatan',
];

const CATEGORY_FILTER_OPTIONS = [
  { value: ALL_CATEGORIES, label: 'Semua' },
  { value: ITEM_CATEGORIES.FINISHED_GOODS, label: 'Barang Jadi' },
  { value: ITEM_CATEGORIES.PACKAGING_MATERIAL, label: 'Bahan Kemasan' },
];

const MONTH_FILTER_OPTIONS = [
  { value: ALL_MONTHS, label: 'Semua Bulan' },
  { value: '1', label: 'Januari' },
  { value: '2', label: 'Februari' },
  { value: '3', label: 'Maret' },
  { value: '4', label: 'April' },
  { value: '5', label: 'Mei' },
  { value: '6', label: 'Juni' },
  { value: '7', label: 'Juli' },
  { value: '8', label: 'Agustus' },
  { value: '9', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

function getDifferenceBadgeMeta(difference, unit) {
  const numericDiff = Number(difference) || 0;
  if (numericDiff > 0) {
    return {
      label: `+${formatNumber(numericDiff)} ${unit}`,
      className: 'bg-[#E7F5EC] text-[#237546]',
    };
  }
  if (numericDiff < 0) {
    return {
      label: `−${formatNumber(Math.abs(numericDiff))} ${unit}`,
      className: 'bg-[#FCEAE8] text-[#B34438]',
    };
  }
  return {
    label: `0 ${unit}`,
    className: 'bg-[#F0F3F2] text-[#6C7B7B]',
  };
}

export default function StockOpnamePage() {
  const { isMobileSidebarOpen, toggleSidebar } = useOutletContext();
  const { showToast } = useToast();

  const [initialPeriod] = useState(() => getJakartaMonthYear(new Date().toISOString()));

  const [items, setItems] = useState([]);
  const [opnames, setOpnames] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES);
  const [searchQuery, setSearchQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState(String(initialPeriod.month));
  const [yearFilter, setYearFilter] = useState(String(initialPeriod.year));
  const [currentPage, setCurrentPage] = useState(1);

  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingOpname, setEditingOpname] = useState(null);
  const [deletingOpname, setDeletingOpname] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [createdSuccessOpname, setCreatedSuccessOpname] = useState(null);

  const reloadData = useCallback(async () => {
    try {
      const [itemsData, opnamesData] = await Promise.all([getItems(), getOpnames()]);
      setItems(itemsData);
      setOpnames(opnamesData);
    } catch (error) {
      showToast(error.message || 'Gagal memuat ulang data stock opname.', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;

    Promise.all([getItems(), getOpnames()])
      .then(([itemsData, opnamesData]) => {
        if (!active) return;
        setItems(itemsData);
        setOpnames(opnamesData);

        if (opnamesData.length > 0) {
          const latestPeriod = getJakartaMonthYear(opnamesData[0].audited_at);
          setMonthFilter(String(latestPeriod.month));
          setYearFilter(String(latestPeriod.year));
        }
      })
      .catch((error) => {
        if (active) {
          showToast(error.message || 'Gagal memuat data stock opname.', 'error');
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [showToast]);

  const yearOptions = useMemo(() => {
    const yearsSet = new Set();
    const maxYear = Math.max(initialPeriod.year, Number(yearFilter) || initialPeriod.year);

    for (let year = maxYear; year >= MIN_FILTER_YEAR; year -= 1) {
      yearsSet.add(year);
    }

    for (const opname of opnames) {
      const { year } = getJakartaMonthYear(opname.audited_at);
      if (Number.isInteger(year)) {
        yearsSet.add(year);
      }
    }

    return Array.from(yearsSet)
      .sort((a, b) => b - a)
      .map((year) => ({ value: String(year), label: String(year) }));
  }, [initialPeriod.year, opnames, yearFilter]);

  const periodOpnames = useMemo(() => {
    return opnames.filter((opname) => {
      const { month, year } = getJakartaMonthYear(opname.audited_at);
      const matchesYear = String(year) === yearFilter;
      const matchesMonth = monthFilter === ALL_MONTHS || String(month) === monthFilter;
      return matchesYear && matchesMonth;
    });
  }, [opnames, monthFilter, yearFilter]);

  const filteredOpnames = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return periodOpnames.filter((opname) => {
      const matchesCategory =
        categoryFilter === ALL_CATEGORIES || opname.item_category === categoryFilter;
      if (!matchesCategory) return false;

      if (!normalizedQuery) return true;

      return (
        opname.item_name.toLowerCase().includes(normalizedQuery) ||
        String(opname.reason ?? '').toLowerCase().includes(normalizedQuery)
      );
    });
  }, [periodOpnames, categoryFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredOpnames.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedOpnames = useMemo(() => {
    const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredOpnames.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredOpnames, safePage]);

  const handleOpenCreate = () => {
    setEditingOpname(null);
    setIsFormModalOpen(true);
  };

  const handleOpenEdit = (opname) => {
    setEditingOpname(opname);
    setIsFormModalOpen(true);
  };

  const handleCloseFormModal = () => {
    setIsFormModalOpen(false);
    setEditingOpname(null);
  };

  const handleSaveOpname = async (payload) => {
    if (editingOpname) {
      const updatedOpname = await updateOpname(editingOpname.id, payload);
      await reloadData();
      showToast(`Data audit "${updatedOpname.item_name}" berhasil diperbarui.`, 'success');
      return;
    }

    const createdOpname = await createOpname(payload);
    await reloadData();

    const createdPeriod = getJakartaMonthYear(createdOpname.audited_at);
    if (monthFilter !== ALL_MONTHS) {
      setMonthFilter(String(createdPeriod.month));
    }
    setYearFilter(String(createdPeriod.year));
    if (
      categoryFilter !== ALL_CATEGORIES &&
      createdOpname.item_category !== categoryFilter
    ) {
      setCategoryFilter(ALL_CATEGORIES);
    }
    setCurrentPage(1);
    setCreatedSuccessOpname(createdOpname);
  };

  const handleOpenDelete = (opname) => {
    setDeletingOpname(opname);
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const exportOpnames = await getOpnamesForExport({
        month: monthFilter,
        year: yearFilter,
      });

      const rows = exportOpnames.map((opname, index) => {
        const { date, time } = formatMovementDateTimeParts(opname.audited_at);
        return [
          index + 1,
          `${date} ${time}`,
          opname.item_sku || '-',
          opname.item_name,
          Number(opname.system_stock) || 0,
          Number(opname.actual_stock) || 0,
          Number(opname.difference) || 0,
          opname.reason || '-',
        ];
      });

      const filename = `stock-opname-firaza-${buildDownloadDateSlug()}.xlsx`;
      await exportExcelReport({
        filename,
        sheetName: EXPORT_SHEET_NAME,
        title: EXPORT_REPORT_TITLE,
        headers: EXPORT_EXCEL_HEADERS,
        rows,
      });

      if (rows.length === 0) {
        showToast(
          'Tidak ada data stock opname pada periode yang dipilih.',
          'info',
        );
      } else {
        showToast(
          `Berhasil mengekspor ${rows.length} data stock opname.`,
          'success',
        );
      }
    } catch (error) {
      showToast(error.message || 'Gagal mengekspor data stock opname.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingOpname) return;
    setIsDeleting(true);
    try {
      await deleteOpname(deletingOpname.id);
      showToast(`Data audit "${deletingOpname.item_name}" berhasil dihapus.`, 'success');
      setDeletingOpname(null);
      await reloadData();
    } catch (error) {
      showToast(error.message || 'Gagal menghapus data stock opname.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <SidebarToggleButton isOpen={isMobileSidebarOpen} onToggle={toggleSidebar} />
          <h1 className="text-[24px] leading-tight font-bold text-[#182A2A] sm:text-[28px]">
            Stock Opname
          </h1>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isLoading || isExporting}
            aria-label="Ekspor data stock opname ke Excel"
            className="inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#237546] bg-[#21884D] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#1A6F3E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638] disabled:cursor-not-allowed disabled:opacity-60 sm:w-[120px] sm:text-sm"
          >
            <Download strokeWidth={2.5} className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="group inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-white px-4 text-[13px] font-semibold text-[#157A62] ring-2 ring-[#157A62] ring-inset transition-all duration-150 hover:bg-[#E8F5EF] hover:ring-2 hover:ring-[#157A62] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638] sm:w-[148px] sm:text-sm"
          >
            <Plus
              strokeWidth={3}
              className="h-[14px] w-[14px] transition-transform duration-300 ease-out group-hover:rotate-90 sm:h-[16px] sm:w-[16px]"
            />
            <span>Audit Stock</span>
          </button>
        </div>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-3 rounded-xl border border-[#E2E9E6] bg-white p-3.5 sm:grid-cols-12 lg:flex lg:flex-row lg:items-center">
        <FilterDropdown
          value={categoryFilter}
          options={CATEGORY_FILTER_OPTIONS}
          ariaLabel="Filter kategori item"
          className="col-span-2 w-full sm:order-2 sm:col-span-5 lg:order-1 lg:w-[182px]"
          onChange={(selectedCategory) => {
            setCategoryFilter(selectedCategory);
            setCurrentPage(1);
          }}
        />

        <div className="relative col-span-2 w-full sm:order-1 sm:col-span-12 lg:order-2 lg:w-auto lg:flex-1">
          <Search
            strokeWidth={2.5}
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6C7B7B]"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari nama item atau catatan audit..."
            className="h-10 w-full rounded-lg bg-white pr-4 pl-10 text-[13px] text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#6C7B7B] hover:ring-2 hover:ring-[#83B6A7] focus:bg-white focus:ring-2 focus:ring-[#157A62] focus:outline-none"
          />
        </div>

        <FilterDropdown
          value={monthFilter}
          options={MONTH_FILTER_OPTIONS}
          ariaLabel="Filter bulan audit"
          className="col-span-1 w-full sm:order-3 sm:col-span-4 lg:order-3 lg:w-[144px]"
          onChange={(selectedMonth) => {
            setMonthFilter(selectedMonth);
            setCurrentPage(1);
          }}
        />

        <FilterDropdown
          value={yearFilter}
          options={yearOptions}
          ariaLabel="Filter tahun audit"
          className="col-span-1 w-full sm:order-4 sm:col-span-3 lg:order-4 lg:w-[104px]"
          onChange={(selectedYear) => {
            setYearFilter(selectedYear);
            setCurrentPage(1);
          }}
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E9E6] bg-white">
        {isLoading ? (
          <TableSkeleton columns={8} />
        ) : opnames.length === 0 ? (
          <EmptyState
            singleLine
            title="Belum ada data stock opname"
            description="Catat hasil audit stok fisik pertama untuk mencocokkan stok sistem dengan gudang."
          />
        ) : paginatedOpnames.length === 0 ? (
          <EmptyState
            title="Data audit tidak ditemukan"
            description="Coba ubah kata kunci pencarian, kategori item, atau filter periode bulan dan tahun."
          />
        ) : (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <colgroup>
                <col className="w-[6%]" />
                <col className="w-[13%]" />
                <col className="w-[20%]" />
                <col className="w-[12%]" />
                <col className="w-[12%]" />
                <col className="w-[12%]" />
                <col className="w-[17%]" />
                <col className="w-[8%]" />
              </colgroup>
              <thead className="border-b border-[#E2E9E6] bg-[#F3F6F5] text-xs font-medium text-[#6C7B7B]">
                <tr>
                  <th className="py-3.5 pr-3 pl-6 whitespace-nowrap">No</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Tanggal Audit</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Nama Item</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Stok Sistem</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Stok Fisik</th>
                  <th className="px-4 py-3.5 text-center whitespace-nowrap">Selisih</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Catatan</th>
                  <th className="py-3.5 pr-6 pl-4 text-center whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9E6]">
                {paginatedOpnames.map((opname, index) => {
                  const rowNumber = (safePage - 1) * ITEMS_PER_PAGE + index + 1;
                  const { date, time } = formatMovementDateTimeParts(opname.audited_at);
                  const diffBadge = getDifferenceBadgeMeta(opname.difference, opname.item_unit);

                  return (
                    <tr key={opname.id} className="transition-colors hover:bg-gray-100/60">
                      <td className="py-3.5 pr-3 pl-6 font-medium whitespace-nowrap text-[#526461]">
                        {rowNumber}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col leading-tight">
                          <span className="font-medium text-[#344C47]">{date}</span>
                          <span className="mt-0.5 text-[11px] text-[#6C7B7B]">{time}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-[#182A2A]">
                        <span
                          title={opname.item_name}
                          className="block max-w-[200px] truncate"
                        >
                          {opname.item_name}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap text-[#344C47]">
                        {formatNumber(opname.system_stock)} {opname.item_unit}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap text-[#344C47]">
                        {formatNumber(opname.actual_stock)} {opname.item_unit}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex min-w-[78px] items-center justify-center rounded-[6px] px-2.5 py-1 text-[11px] font-semibold ${diffBadge.className}`}
                        >
                          {diffBadge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-[#344C47]">
                        <span
                          title={opname.reason || '-'}
                          className="block max-w-[220px] truncate"
                        >
                          {opname.reason || '-'}
                        </span>
                      </td>
                      <td className="py-3.5 pr-6 pl-4 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(opname)}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#00559B] transition-colors hover:border-[#00559B]/40 hover:bg-[#EBF4FF] hover:text-[#00447C]"
                            title="Edit audit stok"
                            aria-label={`Edit audit ${opname.item_name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(opname.is_delete_locked)}
                            onClick={() => handleOpenDelete(opname)}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#E11D48] transition-colors hover:border-[#E11D48]/40 hover:bg-[#FFF1F2] hover:text-[#BE123C] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-[#E2E9E6] disabled:hover:bg-white disabled:hover:text-[#E11D48]"
                            title={
                              opname.is_delete_locked
                                ? 'Item terpakai'
                                : 'Hapus audit stok'
                            }
                            aria-label={`Hapus audit ${opname.item_name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && filteredOpnames.length > 0 ? (
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={filteredOpnames.length}
            pageSize={ITEMS_PER_PAGE}
            itemLabel="data audit stok"
            onPageChange={setCurrentPage}
          />
        ) : null}
      </div>

      {isFormModalOpen ? (
        <StockOpnameModal
          key={editingOpname?.id ?? 'new'}
          isOpen={isFormModalOpen}
          onClose={handleCloseFormModal}
          items={items}
          initialOpname={editingOpname}
          onSubmit={handleSaveOpname}
        />
      ) : null}

      <ConfirmDeleteModal
        isOpen={Boolean(deletingOpname)}
        onClose={() => setDeletingOpname(null)}
        onConfirm={handleConfirmDelete}
        title="Hapus Stock Opname"
        confirmLabel="Ya, Hapus"
        isSubmitting={isDeleting}
      >
        {deletingOpname ? (
          <p>
            <span>Apakah anda yakin ingin menghapus item </span>
            <span className="font-semibold text-[#343636]">{deletingOpname.item_name}</span>
            <span> pada tanggal audit </span>
            <span className="font-semibold text-[#343636]">
              {formatDateLong(deletingOpname.audited_at)}
            </span>
            <span>?</span>
          </p>
        ) : null}
      </ConfirmDeleteModal>

      <ConfirmSuccessModal
        isOpen={Boolean(createdSuccessOpname)}
        onClose={() => setCreatedSuccessOpname(null)}
        title="Berhasil Audit Stock"
      >
        {createdSuccessOpname ? (
          <p>
            <span>Anda berhasil menyelaraskan stock pada item </span>
            <span className="font-semibold text-[#343636]">{createdSuccessOpname.item_name}</span>
            <span> dengan kode </span>
            <span className="font-semibold text-[#343636]">{createdSuccessOpname.item_sku}</span>
          </p>
        ) : null}
      </ConfirmSuccessModal>
    </div>
  );
}
