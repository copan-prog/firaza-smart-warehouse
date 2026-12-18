import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import EmptyState from '../../components/ui/EmptyState';
import SidebarToggleButton from '../../components/ui/SidebarToggleButton';
import StatusBadge from '../../components/ui/StatusBadge';
import TableSkeleton from '../../components/ui/TableSkeleton';
import { useToast } from '../../hooks/useToast';
import {
  getDashboardOverview,
  getDashboardStockReport,
} from '../../services/dashboardService';
import { formatNumber, getJakartaMonthYear } from '../../utils/formatters';
import PriorityReasonModal from '../inventory/PriorityReasonModal';
import StockReportChart from './StockReportChart';

const MIN_FILTER_YEAR = 2020;

const MONTH_OPTIONS = [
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

const SUMMARY_CARD_CONFIG = [
  {
    key: 'totalItems',
    label: 'Total Item',
    valueColorClass: 'text-[#157A62]',
  },
  {
    key: 'restockPriorityCount',
    label: 'Restock Priority',
    valueColorClass: 'text-[#B34438]',
  },
  {
    key: 'needAttentionCount',
    label: 'Need Attention',
    valueColorClass: 'text-[#936011]',
  },
  {
    key: 'packagingBottleneckCount',
    label: 'Bottleneck Kemasan',
    valueColorClass: 'text-[#B34438]',
  },
];

export default function DashboardPage() {
  const { isMobileSidebarOpen, toggleSidebar } = useOutletContext();
  const { showToast } = useToast();

  const [initialPeriod] = useState(() => getJakartaMonthYear(new Date().toISOString()));

  const [summary, setSummary] = useState({
    totalItems: 0,
    restockPriorityCount: 0,
    needAttentionCount: 0,
    packagingBottleneckCount: 0,
  });
  const [restockPriorityItems, setRestockPriorityItems] = useState([]);
  const [availableYears, setAvailableYears] = useState([]);
  const [stockReport, setStockReport] = useState(null);

  const [selectedMonth, setSelectedMonth] = useState(String(initialPeriod.month));
  const [selectedYear, setSelectedYear] = useState(String(initialPeriod.year));

  const [isOverviewLoading, setIsOverviewLoading] = useState(true);
  const [isReportLoading, setIsReportLoading] = useState(true);
  const [priorityTarget, setPriorityTarget] = useState(null);
  const latestReportRequestRef = useRef(0);

  useEffect(() => {
    let active = true;

    getDashboardOverview()
      .then((overview) => {
        if (!active) return;
        setSummary(overview.summary);
        setRestockPriorityItems(overview.restockPriorityItems);
        setAvailableYears(overview.availableYears ?? []);
        setSelectedMonth(String(overview.defaultPeriod.month));
        setSelectedYear(String(overview.defaultPeriod.year));
        setStockReport(overview.initialStockReport);
      })
      .catch((error) => {
        if (active) {
          showToast(error.message || 'Gagal memuat ringkasan data dashboard.', 'error');
        }
      })
      .finally(() => {
        if (active) {
          setIsOverviewLoading(false);
          setIsReportLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [showToast]);

  const yearOptions = useMemo(() => {
    const yearsSet = new Set(availableYears);
    const maxYear = Math.max(initialPeriod.year, Number(selectedYear) || initialPeriod.year);

    for (let year = maxYear; year >= MIN_FILTER_YEAR; year -= 1) {
      yearsSet.add(year);
    }

    return Array.from(yearsSet)
      .sort((a, b) => b - a)
      .map((year) => ({ value: String(year), label: String(year) }));
  }, [availableYears, initialPeriod.year, selectedYear]);

  const handlePeriodChange = async (nextMonth, nextYear) => {
    setSelectedMonth(nextMonth);
    setSelectedYear(nextYear);
    setIsReportLoading(true);
    const requestId = latestReportRequestRef.current + 1;
    latestReportRequestRef.current = requestId;

    try {
      const nextReport = await getDashboardStockReport({
        month: Number(nextMonth),
        year: Number(nextYear),
      });
      if (latestReportRequestRef.current === requestId) {
        setStockReport(nextReport);
      }
    } catch (error) {
      if (latestReportRequestRef.current === requestId) {
        showToast(error.message || 'Gagal memuat grafik pergerakan stok.', 'error');
      }
    } finally {
      if (latestReportRequestRef.current === requestId) {
        setIsReportLoading(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <SidebarToggleButton isOpen={isMobileSidebarOpen} onToggle={toggleSidebar} />
        <div>
          <h1 className="text-[24px] sm:text-[28px] leading-tight font-bold text-[#182A2A]">Dashboard</h1>
        </div>
      </div>

      <section
        aria-label="Ringkasan metrik gudang"
        className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {SUMMARY_CARD_CONFIG.map((card) => (
          <div
            key={card.key}
            className="rounded-xl bg-[#E2E9E6] p-[1.5px] transition-all duration-300 hover:bg-gradient-to-br hover:from-[#072E1E] hover:via-[#157A62] hover:to-[#2ECC71] hover:shadow-[0_6px_20px_-6px_rgba(7,46,30,0.35)]"
          >
            <div className="flex h-full min-h-[109px] flex-col justify-between rounded-[10.5px] bg-white px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#5B706B]">{card.label}</p>
                <span
                  aria-hidden="true"
                  className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-xs leading-none font-bold ${card.indicatorBgClass}`}
                >
                  {card.indicatorSymbol}
                </span>
              </div>

              {isOverviewLoading ? (
                <div className="mt-3 h-8 w-14 animate-pulse rounded bg-gray-200/80" />
              ) : (
                <p
                  className={`mt-2 text-[28px] leading-tight font-semibold sm:text-[32px] ${card.valueColorClass}`}
                >
                  {formatNumber(summary[card.key])}
                </p>
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="overflow-hidden rounded-xl border border-[#E2E9E6] bg-white">
        <div className="flex items-center justify-between gap-3 px-6 py-5">
          <h2 className="text-[18px] leading-tight font-semibold text-[#182A2A] sm:text-[20px]">
            Prioritas Restock
          </h2>

          <Link
            to="/items"
            aria-label="Lihat semua item"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center gap-2 rounded-[6px] border border-[#E2E9E6] bg-white text-xs font-semibold text-[#344C47] transition-all duration-150 hover:border-[#83B6A7] hover:bg-[#F1F8F5] hover:text-[#157A62] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62] sm:w-auto sm:px-3.5"
          >
            <span className="hidden sm:inline">Lihat semua item</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>

        {isOverviewLoading ? (
          <TableSkeleton columns={6} />
        ) : restockPriorityItems.length === 0 ? (
          <EmptyState
            singleLine
            title="Tidak ada item berstatus Restock Priority"
            description="Seluruh stok aktif saat ini berada di atas batas minimum aman."
          />
        ) : (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-[13px]">
              <colgroup>
                <col className="w-[23%]" />
                <col className="w-[16%]" />
                <col className="w-[13%]" />
                <col className="w-[14%]" />
                <col className="w-[16%]" />
                <col className="w-[18%]" />
              </colgroup>
              <thead className="border-y border-[#E2E9E6] bg-[#ECF2EF] text-xs font-semibold text-[#6C7B7B]">
                <tr>
                  <th className="py-3 pr-4 pl-6 whitespace-nowrap">Nama Item</th>
                  <th className="px-4 py-3 whitespace-nowrap">Kategori</th>
                  <th className="px-4 py-3 whitespace-nowrap">Stok</th>
                  <th className="px-4 py-3 whitespace-nowrap">Batas Minimum</th>
                  <th className="px-4 py-3 whitespace-nowrap">Est. Hari Habis</th>
                  <th className="py-3 pr-6 pl-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1EF]">
                {restockPriorityItems.map((item) => {
                  const hasEstimatedDays = item.days_of_supply !== null;
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-gray-100/60">
                      <td className="py-3.5 pr-4 pl-6 font-semibold text-[#182A2A]">
                        <span
                          title={item.name}
                          className="block max-w-[220px] truncate"
                        >
                          {item.name}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-[#344C47]">
                        {item.category}
                      </td>
                      <td className="px-4 py-3.5 font-semibold whitespace-nowrap text-[#C53030]">
                        {formatNumber(item.current_stock)} {item.unit}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-[#344C47]">
                        {formatNumber(item.min_stock)} {item.unit}
                      </td>
                      <td
                        className={`px-4 py-3.5 whitespace-nowrap ${
                          hasEstimatedDays ? 'font-medium text-[#C78007]' : 'text-[#6C7B7B]'
                        }`}
                      >
                        {item.days_of_supply_label}
                      </td>
                      <td className="py-3.5 pr-6 pl-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setPriorityTarget(item)}
                          title="Lihat alasan prioritas"
                          aria-label={`Lihat alasan prioritas ${item.name}`}
                          className="inline-flex cursor-pointer rounded-[6px] transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62]"
                        >
                          <StatusBadge status={item.ai_status} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <StockReportChart
        report={stockReport}
        monthValue={selectedMonth}
        yearValue={selectedYear}
        monthOptions={MONTH_OPTIONS}
        yearOptions={yearOptions}
        isLoading={isReportLoading}
        onMonthChange={(nextMonth) => handlePeriodChange(nextMonth, selectedYear)}
        onYearChange={(nextYear) => handlePeriodChange(selectedMonth, nextYear)}
      />

      {priorityTarget ? (
        <PriorityReasonModal
          key={priorityTarget.id}
          isOpen={Boolean(priorityTarget)}
          item={priorityTarget}
          onClose={() => setPriorityTarget(null)}
        />
      ) : null}
    </div>
  );
}
