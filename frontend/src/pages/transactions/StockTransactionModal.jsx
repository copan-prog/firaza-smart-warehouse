import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, X } from 'lucide-react';
import chevronDownIcon from '../../assets/icons/chevron-down.svg';
import Modal from '../../components/ui/Modal';
import { ITEM_CATEGORIES } from '../../services/itemService';
import {
  MOVEMENT_TYPES,
  getChannelSuggestions,
  hideChannelSuggestion,
} from '../../services/stockService';
import { formatNumber } from '../../utils/formatters';

const INPUT_BASE_CLASS =
  'h-[38px] w-full rounded-[6px] bg-white px-3 text-xs text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#8B9891] focus:outline-none';

const ERROR_INPUT_RING =
  'bg-[#FFF1F2]/60 ring-1 ring-[#E11D48] hover:not-focus:ring-[#E11D48] peer-hover:not-focus:ring-[#E11D48] focus:ring-2 focus:ring-[#E11D48]';

const READONLY_INPUT_CLASS =
  'h-[38px] w-full cursor-not-allowed select-none rounded-[6px] bg-[#F3F4F6] px-3 text-xs font-medium text-[#344C47] ring-1 ring-[#DDE1E5] ring-inset focus:outline-none';

const MODAL_THEME_STYLES = {
  create: {
    activeTab: 'bg-[#157A62] text-white shadow-xs',
    inactiveTab:
      'bg-[#F3F6F4] text-[#344C47] ring-1 ring-[#E2E9E6] ring-inset hover:bg-[#E8F0EC]',
    inputRing:
      'hover:not-focus:ring-2 hover:not-focus:ring-[#83B6A7] peer-hover:not-focus:ring-2 peer-hover:not-focus:ring-[#83B6A7] focus:ring-2 focus:ring-[#157A62]',
    dropdownWrapper:
      "peer-hover:[&>button[data-open='false']]:ring-2 peer-hover:[&>button[data-open='false']]:ring-[#83B6A7]",
    dropdownOpen: 'bg-white ring-2 ring-[#157A62]',
    dropdownClosed:
      'bg-white ring-1 ring-[#E2E9E6] hover:ring-2 hover:ring-[#83B6A7] focus-visible:ring-2 focus-visible:ring-[#157A62]',
    optionSelected: 'bg-[#E8F5EF]/70 font-medium text-[#157A62]',
    submitBtn: 'bg-[#157A62] hover:bg-[#10664F]',
  },
  edit: {
    activeTab: 'bg-[#C45A0A] text-white shadow-xs',
    inactiveTab:
      'bg-[#F3F6F4] text-[#344C47] ring-1 ring-[#E2E9E6] ring-inset hover:bg-[#FFF4EC]',
    inputRing:
      'hover:not-focus:ring-2 hover:not-focus:ring-[#E59A62] peer-hover:not-focus:ring-2 peer-hover:not-focus:ring-[#E59A62] focus:ring-2 focus:ring-[#C45A0A]',
    dropdownWrapper:
      "peer-hover:[&>button[data-open='false']]:ring-2 peer-hover:[&>button[data-open='false']]:ring-[#E59A62]",
    dropdownOpen: 'bg-white ring-2 ring-[#C45A0A]',
    dropdownClosed:
      'bg-white ring-1 ring-[#E2E9E6] hover:ring-2 hover:ring-[#E59A62] focus-visible:ring-2 focus-visible:ring-[#C45A0A]',
    optionSelected: 'bg-[#FFF4EC] font-medium text-[#C45A0A]',
    submitBtn: 'bg-[#C45A0A] hover:bg-[#9E4505]',
  },
};

const LABEL_CLASS =
  'peer mb-1.5 block w-fit cursor-pointer text-[11px] leading-[1.45] font-medium text-[#4F655D]';

const READONLY_LABEL_CLASS =
  'mb-1.5 block w-fit cursor-default text-[11px] leading-[1.45] font-medium text-[#4F655D]';

function isEligibleForStockOut(item) {
  return (
    Boolean(item) &&
    item.category === ITEM_CATEGORIES.FINISHED_GOODS &&
    (item.packaging_requirements?.length ?? 0) > 0
  );
}

function resolveInitialUnitPrice(initialMovement, items) {
  if (!initialMovement) return '';
  if (
    initialMovement.unit_price !== undefined &&
    initialMovement.unit_price !== null &&
    Number.isFinite(Number(initialMovement.unit_price))
  ) {
    return String(Math.max(0, Math.round(Number(initialMovement.unit_price))));
  }
  const qty = Number(initialMovement.quantity);
  const total = Number(initialMovement.total_price);
  if (qty > 0 && Number.isFinite(total) && total >= 0) {
    return String(Math.round(total / qty));
  }
  const matchedItem = items.find((entry) => entry.id === initialMovement.item_id);
  return String(matchedItem?.unit_price ?? 0);
}

function ItemSelectDropdown({ id, value, items, emptyMessage, onChange, hasError, theme }) {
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
            <p className="px-3 py-2 text-xs text-[#6C7B7B]">{emptyMessage}</p>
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

function ChannelCombobox({
  id,
  value,
  options,
  onChange,
  onRemoveOption,
  placeholder,
  inputClassName,
  ariaLabel,
  theme,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDownOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setIsFiltering(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setIsFiltering(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const query = value.trim().toLowerCase();
  const filteredOptions = useMemo(() => {
    if (!isFiltering || !query) return options;
    const matches = options.filter((option) => option.toLowerCase().includes(query));
    return matches.length > 0 ? matches : options;
  }, [isFiltering, options, query]);

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          id={id}
          type="text"
          value={value}
          autoComplete="off"
          onFocus={() => {
            setIsFiltering(false);
            setIsOpen(true);
          }}
          onChange={(event) => {
            setIsFiltering(true);
            onChange(event.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          placeholder={placeholder}
          aria-expanded={isOpen}
          aria-autocomplete="list"
          className={`${inputClassName} pr-9`}
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setIsFiltering(false);
            setIsOpen((prev) => !prev);
          }}
          aria-label={ariaLabel}
          className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center focus:outline-none"
        >
          <img
            src={chevronDownIcon}
            alt=""
            className={`block shrink-0 transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {isOpen && filteredOptions.length > 0 ? (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="scrollbar-thin absolute bottom-[calc(100%+6px)] left-0 z-30 flex max-h-40 w-full flex-col gap-1 overflow-y-auto rounded-[6px] border border-[#DDE6E1] bg-white p-1 shadow-[0_6px_16px_0_rgba(0,31,23,0.12)]"
        >
          {filteredOptions.map((optionName) => {
            const isSelected = optionName.toLowerCase() === query;
            return (
              <div
                key={optionName}
                className={`flex h-9 w-full shrink-0 items-center justify-between gap-1 rounded-[6px] pr-1.5 pl-3 text-xs transition-colors ${
                  isSelected
                    ? theme.optionSelected
                    : 'font-normal text-[#526461] hover:bg-[#E2E9E6]/60 hover:text-[#344C47]'
                }`}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setIsFiltering(false);
                    onChange(optionName);
                    setIsOpen(false);
                  }}
                  className="flex h-full min-w-0 flex-1 cursor-pointer items-center text-left focus:outline-none"
                >
                  <span className="truncate">{optionName}</span>
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemoveOption(optionName);
                  }}
                  title={`Hapus daftar saran`}
                  aria-label={`Hapus daftar saran`}
                  className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-[#8B9891] transition-colors hover:bg-[#FCEAE8] hover:text-[#C53030]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function StockTransactionModal({
  isOpen,
  onClose,
  items = [],
  initialMovement = null,
  onSubmit,
}) {
  const isEditing = Boolean(initialMovement);
  const theme = isEditing ? MODAL_THEME_STYLES.edit : MODAL_THEME_STYLES.create;

  const buildInitialForm = () =>
    initialMovement
      ? {
          movement_type: initialMovement.movement_type ?? MOVEMENT_TYPES.STOCK_IN,
          item_id: String(initialMovement.item_id ?? ''),
          quantity: String(initialMovement.quantity ?? ''),
          channel: String(initialMovement.channel ?? ''),
          unit_price: resolveInitialUnitPrice(initialMovement, items),
          notes: String(initialMovement.notes ?? ''),
        }
      : {
          movement_type: MOVEMENT_TYPES.STOCK_IN,
          item_id: '',
          quantity: '',
          channel: '',
          unit_price: '',
          notes: '',
        };

  const [form, setForm] = useState(buildInitialForm);
  const [channelOptions, setChannelOptions] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isStockIn = form.movement_type === MOVEMENT_TYPES.STOCK_IN;

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;

    getChannelSuggestions(form.movement_type)
      .then((suggestions) => {
        if (active) {
          setChannelOptions(suggestions);
        }
      })
      .catch(() => {
        if (active) {
          setChannelOptions([]);
        }
      });

    return () => {
      active = false;
    };
  }, [isOpen, form.movement_type]);

  const selectableItems = useMemo(
    () => (isStockIn ? items : items.filter(isEligibleForStockOut)),
    [isStockIn, items],
  );

  const selectedItem = useMemo(
    () => selectableItems.find((entry) => String(entry.id) === String(form.item_id)) ?? null,
    [selectableItems, form.item_id],
  );

  const isSameEditedItem =
    isEditing && Boolean(selectedItem) && Number(selectedItem.id) === Number(initialMovement.item_id);

  const revertedBaseStock = useMemo(() => {
    if (!selectedItem) return 0;
    if (!isSameEditedItem) return selectedItem.current_stock;
    return initialMovement.movement_type === MOVEMENT_TYPES.STOCK_IN
      ? selectedItem.current_stock - initialMovement.quantity
      : selectedItem.current_stock + initialMovement.quantity;
  }, [initialMovement, isSameEditedItem, selectedItem]);

  const maxStockOutAvailable = Math.max(0, revertedBaseStock);
  const parsedQuantity = form.quantity === '' ? 0 : Number(form.quantity);

  const packagingEvaluation = useMemo(() => {
    if (isStockIn || !selectedItem) {
      return { maxReadyPackages: 0, exceededRequirement: null };
    }

    const stockAdjustmentsById = new Map();
    if (isEditing) {
      for (const deduction of initialMovement.packaging_deductions ?? []) {
        stockAdjustmentsById.set(
          deduction.packaging_item_id,
          (stockAdjustmentsById.get(deduction.packaging_item_id) ?? 0) + deduction.quantity,
        );
      }
      if (initialMovement.movement_type === MOVEMENT_TYPES.STOCK_IN) {
        stockAdjustmentsById.set(
          initialMovement.item_id,
          (stockAdjustmentsById.get(initialMovement.item_id) ?? 0) - initialMovement.quantity,
        );
      }
    }

    const requirements = selectedItem.packaging_requirements ?? [];
    let minCapacity = maxStockOutAvailable;
    let firstExceeded = null;

    for (const req of requirements) {
      const adjustment = stockAdjustmentsById.get(req.packaging_item_id) ?? 0;
      const availablePkgStock = Math.max(0, req.packaging_current_stock + adjustment);
      const possiblePackages = Math.floor(availablePkgStock / req.qty_per_unit);
      if (possiblePackages < minCapacity) {
        minCapacity = possiblePackages;
      }

      const requiredPkgQty = parsedQuantity * req.qty_per_unit;
      if (form.quantity !== '' && requiredPkgQty > availablePkgStock && !firstExceeded) {
        firstExceeded = {
          name: req.packaging_name,
          unit: req.packaging_unit,
          requiredQty: requiredPkgQty,
          shortageQty: requiredPkgQty - availablePkgStock,
        };
      }
    }

    return {
      maxReadyPackages: Math.max(0, minCapacity),
      exceededRequirement: firstExceeded,
    };
  }, [form.quantity, initialMovement, isEditing, isStockIn, maxStockOutAvailable, parsedQuantity, selectedItem]);

  const effectiveUnitPrice = isStockIn
    ? form.unit_price === ''
      ? 0
      : Number(form.unit_price)
    : Number(selectedItem?.packaged_unit_price ?? selectedItem?.unit_price ?? 0);

  const computedTotalPrice =
    Number.isInteger(parsedQuantity) && parsedQuantity > 0 && effectiveUnitPrice >= 0
      ? parsedQuantity * effectiveUnitPrice
      : 0;

  const isExceedingItemStock =
    !isStockIn &&
    Boolean(selectedItem) &&
    form.quantity !== '' &&
    parsedQuantity > maxStockOutAvailable;

  const isExceedingPackagingStock =
    !isStockIn && Boolean(packagingEvaluation.exceededRequirement);

  const isBelowUsedStockIn =
    isStockIn &&
    isSameEditedItem &&
    form.quantity !== '' &&
    revertedBaseStock + parsedQuantity < 0;

  const hasQuantityWarning =
    isExceedingItemStock || isExceedingPackagingStock || isBelowUsedStockIn;

  const formattedUnitPriceDisplay =
    form.unit_price === '' ? '' : `Rp ${formatNumber(Number(form.unit_price))}`;

  const formattedTotalPriceDisplay = `Rp ${formatNumber(computedTotalPrice)}`;

  const hasEditChanges = useMemo(() => {
    if (!isEditing) return true;
    const initialUnitPrice = resolveInitialUnitPrice(initialMovement, items);
    return (
      form.quantity !== String(initialMovement.quantity ?? '') ||
      form.channel.trim() !== String(initialMovement.channel ?? '').trim() ||
      form.notes.trim() !== String(initialMovement.notes ?? '').trim() ||
      (isStockIn && form.unit_price !== initialUnitPrice)
    );
  }, [form.channel, form.notes, form.quantity, form.unit_price, initialMovement, isEditing, isStockIn, items]);

  const getFieldInputClass = (fieldName, forceError = false) =>
    `${INPUT_BASE_CLASS} ${
      fieldErrors[fieldName] || forceError ? ERROR_INPUT_RING : theme.inputRing
    }`;

  const handleMovementTypeChange = (nextType) => {
    if (isEditing || nextType === form.movement_type) return;
    setForm({
      movement_type: nextType,
      item_id: '',
      quantity: '',
      channel: '',
      unit_price: '',
      notes: '',
    });
    setFieldErrors({});
    setErrorMessage('');
  };

  const handleSelectItem = (pickedItem) => {
    setForm((prev) => ({
      ...prev,
      item_id: String(pickedItem.id),
      unit_price: String(pickedItem.unit_price ?? 0),
    }));
    setFieldErrors((prev) => ({ ...prev, item_id: false, unit_price: false }));
    if (errorMessage) setErrorMessage('');
  };

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: false }));
    }
    if (errorMessage) setErrorMessage('');
  };

  const handleQuantityChange = (rawValue) => {
    const digitsOnly = rawValue.replace(/\D/g, '');
    const normalizedDigits = digitsOnly === '' ? '' : String(Number(digitsOnly));
    handleChange('quantity', normalizedDigits);
  };

  const handleUnitPriceChange = (rawValue) => {
    const digitsOnly = rawValue.replace(/\D/g, '');
    const normalizedDigits = digitsOnly === '' ? '' : String(Number(digitsOnly));
    handleChange('unit_price', normalizedDigits);
  };

  const handleRemoveChannelSuggestion = (channelName) => {
    hideChannelSuggestion(form.movement_type, channelName);
    setChannelOptions((prev) => prev.filter((name) => name !== channelName));
    if (form.channel.trim().toLowerCase() === channelName.toLowerCase()) {
      handleChange('channel', '');
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const quantityNum = Number(form.quantity);
    const unitPriceNum = Number(form.unit_price);

    const nextErrors = {
      item_id: !selectedItem,
      quantity:
        form.quantity === '' ||
        !Number.isInteger(quantityNum) ||
        quantityNum <= 0 ||
        hasQuantityWarning,
      channel: !form.channel.trim(),
      unit_price:
        isStockIn && (form.unit_price === '' || !Number.isInteger(unitPriceNum) || unitPriceNum < 0),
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
        item_id: selectedItem.id,
        movement_type: form.movement_type,
        quantity: quantityNum,
        channel: form.channel.trim(),
        unit_price: isStockIn ? unitPriceNum : effectiveUnitPrice,
        total_price: computedTotalPrice,
        notes: form.notes.trim(),
      });
      onClose();
    } catch (error) {
      setErrorMessage(error.message || 'Gagal menyimpan transaksi stok.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Mutasi Transaksi' : 'Input Mutasi Transaksi'}
      headerTone={isEditing ? 'warning' : 'brand'}
      maxWidthClass="max-w-[560px]"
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

          <div className="grid grid-cols-2 gap-3 sm:gap-4" role="group" aria-label="Jenis mutasi">
            <button
              type="button"
              disabled={isEditing}
              onClick={() => handleMovementTypeChange(MOVEMENT_TYPES.STOCK_IN)}
              aria-pressed={isStockIn}
              className={`inline-flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[6px] px-3 text-xs font-semibold transition-all duration-150 focus:outline-none ${
                isEditing
                  ? isStockIn
                    ? 'cursor-not-allowed bg-[#C45A0A] text-white shadow-xs'
                    : 'cursor-not-allowed bg-[#F3F6F4] text-[#8B9891] opacity-65 ring-1 ring-[#E2E9E6] ring-inset'
                  : `cursor-pointer ${isStockIn ? theme.activeTab : theme.inactiveTab}`
              }`}
            >
              <ArrowDownLeft strokeWidth={2.5} className="h-3.5 w-3.5" />
              <span>Stock-In</span>
            </button>

            <button
              type="button"
              disabled={isEditing}
              onClick={() => handleMovementTypeChange(MOVEMENT_TYPES.STOCK_OUT)}
              aria-pressed={!isStockIn}
              className={`inline-flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[6px] px-3 text-xs font-semibold transition-all duration-150 focus:outline-none ${
                isEditing
                  ? !isStockIn
                    ? 'cursor-not-allowed bg-[#C45A0A] text-white shadow-xs'
                    : 'cursor-not-allowed bg-[#F3F6F4] text-[#8B9891] opacity-65 ring-1 ring-[#E2E9E6] ring-inset'
                  : `cursor-pointer ${!isStockIn ? theme.activeTab : theme.inactiveTab}`
              }`}
            >
              <ArrowUpRight strokeWidth={2.5} className="h-3.5 w-3.5" />
              <span>Stock-Out</span>
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 sm:gap-y-4">
            <div>
              {isEditing ? (
                <>
                  <label htmlFor="tx-item-readonly" className={READONLY_LABEL_CLASS}>
                    <span>Nama Item</span>
                  </label>
                  <input
                    id="tx-item-readonly"
                    type="text"
                    value={selectedItem?.name ?? initialMovement?.item_name ?? '-'}
                    readOnly
                    disabled
                    aria-readonly="true"
                    className={READONLY_INPUT_CLASS}
                  />
                </>
              ) : (
                <>
                  <label htmlFor="tx-item" className={LABEL_CLASS}>
                    <span>Nama Item </span>
                    <span className="text-[#CC0000]">*</span>
                  </label>
                  <ItemSelectDropdown
                    id="tx-item"
                    value={form.item_id}
                    items={selectableItems}
                    emptyMessage={
                      isStockIn
                        ? 'Belum ada item aktif'
                        : 'Belum ada Barang Jadi dengan relasi kemasan'
                    }
                    hasError={Boolean(fieldErrors.item_id)}
                    theme={theme}
                    onChange={handleSelectItem}
                  />
                </>
              )}
            </div>

            <div>
              <label htmlFor="tx-quantity" className={LABEL_CLASS}>
                <span>Jumlah Total </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <input
                id="tx-quantity"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={form.quantity}
                onChange={(event) => handleQuantityChange(event.target.value)}
                placeholder="0"
                aria-invalid={Boolean(fieldErrors.quantity || hasQuantityWarning)}
                className={getFieldInputClass('quantity', hasQuantityWarning)}
              />
              {isExceedingItemStock || isExceedingPackagingStock ? (
                <p className="mt-1 text-[10px] leading-[1.45] font-medium text-[#E11D48]">
                  Melebihi stok tersedia ({formatNumber(packagingEvaluation.maxReadyPackages)}{' '}
                  {selectedItem.unit})
                </p>
              ) : isBelowUsedStockIn ? (
                <p className="mt-1 text-[10px] leading-[1.45] font-medium text-[#E11D48]">
                  Minimal {formatNumber(Math.abs(revertedBaseStock))} {selectedItem.unit} (sebagian
                  stok sudah keluar)
                </p>
              ) : isStockIn ? (
                <p className="mt-1 text-[10px] leading-[1.45] text-[#6C7B7B]">
                  Stok Terkini:{' '}
                  {selectedItem
                    ? `${formatNumber(selectedItem.current_stock)} ${selectedItem.unit}`
                    : '-'}
                </p>
              ) : (
                <p className="mt-1 text-[10px] leading-[1.45] text-[#6C7B7B]">
                  Siap dikemas:{' '}
                  {selectedItem
                    ? `${formatNumber(packagingEvaluation.maxReadyPackages)} ${selectedItem.unit}`
                    : '-'}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="tx-channel" className={LABEL_CLASS}>
                <span>{isStockIn ? 'Supplier ' : 'Sumber Order '}</span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <ChannelCombobox
                id="tx-channel"
                value={form.channel}
                options={channelOptions}
                onChange={(channelValue) => handleChange('channel', channelValue)}
                onRemoveOption={handleRemoveChannelSuggestion}
                placeholder={isStockIn ? 'Pilih atau ketik supplier' : 'Pilih atau ketik sumber order'}
                ariaLabel={isStockIn ? 'Daftar saran supplier' : 'Daftar saran sumber order'}
                inputClassName={getFieldInputClass('channel')}
                theme={theme}
              />
            </div>

            {isStockIn ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tx-unit-price" className={LABEL_CLASS}>
                    <span>Harga Satuan </span>
                    <span className="text-[#CC0000]">*</span>
                  </label>
                  <input
                    id="tx-unit-price"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={formattedUnitPriceDisplay}
                    onChange={(event) => handleUnitPriceChange(event.target.value)}
                    placeholder="Rp 0"
                    aria-invalid={Boolean(fieldErrors.unit_price)}
                    className={getFieldInputClass('unit_price')}
                  />
                </div>

                <div>
                  <label htmlFor="tx-total-price-in" className={READONLY_LABEL_CLASS}>
                    <span>Harga Total </span>
                  </label>
                  <input
                    id="tx-total-price-in"
                    type="text"
                    value={formattedTotalPriceDisplay}
                    readOnly
                    disabled
                    aria-readonly="true"
                    className={READONLY_INPUT_CLASS}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="tx-total-price-out" className={READONLY_LABEL_CLASS}>
                  <span>Total Harga</span>
                </label>
                <input
                  id="tx-total-price-out"
                  type="text"
                  value={formattedTotalPriceDisplay}
                  readOnly
                  disabled
                  aria-readonly="true"
                  className={READONLY_INPUT_CLASS}
                />
              </div>
            )}
          </div>

          <div className="mt-3 sm:mt-4">
            <label htmlFor="tx-notes" className={LABEL_CLASS}>
              <span>Catatan</span>
            </label>
            <textarea
              id="tx-notes"
              rows={3}
              value={form.notes}
              onChange={(event) => handleChange('notes', event.target.value)}
              className={`w-full resize-none rounded-[6px] bg-white px-3 py-2.5 text-xs leading-[1.45] text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 focus:outline-none ${theme.inputRing}`}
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
