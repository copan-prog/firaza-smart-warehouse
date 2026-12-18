import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import chevronDownIcon from '../../assets/icons/chevron-down.svg';
import Modal from '../../components/ui/Modal';
import { formatCurrency, formatNumber } from '../../utils/formatters';

const INPUT_BASE_CLASS =
  'h-[38px] w-full rounded-[6px] bg-white px-3 text-xs text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#8B9891] focus:outline-none';

const ERROR_INPUT_RING =
  'bg-[#FFF1F2]/60 ring-1 ring-[#E11D48] hover:not-focus:ring-[#E11D48] peer-hover:not-focus:ring-[#E11D48] focus:ring-2 focus:ring-[#E11D48]';

const READONLY_INPUT_CLASS =
  'h-[38px] w-full cursor-not-allowed select-none rounded-[6px] bg-[#F3F4F6] px-3 text-xs font-medium text-[#344C47] ring-1 ring-[#DDE1E5] ring-inset focus:outline-none';

const MODAL_THEME_STYLES = {
  create: {
    headerTone: 'brand',
    inputRing:
      'hover:not-focus:ring-2 hover:not-focus:ring-[#83B6A7] peer-hover:not-focus:ring-2 peer-hover:not-focus:ring-[#83B6A7] focus:ring-2 focus:ring-[#157A62]',
    dropdownWrapper:
      "peer-hover:[&>button[data-open='false']]:ring-2 peer-hover:[&>button[data-open='false']]:ring-[#83B6A7]",
    dropdownOpen: 'bg-white ring-2 ring-[#157A62]',
    dropdownClosed:
      'bg-white ring-1 ring-[#E2E9E6] hover:ring-2 hover:ring-[#83B6A7] focus-visible:ring-2 focus-visible:ring-[#157A62]',
    optionSelected: 'bg-[#E8F5EF]/70 font-medium text-[#157A62]',
    submitBtn: 'bg-[#157A62] hover:bg-[#10664F] disabled:hover:bg-[#157A62]',
  },
  edit: {
    headerTone: 'info',
    inputRing:
      'hover:not-focus:ring-2 hover:not-focus:ring-[#6EA8DA] peer-hover:not-focus:ring-2 peer-hover:not-focus:ring-[#6EA8DA] focus:ring-2 focus:ring-[#00559B]',
    dropdownWrapper:
      "peer-hover:[&>button[data-open='false']]:ring-2 peer-hover:[&>button[data-open='false']]:ring-[#6EA8DA]",
    dropdownOpen: 'bg-white ring-2 ring-[#00559B]',
    dropdownClosed:
      'bg-white ring-1 ring-[#E2E9E6] hover:ring-2 hover:ring-[#6EA8DA] focus-visible:ring-2 focus-visible:ring-[#00559B]',
    optionSelected: 'bg-[#EBF4FF] font-medium text-[#00559B]',
    submitBtn: 'bg-[#00559B] hover:bg-[#00447C] disabled:hover:bg-[#00559B]',
  },
};

const LABEL_CLASS =
  'peer mb-1.5 block w-fit cursor-pointer text-[11px] leading-[1.45] font-medium text-[#4F655D]';

const READONLY_LABEL_CLASS =
  'mb-1.5 block w-fit cursor-default text-[11px] leading-[1.45] font-medium text-[#4F655D]';

function getDifferenceBoxMeta(hasValidCalculation, difference, unit) {
  if (!hasValidCalculation) {
    return {
      containerClass: 'bg-[#F3F4F6] text-[#6C7B7B] ring-1 ring-[#DDE1E5] ring-inset',
      valueLabel: '-',
      helperLabel: '',
    };
  }

  if (difference < 0) {
    return {
      containerClass: 'bg-[#FCEEEB] text-[#B34438] ring-1 ring-[#C11616] ring-inset',
      valueLabel: `−${formatNumber(Math.abs(difference))} ${unit}`,
      helperLabel: 'Stok aktual lebih sedikit',
    };
  }

  if (difference > 0) {
    return {
      containerClass: 'bg-[#E7F5EC] text-[#237546] ring-1 ring-[#237546] ring-inset',
      valueLabel: `+${formatNumber(difference)} ${unit}`,
      helperLabel: 'Stok aktual lebih banyak',
    };
  }

  return {
    containerClass: 'bg-[#EDF1EF] text-[#6C7B7B] ring-1 ring-[#E2E9E6] ring-inset',
    valueLabel: `0 ${unit}`,
    helperLabel: 'Sesuai stok sistem',
  };
}

function ItemSelectDropdown({ id, value, items, onChange, hasError, theme }) {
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

  const selectedItem = items.find((item) => String(item.id) === String(value)) ?? null;

  const triggerRingClass = hasError
    ? 'bg-[#FFF1F2]/60 ring-1 ring-[#E11D48]'
    : isOpen
      ? theme.dropdownOpen
      : theme.dropdownClosed;

  return (
    <div ref={containerRef} className={`relative ${hasError ? '' : theme.dropdownWrapper}`}>
      <button
        id={id}
        type="button"
        data-open={isOpen ? 'true' : 'false'}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="Pilih nama item"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-invalid={hasError}
        className={`flex h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] pr-4 pl-3 text-left text-xs ring-inset transition-all duration-150 focus:outline-none ${triggerRingClass}`}
      >
        <span className={`truncate ${selectedItem ? 'text-[#182A2A]' : 'text-[#8B9891]'}`}>
          {selectedItem ? selectedItem.name : 'Pilih nama item'}
        </span>
        <span className="flex shrink-0 items-center justify-center">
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
          aria-label="Daftar item"
          className="scrollbar-thin absolute top-[calc(100%+6px)] left-0 z-30 flex max-h-44 w-full flex-col gap-1 overflow-y-auto rounded-[6px] border border-[#DDE6E1] bg-white p-1 shadow-[0_6px_16px_0_rgba(0,31,23,0.12)]"
        >
          {items.length === 0 ? (
            <p className="px-3 py-2 text-xs text-[#6C7B7B]">Belum ada item aktif</p>
          ) : (
            items.map((item) => {
              const isSelected = String(item.id) === String(value);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(item);
                    setIsOpen(false);
                  }}
                  className={`flex h-9 w-full shrink-0 cursor-pointer items-center rounded-[6px] px-3 text-left text-xs transition-colors ${
                    isSelected
                      ? theme.optionSelected
                      : 'font-normal text-[#526461] hover:bg-[#E2E9E6]/60 hover:text-[#344C47]'
                  }`}
                >
                  <span className="truncate">{item.name}</span>
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function StockOpnameModal({
  isOpen,
  onClose,
  items = [],
  initialOpname = null,
  onSubmit,
}) {
  const isEditing = Boolean(initialOpname);
  const theme = isEditing ? MODAL_THEME_STYLES.edit : MODAL_THEME_STYLES.create;

  const [form, setForm] = useState(() =>
    initialOpname
      ? {
          item_id: String(initialOpname.item_id ?? ''),
          actual_stock: String(initialOpname.actual_stock ?? ''),
          reason: String(initialOpname.reason ?? ''),
        }
      : {
          item_id: '',
          actual_stock: '',
          reason: '',
        },
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const sortedItems = useMemo(
    () =>
      [...items].sort((a, b) =>
        String(a.sku ?? '').localeCompare(String(b.sku ?? ''), 'id', {
          numeric: true,
          sensitivity: 'base',
        }),
      ),
    [items],
  );

  const selectedItem = useMemo(
    () => sortedItems.find((entry) => String(entry.id) === String(form.item_id)) ?? null,
    [sortedItems, form.item_id],
  );

  const hasSelectedContext = isEditing || Boolean(selectedItem);
  const effectiveSku = selectedItem?.sku ?? initialOpname?.item_sku ?? '-';
  const effectiveUnit = selectedItem?.unit ?? initialOpname?.item_unit ?? 'pcs';
  const effectiveUnitPrice = Number(
    selectedItem?.unit_price ?? initialOpname?.item_unit_price ?? 0,
  );
  const systemStock = isEditing
    ? Number(initialOpname?.system_stock ?? 0)
    : Number(selectedItem?.current_stock ?? 0);

  const minAllowedActual = useMemo(() => {
    if (!isEditing || !selectedItem) return 0;
    return Math.max(0, Number(initialOpname.actual_stock ?? 0) - Number(selectedItem.current_stock ?? 0));
  }, [initialOpname, isEditing, selectedItem]);

  const hasActualInput = form.actual_stock !== '';
  const parsedActualStock = hasActualInput ? Number(form.actual_stock) : 0;
  const hasValidCalculation =
    hasSelectedContext && hasActualInput && Number.isInteger(parsedActualStock) && parsedActualStock >= 0;
  const computedDifference = hasValidCalculation ? parsedActualStock - systemStock : 0;

  const isBelowUsedStock =
    isEditing && hasValidCalculation && parsedActualStock < minAllowedActual;

  const differenceMeta = getDifferenceBoxMeta(
    hasValidCalculation,
    computedDifference,
    effectiveUnit,
  );

  const hasEditChanges = useMemo(() => {
    if (!isEditing) return true;
    return (
      form.actual_stock !== String(initialOpname.actual_stock ?? '') ||
      form.reason.trim() !== String(initialOpname.reason ?? '').trim()
    );
  }, [form.actual_stock, form.reason, initialOpname, isEditing]);

  const getFieldInputClass = (fieldName, forceError = false) =>
    `${INPUT_BASE_CLASS} ${
      fieldErrors[fieldName] || forceError ? ERROR_INPUT_RING : theme.inputRing
    }`;

  const handleSelectItem = (pickedItem) => {
    setForm((prev) => ({
      ...prev,
      item_id: String(pickedItem.id),
    }));
    if (fieldErrors.item_id) {
      setFieldErrors((prev) => ({ ...prev, item_id: false }));
    }
    if (errorMessage) setErrorMessage('');
  };

  const handleActualStockChange = (rawValue) => {
    const digitsOnly = rawValue.replace(/\D/g, '');
    const normalizedDigits = digitsOnly === '' ? '' : String(Number(digitsOnly));
    setForm((prev) => ({ ...prev, actual_stock: normalizedDigits }));
    if (fieldErrors.actual_stock) {
      setFieldErrors((prev) => ({ ...prev, actual_stock: false }));
    }
    if (errorMessage) setErrorMessage('');
  };

  const handleReasonChange = (nextReason) => {
    setForm((prev) => ({ ...prev, reason: nextReason }));
    if (errorMessage) setErrorMessage('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const actualStockNum = Number(form.actual_stock);
    const trimmedReason = form.reason.trim();

    const nextErrors = {
      item_id: !isEditing && !selectedItem,
      actual_stock:
        form.actual_stock === '' ||
        !Number.isInteger(actualStockNum) ||
        actualStockNum < 0 ||
        isBelowUsedStock,
    };

    if (Object.values(nextErrors).some(Boolean)) {
      setFieldErrors(nextErrors);
      return;
    }

    setIsSubmitting(true);
    setFieldErrors({});
    setErrorMessage('');
    try {
      await onSubmit({
        item_id: isEditing ? Number(initialOpname.item_id) : selectedItem.id,
        actual_stock: actualStockNum,
        reason: trimmedReason,
      });
      onClose();
    } catch (error) {
      setErrorMessage(error.message || 'Gagal menyimpan data stock opname.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Stock Item' : 'Audit Stock Item'}
      headerTone={theme.headerTone}
      maxWidthClass="max-w-[540px]"
      bodyClassName="flex max-h-[75vh] flex-col overflow-hidden p-0 sm:max-h-[84vh]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-4 sm:px-6 sm:pt-5 sm:pb-6">
          {errorMessage ? (
            <div className="mb-3 flex items-center gap-2 rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 sm:mb-4">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 sm:gap-y-4">
            <div>
              {isEditing ? (
                <>
                  <label htmlFor="opname-item-readonly" className={READONLY_LABEL_CLASS}>
                    <span>Nama Item</span>
                  </label>
                  <input
                    id="opname-item-readonly"
                    type="text"
                    value={selectedItem?.name ?? initialOpname?.item_name ?? '-'}
                    readOnly
                    disabled
                    aria-readonly="true"
                    className={READONLY_INPUT_CLASS}
                  />
                </>
              ) : (
                <>
                  <label htmlFor="opname-item" className={LABEL_CLASS}>
                    <span>Nama Item </span>
                    <span className="text-[#CC0000]">*</span>
                  </label>
                  <ItemSelectDropdown
                    id="opname-item"
                    value={form.item_id}
                    items={sortedItems}
                    hasError={Boolean(fieldErrors.item_id)}
                    theme={theme}
                    onChange={handleSelectItem}
                  />
                </>
              )}
            </div>

            <div>
              <label htmlFor="opname-sku" className={READONLY_LABEL_CLASS}>
                <span>Kode SKU</span>
              </label>
              <input
                id="opname-sku"
                type="text"
                value={hasSelectedContext ? effectiveSku : '-'}
                readOnly
                disabled
                aria-readonly="true"
                className={READONLY_INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="opname-system-stock" className={READONLY_LABEL_CLASS}>
                <span>Stok Sistem</span>
              </label>
              <input
                id="opname-system-stock"
                type="text"
                value={hasSelectedContext ? formatNumber(systemStock) : '-'}
                readOnly
                disabled
                aria-readonly="true"
                className={READONLY_INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="opname-unit-price" className={READONLY_LABEL_CLASS}>
                <span>Harga</span>
              </label>
              <input
                id="opname-unit-price"
                type="text"
                value={hasSelectedContext ? formatCurrency(effectiveUnitPrice) : '-'}
                readOnly
                disabled
                aria-readonly="true"
                className={READONLY_INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="opname-actual-stock" className={LABEL_CLASS}>
                <span>Stok Aktual </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <input
                id="opname-actual-stock"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={form.actual_stock}
                onChange={(event) => handleActualStockChange(event.target.value)}
                placeholder="0"
                aria-invalid={Boolean(fieldErrors.actual_stock || isBelowUsedStock)}
                className={getFieldInputClass('actual_stock', isBelowUsedStock)}
              />
              {isBelowUsedStock ? (
                <p className="mt-1 text-[10px] leading-[1.45] font-medium text-[#E11D48]">
                  Minimal {formatNumber(minAllowedActual)} {effectiveUnit} (sebagian stok sudah
                  keluar)
                </p>
              ) : null}
            </div>

            <div>
              <span className={READONLY_LABEL_CLASS}>Selisih Otomatis</span>
              <div
                aria-live="polite"
                className={`flex h-[38px] w-full select-none items-center gap-2.5 rounded-[6px] px-3 ${differenceMeta.containerClass}`}
              >
                <span className="shrink-0 text-xs font-semibold">
                  {differenceMeta.valueLabel}
                </span>
                {differenceMeta.helperLabel ? (
                  <span className="truncate text-[11px] font-normal">
                    {differenceMeta.helperLabel}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mt-3 sm:mt-4">
            <label htmlFor="opname-reason" className={LABEL_CLASS}>
              <span>Catatan</span>
            </label>
            <textarea
              id="opname-reason"
              rows={3}
              value={form.reason}
              onChange={(event) => handleReasonChange(event.target.value)}
              placeholder="Tuliskan alasan selisih..."
              className={`w-full resize-none rounded-[6px] bg-white px-3 py-2.5 text-xs leading-[1.45] text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#8B9891] focus:outline-none ${theme.inputRing}`}
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-[#E5E7EB] bg-white px-4 py-3 sm:px-6 sm:py-4">
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-9 w-full cursor-pointer rounded-[6px] bg-white px-3.5 text-xs font-semibold text-[#344C47] ring-1 ring-[#B8B9B9] ring-inset transition-colors hover:bg-[#F3F4F6] hover:ring-[#CBD5D1] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (isEditing && !hasEditChanges)}
              className={`h-9 w-full cursor-pointer rounded-[6px] px-3.5 text-xs font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${theme.submitBtn}`}
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

