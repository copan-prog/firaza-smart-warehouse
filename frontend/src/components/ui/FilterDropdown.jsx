import { useEffect, useRef, useState } from 'react';
import chevronDownIcon from '../../assets/icons/chevron-down.svg';

export default function FilterDropdown({
  value,
  options,
  onChange,
  ariaLabel = 'Filter kategori',
  className = 'w-full sm:w-[182px]',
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

  const selectedOption = options.find((option) => option.value === value) ?? options[0];

  return (
    <div ref={containerRef} className={`relative shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg pr-4 pl-[15px] text-left text-[13px] font-medium text-[#182A2A] ring-inset transition-all duration-150 focus:outline-none ${
          isOpen
            ? 'bg-white ring-2 ring-[#83B6A7]'
            : 'bg-white ring-1 ring-[#E2E9E6] hover:bg-[#F1F8F5] hover:ring-2 hover:ring-[#83B6A7] focus-visible:ring-2 focus-visible:ring-[#157A62]'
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
          className="scrollbar-thin absolute top-[calc(100%+6px)] left-0 z-20 flex max-h-48 w-full flex-col gap-1 overflow-y-auto rounded-lg border border-[#E2E9E6] bg-white p-1 shadow-[0_8px_20px_-6px_rgba(24,42,42,0.12)]"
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
                className={`flex h-10 w-full shrink-0 cursor-pointer items-center rounded-[6px] px-3 text-left text-[13px] transition-colors ${
                  isSelected
                    ? 'bg-[#E8F5EF]/70 font-medium text-[#157A62]'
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

