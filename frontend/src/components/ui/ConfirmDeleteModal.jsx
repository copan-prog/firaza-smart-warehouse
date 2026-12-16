import warningDeleteIcon from '../../assets/icons/warning-delete.svg';
import Modal from './Modal';

export default function ConfirmDeleteModal({
  isOpen,
  onClose,
  onConfirm,
  itemName = '',
  title = 'Hapus Data Ini',
  description = 'Data yang dihapus tidak dapat dikembalikan.',
  warningNote = '',
  confirmLabel = 'Ya, Hapus',
  isSubmitting = false,
  children,
}) {
  const resolvedTitle = itemName ? `Hapus Item ${itemName}` : title;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={resolvedTitle}
      hideHeader
      maxWidthClass="max-w-[320px] sm:max-w-[420px]"
      bodyClassName="px-5 pt-4 pb-5 sm:px-7 sm:pt-6 sm:pb-7"
    >
      <div className="flex flex-col items-center text-center">
        <img
          src={warningDeleteIcon}
          alt=""
          className="block h-14 w-14 shrink-0 sm:h-16 sm:w-16"
        />

        <h2 className="mt-1 max-w-[260px] text-base leading-[1.35] font-bold break-words text-[#182A2A] sm:mt-1.5 sm:max-w-[320px] sm:text-lg">
          {resolvedTitle}
        </h2>

        {children ? (
          <div className="mt-1 max-w-[300px] text-[11px] leading-[1.55] text-[#6C7B7B] sm:mt-1 sm:max-w-[340px] sm:text-[12px]">
            {children}
          </div>
        ) : itemName ? (
          <p className="mt-1 max-w-[300px] text-[11px] leading-[1.55] text-[#6C7B7B] sm:mt-1 sm:max-w-[320px] sm:text-[12px]">
            <span>
              {warningNote ? 'Yakin ingin menghapus ' : 'Apakah anda yakin ingin menghapus item '}
            </span>
            <span className="font-semibold text-[#343636]">{itemName}</span>
            <span>
              ? {warningNote || 'Tindakan ini tidak dapat dibatalkan.'}
            </span>
          </p>
        ) : (
          <p className="mt-1 max-w-[270px] text-xs leading-[1.55] text-[#6C7B7B] sm:mt-1.5 sm:max-w-[320px] sm:text-[13px]">
            {description}
          </p>
        )}

        <div className="mt-5 flex w-full items-center justify-center gap-3 sm:mt-6 sm:gap-5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="h-8.5 flex-1 max-w-[130px] cursor-pointer rounded-[6px] bg-white px-3 text-xs font-semibold text-[#344C47] ring-1 ring-[#6C7B7B] ring-inset transition-colors hover:bg-[#F3F4F6] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9.5 sm:w-[150px] sm:max-w-none sm:flex-none sm:px-3.5"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="h-8.5 flex-1 max-w-[130px] cursor-pointer rounded-[6px] bg-[#D80533] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#B8042B] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9.5 sm:w-[150px] sm:max-w-none sm:flex-none sm:px-3.5"
          >
            {isSubmitting ? 'Menghapus...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
