import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import chevronDownIcon from '../../assets/icons/chevron-down.svg';
import plusBrandIcon from '../../assets/icons/plus-brand.svg';
import Modal from '../../components/ui/Modal';
import { getPackagingMappings, savePackagingMappings } from '../../services/itemService';
import { formatNumber } from '../../utils/formatters';

function PackagingComponentDropdown({
  value,
  packagingItems,
  usedIdsInOtherRows,
  openUpward = false,
  onChange,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDownOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const selectedPkg =
    packagingItems.find((item) => String(item.id) === String(value)) ?? packagingItems[0];

  return (
    <div ref={containerRef} className="relative mr-3 min-w-0">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Pilih komponen kemasan"
        className="group flex w-full cursor-pointer items-center justify-between gap-2 py-0.5 text-left focus:outline-none"
      >
        <div className="min-w-0">
          <p className="truncate text-xs leading-[1.35] font-medium text-[#182A2A]">
            {selectedPkg?.name ?? 'Pilih kemasan'}
          </p>
          <p className="mt-0.5 truncate text-[9px] leading-[1.35] text-[#6C7B7B]">
            {selectedPkg
              ? `${formatNumber(selectedPkg.current_stock)} ${selectedPkg.unit}`
              : '-'}
          </p>
        </div>
        <span className="flex shrink-0 items-center justify-center pr-0.5">
          <img
            src={chevronDownIcon}
            alt=""
            className={`block shrink-0 transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {isOpen ? (
        <div
          role="listbox"
          aria-label="Daftar bahan kemasan"
          className={`scrollbar-thin absolute -right-1.5 -left-3.5 z-30 flex max-h-40 flex-col gap-1 overflow-y-auto rounded-[6px] border border-[#DDE6E1] bg-white p-1 shadow-[0_6px_16px_0_rgba(0,31,23,0.12)] ${
            openUpward ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]'
          }`}
        >
          {packagingItems.map((pkg) => {
            const isSelected = String(pkg.id) === String(value);
            const isUsedElsewhere = usedIdsInOtherRows.has(pkg.id);
            return (
              <button
                key={pkg.id}
                type="button"
                role="option"
                disabled={isUsedElsewhere}
                aria-selected={isSelected}
                onClick={() => {
                  onChange(String(pkg.id));
                  setIsOpen(false);
                }}
                className={`flex w-full shrink-0 items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs transition-colors ${
                  isSelected
                    ? 'cursor-pointer bg-[#E8F5EF]/70 font-medium text-[#157A62]'
                    : isUsedElsewhere
                      ? 'cursor-not-allowed text-[#8B9891] opacity-55'
                      : 'cursor-pointer font-normal text-[#526461] hover:bg-[#E2E9E6]/60 hover:text-[#344C47]'
                }`}
              >
                <span className="truncate">{pkg.name}</span>
                <span className="shrink-0 text-[9px] leading-none font-normal text-[#6C7B7B]">
                  {formatNumber(pkg.current_stock)} {pkg.unit}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function PackagingMapModal({
  isOpen,
  onClose,
  finishedItem,
  packagingItems,
  onSaved,
}) {
  const [rows, setRows] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !finishedItem) return undefined;
    let active = true;
    getPackagingMappings(finishedItem.id)
      .then((data) => {
        if (!active) return;
        setRows(
          data.map((entry) => ({
            packaging_item_id: String(entry.packaging_item_id),
            qty_per_unit: String(entry.qty_per_unit),
          })),
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, finishedItem]);

  const handleAddRow = () => {
    const usedIds = new Set(rows.map((row) => Number(row.packaging_item_id)));
    const nextOption = packagingItems.find((pkg) => !usedIds.has(pkg.id));
    if (!nextOption) return;
    setRows((prev) => [
      ...prev,
      { packaging_item_id: String(nextOption.id), qty_per_unit: '1' },
    ]);
  };

  const handleRowChange = (index, field, value) => {
    setRows((prev) =>
      prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row)),
    );
  };

  const handleRemoveRow = (index) => {
    setRows((prev) => prev.filter((_, rowIndex) => rowIndex !== index));
  };

  const totalPackagingCost = useMemo(() => {
    return rows.reduce((sum, row) => {
      const pkg = packagingItems.find((item) => item.id === Number(row.packaging_item_id));
      const qty = Math.max(0, Number(row.qty_per_unit) || 0);
      return sum + (pkg?.unit_price ?? 0) * qty;
    }, 0);
  }, [rows, packagingItems]);

  const totalPackageUnitCost = (Number(finishedItem?.unit_price) || 0) + totalPackagingCost;

  const readyPackageCount = useMemo(() => {
    if (rows.length === 0) return null;
    const capacities = rows.map((row) => {
      const pkg = packagingItems.find((item) => item.id === Number(row.packaging_item_id));
      const qty = Number(row.qty_per_unit);
      if (!pkg || !Number.isFinite(qty) || qty <= 0) return 0;
      return Math.floor(pkg.current_stock / qty);
    });
    const minPackagingCapacity = capacities.length > 0 ? Math.min(...capacities) : 0;
    const finishedStock = Math.max(0, Number(finishedItem?.current_stock) || 0);
    return Math.min(finishedStock, minPackagingCapacity);
  }, [rows, packagingItems, finishedItem]);

  const exceededRows = useMemo(() => {
    return rows.filter((row) => {
      const pkg = packagingItems.find((item) => item.id === Number(row.packaging_item_id));
      const qty = Number(row.qty_per_unit);
      return Boolean(pkg && Number.isFinite(qty) && qty > pkg.current_stock);
    });
  }, [rows, packagingItems]);

  const hasExceededStock = exceededRows.length > 0;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!finishedItem || hasExceededStock) return;
    setIsSaving(true);
    try {
      await savePackagingMappings(finishedItem.id, rows);
      onSaved();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const allPackagingUsed =
    packagingItems.length === 0 || rows.length >= packagingItems.length;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mengatur Kemasan"
      subtitle="Tentukan komponen yang diperlukan untuk 1 unit produk."
      headerTone="brand"
      maxWidthClass="max-w-[580px]"
      bodyClassName="flex max-h-[72vh] flex-col overflow-hidden p-0 sm:max-h-[82vh]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-4 sm:px-6 sm:pt-5 sm:pb-5">
          <div className="grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2 sm:gap-3.5">
            <div className="rounded-[6px] border border-[#D1D4D6] bg-white px-3.5 py-2.5">
              <p className="text-[10px] leading-[1.45] font-semibold text-[#6C7B7B]">Barang Jadi</p>
              <p
                title={finishedItem?.name ?? ''}
                className="mt-0.5 truncate text-lg leading-[1.35] font-semibold text-[#182A2A]"
              >
                {finishedItem?.name ?? '-'}
              </p>
            </div>

            <div className="rounded-[6px] border border-[#D1D4D6] bg-white px-3.5 py-2.5">
              <p className="text-[10px] leading-[1.45] font-semibold text-[#6C7B7B]">Harga Total</p>
              <p className="mt-0.5 truncate text-lg leading-[1.35] font-semibold text-[#182A2A]">
                Rp {formatNumber(totalPackageUnitCost)}
              </p>
            </div>
          </div>

          <div className="mt-2.5 hidden grid-cols-[1.85fr_0.85fr_0.9fr_28px] items-center gap-4 rounded-[6px] border border-[#E2E9E6] bg-[#F7F9F8] px-3.5 py-2 text-[11px] leading-[1.45] font-medium text-[#6C7B7B] sm:grid">
            <span>Komponen Kemasan</span>
            <span>Kebutuhan</span>
            <span>Harga Satuan</span>
            <span aria-hidden="true" />
          </div>

          {isLoading ? (
            <div className="mt-2.5 space-y-2.5">
              <div className="h-[58px] animate-pulse rounded-[6px] bg-gray-100" />
              <div className="h-[58px] animate-pulse rounded-[6px] bg-gray-100" />
            </div>
          ) : (
            <div className="mt-2.5 flex flex-col gap-2.5">
              {rows.map((row, index) => {
                const selectedPkg = packagingItems.find(
                  (item) => item.id === Number(row.packaging_item_id),
                );
                const usedIdsInOtherRows = new Set(
                  rows
                    .filter((_, rowIndex) => rowIndex !== index)
                    .map((otherRow) => Number(otherRow.packaging_item_id)),
                );
                const openUpward = rows.length >= 2 && index === rows.length - 1;
                const rowQty = Number(row.qty_per_unit);
                const isRowExceeded = Boolean(
                  selectedPkg && Number.isFinite(rowQty) && rowQty > selectedPkg.current_stock,
                );

                return (
                  <div
                    key={`${row.packaging_item_id}-${index}`}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2.5 rounded-[6px] border border-[#E2E9E6] bg-white px-3.5 py-2.5 sm:grid-cols-[1.85fr_0.85fr_0.9fr_28px] sm:gap-4"
                  >
                    <div className="col-start-1 row-start-1 min-w-0 sm:col-auto sm:row-auto">
                      <PackagingComponentDropdown
                        value={row.packaging_item_id}
                        packagingItems={packagingItems}
                        usedIdsInOtherRows={usedIdsInOtherRows}
                        openUpward={openUpward}
                        onChange={(newId) => handleRowChange(index, 'packaging_item_id', newId)}
                      />
                    </div>

                    <div className="col-start-1 row-start-2 flex items-center gap-1.5 sm:col-auto sm:row-auto">
                      <span className="text-[11px] text-[#6C7B7B] sm:hidden">Kebutuhan:</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={row.qty_per_unit}
                        onChange={(event) => {
                          const digitsOnly = event.target.value.replace(/\D/g, '');
                          const normalizedQty =
                            digitsOnly === '' ? '' : String(Number(digitsOnly));
                          handleRowChange(index, 'qty_per_unit', normalizedQty);
                        }}
                        onBlur={() => {
                          if (!row.qty_per_unit || Number(row.qty_per_unit) < 1) {
                            handleRowChange(index, 'qty_per_unit', '1');
                          }
                        }}
                        aria-label="Jumlah kebutuhan per unit"
                        aria-invalid={isRowExceeded}
                        className={`h-7 w-12 rounded-[5px] px-1.5 text-center text-xs font-semibold ring-1 ring-inset transition-all duration-150 focus:outline-none ${
                          isRowExceeded
                            ? 'bg-[#FFF1F2]/70 text-[#BE123C] ring-[#E11D48] hover:not-focus:ring-[#E11D48] focus:ring-[#E11D48]'
                            : 'bg-white text-[#344C47] ring-[#E2E9E6] hover:not-focus:ring-[#83B6A7] focus:ring-[#157A62]'
                        }`}
                      />
                      <span className="text-[11px] text-[#6C7B7B]">
                        {selectedPkg?.unit ?? 'pcs'}
                      </span>
                    </div>

                    <p className="col-start-2 row-start-2 justify-self-end truncate text-xs font-semibold text-[#344C47] sm:col-auto sm:row-auto sm:justify-self-auto">
                      Rp {formatNumber(selectedPkg?.unit_price ?? 0)}
                    </p>

                    <button
                      type="button"
                      onClick={() => handleRemoveRow(index)}
                      title="Hapus komponen"
                      aria-label="Hapus komponen kemasan"
                      className="col-start-2 row-start-1 inline-flex h-7 w-7 cursor-pointer items-center justify-center justify-self-end rounded-md text-[#6C7B7B] transition-colors hover:bg-[#FFF1F2] hover:text-[#E11D48] sm:col-auto sm:row-auto sm:justify-self-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}

              <div>
                <button
                  type="button"
                  onClick={handleAddRow}
                  disabled={allPackagingUsed}
                  title={
                    allPackagingUsed
                      ? 'Semua bahan kemasan sudah ditambahkan'
                      : 'Tambah komponen kemasan'
                  }
                  className="group inline-flex cursor-pointer items-center gap-1.5 rounded-md py-1 pr-2 text-xs font-semibold text-[#157A62] transition-colors hover:text-[#10634F] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <img
                    src={plusBrandIcon}
                    alt=""
                    className="block shrink-0 transition-transform duration-300 ease-out group-hover:group-enabled:rotate-90"
                  />
                  <span>Tambah Komponen</span>
                </button>
              </div>
            </div>
          )}

          <div
            role={hasExceededStock ? 'alert' : undefined}
            className={`mt-3.5 flex items-center gap-2 rounded-[6px] px-3.5 py-3 text-xs leading-[1.45] font-medium transition-colors ${
              hasExceededStock
                ? 'bg-[#FCEAE8] text-[#B34438] ring-1 ring-[#F5C6C2] ring-inset'
                : 'bg-[#FFF3D7] text-[#936011]'
            }`}
          >
            {hasExceededStock ? <AlertCircle className="h-4 w-4 shrink-0" /> : null}
            <span>
              {readyPackageCount === null
                ? 'Belum ada komponen kemasan yang dipilih untuk produk ini.'
                : hasExceededStock
                  ? `${formatNumber(readyPackageCount)} paket siap dirakit dari ${formatNumber(finishedItem?.current_stock ?? 0)} produk tersedia.`
                  : `${formatNumber(readyPackageCount)} paket siap dirakit dari ${formatNumber(finishedItem?.current_stock ?? 0)} produk tersedia.`}
            </span>
          </div>
        </div>

        <div className="shrink-0 border-t border-[#E5E7EB] bg-white px-4 py-3 sm:px-6 sm:py-4">
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="h-9 w-full cursor-pointer rounded-[6px] bg-white px-3.5 text-xs font-semibold text-[#344C47] ring-1 ring-[#B8B9B9] ring-inset transition-colors hover:bg-[#F3F4F6] hover:ring-[#CBD5D1] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving || isLoading || hasExceededStock}
              className={`h-9 w-full rounded-[6px] bg-[#157A62] px-3.5 text-xs font-semibold text-white transition-colors ${
                isSaving || isLoading
                  ? 'cursor-not-allowed opacity-50'
                  : hasExceededStock
                    ? 'cursor-not-allowed'
                    : 'cursor-pointer hover:bg-[#10664F]'
              }`}
            >
              {isSaving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
