import { useRef, useState } from 'react';
import FilterDropdown from '../../components/ui/FilterDropdown';
import { formatNumber } from '../../utils/formatters';

const MIN_VISIBLE_BAR_PERCENT = 4;
const FULL_PERCENT = 100;
const TOOLTIP_EDGE_PADDING_PX = 76;

function computeBarHeightPercent(value, maxScale) {
  if (!value || value <= 0 || !maxScale || maxScale <= 0) {
    return 0;
  }
  const rawPercent = (value / maxScale) * FULL_PERCENT;
  return Math.min(FULL_PERCENT, Math.max(MIN_VISIBLE_BAR_PERCENT, Number(rawPercent.toFixed(2))));
}

export default function StockReportChart({
  report,
  monthValue,
  yearValue,
  monthOptions,
  yearOptions,
  isLoading,
  onMonthChange,
  onYearChange,
}) {
  const chartContainerRef = useRef(null);
  const [hoveredTooltip, setHoveredTooltip] = useState(null);

  const yAxisMax = report?.yAxisMax ?? 100;
  const yAxisMid = Math.round(yAxisMax / 2);
  const days = report?.days ?? [];
  const hasNoMovementInPeriod =
    !isLoading && (report?.totalStockIn ?? 0) === 0 && (report?.totalStockOut ?? 0) === 0;

  const handleShowTooltip = (event, entry) => {
    const containerRect = chartContainerRef.current?.getBoundingClientRect();
    const columnRect = event.currentTarget.getBoundingClientRect();
    if (!containerRect) return;

    const rawCenterX = columnRect.left - containerRect.left + columnRect.width / 2;
    const minX = TOOLTIP_EDGE_PADDING_PX;
    const maxX = Math.max(minX, containerRect.width - TOOLTIP_EDGE_PADDING_PX);
    const clampedX = Math.min(maxX, Math.max(minX, rawCenterX));

    setHoveredTooltip({
      x: clampedX,
      label: entry.label,
      stockIn: entry.stockIn,
      stockOut: entry.stockOut,
    });
  };

  const handleHideTooltip = () => {
    setHoveredTooltip(null);
  };

  return (
    <section className="rounded-xl border border-[#E2E9E6] bg-white p-5 sm:p-6">
      <div className="relative z-20 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-[18px] leading-tight font-semibold text-[#182A2A] sm:text-[20px]">
            Report Stock
          </h2>
          {hasNoMovementInPeriod ? (
            <p className="text-xs text-[#6C7B7B]">
              Belum ada pergerakan Stock pada periode bulan ini.
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end sm:gap-6">
          <div className="flex items-center gap-4 text-xs text-[#6C7B7B]">
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#157A62]" />
              <span>Stock-In</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#8BBFB0]" />
              <span>Stock-Out</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <FilterDropdown
              value={monthValue}
              options={monthOptions}
              ariaLabel="Filter bulan grafik report stock"
              className="w-[132px]"
              onChange={onMonthChange}
            />
            <FilterDropdown
              value={yearValue}
              options={yearOptions}
              ariaLabel="Filter tahun grafik report stock"
              className="w-[102px]"
              onChange={onYearChange}
            />
          </div>
        </div>
      </div>

      <div className="mt-4">
        {isLoading ? (
          <div className="flex h-[304px] items-end gap-3 rounded-lg bg-[#F9FBFA] px-6 py-6">
            {Array.from({ length: 14 }).map((_, index) => (
              <div key={index} className="flex flex-1 items-end justify-center gap-1.5">
                <div className="h-28 w-2.5 animate-pulse rounded-[3px] bg-gray-200/80" />
                <div className="h-20 w-2.5 animate-pulse rounded-[3px] bg-gray-200/60" />
              </div>
            ))}
          </div>
        ) : (
          <div ref={chartContainerRef} className="relative flex items-start gap-2">
            {hoveredTooltip ? (
              <div
                style={{ left: `${hoveredTooltip.x}px` }}
                className="pointer-events-none absolute top-0 z-[15] -translate-x-1/2 rounded-md border border-[#E2E9E6] bg-[#182A2A] px-2.5 py-1.5 text-[11px] leading-snug whitespace-nowrap text-white shadow-md"
              >
                <p className="font-semibold text-[#E8F5EF]">
                  {hoveredTooltip.label} {yearValue}
                </p>
                <p>
                  In: {formatNumber(hoveredTooltip.stockIn)} · Out:{' '}
                  {formatNumber(hoveredTooltip.stockOut)}
                </p>
              </div>
            ) : null}

            <div
              aria-hidden="true"
              className="mt-12 flex h-[228px] w-9 shrink-0 flex-col justify-between pr-1 text-left text-[10px] leading-none text-[#8A9894] select-none"
            >
              <span className="-translate-y-1/2">{formatNumber(yAxisMax)}</span>
              <span>{formatNumber(yAxisMid)}</span>
              <span className="translate-y-1/2">0</span>
            </div>

            <div
              onScroll={handleHideTooltip}
              className="scrollbar-thin min-w-0 flex-1 overflow-x-auto pb-2"
            >
              <div className="relative min-w-[1540px] px-2 pt-12">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 top-12 flex h-[228px] flex-col justify-between"
                >
                  <div className="h-px w-full rounded-full bg-[#EEF2F0]" />
                  <div className="h-px w-full rounded-full bg-[#EEF2F0]" />
                  <div className="h-px w-full rounded-full bg-[#EEF2F0]" />
                </div>

                <div
                  role="img"
                  aria-label="Grafik bar harian pergerakan Stock-In dan Stock-Out"
                  className="relative z-10 flex items-start gap-1"
                >
                  {days.map((entry) => {
                    const stockInPercent = computeBarHeightPercent(entry.stockIn, yAxisMax);
                    const stockOutPercent = computeBarHeightPercent(entry.stockOut, yAxisMax);

                    return (
                      <div
                        key={entry.day}
                        tabIndex={0}
                        onMouseEnter={(event) => handleShowTooltip(event, entry)}
                        onMouseLeave={handleHideTooltip}
                        onFocus={(event) => handleShowTooltip(event, entry)}
                        onBlur={handleHideTooltip}
                        className="group relative flex min-w-[46px] flex-1 flex-col items-center rounded-md px-1 focus:outline-none"
                      >
                        <div className="flex h-[228px] w-full items-end justify-center gap-[3px] rounded-t-md transition-colors group-hover:bg-[#F3F6F5]/70 group-focus-within:bg-[#F3F6F5]/70">
                          <div
                            style={{ height: `${stockInPercent}%` }}
                            className="w-[9px] rounded-[3px] bg-[#157A62] transition-all duration-300"
                          />
                          <div
                            style={{ height: `${stockOutPercent}%` }}
                            className="w-[9px] rounded-[3px] bg-[#8BBFB0] transition-all duration-300"
                          />
                        </div>

                        <span className="mt-3 text-[10px] leading-tight whitespace-nowrap text-[#6C7B7B] transition-colors group-hover:font-semibold group-hover:text-[#182A2A] group-focus-within:font-semibold group-focus-within:text-[#182A2A]">
                          {entry.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}