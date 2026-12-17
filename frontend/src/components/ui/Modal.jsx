import { useEffect } from 'react';
import { X } from 'lucide-react';

const COLORED_HEADER_TONES = {
  brand: 'border-b border-[#157A62] bg-[#157A62] text-white',
  info: 'border-b border-[#00559B] bg-[#00559B] text-white',
  warning: 'border-b border-[#C45A0A] bg-[#C45A0A] text-white',
  danger: 'border-b border-red-600 bg-red-600 text-white',
  safe: 'border-b border-[#237546] bg-[#237546] text-white',
  attention: 'border-b border-[#936011] bg-[#936011] text-white',
  priority: 'border-b border-[#B34438] bg-[#B34438] text-white',
};

const NEUTRAL_HEADER_CLASSES = 'border-b border-[#E2E9E6] bg-white px-6 py-4 text-[#182A2A]';

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle = '',
  headerTone = 'brand',
  hideHeader = false,
  maxWidthClass = 'max-w-2xl',
  bodyClassName = 'max-h-[82vh] overflow-y-auto p-6',
  closeOnBackdrop = false,
  children,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const coloredToneClass = COLORED_HEADER_TONES[headerTone];
  const isColoredHeader = Boolean(coloredToneClass);

  const hasSubtitle = Boolean(subtitle);
  const coloredSizingClass = hasSubtitle ? 'py-3.5 pr-4 pl-6' : 'h-14 pr-4 pl-6';

  const headerClasses = isColoredHeader
    ? `${coloredSizingClass} ${coloredToneClass}`
    : NEUTRAL_HEADER_CLASSES;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      onClick={closeOnBackdrop ? onClose : undefined}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full overflow-hidden rounded-[12px] border-2 border-[#E2E9E6] bg-white shadow-xl ${maxWidthClass}`}
        onClick={(event) => event.stopPropagation()}
      >
        {!hideHeader ? (
          <div
            className={`flex justify-between gap-3 ${hasSubtitle ? 'items-start' : 'items-center'} ${headerClasses}`}
          >
            <div className="min-w-0">
              <h2
                className={
                  isColoredHeader ? 'text-lg leading-tight font-bold' : 'text-lg font-semibold'
                }
              >
                {title}
              </h2>
              {hasSubtitle ? (
                <p
                  className={`text-[11px] leading-snug font-normal ${
                    isColoredHeader ? 'text-white/90' : 'text-[#6C7B7B]'
                  }`}
                >
                  {subtitle}
                </p>
              ) : null}
            </div>
            {isColoredHeader ? (
              <button
                type="button"
                onClick={onClose}
                title="Tutup"
                aria-label="Tutup modal"
                className="cursor-pointer rounded-xl p-1.5 text-white/75 transition hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-lg p-1.5 text-[#6C7B7B] transition-colors hover:bg-gray-100 hover:text-[#182A2A]"
                aria-label="Tutup modal"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        ) : null}
        <div className={bodyClassName}>{children}</div>
      </div>
    </div>
  );
}
