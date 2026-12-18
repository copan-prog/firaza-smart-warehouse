import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import chevronDownIcon from '../../assets/icons/chevron-down.svg';
import Modal from '../../components/ui/Modal';
import { ITEM_CATEGORIES, generateNextSku, getSupplierOptions } from '../../services/itemService';
import { formatNumber } from '../../utils/formatters';

const UNIT_OPTIONS = [
  { value: 'pcs', label: 'Pcs' },
  { value: 'roll', label: 'Roll' },
  { value: 'box', label: 'Box' },
  { value: 'pack', label: 'Pack' },
];

const CATEGORY_OPTIONS = [
  { value: ITEM_CATEGORIES.FINISHED_GOODS, label: 'Barang Jadi' },
  { value: ITEM_CATEGORIES.PACKAGING_MATERIAL, label: 'Bahan Kemasan' },
];

const DEFAULT_FORM = {
  sku: '',
  name: '',
  category: ITEM_CATEGORIES.FINISHED_GOODS,
  unit: 'pcs',
  current_stock: '',
  min_stock: '',
  supplier: '',
  unit_price: '',
};

const INPUT_BASE_CLASS =
  'h-[38px] w-full rounded-[6px] bg-white px-3 text-xs text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#8B9891] focus:outline-none';

const ERROR_INPUT_RING =
  'bg-[#FFF1F2]/60 ring-1 ring-[#E11D48] hover:not-focus:ring-[#E11D48] peer-hover:not-focus:ring-[#E11D48] focus:ring-2 focus:ring-[#E11D48]';

const MODAL_THEME_STYLES = {
  create: {
    inputRing:
      'hover:not-focus:ring-2 hover:not-focus:ring-[#83B6A7] peer-hover:not-focus:ring-2 peer-hover:not-focus:ring-[#83B6A7] focus:ring-2 focus:ring-[#157A62]',
    dropdownWrapper:
      "relative peer-hover:[&>button[data-open='false']]:ring-2 peer-hover:[&>button[data-open='false']]:ring-[#83B6A7]",
    dropdownOpen: 'bg-white ring-2 ring-[#157A62]',
    dropdownClosed:
      'bg-white ring-1 ring-[#E2E9E6] hover:ring-2 hover:ring-[#83B6A7] focus-visible:ring-2 focus-visible:ring-[#157A62]',
    optionSelected: 'bg-[#E8F5EF]/70 font-medium text-[#157A62]',
  },
  edit: {
    inputRing:
      'hover:not-focus:ring-2 hover:not-focus:ring-[#E59A62] peer-hover:not-focus:ring-2 peer-hover:not-focus:ring-[#E59A62] focus:ring-2 focus:ring-[#C45A0A]',
    dropdownWrapper:
      "relative peer-hover:[&>button[data-open='false']]:ring-2 peer-hover:[&>button[data-open='false']]:ring-[#E59A62]",
    dropdownOpen: 'bg-white ring-2 ring-[#C45A0A]',
    dropdownClosed:
      'bg-white ring-1 ring-[#E2E9E6] hover:ring-2 hover:ring-[#E59A62] focus-visible:ring-2 focus-visible:ring-[#C45A0A]',
    optionSelected: 'bg-[#FFF4EC] font-medium text-[#C45A0A]',
  },
};

const LABEL_CLASS =
  'peer mb-1.5 block w-fit cursor-pointer text-[11px] leading-[1.45] font-medium text-[#4F655D]';

const READONLY_LABEL_CLASS =
  'mb-1.5 block w-fit cursor-default text-[11px] leading-[1.45] font-medium text-[#4F655D]';

function FormSelectDropdown({ id, value, options, onChange, ariaLabel, theme }) {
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

  const selectedOption = options.find((option) => option.value === value) ?? options[0];

  return (
    <div ref={containerRef} className={theme.dropdownWrapper}>
      <button
        id={id}
        type="button"
        data-open={isOpen ? 'true' : 'false'}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`flex h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] pr-4 pl-3 text-left text-xs text-[#182A2A] ring-inset transition-all duration-150 focus:outline-none ${
          isOpen ? theme.dropdownOpen : theme.dropdownClosed
        }`}
      >
        <span className="truncate">{selectedOption?.label ?? ''}</span>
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
          aria-label={ariaLabel}
          className="absolute top-[calc(100%+6px)] left-0 z-30 flex w-full flex-col gap-1 rounded-[6px] border border-[#DDE6E1] bg-white p-1 shadow-[0_6px_16px_0_rgba(0,31,23,0.12)]"
        >
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                className={`flex h-9 w-full cursor-pointer items-center rounded-[6px] px-3 text-left text-xs transition-colors ${
                  isSelected
                    ? theme.optionSelected
                    : 'font-normal text-[#526461] hover:bg-[#E2E9E6]/60 hover:text-[#344C47]'
                }`}
              >
                <span className="truncate">{option.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function SupplierCombobox({ id, value, options, onChange, placeholder, inputClassName, theme }) {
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
    <div ref={containerRef} className={theme.dropdownWrapper}>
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
          aria-label="Tampilkan daftar supplier"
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
          aria-label="Daftar supplier"
          className="scrollbar-thin absolute bottom-[calc(100%+6px)] left-0 z-30 flex max-h-40 w-full flex-col gap-1 overflow-y-auto rounded-[6px] border border-[#DDE6E1] bg-white p-1 shadow-[0_6px_16px_0_rgba(0,31,23,0.12)]"
        >
          {filteredOptions.map((supplierName) => {
            const isSelected = supplierName.toLowerCase() === query;
            return (
              <button
                key={supplierName}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  setIsFiltering(false);
                  onChange(supplierName);
                  setIsOpen(false);
                }}
                className={`flex h-9 w-full shrink-0 cursor-pointer items-center rounded-[6px] px-3 text-left text-xs transition-colors ${
                  isSelected
                    ? theme.optionSelected
                    : 'font-normal text-[#526461] hover:bg-[#E2E9E6]/60 hover:text-[#344C47]'
                }`}
              >
                <span className="truncate">{supplierName}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function InventoryItemModal({
  isOpen,
  onClose,
  initialItem = null,
  existingItems = [],
  onSubmit,
}) {
  const isEditing = Boolean(initialItem);
  const theme = isEditing ? MODAL_THEME_STYLES.edit : MODAL_THEME_STYLES.create;
  const [form, setForm] = useState(() =>
    initialItem
      ? {
          sku: initialItem.sku,
          name: initialItem.name,
          category: initialItem.category,
          unit: initialItem.unit,
          current_stock: String(initialItem.current_stock ?? 0),
          min_stock: String(initialItem.min_stock ?? 0),
          supplier: String(initialItem.supplier ?? ''),
          unit_price:
            initialItem.unit_price !== undefined && initialItem.unit_price !== null
              ? String(initialItem.unit_price)
              : '',
        }
      : DEFAULT_FORM,
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getFieldInputClass = (fieldName) =>
    `${INPUT_BASE_CLASS} ${fieldErrors[fieldName] ? ERROR_INPUT_RING : theme.inputRing}`;

  const generatedSku = useMemo(
    () => generateNextSku(form.category, existingItems),
    [form.category, existingItems],
  );

  const supplierOptions = useMemo(
    () => getSupplierOptions(existingItems),
    [existingItems],
  );

  const effectiveSku =
    isEditing && form.category === initialItem.category ? form.sku : generatedSku;

  const formattedPriceDisplay =
    form.unit_price === '' ? '' : `Rp ${formatNumber(Number(form.unit_price))}`;

  const hasEditChanges = useMemo(() => {
    if (!isEditing) return true;
    return (
      effectiveSku.trim().toUpperCase() !== String(initialItem.sku ?? '').trim().toUpperCase() ||
      form.name.trim() !== String(initialItem.name ?? '').trim() ||
      form.category !== initialItem.category ||
      form.unit !== initialItem.unit ||
      form.min_stock !== String(initialItem.min_stock ?? 0) ||
      form.supplier.trim() !== String(initialItem.supplier ?? '').trim() ||
      form.unit_price !==
        (initialItem.unit_price !== undefined && initialItem.unit_price !== null
          ? String(initialItem.unit_price)
          : '')
    );
  }, [effectiveSku, form, initialItem, isEditing]);

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: false }));
    }
    if (errorMessage) setErrorMessage('');
  };

  const handlePriceInputChange = (rawValue) => {
    const digitsOnly = rawValue.replace(/\D/g, '');
    const normalizedDigits = digitsOnly === '' ? '' : String(Number(digitsOnly));
    handleChange('unit_price', normalizedDigits);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const stockNum = Number(form.current_stock);
    const minStockNum = Number(form.min_stock);
    const unitPriceNum = Number(form.unit_price);

    const nextErrors = {
      name: !form.name.trim(),
      current_stock:
        form.current_stock === '' || stockNum < 0 || !Number.isInteger(stockNum),
      min_stock:
        form.min_stock === '' || minStockNum < 0 || !Number.isInteger(minStockNum),
      supplier: !form.supplier.trim(),
      unit_price:
        form.unit_price === '' || unitPriceNum < 0 || !Number.isInteger(unitPriceNum),
    };

    if (Object.values(nextErrors).some(Boolean) || !effectiveSku.trim()) {
      setFieldErrors(nextErrors);
      return;
    }

    setIsSubmitting(true);
    setFieldErrors({});
    setErrorMessage('');
    try {
      await onSubmit({
        sku: effectiveSku.trim().toUpperCase(),
        name: form.name.trim(),
        category: form.category,
        unit: form.unit,
        ...(isEditing ? {} : { current_stock: stockNum }),
        min_stock: minStockNum,
        supplier: form.supplier.trim(),
        unit_price: unitPriceNum,
      });
      onClose();
    } catch (error) {
      setErrorMessage(error.message || 'Gagal menyimpan item.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Item' : 'Tambah Item Baru'}
      headerTone={isEditing ? 'warning' : 'brand'}
      maxWidthClass="max-w-[500px]"
      bodyClassName="flex max-h-[68vh] flex-col overflow-hidden p-0 sm:max-h-[82vh]"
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
              <label htmlFor="item-name" className={LABEL_CLASS}>
                <span>Nama Item </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <input
                id="item-name"
                type="text"
                value={form.name}
                onChange={(event) => handleChange('name', event.target.value)}
                placeholder="Masukkan nama item"
                aria-invalid={Boolean(fieldErrors.name)}
                className={getFieldInputClass('name')}
              />
            </div>

            <div>
              <label htmlFor="item-unit" className={LABEL_CLASS}>
                <span>Satuan </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <FormSelectDropdown
                id="item-unit"
                value={form.unit}
                options={UNIT_OPTIONS}
                ariaLabel="Pilih satuan item"
                theme={theme}
                onChange={(selectedUnit) => handleChange('unit', selectedUnit)}
              />
            </div>

            <div>
              <label htmlFor="item-category" className={LABEL_CLASS}>
                <span>Kategori </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <FormSelectDropdown
                id="item-category"
                value={form.category}
                options={CATEGORY_OPTIONS}
                ariaLabel="Pilih kategori item"
                theme={theme}
                onChange={(selectedCategory) => handleChange('category', selectedCategory)}
              />
            </div>

            <div>
              <label htmlFor="item-sku" className={READONLY_LABEL_CLASS}>
                <span>SKU</span>
              </label>
              <input
                id="item-sku"
                type="text"
                value={effectiveSku}
                readOnly
                disabled
                aria-readonly="true"
                className="h-[38px] w-full cursor-not-allowed select-none rounded-[6px] bg-[#F3F4F6] px-3 text-xs text-[#3D424B] ring-1 ring-[#DDE1E5] ring-inset focus:outline-none"
              />
            </div>

            <div>
              {isEditing ? (
                <>
                  <label htmlFor="item-stock" className={READONLY_LABEL_CLASS}>
                    <span>Stok Saat Ini</span>
                  </label>
                  <input
                    id="item-stock"
                    type="text"
                    value={form.current_stock}
                    readOnly
                    disabled
                    aria-readonly="true"
                    className="h-[38px] w-full cursor-not-allowed select-none rounded-[6px] bg-[#F3F4F6] px-3 text-xs text-[#3D424B] ring-1 ring-[#DDE1E5] ring-inset focus:outline-none"
                  />
                </>
              ) : (
                <>
                  <label htmlFor="item-stock" className={LABEL_CLASS}>
                    <span>Stok Awal </span>
                    <span className="text-[#CC0000]">*</span>
                  </label>
                  <input
                    id="item-stock"
                    type="number"
                    min="0"
                    step="1"
                    value={form.current_stock}
                    onChange={(event) => handleChange('current_stock', event.target.value)}
                    placeholder="0"
                    aria-invalid={Boolean(fieldErrors.current_stock)}
                    className={getFieldInputClass('current_stock')}
                  />
                </>
              )}
            </div>

            <div>
              <label htmlFor="item-min-stock" className={LABEL_CLASS}>
                <span>Batas Min. Stok </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <input
                id="item-min-stock"
                type="number"
                min="0"
                step="1"
                value={form.min_stock}
                onChange={(event) => handleChange('min_stock', event.target.value)}
                placeholder="0"
                aria-invalid={Boolean(fieldErrors.min_stock)}
                className={getFieldInputClass('min_stock')}
              />
            </div>

            <div>
              <label htmlFor="item-supplier" className={LABEL_CLASS}>
                <span>Supplier </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <SupplierCombobox
                id="item-supplier"
                value={form.supplier}
                options={supplierOptions}
                onChange={(supplierName) => handleChange('supplier', supplierName)}
                placeholder="Pilih atau ketik supplier"
                inputClassName={getFieldInputClass('supplier')}
                theme={theme}
              />
            </div>

            <div>
              <label htmlFor="item-unit-price" className={LABEL_CLASS}>
                <span>Harga Satuan </span>
                <span className="text-[#CC0000]">*</span>
              </label>
              <input
                id="item-unit-price"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={formattedPriceDisplay}
                onChange={(event) => handlePriceInputChange(event.target.value)}
                placeholder="Rp 0"
                aria-invalid={Boolean(fieldErrors.unit_price)}
                className={getFieldInputClass('unit_price')}
              />
            </div>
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
              className={`h-9 w-full cursor-pointer rounded-[6px] px-3.5 text-xs font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                isEditing
                  ? 'bg-[#C45A0A] hover:bg-[#9E4505] disabled:hover:bg-[#C45A0A]'
                  : 'bg-[#157A62] hover:bg-[#10664F] disabled:hover:bg-[#157A62]'
              }`}
            >
              {isSubmitting ? 'Menyimpan...' : isEditing ? 'Simpan' : 'Simpan'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
