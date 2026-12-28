import { useCallback, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { ToastContext } from './toastContextValue';

const TOAST_DURATION_MS = 3500;

const TOAST_VARIANT_CLASSES = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  error: 'border-red-200 bg-red-50 text-red-900',
  info: 'border-slate-200 bg-white text-[#182A2A]',
};

const TOAST_ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (message, variant = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, variant }]);
      window.setTimeout(() => {
        removeToast(id);
      }, TOAST_DURATION_MS);
    },
    [removeToast],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-10 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col items-end gap-2 sm:right-6 lg:right-auto lg:bottom-5 lg:left-1/2 lg:-translate-x-1/2 lg:items-center"
      >
        {toasts.map((toast) => {
          const IconComponent = TOAST_ICONS[toast.variant] ?? Info;
          const variantClass = TOAST_VARIANT_CLASSES[toast.variant] ?? TOAST_VARIANT_CLASSES.info;
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex w-full items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs shadow-lg sm:text-sm ${variantClass}`}
            >
              <IconComponent className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="flex-1 font-medium">{toast.message}</p>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className="cursor-pointer rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
                aria-label="Tutup notifikasi"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}