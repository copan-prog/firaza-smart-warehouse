import successCheckIcon from '../../assets/icons/success-check.svg';
import Modal from './Modal';

const DESCRIPTION_CLASS =
  'mt-1 w-full max-w-[260px] px-1 text-[11px] leading-[1.5] text-[#6C7B7B] sm:mt-1.5 sm:max-w-[340px] sm:px-2 sm:text-[12px]';

export default function ConfirmSuccessModal({
  isOpen,
  onClose,
  title = 'Berhasil Di Tambahkan',
  itemName = '',
  itemSku = '',
  description = '',
  confirmLabel = 'Selesai',
  children,
}) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      hideHeader
      maxWidthClass="max-w-[320px] sm:max-w-[400px]"
      bodyClassName="px-5 pt-4 pb-5 sm:px-7 sm:pt-6 sm:pb-7"
    >
      <div className="flex flex-col items-center text-center">
        <img
          src={successCheckIcon}
          alt=""
          className="block h-14 w-14 shrink-0 sm:h-16 sm:w-16"
        />

        <h2 className="mt-1 max-w-[260px] text-base leading-[1.35] font-bold break-words text-[#182A2A] sm:mt-2 sm:max-w-[320px] sm:text-lg">
          {title}
        </h2>

        {children ? (
          <div className={DESCRIPTION_CLASS}>{children}</div>
        ) : itemName ? (
          <p className={DESCRIPTION_CLASS}>
            <span>Anda berhasil menambahkan item </span>
            <span className="font-semibold text-[#343636]">{itemName}</span>
            <span> ke dalam inventory dengan kode </span>
            <span className="font-semibold text-[#343636]">{itemSku}</span>
          </p>
        ) : description ? (
          <p className={DESCRIPTION_CLASS}>{description}</p>
        ) : null}

        <div className="mt-5 flex w-full items-center justify-center sm:mt-6">
          <button
            type="button"
            onClick={onClose}
            className="h-8.5 w-[135px] cursor-pointer rounded-[6px] bg-[#059669] px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#047857] sm:h-9.5 sm:w-[155px]"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

