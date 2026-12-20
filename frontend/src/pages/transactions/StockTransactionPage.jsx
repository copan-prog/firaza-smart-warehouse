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
  MOVEMENT_TYPES,
  createMovement,
  deleteMovement,
  getMovements,
  getMovementsForExport,
  updateMovement,
} from '../../services/stockService';
import {
  buildDownloadDateSlug,
  exportExcelReport,
} from '../../utils/excelExport';
import {
  formatCurrency,
  formatDateLong,
  formatMovementDateTimeParts,
  formatNumber,
  getJakartaMonthYear,
} from '../../utils/formatters';
import StockTransactionModal from './StockTransactionModal';

const ITEMS_PER_PAGE = 10;
const ALL_TYPES = 'ALL';
const ALL_MONTHS = 'ALL';
const MIN_FILTER_YEAR = 2020;
const EXPORT_REPORT_TITLE = 'Data Transaksi Stok - Firaza';
const EXPORT_SHEET_NAME = 'Transaksi Stok';
const EXPORT_EXCEL_HEADERS = [
  'No',
  'Tanggal',
  'Jenis',
  'SKU',
  'Nama Barang',
  'Jumlah',
  'Stock Akhir',
  'Sumber',
  'Harga Satuan',
  'Harga Total',
  'Catatan',
];

const TYPE_FILTER_OPTIONS = [
  { value: ALL_TYPES, label: 'Semua jenis' },
  { value: MOVEMENT_TYPES.STOCK_IN, label: 'Stock-In' },
  { value: MOVEMENT_TYPES.STOCK_OUT, label: 'Stock-Out' },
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

const MOVEMENT_BADGE_STYLES = {
  [MOVEMENT_TYPES.STOCK_IN]: 'bg-[#E7F5EC] text-[#237546]',
  [MOVEMENT_TYPES.STOCK_OUT]: 'bg-[#FCEAE8] text-[#C53030]',
};

export default function StockTransactionPage() {
  const { isMobileSidebarOpen, toggleSidebar } = useOutletContext();
  const { showToast } = useToast();

  const [initialPeriod] = useState(() => getJakartaMonthYear(new Date().toISOString()));

  const [items, setItems] = useState([]);
  const [movements, setMovements] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [typeFilter, setTypeFilter] = useState(ALL_TYPES);
  const [searchQuery, setSearchQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState(String(initialPeriod.month));
  const [yearFilter, setYearFilter] = useState(String(initialPeriod.year));
  const [currentPage, setCurrentPage] = useState(1);

  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingMovement, setEditingMovement] = useState(null);
  const [deletingMovement, setDeletingMovement] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [createdSuccessMovement, setCreatedSuccessMovement] = useState(null);

  const reloadData = useCallback(async () => {
    try {
      const [itemsData, movementsData] = await Promise.all([getItems(), getMovements()]);
      setItems(itemsData);
      setMovements(movementsData);
    } catch (error) {
      showToast(error.message || 'Gagal memuat ulang data transaksi stok.', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;

    Promise.all([getItems(), getMovements()])
      .then(([itemsData, movementsData]) => {
        if (!active) return;
        setItems(itemsData);
        setMovements(movementsData);

        if (movementsData.length > 0) {
          const latestPeriod = getJakartaMonthYear(movementsData[0].created_at);
          setMonthFilter(String(latestPeriod.month));
          setYearFilter(String(latestPeriod.year));
        }
      })
      .catch((error) => {
        if (active) {
          showToast(error.message || 'Gagal memuat data transaksi stok.', 'error');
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

    for (const movement of movements) {
      const { year } = getJakartaMonthYear(movement.created_at);
      if (Number.isInteger(year)) {
        yearsSet.add(year);
      }
    }

    return Array.from(yearsSet)
      .sort((a, b) => b - a)
      .map((year) => ({ value: String(year), label: String(year) }));
  }, [initialPeriod.year, movements, yearFilter]);

  const periodMovements = useMemo(() => {
    return movements.filter((movement) => {
      const { month, year } = getJakartaMonthYear(movement.created_at);
      const matchesYear = String(year) === yearFilter;
      const matchesMonth = monthFilter === ALL_MONTHS || String(month) === monthFilter;
      return matchesYear && matchesMonth;
    });
  }, [movements, monthFilter, yearFilter]);

  const summary = useMemo(() => {
    const totalFinishedGoodsStock = items
      .filter((item) => item.category === ITEM_CATEGORIES.FINISHED_GOODS)
      .reduce((total, item) => total + Number(item.current_stock || 0), 0);

    let stockInCount = 0;
    let stockInTotalPrice = 0;
    let stockOutCount = 0;
    let stockOutTotalPrice = 0;

    for (const movement of periodMovements) {
      const price = Number(movement.total_price || 0);
      if (movement.movement_type === MOVEMENT_TYPES.STOCK_IN) {
        stockInCount += 1;
        stockInTotalPrice += price;
      } else if (movement.movement_type === MOVEMENT_TYPES.STOCK_OUT) {
        stockOutCount += 1;
        stockOutTotalPrice += price;
      }
    }

    return {
      totalFinishedGoodsStock,
      stockInCount,
      stockInTotalPrice,
      stockOutCount,
      stockOutTotalPrice,
    };
  }, [items, periodMovements]);

  const filteredMovements = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return periodMovements.filter((movement) => {
      const matchesType = typeFilter === ALL_TYPES || movement.movement_type === typeFilter;
      if (!matchesType) return false;

      if (!normalizedQuery) return true;

      return movement.item_name.toLowerCase().includes(normalizedQuery);
    });
  }, [periodMovements, typeFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredMovements.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedMovements = useMemo(() => {
    const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredMovements.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredMovements, safePage]);

  const handleOpenCreate = () => {
    setEditingMovement(null);
    setIsFormModalOpen(true);
  };

  const handleOpenEdit = (movement) => {
    setEditingMovement(movement);
    setIsFormModalOpen(true);
  };

  const handleCloseFormModal = () => {
    setIsFormModalOpen(false);
    setEditingMovement(null);
  };

  const handleSaveMovement = async (payload) => {
    if (editingMovement) {
      const updatedMovement = await updateMovement(editingMovement.id, payload);
      await reloadData();
      const updatedPeriod = getJakartaMonthYear(updatedMovement.created_at);
      if (monthFilter !== ALL_MONTHS) {
        setMonthFilter(String(updatedPeriod.month));
      }
      setYearFilter(String(updatedPeriod.year));
      setCurrentPage(1);
      showToast(
        `Transaksi "${updatedMovement.item_name}" berhasil diperbarui.`,
        'success',
      );
      return;
    }

    const createdMovement = await createMovement(payload);
    await reloadData();

    const createdPeriod = getJakartaMonthYear(createdMovement.created_at);
    if (monthFilter !== ALL_MONTHS) {
      setMonthFilter(String(createdPeriod.month));
    }
    setYearFilter(String(createdPeriod.year));
    setCurrentPage(1);
    setCreatedSuccessMovement(createdMovement);
  };

  const handleOpenDelete = (movement) => {
    setDeletingMovement(movement);
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const exportMovements = await getMovementsForExport({
        month: monthFilter,
        year: yearFilter,
      });

      const rows = exportMovements.map((movement, index) => {
        const { date, time } = formatMovementDateTimeParts(movement.created_at);
        const numericUnitPrice = Number(movement.unit_price);
        const unitPriceCell =
          Number.isFinite(numericUnitPrice) && numericUnitPrice > 0 ? numericUnitPrice : '-';
        const totalPriceCell = Number(movement.total_price) || 0;
        return [
          index + 1,
          `${date} ${time}`,
          movement.movement_type,
          movement.item_sku || '-',
          movement.item_name,
          Number(movement.quantity) || 0,
          Number(movement.resulting_stock) || 0,
          movement.channel || '-',
          unitPriceCell,
          totalPriceCell,
          movement.notes || '-',
        ];
      });

      const filename = `transaksi-stok-firaza-${buildDownloadDateSlug()}.xlsx`;
      await exportExcelReport({
        filename,
        sheetName: EXPORT_SHEET_NAME,
        title: EXPORT_REPORT_TITLE,
        headers: EXPORT_EXCEL_HEADERS,
        rows,
      });

      if (rows.length === 0) {
        showToast(
          'Tidak ada data transaksi stok pada periode yang dipilih.',
          'info',
        );
      } else {
        showToast(
          `Berhasil mengekspor ${rows.length} data transaksi stok.`,
          'success',
        );
      }
    } catch (error) {
      showToast(error.message || 'Gagal mengekspor data transaksi stok.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingMovement) return;
    setIsDeleting(true);
    try {
      await deleteMovement(deletingMovement.id);
      showToast(
        `Transaksi "${deletingMovement.item_name}" berhasil dihapus.`,
        'success',
      );
      setDeletingMovement(null);
      await reloadData();
    } catch (error) {
      showToast(error.message || 'Gagal menghapus transaksi stok.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <SidebarToggleButton isOpen={isMobileSidebarOpen} onToggle={toggleSidebar} />
          <h1 className="text-[24px] sm:text-[28px] leading-tight font-bold text-[#182A2A]">Transaksi Stok</h1>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isLoading || isExporting}
            aria-label="Ekspor data transaksi ke Excel"
            className="inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#237546] bg-[#21884D] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#1A6F3E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638] disabled:cursor-not-allowed disabled:opacity-60 sm:w-[120px] sm:text-sm"
          >
            <Download strokeWidth={2.5} className="h-3.5 w-3.5 sm:h-4 sm:w-4"/>
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="group inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-white px-4 text-[13px] font-semibold text-[#157A62] ring-2 ring-[#157A62] ring-inset transition-all duration-150 hover:bg-[#E8F5EF] hover:ring-2 hover:ring-[#157A62] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B4638] sm:text-sm sm:w-[142px]"
          >
            <Plus
              strokeWidth={3}
              className="h-[14px] w-[14px] sm:h-[16px] sm:w-[16px] transition-transform duration-300 ease-out group-hover:rotate-90"
            />
            <span>Transaksi</span>
          </button>
        </div>
      </div>

      <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl bg-[#E2E9E6] p-[1.5px] transition-all duration-300 hover:bg-gradient-to-br hover:from-[#072E1E] hover:via-[#157A62] hover:to-[#2ECC71] hover:shadow-[0_6px_20px_-6px_rgba(7,46,30,0.35)]">
          <div className="h-full rounded-[10.5px] bg-white px-6 py-5">
            <p className="text-xs font-medium text-[#182A2A]">Total Item</p>
            {isLoading ? (
              <div className="mt-2 h-8 w-14 animate-pulse rounded bg-gray-200/80" />
            ) : (
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-xl lg:text-2xl font-bold text-[#157A62]">
                  {formatNumber(summary.totalFinishedGoodsStock)}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#E2E9E6] p-[1.5px] transition-all duration-300 hover:bg-gradient-to-br hover:from-[#072E1E] hover:via-[#157A62] hover:to-[#2ECC71] hover:shadow-[0_6px_20px_-6px_rgba(7,46,30,0.35)]">
          <div className="h-full rounded-[10.5px] bg-white px-6 py-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#237546]">Stock In</p>
              <p className="text-xs text-[#6C7B7B]">Total Harga</p>
            </div>
            {isLoading ? (
              <div className="mt-2 flex items-baseline justify-between gap-3">
                <div className="h-8 w-12 animate-pulse rounded bg-gray-200/80" />
                <div className="h-6 w-28 animate-pulse rounded bg-gray-200/80" />
              </div>
            ) : (
              <div className="mt-2 flex items-baseline justify-between gap-3">
                <span className="text-xl lg:text-2xl font-bold text-[#182A2A]">
                  {formatNumber(summary.stockInCount)}
                </span>
                <span className="truncate text-right text-base font-semibold text-[#182A2A] lg:text-lg">
                  {formatCurrency(summary.stockInTotalPrice)}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#E2E9E6] p-[1.5px] transition-all duration-300 hover:bg-gradient-to-br hover:from-[#072E1E] hover:via-[#157A62] hover:to-[#2ECC71] hover:shadow-[0_6px_20px_-6px_rgba(7,46,30,0.35)]">
          <div className="h-full rounded-[10.5px] bg-white px-6 py-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#C53030]">Stock Out</p>
              <p className="text-xs text-[#6C7B7B]">Total Harga</p>
            </div>
            {isLoading ? (
              <div className="mt-2 flex items-baseline justify-between gap-3">
                <div className="h-8 w-12 animate-pulse rounded bg-gray-200/80" />
                <div className="h-6 w-28 animate-pulse rounded bg-gray-200/80" />
              </div>
            ) : (
              <div className="mt-2 flex items-baseline justify-between gap-3">
                <span className="text-xl lg:text-2xl font-bold text-[#182A2A]">
                  {formatNumber(summary.stockOutCount)}
                </span>
                <span className="truncate text-right text-base font-semibold text-[#182A2A] lg:text-lg">
                  {formatCurrency(summary.stockOutTotalPrice)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E9E6] bg-white p-3.5 sm:grid-cols-12 lg:flex lg:flex-row lg:items-center">
        <FilterDropdown
          value={typeFilter}
          options={TYPE_FILTER_OPTIONS}
          ariaLabel="Filter jenis transaksi"
          className="col-span-2 w-full sm:order-2 sm:col-span-5 lg:order-1 lg:w-[182px]"
          onChange={(selectedType) => {
            setTypeFilter(selectedType);
            setCurrentPage(1);
          }}
        />

        <div className="relative col-span-2 w-full sm:order-1 sm:col-span-12 lg:order-2 lg:w-auto lg:flex-1">
          <Search
            strokeWidth={3}
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6C7B7B]"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari nama item..."
            className="h-10 w-full rounded-lg bg-white pr-4 pl-10 text-[13px] text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#6C7B7B] hover:ring-2 hover:ring-[#83B6A7] focus:bg-white focus:ring-2 focus:ring-[#157A62] focus:outline-none"
          />
        </div>

        <FilterDropdown
          value={monthFilter}
          options={MONTH_FILTER_OPTIONS}
          ariaLabel="Filter bulan transaksi"
          className="col-span-1 w-full sm:order-3 sm:col-span-4 lg:order-3 lg:w-[144px]"
          onChange={(selectedMonth) => {
            setMonthFilter(selectedMonth);
            setCurrentPage(1);
          }}
        />

        <FilterDropdown
          value={yearFilter}
          options={yearOptions}
          ariaLabel="Filter tahun transaksi"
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
        ) : movements.length === 0 ? (
          <EmptyState
            singleLine
            title="Belum ada transaksi stok"
            description="Catat transaksi Stock-In atau Stock-Out pertama untuk memantau riwayat mutasi."
          />
        ) : paginatedMovements.length === 0 ? (
          <EmptyState
            title="Transaksi tidak ditemukan"
            description="Coba ubah kata kunci pencarian, jenis transaksi, atau filter periode bulan dan tahun."
          />
        ) : (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <colgroup>
                <col className="w-[6%]" />
                <col className="w-[14%]" />
                <col className="w-[21%]" />
                <col className="w-[10%]" />
                <col className="w-[12%]" />
                <col className="w-[13%]" />
                <col className="w-[16%]" />
                <col className="w-[8%]" />
              </colgroup>
              <thead className="border-b border-[#E2E9E6] bg-[#F3F6F5] text-xs font-medium text-[#6C7B7B]">
                <tr>
                  <th className="py-3.5 pr-3 pl-6 whitespace-nowrap">No</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Tanggal</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Item</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Jenis</th>
                  <th className="px-4 py-3.5 whitespace-nowrap text-center">Stok akhir</th>
                  <th className="px-4 py-3.5 whitespace-nowrap text-center">Jumlah</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Sumber</th>
                  <th className="py-3.5 pr-6 pl-4 text-center whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9E6]">
                {paginatedMovements.map((movement, index) => {
                  const rowNumber = (safePage - 1) * ITEMS_PER_PAGE + index + 1;
                  const isStockIn = movement.movement_type === MOVEMENT_TYPES.STOCK_IN;
                  const badgeStyle =
                    MOVEMENT_BADGE_STYLES[movement.movement_type] ?? 'bg-gray-100 text-gray-700';
                  const formattedQty = `${isStockIn ? '+' : '−'}${formatNumber(movement.quantity)} ${movement.item_unit}`;
                  const { date, time } = formatMovementDateTimeParts(movement.created_at);

                  return (
                    <tr key={movement.id} className="transition-colors hover:bg-gray-100/60">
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
                          title={movement.item_name}
                          className="block max-w-[190px] truncate"
                        >
                          {movement.item_name}
                        </span>
                        {movement.is_auto_packaging && movement.parent_item_name ? (
                          <span
                            title={`Kemasan · ${movement.parent_item_name}`}
                            className="mt-0.5 block max-w-[190px] truncate text-[11px] font-normal text-[#6C7B7B]"
                          >
                            Kemasan · {movement.parent_item_name}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex min-w-[90px] items-center rounded-[6px] px-3 py-1 text-[11px] font-medium ${badgeStyle}`}
                        >
                          {movement.movement_type}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-center text-[#344C47]">
                        {formatNumber(movement.resulting_stock)} {movement.item_unit}
                      </td>
                      <td
                        className={`px-4 py-3.5 font-medium whitespace-nowrap text-center ${
                          isStockIn ? 'text-[#237546]' : 'text-[#C53030]'
                        }`}
                      >
                        {formattedQty}
                      </td>
                      <td className="px-4 py-3.5 text-[#344C47]">
                        <span
                          title={movement.channel}
                          className="block max-w-[150px] truncate"
                        >
                          {movement.channel}
                        </span>
                      </td>
                      <td className="py-3.5 pr-6 pl-4 whitespace-nowrap">
                        {!movement.is_auto_packaging ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(movement)}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#C45A0A] transition-colors hover:border-[#C45A0A]/40 hover:bg-[#FFF4EC] hover:text-[#9E4505]"
                              title="Edit transaksi"
                              aria-label={`Edit transaksi ${movement.item_name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(movement.is_delete_locked)}
                              onClick={() => handleOpenDelete(movement)}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#E2E9E6] bg-white text-[#E11D48] transition-colors hover:border-[#E11D48]/40 hover:bg-[#FFF1F2] hover:text-[#BE123C] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-[#E2E9E6] disabled:hover:bg-white disabled:hover:text-[#E11D48]"
                              title={
                                movement.is_delete_locked
                                  ? 'Item terpakai'
                                  : 'Hapus transaksi'
                              }
                              aria-label={`Hapus transaksi ${movement.item_name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && filteredMovements.length > 0 ? (
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={filteredMovements.length}
            pageSize={ITEMS_PER_PAGE}
            itemLabel="transaksi"
            onPageChange={setCurrentPage}
          />
        ) : null}
      </div>

      {isFormModalOpen ? (
        <StockTransactionModal
          key={editingMovement?.id ?? 'new'}
          isOpen={isFormModalOpen}
          onClose={handleCloseFormModal}
          items={items}
          initialMovement={editingMovement}
          onSubmit={handleSaveMovement}
        />
      ) : null}

      <ConfirmDeleteModal
        isOpen={Boolean(deletingMovement)}
        onClose={() => setDeletingMovement(null)}
        onConfirm={handleConfirmDelete}
        title="Hapus Transaksi"
        confirmLabel="Ya, Hapus"
        isSubmitting={isDeleting}
      >
        {deletingMovement ? (
          <p>
            <span>
              Apakah anda yakin ingin menghapus{' '}
              {deletingMovement.movement_type === MOVEMENT_TYPES.STOCK_IN
                ? 'Stock In'
                : 'Stock Out'}{' '}
              item{' '}
            </span>
            <span className="font-semibold text-[#343636]">{deletingMovement.item_name}</span>
            <span> pada tanggal transaksi </span>
            <span className="font-semibold text-[#343636]">
              {formatDateLong(deletingMovement.created_at)}
            </span>
            <span>?</span>
          </p>
        ) : null}
      </ConfirmDeleteModal>

      <ConfirmSuccessModal
        isOpen={Boolean(createdSuccessMovement)}
        onClose={() => setCreatedSuccessMovement(null)}
        title="Transaksi Berhasil"
      >
        {createdSuccessMovement ? (
          <>
            <span>
              Anda berhasil melakukan{' '}
              {createdSuccessMovement.movement_type === MOVEMENT_TYPES.STOCK_IN
                ? 'Stock In'
                : 'Stock Out'}{' '}
              sebanyak{' '}
            </span>
            <span className="font-semibold text-[#343636]">
              {formatNumber(createdSuccessMovement.quantity)} {createdSuccessMovement.item_unit}
            </span>
            <span> pada item </span>
            <span className="font-semibold text-[#343636]">
              {createdSuccessMovement.item_name}
            </span>
            <span>.</span>
          </>
        ) : null}
      </ConfirmSuccessModal>
    </div>
  );
}
